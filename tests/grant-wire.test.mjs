import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {makeKey,random,hex} from '../src/protocol.mjs';
import {tagWords,marketGenesis,nextMarketHop} from '../src/market-wire.mjs';
import {grantReceiptWords,verifyGrantNote,forwardGrant} from '../src/grant-wire.mjs';
async function world(){
 const c=Keypair.random(),scope=random(32),market=1,id=random(32),keys=await Promise.all([0,1,2,3].map(makeKey)),now=Math.floor(Date.now()/1000),spendBy=now+86400;
 const tags=keys.map((k,device)=>({device,key:k.publicKey,until:spendBy+86400,cert:hex(c.sign(tagWords(scope,market,device,k.publicKey,spendBy+86400)))})),eligible=tags.slice(0,3).map(t=>({device:t.device,address:Keypair.random().publicKey()}));
 const n={scope,market,id,value:500000,spendBy,claimBy:spendBy+7*86400,maxHops:2,initial:tags[0],owner:tags[0],eligible,loadHash:random(32),parent:await marketGenesis(scope,id,market,tags[0].key),hops:[]};
 n.backing=hex(c.sign(grantReceiptWords(n)));
 return {n,tags,keys,anchor:{scope,market,checker:hex(c.rawPublicKey())}};
}
test('grant note moves twice using signed proofs and rejects third hop',async()=>{let {n,tags,keys,anchor}=await world();n=await forwardGrant(n,keys[0],tags[1],anchor);n=await forwardGrant(n,keys[1],tags[2],anchor);assert.equal((await verifyGrantNote(n,anchor)).owner.device,2);await assert.rejects(forwardGrant(n,keys[2],tags[3],anchor),/hop limit/)});
test('authentic tag for an excluded device is rejected even with a valid owner signature',async()=>{const {n,tags,keys,anchor}=await world();await assert.rejects(forwardGrant(n,keys[0],tags[3],anchor),/eligible/);const forged=await nextMarketHop(n,keys[0],tags[3]);await assert.rejects(verifyGrantNote(forged,anchor),/eligible/)});
test('receipt binds amount, max hops, deadlines, payout and grant note ID',async()=>{const {n,anchor}=await world();for(const change of [{value:n.value+1},{maxHops:3},{spendBy:n.spendBy+1,claimBy:n.claimBy+1},{id:random(32)},{loadHash:random(32)},{eligible:n.eligible.map((d,i)=>i===1?{...d,address:Keypair.random().publicKey()}:d)}])await assert.rejects(verifyGrantNote({...n,...change},anchor),/receipt/)});
test('expired note cannot be forwarded; settlement can verify the historical trail',async()=>{const {n,anchor}=await world();await assert.rejects(verifyGrantNote(n,anchor,{now:n.spendBy}),/expired/);assert.equal((await verifyGrantNote(n,anchor,{now:n.claimBy,allowExpired:true})).owner.device,0)});
test('signed metadata from another contract scope cannot be replayed',async()=>{const {n,anchor}=await world();await assert.rejects(verifyGrantNote(n,{...anchor,scope:random(32)}),/market/)});
