// Testnet only. Requires a funded TESTNET_SECRET and compiled Wasm.
import fs from 'node:fs/promises';import crypto from 'node:crypto';
import {Keypair,Networks,Asset,Address,Operation,Contract,TransactionBuilder,BASE_FEE,rpc,nativeToScVal,scValToNative,xdr} from '@stellar/stellar-sdk';
import {makeKey,issue,transfer,redemption,random} from '../src/protocol.mjs';
const seed=process.env.TESTNET_SECRET;if(!seed)throw Error('Set TESTNET_SECRET to a funded disposable testnet account. Never use a mainnet key.');
const kp=Keypair.fromSecret(seed),address=kp.publicKey(),server=new rpc.Server('https://soroban-testnet.stellar.org');
const toBytes=x=>xdr.ScVal.scvBytes(Buffer.from(x,'hex'));const toAddress=x=>Address.fromString(x).toScVal();const int=x=>nativeToScVal(BigInt(x),{type:'i128'});const u32=x=>nativeToScVal(x,{type:'u32'});const u64=x=>nativeToScVal(BigInt(x),{type:'u64'});
const receipts=[];
async function send(op,label){const account=await server.getAccount(address);const tx=new TransactionBuilder(account,{fee:BASE_FEE,networkPassphrase:Networks.TESTNET}).addOperation(op).setTimeout(120).build();const prepared=await server.prepareTransaction(tx);prepared.sign(kp);const r=await server.sendTransaction(prepared);if(r.status==='ERROR')throw Error('Rejected '+label);for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,1500));const t=await server.getTransaction(r.hash);if(t.status==='SUCCESS'){receipts.push({step:label,hash:r.hash});console.log(label,r.hash);return t.returnValue}if(t.status==='FAILED')throw Error('Transaction failed: '+r.hash)}throw Error('Timeout '+r.hash)}
async function read(contract,fn,...args){const tx=new TransactionBuilder(await server.getAccount(address),{fee:BASE_FEE,networkPassphrase:Networks.TESTNET}).addOperation(contract.call(fn,...args)).setTimeout(60).build();const r=await server.simulateTransaction(tx);if(!rpc.Api.isSimulationSuccess(r))throw Error('Simulation failed: '+JSON.stringify(r));return scValToNative(r.result.retval)}
const asset=process.env.TESTNET_ASSET || Asset.native().contractId(Networks.TESTNET);let id=process.env.CARRY_CONTRACT;
if(!id){const wasm=await fs.readFile(new URL('../contracts/target/wasm32v1-none/release/carry_reserve.wasm',import.meta.url));const hash=crypto.createHash('sha256').update(wasm).digest();await send(Operation.uploadContractWasm({wasm}),'Upload Wasm');const out=await send(Operation.createCustomContract({address:Address.fromString(address),wasmHash:hash,constructorArgs:[toAddress(asset)]}),'Deploy reserve');id=scValToNative(out);console.log('Contract:',id)}
const contract=new Contract(id);const scope=Buffer.from(await read(contract,'get_scope')).toString('hex');const issuer=await makeKey(),a=await makeKey(),b=await makeKey(),c=await makeKey();const note=await issue({scope,owner:a.publicKey,amount:5000000,expiry:Math.floor(Date.now()/1000)+3600},issuer);
await send(contract.call('issue',toAddress(address),toBytes(note.id),toBytes(note.owner),int(note.amount),u64(note.expiry),u32(note.maxHops)),'Lock test asset / issue');
const policy={scope,issuer:issuer.publicKey};const req=k=>({scope,key:k.publicKey,challenge:random(32)});const n=await transfer(await transfer(note,a,req(b),policy),b,req(c),policy);const claim=await redemption(n,c,address,policy);
// Struct map keys ordered lexically by symbol.
const chain=xdr.ScVal.scvVec(n.chain.map(h=>xdr.ScVal.scvMap(Object.entries({challenge:toBytes(h.challenge),next:toBytes(h.next),signature:toBytes(h.sig)}).map(([k,v])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:v})))));
const op=contract.call('redeem',toBytes(n.id),chain,toAddress(address),toBytes(claim.signature));
await send(op,'Redeem two-hop note');
let replayRejected=false;try{await send(op,'Attempt replay')}catch(e){replayRejected=true;console.log('Replay rejected:',e.message)}if(!replayRejected)throw Error('Replay succeeded');
await fs.writeFile('testnet-evidence.json',JSON.stringify({network:'testnet',contract:id,asset,scope,receipts,replayRejected},null,2));
