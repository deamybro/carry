import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {Keypair,Networks,Asset,Address,Operation,Contract,TransactionBuilder,BASE_FEE,rpc,nativeToScVal,scValToNative,xdr,authorizeEntry} from '@stellar/stellar-sdk';
import {makeKey,sign,random,hex} from '../src/protocol.mjs';
if(process.env.CARRY_TESTNET_RUN!=='1')throw Error('Set CARRY_TESTNET_RUN=1 to use disposable testnet accounts and deploy the full-cover WASM.');
const server=new rpc.Server('https://soroban-testnet.stellar.org'), network=Networks.TESTNET;
const wasm=await fs.readFile(new URL('../full-cover-contract/target/wasm32v1-none/release/carry_market_demo.wasm',import.meta.url));
const members=Array.from({length:4},()=>Keypair.random()),payer=Keypair.random(),keys=new Map([payer,...members].map(k=>[k.publicKey(),k]));
const evidence={version:'full-cover-experimental',network:'testnet',hardware:'software-simulated tags',demo:true,contract:null,receipts:[],checks:[]};
const save=()=>fs.writeFile('full-cover-testnet-evidence.json',JSON.stringify(evidence,null,2));
const bytes=x=>xdr.ScVal.scvBytes(typeof x==='string'?Buffer.from(x,'hex'):x);
const address=x=>Address.fromString(x).toScVal();
const u32=x=>nativeToScVal(x,{type:'u32'}),u64=x=>nativeToScVal(BigInt(x),{type:'u64'}),i128=x=>nativeToScVal(BigInt(x),{type:'i128'});
const struct=o=>xdr.ScVal.scvMap(Object.keys(o).sort().map(k=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:o[k]})));
const tag=t=>struct({device:u32(t.device),key:bytes(t.key)});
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
const enc=new TextEncoder();
const num=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
const blob=h=>Buffer.from(h,'hex');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const amount=100_000n;
const us=[[],[]];
for(const k of [payer,...members])await fund(k);
const coin=Asset.native().contractId(network),wasmHash=crypto.createHash('sha256').update(wasm).digest();
await send(payer,Operation.uploadContractWasm({wasm}),'upload full-cover WASM');
const deployed=await send(payer,Operation.createCustomContract({address:Address.fromString(payer.publicKey()),wasmHash,constructorArgs:[address(coin),u64(600),u64(1800)]}),'deploy full-cover testnet');
const id=scValToNative(deployed),c=new Contract(id);evidence.contract=id;await save();
const scope=hex(await read(payer,c.call('get_scope')));evidence.scope=scope;
const circle=1,token=new Contract(coin);
const balance=async d=>BigInt(await read(payer,token.call('balance',address(members[d].publicKey()))));
const balances=()=>Promise.all(members.map((_,d)=>balance(d)));
await send(payer,c.call('create',u32(circle),address(payer.publicKey())),'create circle');
for(let d=0;d<4;d++){
 const k=members[d];await send(payer,c.call('admit',u32(circle),address(k.publicKey())),'joint admission '+d);
 for(let i=0;i<2;i++){const key=await makeKey();us[i][d]={key,tag:{device:d,key:key.publicKey}};}
 await send(payer,c.call('my_tags',u32(circle),u32(d),xdr.ScVal.scvVec(us.map(q=>bytes(q[d].tag.key)))),'owner registers '+d);
 await send(payer,c.call('deposit',u32(circle),u32(d),i128(amount*3n)),'bond '+d);
}
const hdr=(note,parent,hop,act)=>Buffer.concat([enc.encode('CARRY/full-cover/v1'),blob(scope),blob(note),blob(parent),num(hop),Buffer.from([act])]);
const genesis=(note,first)=>digest(Buffer.concat([enc.encode('CARRY/full-cover-genesis/v1'),blob(scope),blob(note),num(circle),blob(first.tag.key)]));
async function start(i){
 const n=random(32);await send(payer,c.call('load',u32(circle),bytes(n),i128(amount),tag(us[i][0].tag)),'load '+i);
 const state=await read(payer,c.call('get_note',bytes(n)));assert.equal(BigInt(state.reserve_each),amount*3n);
 return {n,parent:genesis(n,us[i][0]),chain:[],owner:0};
}
async function forward(s,i,receiver){
 const next=us[i][receiver].tag,challenge=random(32);
 const words=Buffer.concat([hdr(s.n,s.parent,s.chain.length+1,1),blob(next.key),num(next.device),blob(challenge)]);
 const onchain=await read(payer,c.call('transfer_words',bytes(s.n),hops(s.chain),tag(next),bytes(challenge)));
 assert.equal(hex(onchain),hex(words),'offline words match contract');
 const sig=await sign(us[i][s.owner].key.privateKey,words);
 return {...s,owner:receiver,parent:digest(words),chain:[...s.chain,{next,challenge,sig}]};
}
async function claim(s,i,label){
 const words=Buffer.concat([hdr(s.n,s.parent,s.chain.length+1,2),enc.encode(members[s.owner].publicKey())]);
 const onchain=await read(payer,c.call('claim_words',bytes(s.n),hops(s.chain)));
 assert.equal(hex(onchain),hex(words),'offline terminal words match contract');
 const sig=await sign(us[i][s.owner].key.privateKey,words);
 const op=c.call('claim',bytes(s.n),hops(s.chain),bytes(sig));
 await send(payer,op,label);return op;
}
async function close(s){
 await refuse(payer,c.call('close',bytes(s.n)),'reject early close');
 for(let d=0;d<4;d++)await send(payer,c.call('all_clear',bytes(s.n),u32(d)),'waiver '+d);
 await send(payer,c.call('close',bytes(s.n)),'release reserves and settle compensation');
 const state=await read(payer,c.call('get_note',bytes(s.n)));assert.equal(state.status,2);
}
let n=await start(0);
for(let d=1;d<4;d++)n=await forward(n,0,d);
const honest=await claim(n,0,'honest three-hop courier redemption');await refuse(payer,honest,'reject claim replay');
await close(n);
for(let d=0;d<4;d++){const m=await read(payer,c.call('get_member',u32(circle),u32(d)));assert.equal(BigInt(m.bond),amount*3n);assert.equal(BigInt(m.reserved),0n);}
n=await start(1);
const branches=[];
for(let d=1;d<4;d++)branches.push(await forward(n,1,d));
const beforeClaim=await balances();
await claim(n,1,'cheater claims principal first');
for(const branch of branches)await claim(branch,1,'victim '+branch.owner+' lodges claim');
await close(n);
const final=await read(payer,c.call('get_note',bytes(n.n)));assert.equal(final.claims.length,4);
for(let d=0;d<4;d++){const m=await read(payer,c.call('get_member',u32(circle),u32(d)));assert.equal(BigInt(m.bond),d===0?0n:amount*3n);assert.equal(BigInt(m.reserved),0n);if(d===0)assert.equal(m.flagged,true);}
const afterClaim=await balances();
for(let d=0;d<4;d++)assert.equal(afterClaim[d]-beforeClaim[d],amount,'payout balance for '+d);
evidence.balanceDeltas=afterClaim.map((b,d)=>String(b-beforeClaim[d]));
evidence.summary={noteValueStroops:String(amount),victims:3,eachCompensationStroops:String(amount),culpritBondAfter:'0',honestBondsRestored:true,proof:'validated contract state and successful close; no hardware claim',clock:'600s spend; 1800s dispute; unanimous waiver'};
await save();console.log(JSON.stringify(evidence.summary));
