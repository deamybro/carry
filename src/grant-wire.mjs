// Testnet-only grant receipts. Checker is a trusted simulated attestation authority,
// not a light client or an independently verified hardware certificate.
import {Keypair,StrKey} from '@stellar/stellar-sdk';
import {concat,unhex} from './protocol.mjs';
import {tagWords,marketGenesis,nextMarketHop,checkMarketPath} from './market-wire.mjs';
const utf=s=>new TextEncoder().encode(s);
const int=(n,b)=>{if(!Number.isSafeInteger(n)||n<0||(b===4&&n>0xffffffff))throw Error('Invalid integer');const a=new Uint8Array(b),v=new DataView(a.buffer);if(b===4)v.setUint32(0,n);else v.setBigUint64(0,BigInt(n));return a};
const addr=s=>{if(typeof s!=='string'||!StrKey.isValidEd25519PublicKey(s))throw Error('Invalid payout account');return utf(s)};
function policy(n){
 if(!n||!Number.isSafeInteger(n.value)||n.value<=0||!Number.isSafeInteger(n.spendBy)||!Number.isSafeInteger(n.claimBy)||n.claimBy!==n.spendBy+7*86400||!Number.isInteger(n.maxHops)||n.maxHops<1||n.maxHops>5||!Array.isArray(n.eligible)||n.eligible.length<1||n.eligible.length>8||!Array.isArray(n.hops)||n.hops.length>n.maxHops)throw Error('Invalid grant note policy');
 const ids=new Set(),addresses=new Set();let prev=-1;
 for(const d of n.eligible){if(!Number.isInteger(d.device)||d.device<0||d.device>0xffffffff||d.device<=prev||ids.has(d.device)||addresses.has(d.address))throw Error('Invalid or noncanonical eligible list');addr(d.address);ids.add(d.device);addresses.add(d.address);prev=d.device}
 return ids;
}
export function grantReceiptWords(n){
 policy(n);const i=n.initial;
 return concat(utf('CARRY/grant-backing/v1'),unhex(n.scope,32),int(n.market,4),unhex(n.id,32),int(n.value,8),int(n.spendBy,8),int(n.claimBy,8),int(n.maxHops,4),int(i.device,4),unhex(i.key,65),int(i.until,8),unhex(i.cert,64),int(n.eligible.length,4),...n.eligible.map(d=>concat(int(d.device,4),addr(d.address))),unhex(n.loadHash,32));
}
function verifyTag(n,t,checker,ids){
 if(!t||!ids.has(t.device)||!Number.isSafeInteger(t.until)||t.until<n.spendBy||!checker.verify(tagWords(n.scope,n.market,t.device,t.key,t.until),unhex(t.cert,64)))throw Error('Device not eligible or invalid certificate');
}
export async function verifyGrantNote(n,anchor,{now=Math.floor(Date.now()/1000),allowExpired=false}={}){
 const ids=policy(n);
 if(n.scope!==anchor.scope||n.market!==anchor.market||(!allowExpired&&now>=n.spendBy))throw Error('Wrong market or expired note');
 const checker=Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(unhex(anchor.checker,32)));
 if(!checker.verify(grantReceiptWords(n),unhex(n.backing,64)))throw Error('Invalid grant backing receipt');
 verifyTag(n,n.initial,checker,ids);
 for(const h of n.hops)verifyTag(n,h.next,checker,ids);
 const result=await checkMarketPath(n);
 if(result.parent!==n.parent||result.owner.key!==n.owner?.key||result.owner.device!==n.owner?.device||result.owner.cert!==n.owner?.cert||result.owner.until!==n.owner?.until)throw Error('Claimed owner differs from trail');
 return result;
}
export async function forwardGrant(n,key,next,anchor,challenge){
 await verifyGrantNote(n,anchor);
 if(n.hops.length>=n.maxHops)throw Error('Grant hop limit reached');
 const checker=Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(unhex(anchor.checker,32)));
 verifyTag(n,next,checker,policy(n));
 const out=await nextMarketHop(n,key,next,challenge);
 await verifyGrantNote(out,anchor);return out;
}
