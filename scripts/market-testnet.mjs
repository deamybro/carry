// Explicitly opt in; uses newly generated TESTNET-only accounts, never a personal wallet.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {grantReceiptWords,verifyGrantNote,forwardGrant} from '../src/grant-wire.mjs';
import {Keypair,Networks,Asset,Address,Operation,Contract,TransactionBuilder,BASE_FEE,rpc,nativeToScVal,scValToNative,xdr,authorizeEntry} from '@stellar/stellar-sdk';
import {makeKey,sign,random,hex} from '../src/protocol.mjs';
import {tagWords,marketGenesis,nextMarketHop,terminalWords} from '../src/market-wire.mjs';
if(process.env.CARRY_TESTNET_RUN!=='1')throw Error('Set CARRY_TESTNET_RUN=1 to use disposable testnet accounts and deploy the demo market WASM.');
const server=new rpc.Server('https://soroban-testnet.stellar.org'), network=Networks.TESTNET;
const wasm=await fs.readFile(new URL('../market-contract/target/wasm32v1-none/release/carry_market_demo.wasm',import.meta.url));
const payer=Keypair.random(),receiver=Keypair.random(),checker=Keypair.random(),keys=new Map([payer,receiver].map(k=>[k.publicKey(),k]));
const evidence={version:'v0.6-experimental',network:'testnet',hardware:'software-simulated tags',demo:true,contract:null,receipts:[],checks:[]};
const save=()=>fs.writeFile('market-testnet-evidence.json',JSON.stringify(evidence,null,2));
const bytes=x=>xdr.ScVal.scvBytes(typeof x==='string'?Buffer.from(x,'hex'):x);
const address=x=>Address.fromString(x).toScVal();
const u32=x=>nativeToScVal(x,{type:'u32'}),u64=x=>nativeToScVal(BigInt(x),{type:'u64'}),i128=x=>nativeToScVal(BigInt(x),{type:'i128'});
const struct=o=>xdr.ScVal.scvMap(Object.keys(o).sort().map(k=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:o[k]})));
const tag=t=>struct({device:u32(t.device),key:bytes(t.key),until:u64(t.until),cert:bytes(t.cert)});
const hops=h=>xdr.ScVal.scvVec(h.map(x=>struct({next:tag(x.next),challenge:bytes(x.challenge),sig:bytes(x.sig)})));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function fund(k){const r=await fetch('https://friendbot.stellar.org/?addr='+k.publicKey());if(!r.ok)throw Error('Testnet Friendbot returned '+r.status);await r.json();for(let i=0;i<12;i++){try{await server.getAccount(k.publicKey());return}catch{await delay(1000)}}throw Error('Funded account not visible');}
async function raw(k,op){return new TransactionBuilder(await server.getAccount(k.publicKey()),{fee:BASE_FEE,networkPassphrase:network}).addOperation(op).setTimeout(120).build()}
async function send(k,op,label){
 const tx=await raw(k,op),sim=await server.simulateTransaction(tx);if(!rpc.Api.isSimulationSuccess(sim))throw Error(label+': simulation rejected: '+String(sim.error||'unknown'));
 const expiry=(await server.getLatestLedger()).sequence+100;
 const signedAuth=await Promise.all((sim.result?.auth||[]).map(async entry=>{
  const c=entry.credentials;if(c.type==='sorobanCredentialsSourceAccount')return entry;
  const a=c.type==='sorobanCredentialsAddress'?c.address:c.type==='sorobanCredentialsAddressV2'?c.addressV2:null;
  if(!a)throw Error('Unexpected non-account auth credential '+c.type);
  const who=Address.fromScAddress(a.address).toString(),signer=keys.get(who);if(!signer)throw Error('Unexpected authorization target '+who);
  return authorizeEntry(entry,signer,expiry,network);
 }));
 const ready=rpc.assembleTransaction(tx,{...sim,result:{...sim.result,auth:signedAuth}}).build();ready.sign(k);
 const sent=await server.sendTransaction(ready);if(sent.status==='ERROR')throw Error('Submission rejected: '+label);
 for(let i=0;i<60;i++){await delay(1500);const r=await server.getTransaction(sent.hash);if(r.status==='SUCCESS'){evidence.receipts.push({label,hash:sent.hash});await save();console.log(label,sent.hash);return r.returnValue}if(r.status==='FAILED')throw Error(label+': failed '+sent.hash)}throw Error('Transaction timeout '+sent.hash);
}
async function read(k,op){const sim=await server.simulateTransaction(await raw(k,op));if(!rpc.Api.isSimulationSuccess(sim))throw Error('Read simulation failed: '+String(sim.error));return scValToNative(sim.result.retval);}
async function refuse(k,op,label){const sim=await server.simulateTransaction(await raw(k,op));if(!rpc.Api.isSimulationError(sim))throw Error('Expected contract rejection: '+label);evidence.checks.push({label,rejectedAt:'simulation',error:String(sim.error)});await save();}
await fund(payer);await fund(receiver);
const coin=Asset.native().contractId(network),digest=crypto.createHash('sha256').update(wasm).digest();
await send(payer,Operation.uploadContractWasm({wasm}),'upload market wasm');
const deployed=await send(payer,Operation.createCustomContract({address:Address.fromString(payer.publicKey()),wasmHash:digest,constructorArgs:[address(coin),bytes(checker.rawPublicKey())]}),'deploy demo market');
const id=scValToNative(deployed);const c=new Contract(id);evidence.contract=id;await save();
const scope=hex(await read(payer,c.call('get_scope')));evidence.scope=scope;
await send(payer,c.call('market',u32(1),address(payer.publicKey())),'create market');
await send(payer,c.call('admit',u32(1),u32(0),address(payer.publicKey())),'admit sender');
await send(payer,c.call('admit',u32(1),u32(1),address(receiver.publicKey())),'jointly admit receiver');
await send(payer,c.call('deposit',u32(1),u32(0),i128(2_000_000)),'sender collateral');
await send(receiver,c.call('deposit',u32(1),u32(1),i128(2_000_000)),'receiver collateral');
async function cert(device,key){const until=Math.floor(Date.now()/1000)+7*86400;return {device,key:key.publicKey,until,cert:hex(checker.sign(tagWords(scope,1,device,key.publicKey,until)))};}
async function load(){const a=await makeKey(),b=await makeKey(),initial=await cert(0,a),next=await cert(1,b),noteId=random(32);await send(payer,c.call('load',u32(1),bytes(noteId),i128(1_000_000),tag(initial)),'load note '+noteId.slice(0,8));let n={scope,id:noteId,market:1,initial,owner:initial,parent:await marketGenesis(scope,noteId,1,initial.key),hops:[]};const out=await nextMarketHop(n,a,next);const chain=hops(out.hops);return {a,b,n:out,chain};}
const normal=await load();const normalSig=await sign(normal.b.privateKey,terminalWords(scope,normal.n.id,normal.n.parent,2,receiver.publicKey()));
const claim=c.call('claim',bytes(normal.n.id),normal.chain,bytes(normalSig));await send(payer,claim,'claim by current recipient');await refuse(payer,claim,'reject exact claim replay');
const cancel=await load();const cw=terminalWords(scope,cancel.n.id,cancel.n.parent,2,payer.publicKey(),true);
const invalid=await sign(cancel.a.privateKey,cw);await refuse(payer,c.call('cancel',bytes(cancel.n.id),cancel.chain,bytes(invalid)),'reject old owner cancellation');
const sig=await sign(cancel.b.privateKey,cw);const op=c.call('cancel',bytes(cancel.n.id),cancel.chain,bytes(sig));await send(payer,op,'recipient-authorized cancellation to previous holder');await refuse(payer,op,'reject cancellation replay');

