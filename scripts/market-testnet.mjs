// Explicitly opt in; uses newly generated TESTNET-only accounts, never a personal wallet.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {Keypair,Networks,Asset,Address,Operation,Contract,TransactionBuilder,BASE_FEE,rpc,nativeToScVal,scValToNative,xdr,authorizeEntry} from '@stellar/stellar-sdk';
import {makeKey,sign,random,hex} from '../src/protocol.mjs';
import {tagWords,marketGenesis,nextMarketHop,terminalWords} from '../src/market-wire.mjs';
if(process.env.CARRY_TESTNET_RUN!=='1')throw Error('Set CARRY_TESTNET_RUN=1 to use disposable testnet accounts and deploy the demo market WASM.');
const server=new rpc.Server('https://soroban-testnet.stellar.org'), network=Networks.TESTNET;
const wasm=await fs.readFile(new URL('../market-contract/target/wasm32v1-none/release/carry_market_demo.wasm',import.meta.url));
const payer=Keypair.random(),receiver=Keypair.random(),checker=Keypair.random(),keys=new Map([payer,receiver].map(k=>[k.publicKey(),k]));
const evidence={network:'testnet',demo:true,contract:null,receipts:[],checks:[]};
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
await save();console.log('Testnet evidence saved. Delayed disputes require real ledger time; use host tests for time travel.');
