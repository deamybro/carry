// Testnet only. Software-certified, organizer-trusted offline notes. No production wallet.
import {Keypair,StrKey,Networks,Asset,Address,Operation,Contract,TransactionBuilder,BASE_FEE,rpc,nativeToScVal,scValToNative,xdr,authorizeEntry} from '@stellar/stellar-sdk';
import {makeKey,sign,random,hex,unhex,hash} from './protocol.mjs';
import {tagWords,marketGenesis,nextMarketHop,terminalWords,checkMarketPath} from './market-wire.mjs';
export const TESTNET=Networks.TESTNET, MARKET=1, AMOUNT=1_000_000, BOND=10_000_000;
const now=()=>Math.floor(Date.now()/1000), sleep=ms=>new Promise(r=>setTimeout(r,ms));
const bytes=x=>xdr.ScVal.scvBytes(typeof x==='string'?unhex(x):x);
const addr=x=>Address.fromString(x).toScVal(), u32=x=>nativeToScVal(x,{type:'u32'}), u64=x=>nativeToScVal(BigInt(x),{type:'u64'}), i128=x=>nativeToScVal(BigInt(x),{type:'i128'});
const struct=o=>xdr.ScVal.scvMap(Object.keys(o).sort().map(k=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:o[k]})));
const tag=t=>struct({device:u32(t.device),key:bytes(t.key),until:u64(t.until),cert:bytes(t.cert)});
const hops=h=>xdr.ScVal.scvVec(h.map(x=>struct({next:tag(x.next),challenge:bytes(x.challenge),sig:bytes(x.sig)})));
const kp=s=>Keypair.fromSecret(s.secret), checker=s=>Keypair.fromSecret(s.checkerSecret);
const isAccount=x=>typeof x==='string'&&/^G[A-Z2-7]{55}$/.test(x);
const isContract=x=>typeof x==='string'&&/^C[A-Z2-7]{55}$/.test(x);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const pub=k=>hex(k.rawPublicKey());
const newServer=()=>new rpc.Server('https://soroban-testnet.stellar.org');
export function newMarketWallet(){const k=Keypair.random();return {secret:k.secret(),address:k.publicKey(),keys:{},tags:[],requests:{},notes:{},journal:[],receipts:[],members:{},nextDevice:1};}
export function anchorOf(s){if(!s.anchor)throw Error('Create or join a market first');return s.anchor}
function requireAnchor(a){if(!a||!isContract(a.contract)||!isAccount(a.head)||a.market!==MARKET)throw Error('Invalid market anchor');unhex(a.scope,32);unhex(a.checker,32);return a}
const getC=s=>new Contract(anchorOf(s).contract);
async function raw(server,s,op){return new TransactionBuilder(await server.getAccount(s.address),{fee:BASE_FEE,networkPassphrase:TESTNET}).addOperation(op).setTimeout(120).build()}
function credAddress(entry){const c=entry.credentials;if(c.type==='sorobanCredentialsSourceAccount')return null;const a=c.type==='sorobanCredentialsAddress'?c.address:c.type==='sorobanCredentialsAddressV2'?c.addressV2:null;if(!a)throw Error('Unexpected auth');return Address.fromScAddress(a.address).toString()}
async function sim(server,tx){const r=await server.simulateTransaction(tx);if(!rpc.Api.isSimulationSuccess(r))throw Error('Stellar simulation rejected: '+String(r.error||'unknown'));return r}
async function send(server,s,op,label,save,authOverride=null){
 const tx=await raw(server,s,op),simulation=await sim(server,tx);
 const expiry=(await server.getLatestLedger()).sequence+100;
 let auth=authOverride||await Promise.all((simulation.result?.auth||[]).map(async e=>{const who=credAddress(e);if(!who)return e;if(who!==s.address)throw Error('Unexpected authorization '+who);return authorizeEntry(e,kp(s),expiry,TESTNET)}));
 const ready=rpc.assembleTransaction(tx,{...simulation,result:{...simulation.result,auth}}).build();ready.sign(kp(s));
 const hash=hex(ready.hash());s.lastSubmission={label,hash};await save();
 const sent=await server.sendTransaction(ready);if(sent.status==='ERROR')throw Error('Transaction rejected; inspect '+hash);
 for(let i=0;i<70;i++){await sleep(1200);const r=await server.getTransaction(hash);if(r.status==='SUCCESS'){s.receipts.push({label,hash});s.lastSubmission=null;await save();return r.returnValue}if(r.status==='FAILED'){s.lastSubmission=null;await save();throw Error('Transaction failed '+hash)}}
 throw Error('Confirmation pending. Check the transaction hash before retrying: '+hash);
}
async function read(server,s,op){return scValToNative((await sim(server,await raw(server,s,op))).result.retval)}
async function funded(server,s){try{await server.getAccount(s.address);return}catch{}const r=await fetch('https://friendbot.stellar.org/?addr='+encodeURIComponent(s.address));if(!r.ok)throw Error('Friendbot returned '+r.status);for(let i=0;i<15;i++){try{await server.getAccount(s.address);return}catch{await sleep(1000)}}throw Error('Funding not visible yet')}
function mkTag(s,device,key){const a=anchorOf(s),until=now()+7*86400;return {device,key,until,cert:hex(checker(s).sign(tagWords(a.scope,a.market,device,key,until)))}}
function verifyTag(a,t){if(!t||!Number.isInteger(t.device)||t.device<0||t.device>7||!Number.isSafeInteger(t.until))throw Error('Invalid device tag');return Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(unhex(a.checker,32))).verify(tagWords(a.scope,a.market,t.device,t.key,t.until),unhex(t.cert,64));}
function assertTag(a,t,spendBy){if(!verifyTag(a,t)||t.until<spendBy)throw Error('Missing, invalid or expired organizer tag')}
export const descriptor=n=>new TextEncoder().encode(JSON.stringify(['CARRY/backing/v1',n.scope,n.market,n.id,n.value,n.spendBy,n.claimBy,n.initial.device,n.initial.key,n.initial.until,n.initial.cert,n.eligible.map(d=>[d.device,d.address]),n.loadHash]));
export async function verifyMarketNote(n,a,{allowExpired=false}={}){
 requireAnchor(a);if(!n||n.scope!==a.scope||n.market!==a.market||n.value!==AMOUNT||!Number.isSafeInteger(n.spendBy)||n.claimBy!==n.spendBy+7*86400||(!allowExpired&&now()>=n.spendBy)||!Array.isArray(n.eligible)||n.eligible.length<1||n.eligible.length>8||!Array.isArray(n.hops)||n.hops.length>5)throw Error('Wrong market, expired or invalid note');
 unhex(n.id,32);unhex(n.loadHash,32);const ids=new Set(),addresses=new Set();for(const d of n.eligible){if(!Number.isInteger(d.device)||d.device<0||d.device>7||ids.has(d.device)||!isAccount(d.address)||addresses.has(d.address))throw Error('Invalid eligible list');ids.add(d.device);addresses.add(d.address)}
 if(!Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(unhex(a.checker,32))).verify(descriptor(n),unhex(n.backing,64)))throw Error('Invalid organizer backing receipt');
 for(const t of [n.initial,...n.hops.map(h=>h.next)]){assertTag(a,t,n.spendBy);if(!ids.has(t.device))throw Error('Device not collateral-eligible at issuance')}
 const path=await checkMarketPath(n);if(!eq(path.owner,n.owner)||path.parent!==n.parent)throw Error('Claimed owner or digest differs from proof');return path;
}
export async function makeJoinRequest(s,save,server=newServer()){await funded(server,s);const keys=[];for(let i=0;i<3;i++){const k=await makeKey();s.keys[k.publicKey]=k;keys.push(k.publicKey)}s.joinKeys=keys;await save();return {type:'market-join',address:s.address,keys}}
export async function createMarket(s,save,server=newServer()){
 await funded(server,s);if(s.anchor)throw Error('Market already exists');
 if(!s.checkerSecret)s.checkerSecret=Keypair.random().secret();await save();
 const wasm=new Uint8Array(await (await fetch('/carry-market-demo.wasm')).arrayBuffer()),digest=unhex(await hash(wasm));
 await send(server,s,Operation.uploadContractWasm({wasm}),'upload contract',save);
 const out=await send(server,s,Operation.createCustomContract({address:Address.fromString(s.address),wasmHash:digest,constructorArgs:[addr(Asset.native().contractId(TESTNET)),bytes(checker(s).rawPublicKey())]}),'deploy contract',save);
 const contract=scValToNative(out),c=new Contract(contract),scope=hex(await read(server,s,c.call('get_scope')));
 s.anchor={contract,scope,market:MARKET,head:s.address,checker:pub(checker(s))};s.device=0;s.members[0]=s.address;await save();
 await finishHost(s,save,server);
}
export async function finishHost(s,save,server=newServer()){
 const c=getC(s);if(!s.checkerSecret||s.device!==0)throw Error('Only the organizer can initialize this market');
 if(!s.marketCreated){await send(server,s,c.call('market',u32(MARKET),addr(s.address)),'create market',save);s.marketCreated=true;await save()}
 if(!s.admitted){await send(server,s,c.call('admit',u32(MARKET),u32(0),addr(s.address)),'admit organizer',save);s.admitted=true;await save()}
 if(!s.bonded){await send(server,s,c.call('deposit',u32(MARKET),u32(0),i128(BOND)),'organizer collateral',save);s.bonded=true;await save()}
}
function validateAdmission(e,a,device,address){
 const who=credAddress(e);if(who!==null&&who!==a.head)throw Error('Unexpected invite signer');
 const f=e.rootInvocation.function;if(f.type!=='sorobanAuthorizedFunctionTypeContractFn'||e.rootInvocation.subInvocations.length)throw Error('Unexpected admission authorization tree');
 const call=f.contractFn;if(Address.fromScAddress(call.contractAddress).toString()!==a.contract||String(call.functionName)!=='admit'||!eq(call.args.map(x=>scValToNative(x)),[MARKET,device,address]))throw Error('Invite authorization differs from admission');
}
export async function approveJoin(s,request,save,server=newServer()){
 const a=anchorOf(s);if(!s.checkerSecret||!s.bonded||request.type!=='market-join'||!isAccount(request.address)||request.address===s.address||!Array.isArray(request.keys)||request.keys.length!==3||new Set(request.keys).size!==3)throw Error('Invalid join request');
 for(const key of request.keys)await crypto.subtle.importKey('raw',unhex(key,65),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 let device=Number(Object.keys(s.members).find(d=>s.members[d]===request.address));if(!Number.isInteger(device)){device=s.nextDevice++;if(device>7)throw Error('Market is full');s.members[device]=request.address;await save()}
 const c=getC(s),op=c.call('admit',u32(MARKET),u32(device),addr(request.address));
 const tx=await raw(server,{address:request.address},op),r=await sim(server,tx),expiry=(await server.getLatestLedger()).sequence+1000;
 const auth=await Promise.all(r.result.auth.map(async e=>{validateAdmission(e,a,device,request.address);return credAddress(e)===a.head?authorizeEntry(e,kp(s),expiry,TESTNET):e}));
 if(!auth.some(e=>credAddress(e)===a.head))throw Error('Organizer admission authorization not returned');
 return {type:'market-invite',anchor:a,device,address:request.address,tags:request.keys.map(k=>mkTag(s,device,k)),auth:auth.map(e=>e.toXdr('base64'))};
}
export async function acceptInvite(s,p,save,server=newServer()){
 if(p.type!=='market-invite'||p.address!==s.address||s.anchor&&!eq(s.anchor,p.anchor)||!Number.isInteger(p.device)||p.device<1||p.device>7)throw Error('Invite does not match this wallet');const a=requireAnchor(p.anchor);
 if(!Array.isArray(p.tags)||p.tags.length!==3||!Array.isArray(p.auth)||p.auth.length>2)throw Error('Invalid invite payload');
 for(const t of p.tags){if(t.device!==p.device||!s.joinKeys?.includes(t.key)||!s.keys[t.key])throw Error('Invite tag not owned by this wallet');assertTag(a,t,now()+86400)}
 const auth=p.auth.map(e=>xdr.SorobanAuthorizationEntry.fromXdr(e,'base64'));for(const e of auth)validateAdmission(e,a,p.device,s.address);
 if(!auth.some(e=>credAddress(e)===a.head))throw Error('Missing organizer signature');
 s.anchor=a;s.device=p.device;s.tags=p.tags;await save();
 if(!s.admitted){const op=Operation.invokeContractFunction({contract:a.contract,function:'admit',args:[u32(MARKET),u32(s.device),addr(s.address)],auth});await send(server,s,op,'joint admission',save,auth);s.admitted=true;await save()}
 await addBond(s,save,server);
}
export async function addBond(s,save,server=newServer()){if(!s.admitted)throw Error('Device not admitted');if(s.bonded)return;await send(server,s,getC(s).call('deposit',u32(MARKET),u32(s.device),i128(BOND)),'member collateral',save);s.bonded=true;await save()}
export async function loadNote(s,save,server=newServer()){
 if(!s.checkerSecret||!s.bonded)throw Error('Only the funded organizer can load new notes');let eligiblePeer=false;for(const d of Object.keys(s.members).filter(d=>Number(d)!==0)){try{const x=await read(server,s,getC(s).call('get_device',u32(MARKET),u32(Number(d))));if(!x.flagged&&BigInt(x.bond)-BigInt(x.reserved)>=BigInt(AMOUNT))eligiblePeer=true}catch{}}if(!eligiblePeer)throw Error('At least one admitted peer must fund collateral before loading a note');if(s.pendingLoad)throw Error('Finish the previous load first');
 const a=anchorOf(s),k=await makeKey(),initial=mkTag(s,0,k.publicKey),id=random(32);s.keys[k.publicKey]=k;s.pendingLoad={id,initial};await save();
 await send(server,s,getC(s).call('load',u32(MARKET),bytes(id),i128(AMOUNT),tag(initial)),'load '+id,save);
 return finishLoad(s,save,server);
}
export async function finishLoad(s,save,server=newServer()){
 if(!s.pendingLoad||!s.checkerSecret)throw Error('No pending load');const {id,initial}=s.pendingLoad,a=anchorOf(s),c=getC(s);
 const r=await read(server,s,c.call('get_note',bytes(id)));if(Number(r.value)!==AMOUNT||hex(r.initial.key)!==initial.key||Number(r.market)!==MARKET||Number(r.status)!==0)throw Error('Unexpected loaded note state');
 const eligible=[];for(const d of r.eligible){const device=Number(d),x=await read(server,s,c.call('get_device',u32(MARKET),u32(device)));eligible.push({device,address:x.pay_to})}eligible.sort((a,b)=>a.device-b.device);
 const loadHash=s.receipts.findLast(x=>x.label==='load '+id)?.hash;if(!loadHash)throw Error('Load receipt not saved; verify transaction before issuing backing receipt');
 const n={scope:a.scope,market:MARKET,id,value:AMOUNT,spendBy:Number(r.spend_by),claimBy:Number(r.claim_by),initial,eligible,loadHash,owner:initial,parent:await marketGenesis(a.scope,id,MARKET,initial.key),hops:[]};
 n.backing=hex(checker(s).sign(descriptor(n)));await verifyMarketNote(n,a);s.notes[id]={note:n,status:'available'};s.pendingLoad=null;await save();return n;
}
export async function receiveRequest(s,save){const a=anchorOf(s);if(!s.bonded)throw Error('Join and fund collateral online first');let t=s.tags.find(x=>!s.requests[x.key]&&!s.usedTags?.[x.key]&&x.until>now()+86400);
 if(!t&&s.checkerSecret){const k=await makeKey();s.keys[k.publicKey]=k;t=mkTag(s,s.device,k.publicKey);s.tags.push(t)}if(!t)throw Error('No unused certified receiving tags; organizer enrollment required');
 const r={type:'market-request',scope:a.scope,tag:t,challenge:random(32)};s.requests[t.key]=r;await save();return r;
}
export async function reviewMarket(s,id,r){const a=anchorOf(s),row=s.notes[id];if(!row||row.status!=='available'||r.type!=='market-request'||r.scope!==a.scope)throw Error('Wrong market or note unavailable');const n=row.note;await verifyMarketNote(n,a);assertTag(a,r.tag,n.spendBy);unhex(r.challenge,32);if(!n.eligible.some(x=>x.device===r.tag.device)||n.hops.length>=5||[n.initial.key,...n.hops.map(h=>h.next.key)].includes(r.tag.key)||!s.keys[n.owner.key])throw Error('Recipient is not eligible or note cannot be forwarded');return n}
export async function sendMarket(s,id,r,save){const n=await reviewMarket(s,id,r);const row=s.notes[id];row.status='locked';row.pending=r;await save();const out=await nextMarketHop(n,s.keys[n.owner.key],r.tag,r.challenge);await verifyMarketNote(out,anchorOf(s));row.status='sent';row.packet={type:'market-note',note:out};s.journal.push(row.packet);await save();return row.packet}
export async function recoverMarketTransfer(s,id,save){const row=s.notes[id];if(!row||row.status!=='locked'||!row.pending)throw Error('No locked transfer');const n=row.note;await verifyMarketNote(n,anchorOf(s),{allowExpired:true});const r=row.pending,out=await nextMarketHop(n,s.keys[n.owner.key],r.tag,r.challenge);await verifyMarketNote(out,anchorOf(s),{allowExpired:true});row.status='sent';row.packet={type:'market-note',note:out};s.journal.push(row.packet);await save();return row.packet}
export async function receiveMarket(s,p,save){const a=anchorOf(s);if(p.type!=='market-note')throw Error('Expected market note');const n=p.note,path=await verifyMarketNote(n,a),r=s.requests[path.owner.key];if(!r||!s.keys[path.owner.key]||n.hops.at(-1)?.challenge!==r.challenge||path.owner.device!==s.device)throw Error('Note does not match an unused receiving request');
 const old=s.notes[n.id];if(old){const prev=old.packet?.note;if(old.status!=='sent'||!prev||n.hops.length<=prev.hops.length||!eq(n.hops.slice(0,prev.hops.length),prev.hops))throw Error('Replay or divergent returning note')}
 s.notes[n.id]={note:n,status:'available'};delete s.requests[path.owner.key];s.usedTags??={};s.usedTags[path.owner.key]=true;await save();return n}
export async function settleMarket(s,id,cancel,save,server=newServer()){
 const row=s.notes[id];if(!row||!['available','terminal-pending'].includes(row.status))throw Error('Note unavailable');const n=row.note,path=await verifyMarketNote(n,anchorOf(s),{allowExpired:true});if(now()>n.claimBy)throw Error('Claim deadline passed');
 if(cancel&&!n.hops.length)throw Error('No previous holder');const prior=n.hops.length===1?n.initial.device:n.hops.at(-2)?.next.device,device=cancel?prior:path.owner.device;const destination=n.eligible.find(d=>d.device===device)?.address;
 if(!destination||!s.keys[path.owner.key])throw Error('Missing payout or ownership key');
 if(row.terminal&&row.terminal.cancel!==cancel)throw Error('Terminal intent already locked; retry the exact action only');
 if(!row.terminal){row.status='terminal-pending';row.terminal={cancel,sig:null};await save();row.terminal.sig=await sign(s.keys[path.owner.key].privateKey,terminalWords(n.scope,n.id,n.parent,n.hops.length+1,destination,cancel));await save()}
 if(!row.terminal.sig)throw Error('Terminal signing interrupted; do not release locked value');
 await send(server,s,getC(s).call(cancel?'cancel':'claim',bytes(n.id),hops(n.hops),bytes(row.terminal.sig)),cancel?'refund '+id:'redeem '+id,save);
 row.status=cancel?'refunded':'settled';await save();
}
export async function reportStuck(s,id,save,server=newServer()){const row=s.notes[id];if(!row||!['available','locked','terminal-pending'].includes(row.status))throw Error('No recoverable note');const n=row.note;await verifyMarketNote(n,anchorOf(s),{allowExpired:true});if(now()<n.spendBy||now()>n.claimBy)throw Error('Stuck report is allowed only in the dispute window');await send(server,s,getC(s).call('stuck',bytes(n.id),hops(n.hops)),'stuck '+id,save);row.status='stuck-reported';await save()}
export async function closeMarket(s,id,save,server=newServer()){const row=s.notes[id];if(!row)throw Error('Unknown note');await send(server,s,getC(s).call('close',bytes(id)),'close '+id,save);const n=await read(server,s,getC(s).call('get_note',bytes(id)));row.status=Number(n.status)===3?'unresolved escrow':'closed';await save()}
