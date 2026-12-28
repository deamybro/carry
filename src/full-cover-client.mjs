// Testnet-only RPC client. Each device owns its own disposable Stellar account.
import {Keypair,Networks,Address,Contract,Operation,TransactionBuilder,BASE_FEE,rpc,nativeToScVal,scValToNative,xdr,authorizeEntry} from '@stellar/stellar-sdk';
import {CONTRACT,VALUE} from './full-cover-demo.mjs';
import {random,hex,unhex} from './protocol.mjs';
import {freshTag,installSnapshot,verifyClaim,canWaive} from './full-cover-device.mjs';
const network=Networks.TESTNET,c=new Contract(CONTRACT),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const check=(x,m)=>{if(!x)throw Error(m)};
const addr=s=>Address.fromString(s).toScVal(),U=n=>nativeToScVal(n,{type:'u32'}),I=n=>nativeToScVal(BigInt(n),{type:'i128'}),B=s=>xdr.ScVal.scvBytes(unhex(s));
const struct=o=>xdr.ScVal.scvMap(Object.keys(o).sort().map(k=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:o[k]})));
const tag=t=>struct({device:U(t.device),key:B(t.key)});
const hops=h=>xdr.ScVal.scvVec(h.map(x=>struct({next:tag(x.next),challenge:B(x.challenge),sig:B(x.sig)})));
const call=(f,...a)=>c.call(f,...a);
const kp=s=>Keypair.fromSecret(s.secret);
const now=()=>Math.floor(Date.now()/1000);
const address=s=>{check(/^G[A-Z2-7]{55}$/.test(s),'Invalid test account');return s};
const circle=n=>{check(Number.isInteger(n)&&n>=0&&n<=0xffffffff,'Invalid circle ID');return n};
const who=e=>{const a=e.credentials;if(a.type==='sorobanCredentialsSourceAccount')return null;const v=a.type==='sorobanCredentialsAddress'?a.address:a.type==='sorobanCredentialsAddressV2'?a.addressV2:null;check(v,'Unknown auth credentials');return Address.fromScAddress(v.address).toString()};
export class FullCoverClient{
 constructor(s,save,{server=new rpc.Server('https://soroban-testnet.stellar.org'),fetcher=globalThis.fetch.bind(globalThis)}={}){this.s=s;this.save=save;this.server=server;this.fetcher=fetcher}
 async account(){
  const s=this.s;if(!s.secret){const k=Keypair.random();s.secret=k.secret();s.address=k.publicKey();await this.save()}
  try{await this.server.getAccount(s.address);return s.address}catch{}
  const r=await this.fetcher('https://friendbot.stellar.org/?addr='+s.address);check(r.ok,'Friendbot unavailable: '+r.status);
  for(let i=0;i<20;i++){try{await this.server.getAccount(s.address);return s.address}catch{await sleep(1000)}}
  throw Error('Funded test account not visible');
 }
 async raw(op,source=this.s.address){return new TransactionBuilder(await this.server.getAccount(source),{fee:BASE_FEE,networkPassphrase:network}).addOperation(op).setTimeout(120).build()}
 async sim(tx){const r=await this.server.simulateTransaction(tx);check(rpc.Api.isSimulationSuccess(r),'Stellar simulation rejected: '+(r.error??'unknown'));return r}
 async read(f,...a){return scValToNative((await this.sim(await this.raw(call(f,...a)))).result.retval)}
 async reconcile(){
  const s=this.s,p=s.lastSubmission;if(!p)return null;
  const r=await this.server.getTransaction(p.hash);
  if(r.status==='SUCCESS'||r.status==='FAILED'){s.receipts.push({...p,status:r.status});delete s.lastSubmission;await this.save();return r.status}
  throw Error('Transaction outcome unresolved: '+p.hash+'. Check Stellar before another submission.');
 }
 async send(op,label,authOverride){
  const s=this.s;await this.reconcile();
  const tx=await this.raw(op),sim=await this.sim(tx),expiry=(await this.server.getLatestLedger()).sequence+100;
  const auth=authOverride??await Promise.all((sim.result?.auth??[]).map(async e=>{const w=who(e);if(!w)return e;check(w===s.address,'Unexpected authorization: '+w);return authorizeEntry(e,kp(s),expiry,network)}));
  const ready=rpc.assembleTransaction(tx,{...sim,result:{...sim.result,auth}}).build();ready.sign(kp(s));
  const hash=hex(ready.hash());s.lastSubmission={hash,label};await this.save();
  const sent=await this.server.sendTransaction(ready);
  check(['PENDING','DUPLICATE'].includes(sent.status),'Submission not confirmed; inspect '+hash);
  for(let i=0;i<70;i++){await sleep(1500);const r=await this.server.getTransaction(hash);if(r.status==='SUCCESS'||r.status==='FAILED'){s.receipts.push({hash,label,status:r.status});delete s.lastSubmission;await this.save();check(r.status==='SUCCESS','Failed transaction '+hash);return scValToNative(r.returnValue)}}
  throw Error('Still pending; inspect '+hash+' before retrying');
 }
 async bind(id){
  const s=this.s;await this.account();circle(id);const scope=hex(await this.read('get_scope')),info=await this.read('get_circle',U(id));
  check(!s.anchor||s.anchor.circle===id&&s.anchor.scope===scope,'Already joined a different circle');
  s.anchor={contract:CONTRACT,circle:id,scope,organizer:info.organizer};s.device=info.members.indexOf(s.address);await this.save();return info;
 }
 async create(){
  const s=this.s;await this.account();
  if(!s.anchor){const id=new DataView(crypto.getRandomValues(new Uint8Array(4)).buffer).getUint32(0);s.anchor={contract:CONTRACT,circle:id,scope:hex(await this.read('get_scope')),organizer:s.address};await this.save()}
  check(s.anchor.organizer===s.address,'Not organizer');const id=s.anchor.circle;
  let info;try{info=await this.read('get_circle',U(id))}catch{await this.send(call('create',U(id),addr(s.address)),'Create circle');info=await this.read('get_circle',U(id))}
  check(info.organizer===s.address,'Circle collision');
  if(!info.members.includes(s.address))await this.send(call('admit',U(id),addr(s.address)),'Admit organizer');
  await this.bind(id);await this.register();return this.anchorPacket();
 }
 anchorPacket(){const a=this.s.anchor;check(a,'No circle');return {type:'fc-circle',...a}}
 async joinRequest(p){
  check(p?.type==='fc-circle'&&p.contract===CONTRACT,'Expected pinned circle invitation');
  const info=await this.bind(p.circle);check(this.s.anchor.scope===p.scope&&info.organizer===p.organizer,'Invitation differs from Stellar');
  check(!info.sealed||info.members.includes(this.s.address),'Circle is sealed');
  return {type:'fc-join',...this.s.anchor,address:this.s.address};
 }
 validateAdmission(e,anchor,member){
  const w=who(e);check(w===null||w===anchor.organizer,'Unexpected admission signer');
  const inv=e.rootInvocation,f=inv.function;check(f.type==='sorobanAuthorizedFunctionTypeContractFn'&&inv.subInvocations.length===0,'Unexpected auth tree');
  const i=f.contractFn;check(Address.fromScAddress(i.contractAddress).toString()===CONTRACT&&String(i.functionName)==='admit','Unexpected contract call');
  const args=i.args.map(x=>scValToNative(x));check(args[0]===anchor.circle&&args[1]===member&&args.length===2,'Admission auth changed');return w;
 }
 async approve(p){
  const s=this.s,a=s.anchor;check(a&&p?.type==='fc-join'&&p.contract===CONTRACT&&p.circle===a.circle&&p.scope===a.scope&&a.organizer===s.address,'Wrong circle or organizer');
  address(p.address);check(p.address!==s.address,'Cannot invite self');
  const info=await this.read('get_circle',U(a.circle));check(!info.sealed&&info.members.length<8&&!info.members.includes(p.address),'Circle sealed, full or already admitted');
  const tx=await this.raw(call('admit',U(a.circle),addr(p.address)),p.address),r=await this.sim(tx),expiry=(await this.server.getLatestLedger()).sequence+1000;
  const entries=await Promise.all(r.result.auth.map(async e=>this.validateAdmission(e,a,p.address)===s.address?authorizeEntry(e,kp(s),expiry,network):e));
  check(entries.some(e=>who(e)===s.address),'Missing organizer approval');
  return {type:'fc-invite',...a,address:p.address,auth:entries.map(e=>e.toXdr('base64'))};
 }
 async accept(p){
  const s=this.s;check(p?.type==='fc-invite'&&p.address===s.address&&p.contract===CONTRACT&&s.anchor?.scope===p.scope&&s.anchor?.circle===p.circle&&s.anchor.organizer===p.organizer,'Invite does not match local wallet');
  const info=await this.read('get_circle',U(p.circle));check(info.organizer===p.organizer,'Organizer changed');
  if(!info.members.includes(s.address)){
   check(Array.isArray(p.auth)&&p.auth.length<=2,'Invalid invite auth');
   const entries=p.auth.map(e=>xdr.SorobanAuthorizationEntry.fromXdr(e,'base64'));
   entries.forEach(e=>this.validateAdmission(e,s.anchor,s.address));check(entries.some(e=>who(e)===p.organizer),'Missing organizer signature');
   const op=Operation.invokeContractFunction({contract:CONTRACT,function:'admit',args:[U(p.circle),addr(s.address)],auth:entries});
   await this.send(op,'Joint admission',entries);
  }
  await this.bind(p.circle);await this.register();
 }
 async register(force=false){
  const s=this.s,a=s.anchor;check(s.device>=0&&a,'Not admitted');const m=await this.read('get_member',U(a.circle),U(s.device));
  if(!force&&m.tags.some(k=>s.keys[hex(k)]))return;
  const key=await freshTag(s);await this.save();
  await this.send(call('my_tags',U(a.circle),U(s.device),xdr.ScVal.scvVec([B(key)])),'Register own software key');return key;
 }
 async deposit(amount=VALUE*3n){const s=this.s;check(s.device>=0&&s.anchor,'Not admitted');check(amount===VALUE*3n,'Demo deposit must be 0.03 test XLM');await this.send(call('deposit',U(s.anchor.circle),U(s.device),I(amount)),'Deposit 0.03 test XLM')}
 async withdraw(){
  const s=this.s,m=await this.read('get_member',U(s.anchor.circle),U(s.device)),free=BigInt(m.bond)-BigInt(m.reserved);
  check(free>0n,'No unreserved collateral');await this.send(call('withdraw',U(s.anchor.circle),U(s.device),I(free)),'Withdraw unreserved collateral');
 }
 async load(){
  const s=this.s,a=s.anchor;check(s.device>=0&&a,'Join circle');
  if(s.pendingLoad){try{const n=await this.read('get_note',B(s.pendingLoad.id));if(n.circle===a.circle&&hex(n.initial.key)===s.pendingLoad.key){delete s.pendingLoad;await this.save();return this.refresh()}}catch{}}
  const info=await this.read('get_circle',U(a.circle));check(info.members.length>=3&&info.members.length<=8,'Need 3–8 admitted members');
  const need=VALUE*BigInt(info.members.length-1);
  for(const [d] of info.members.entries()){const m=await this.read('get_member',U(a.circle),U(d));check(!m.flagged&&m.tags.length>0&&BigInt(m.bond)-BigInt(m.reserved)>=need,'Member '+d+' lacks '+need+' stroops free collateral')}
  if(!s.pendingLoad){const key=await this.register(true);s.pendingLoad={id:random(32),key};await this.save()}
  const p=s.pendingLoad;let exists=false;try{const n=await this.read('get_note',B(p.id));exists=n.circle===a.circle&&hex(n.initial.key)===p.key}catch{}
  if(!exists)await this.send(call('load',U(a.circle),B(p.id),I(VALUE),tag({device:s.device,key:p.key})),'Load note '+p.id);
  delete s.pendingLoad;await this.save();await this.refresh();
 }
 async refresh(){
  const s=this.s,a=s.anchor;check(a&&s.device>=0,'Join circle first');await this.reconcile();
  const scope=hex(await this.read('get_scope'));check(scope===a.scope,'Contract scope changed');
  const first=(await this.server.getLatestLedger()).sequence,info=await this.read('get_circle',U(a.circle));
  check(info.sealed,'Load the first backed note before getting ready');
  const members=[];for(const [d,address] of info.members.entries()){
   const m=await this.read('get_member',U(a.circle),U(d));
   members.push({device:d,address,tags:m.tags.map(hex),bond:String(m.bond),reserved:String(m.reserved),flagged:m.flagged});
  }
  const count=await this.read('note_count',U(a.circle));check(count<=256,'Too many notes for this experimental client; no truncated snapshot');
  const notes={};for(let start=0;start<count;start+=32){
   const ids=await this.read('note_ids',U(a.circle),U(start),U(32));
   for(const id of ids){const n=await this.read('get_note',B(hex(id)));notes[hex(id)]={circle:n.circle,members:n.members,value:String(n.value),reserveEach:String(n.reserve_each),initial:{device:n.initial.device,key:hex(n.initial.key)},spendBy:Number(n.spend_by),claimBy:Number(n.claim_by),status:n.status,claims:n.claims.map(x=>({device:x.device,culprit:x.culprit})),cleared:n.cleared}}
  }
  check(Object.keys(notes).length===count&&await this.read('note_count',U(a.circle))===count,'Note list changed during refresh; retry');
  const last=(await this.server.getLatestLedger()).sequence;
  const snapshot={contract:CONTRACT,scope,circle:a.circle,sealed:info.sealed,members,notes,capturedAt:now(),ledgerRange:[first,last]};
  installSnapshot(s,snapshot);for(const [id,row] of Object.entries(s.rows)){const n=notes[id];if(n?.claims.some(x=>x.device===s.device)){row.status=n.status===2||n.claims.find(x=>x.device===s.device).culprit==null?'settled':'compensation-pending'}if(n?.status===3)row.status='unresolved'}
  await this.save();return snapshot;
 }
 async submitClaim(p){
  const s=this.s,v=await verifyClaim(s,p);const n=await this.liveNote(p.id);
  check(n.status<=1&&!n.cleared.includes(v.device)&&!n.claims.some(x=>x.device===v.device),'Claim already filed, waived or closed');
  await this.send(call('claim',B(p.id),hops(p.hops),B(p.sig)),'Claim for '+v.destination);
  const updated=await this.liveNote(p.id);
  check(updated.claims.some(x=>x.device===v.device),'Claim not in contract result');
  if(s.rows[p.id]&&v.device===s.device)s.rows[p.id].status=updated.claims.find(x=>x.device===v.device).culprit==null?'settled':'compensation-pending';
  await this.save();return v;
 }
 async liveNote(id){const n=await this.read('get_note',B(id));return {status:n.status,claims:n.claims,cleared:n.cleared,claimBy:Number(n.claim_by)}}
 async waive(id){const s=this.s,n=await this.liveNote(id);canWaive(s,id,n);await this.send(call('all_clear',B(id),U(s.device)),'Irrevocable all-clear');s.waivers[id]=true;await this.save()}
 async close(id){await this.send(call('close',B(id)),'Close note');return this.refresh()}
}