const third=Keypair.random();keys.set(third.publicKey(),third);await fund(third);
await send(payer,c.call('admit',u32(1),u32(2),address(third.publicKey())),'admit third simulated device');
for(const [d,k] of [[0,payer],[1,receiver],[2,third]])await send(k,c.call('deposit',u32(1),u32(d),i128(2_000_000)),'grant collateral device '+d);
const allow=xdr.ScVal.scvVec([0,1,2].map(u32));
await send(payer,c.call('create_grant',u32(1),u32(7),address(receiver.publicKey()),u32(0),allow,i128(1_500_000),i128(500_000),u64(Math.floor(Date.now()/1000)+1800),u32(2)),'fund delegated issuance grant');
const anchor={scope,market:1,checker:hex(checker.rawPublicKey())};
const eligible=[payer,receiver,third].map((k,device)=>({device,address:k.publicKey()}));
const issue=(actor,n,amount,t)=>c.call('issue_grant',u32(1),u32(7),address(actor.publicKey()),bytes(n),i128(amount),tag(t));
async function mintGrant(){
 const a=await makeKey(),initial=await cert(0,a),id=random(32);
 await refuse(payer,issue(payer,id,500_000,initial),'reject wrong operator');
 await refuse(receiver,issue(receiver,id,500_001,initial),'reject note cap excess');
 await send(receiver,issue(receiver,id,500_000,initial),'delegate issues fully backed note');
 const loadHash=evidence.receipts.at(-1).hash,note=await read(payer,c.call('get_note',bytes(id)));
 assert.equal(Number(note.value),500_000);assert.deepEqual(note.eligible,[0,1,2]);
 const maxHops=await read(payer,c.call('get_limit',bytes(id)));assert.equal(maxHops,2);
 const n={scope,id,market:1,initial,owner:initial,parent:await marketGenesis(scope,id,1,initial.key),hops:[],value:Number(note.value),eligible,spendBy:Number(note.spend_by),claimBy:Number(note.claim_by),maxHops,loadHash};
 n.backing=hex(checker.sign(grantReceiptWords(n)));await verifyGrantNote(n,anchor);
 return {a,n};
}
const g=await mintGrant(),b=await makeKey(),cc=await makeKey(),tb=await cert(1,b),tc=await cert(2,cc);
const gb=await forwardGrant(g.n,g.a,tb,anchor),gc=await forwardGrant(gb,b,tc,anchor);
const outside=await cert(3,await makeKey());
await refuse(payer,c.call('transfer_words',bytes(g.n.id),hops([]),tag(outside),bytes(random(32))),'reject excluded device on chain');
await assert.rejects(forwardGrant(gc,cc,await cert(0,await makeKey()),anchor),/hop limit/);
await refuse(payer,c.call('transfer_words',bytes(g.n.id),hops(gc.hops),tag(await cert(0,await makeKey())),bytes(random(32))),'reject third hop on chain');
const gs=await sign(cc.privateKey,terminalWords(scope,g.n.id,gc.parent,3,third.publicKey()));
await send(payer,c.call('claim',bytes(g.n.id),hops(gc.hops),bytes(gs)),'redeem delegated note after two signed hops');
const f=await mintGrant(),fb=await makeKey(),fc=await makeKey(),left=await forwardGrant(f.n,f.a,await cert(1,fb),anchor),right=await forwardGrant(f.n,f.a,await cert(2,fc),anchor);
await refuse(payer,c.call('report_fork',bytes(f.n.id),hops(left.hops),hops(left.hops)),'reject identical fork proof');
const culprit=await send(third,c.call('report_fork',bytes(f.n.id),hops(left.hops),hops(right.hops)),'permissionless transfer-only fork report');
assert.equal(scValToNative(culprit),0);
assert.equal(await read(payer,c.call('has_fork',bytes(f.n.id),u32(0))),true);
assert.equal((await read(payer,c.call('get_device',u32(1),u32(0)))).flagged,true);
assert.equal((await read(payer,c.call('get_note',bytes(f.n.id)))).status,0);
const before=await read(payer,c.call('get_grant',u32(1),u32(7)));assert.equal(BigInt(before.remaining),500_000n);
await send(payer,c.call('revoke_grant',u32(1),u32(7)),'revoke unused issuance budget');
const after=await read(payer,c.call('get_grant',u32(1),u32(7)));assert.equal(BigInt(after.remaining),0n);assert.equal(after.revoked,true);
const fresh=await cert(0,await makeKey());await refuse(receiver,issue(receiver,random(32),1,fresh),'reject revoked grant issuance');
const fsig=await sign(fb.privateKey,terminalWords(scope,f.n.id,left.parent,2,receiver.publicKey()));
await send(third,c.call('claim',bytes(f.n.id),hops(left.hops),bytes(fsig)),'existing note survives grant revocation and fork report');
evidence.grant={id:7,remainingBeforeRevoke:String(before.remaining),remainingAfterRevoke:String(after.remaining),forkDevice:0,maxHops:2,hardwareVerified:false};
await save();console.log('Testnet evidence saved. Delayed disputes require real ledger time; use host tests for time travel.');

