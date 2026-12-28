import {makeKey,sign,verify,random,hex,unhex,concat,hash} from './protocol.mjs';
import recorded from './full-cover-recorded.json' with {type:'json'};

export const CONTRACT='CDZI3MCHH5MKCHNNFGFUNAPNMUQVBXIUECFH5GJN4JL2SUUU32CUIN4G';
export const VALUE=100_000n; // stroops, 0.01 test XLM
const enc=new TextEncoder();
const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b};
const check=(yes,message)=>{if(!yes)throw Error(message)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const name=i=>['Ada','Fruit stall','Tailor','Rice stall'][i];
const money=n=>(Number(n)/1e7).toFixed(2)+' test XLM';
const link=h=>'https://stellar.expert/explorer/testnet/tx/'+h;
function header(s,n,p,hop,action){return concat(enc.encode('CARRY/full-cover/v1'),unhex(s,32),unhex(n,32),unhex(p,32),u32(hop),Uint8Array.of(action))}
export function transferWords(s,n,p,hop,next,c){return concat(header(s,n,p,hop,1),unhex(next.key,65),u32(next.device),unhex(c,32))}
export function claimWords(s,n,p,hop,payout){return concat(header(s,n,p,hop,2),enc.encode(payout))}
export function genesis(s,n,c,key){return hash(concat(enc.encode('CARRY/full-cover-genesis/v1'),unhex(s,32),unhex(n,32),u32(c),unhex(key,65)))}
export async function makeProofs(snapshot,keys,mode,onEvent=()=>{}){
  check(['honest','cheat'].includes(mode),'Unsupported scenario');
  const {scope,note,circle,tags,payouts}=snapshot;
  check(tags.length===4&&payouts.length===4&&keys.length===4,'Four members required');
  check(keys.every((k,i)=>k.publicKey===tags[i].key&&tags[i].device===i),'Local keys mismatch snapshot');
  const base={parent:await genesis(scope,note,circle,tags[0].key),chain:[],owner:0};
  async function forward(s,to){
    check(![0,...s.chain.map(h=>h.next.device)].includes(to),'Repeated member');
    const challenge=random(32),next=tags[to],words=transferWords(scope,note,s.parent,s.chain.length+1,next,challenge);
    const sig=await sign(keys[s.owner].privateKey,words);
    check(await verify(tags[s.owner].key,words,sig),'Local P-256 verification failed');
    onEvent({from:s.owner,to,kind:'transfer'});
    return {parent:await hash(words),chain:[...s.chain,{next,challenge,sig}],owner:to};
  }
  async function terminal(s){
    const words=claimWords(scope,note,s.parent,s.chain.length+1,payouts[s.owner]);
    const sig=await sign(keys[s.owner].privateKey,words);
    check(await verify(tags[s.owner].key,words,sig),'Local claim verification failed');
    return {...s,sig};
  }
  if(mode==='honest'){let s=base;for(let i=1;i<4;i++)s=await forward(s,i);return [await terminal(s)]}
  // Deliberately reuse Ada's key for conflicting branches, including her own claim.
  const proofs=[await terminal(base)];for(let i=1;i<4;i++)proofs.push(await terminal(await forward(base,i)));
  return proofs;
}

// Dependency boundary: all network calls live here. makeProofs above never calls RPC.
export async function createLiveDemo(mode,onEvent=()=>{},opts={}){
  const S=opts.sdk??await import('@stellar/stellar-sdk');
  const {Keypair,Networks,Asset,Address,Contract,TransactionBuilder,BASE_FEE,rpc,nativeToScVal,scValToNative,xdr,authorizeEntry}=S;
  const server=opts.server??new rpc.Server('https://soroban-testnet.stellar.org'),network=Networks.TESTNET;
  const fetcher=opts.fetcher??fetch;
  const payer=Keypair.random(),members=Array.from({length:4},()=>Keypair.random());
  const signers=new Map([payer,...members].map(k=>[k.publicKey(),k]));
  const keys=await Promise.all(members.map(()=>makeKey()));
  const tags=keys.map((k,device)=>({device,key:k.publicKey}));
  const payouts=members.map(k=>k.publicKey());
  const circle=new DataView(crypto.getRandomValues(new Uint8Array(4)).buffer).getUint32(0);
  const note=random(32),contract=new Contract(CONTRACT),token=new Contract(Asset.native().contractId(network));
  const evidence={network:'testnet',hardware:'software-simulated tags',mode,contract:CONTRACT,circle,note,receipts:[],checks:[],payouts};
  const bytes=h=>xdr.ScVal.scvBytes(typeof h==='string'?unhex(h):h);
  const address=s=>Address.fromString(s).toScVal(), U=n=>nativeToScVal(n,{type:'u32'}), I=n=>nativeToScVal(n,{type:'i128'});
  const struct=o=>xdr.ScVal.scvMap(Object.keys(o).sort().map(k=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:o[k]})));
  const tag=t=>struct({device:U(t.device),key:bytes(t.key)});
  const hops=chain=>xdr.ScVal.scvVec(chain.map(h=>struct({next:tag(h.next),challenge:bytes(h.challenge),sig:bytes(h.sig)})));
  const call=(method,...args)=>contract.call(method,...args);
  const raw=async op=>new TransactionBuilder(await server.getAccount(payer.publicKey()),{fee:BASE_FEE,networkPassphrase:network}).addOperation(op).setTimeout(120).build();
  async function read(op){
    const result=await server.simulateTransaction(await raw(op));
    check(rpc.Api.isSimulationSuccess(result),'Read failed: '+(result.error??'unknown'));
    return scValToNative(result.result.retval);
  }
  async function send(op,label){
    onEvent({kind:'progress',label});
    const tx=await raw(op),sim=await server.simulateTransaction(tx);
    check(rpc.Api.isSimulationSuccess(sim),label+': simulation rejected: '+(sim.error??'unknown'));
    const expiry=(await server.getLatestLedger()).sequence+100;
    const auth=await Promise.all((sim.result?.auth??[]).map(async entry=>{
      const c=entry.credentials;if(c.type==='sorobanCredentialsSourceAccount')return entry;
      const a=c.type==='sorobanCredentialsAddress'?c.address:c.type==='sorobanCredentialsAddressV2'?c.addressV2:null;
      check(a,'Unexpected auth credential');const signer=signers.get(Address.fromScAddress(a.address).toString());check(signer,'Unknown signer');
      return authorizeEntry(entry,signer,expiry,network);
    }));
    const ready=rpc.assembleTransaction(tx,{...sim,result:{...sim.result,auth}}).build();ready.sign(payer);
    const sent=await server.sendTransaction(ready);
    check(['PENDING','DUPLICATE'].includes(sent.status),'Submission not accepted: '+sent.status);
    onEvent({kind:'submitted',label,hash:sent.hash});
    for(let i=0;i<60;i++){
      await wait(1500);const r=await server.getTransaction(sent.hash);
      if(r.status==='SUCCESS'){evidence.receipts.push({label,hash:sent.hash});onEvent({kind:'receipt',label,hash:sent.hash});return r.returnValue}
      check(r.status!=='FAILED',label+' failed: '+sent.hash);
    }
    throw Error('Confirmation unresolved; inspect '+sent.hash+'. Do not assume failure or resubmit.');
  }
  async function reject(op,label){
    const r=await server.simulateTransaction(await raw(op));check(rpc.Api.isSimulationError(r),'Expected rejection: '+label);
    evidence.checks.push({label,rejectedAt:'simulation',error:String(r.error??'unknown')});
  }
  async function balance(d){return BigInt(await read(token.call('balance',address(payouts[d]))))}
  const balances=()=>Promise.all(payouts.map((_,d)=>balance(d)));
  // Friendbot-only disposable accounts; no imported wallet, no real assets.
  for(const [i,k] of [payer,...members].entries()){
    onEvent({kind:'progress',label:'Funding disposable test account '+(i+1)+'/5'});
    const r=await fetcher('https://friendbot.stellar.org/?addr='+k.publicKey());
    check(r.ok,'Friendbot unavailable: HTTP '+r.status);await r.json();
    let visible=false;for(let j=0;j<20;j++){try{await server.getAccount(k.publicKey());visible=true;break}catch{await wait(1000)}}
    check(visible,'Funded account not visible yet');
  }
  const scope=hex(await read(call('get_scope')));
  await send(call('create',U(circle),address(payer.publicKey())),'Create settlement circle');
  for(let d=0;d<4;d++){
    await send(call('admit',U(circle),address(payouts[d])),'Admit '+name(d));
    await send(call('my_tags',U(circle),U(d),xdr.ScVal.scvVec([bytes(tags[d].key)])),'Register '+name(d)+' signing key');
    await send(call('deposit',U(circle),U(d),I(VALUE*3n)),'Lock '+name(d)+' collateral');
  }
  await send(call('load',U(circle),bytes(note),I(VALUE),tag(tags[0])),'Load backed note');
  const [c,n,...m]=await Promise.all([read(call('get_circle',U(circle))),read(call('get_note',bytes(note))),...members.map((_,d)=>read(call('get_member',U(circle),U(d))))]);
  check(c.sealed&&c.members.every((a,d)=>a===payouts[d]),'Circle snapshot mismatch');
  check(n.status===0&&BigInt(n.value)===VALUE&&BigInt(n.reserve_each)===VALUE*3n&&n.members===4&&n.initial.device===0&&hex(n.initial.key)===tags[0].key,'Note snapshot mismatch');
  check(m.every((v,d)=>!v.flagged&&BigInt(v.bond)===VALUE*3n&&BigInt(v.reserved)===VALUE*3n&&v.tags.some(k=>hex(k)===tags[d].key)),'Collateral or tag snapshot mismatch');
  const snapshot={scope,note,circle,tags,payouts,spendBy:Number(n.spend_by),claimBy:Number(n.claim_by)};
  evidence.snapshot={...snapshot,value:String(VALUE),reserveEach:String(VALUE*3n)};
  let proofs=null,settling=false;
  return {evidence,snapshot,async offline(){
    check(!proofs,'Proofs already signed');check(Date.now()/1000<snapshot.spendBy,'Spend window elapsed; do not generate new signatures');
    proofs=await makeProofs(snapshot,keys,mode,onEvent);return proofs;
  },async settle(){
    check(proofs&&!settling,'No signed proofs or settlement already attempted');settling=true;
    check(Date.now()/1000<=snapshot.claimBy,'Claim window elapsed');
    const before=await balances();
    let first;
    for(const [i,p] of proofs.entries()){
      // Check contract encoding only AFTER the local offline phase.
      const words=claimWords(scope,note,p.parent,p.chain.length+1,payouts[p.owner]);
      check(hex(await read(call('claim_words',bytes(note),hops(p.chain))))===hex(words),'Contract claim encoding mismatch');
      const op=call('claim',bytes(note),hops(p.chain),bytes(p.sig));
      await send(op,i===0?(mode==='cheat'?'Ada redeems principal first':'Final holder redeems principal'):name(p.owner)+' files conflict proof');
      first??=op;
    }
    await reject(first,'Replay rejected');
    await reject(call('close',bytes(note)),'Premature close rejected');
    for(let d=0;d<4;d++)await send(call('all_clear',bytes(note),U(d)),name(d)+' waives further claims');
    await send(call('close',bytes(note)),'Close and settle compensation');
    const final=await read(call('get_note',bytes(note))),after=await balances();
    const bonds=await Promise.all(members.map((_,d)=>read(call('get_member',U(circle),U(d)))));
    check(final.status===2&&final.claims.length===proofs.length,'Final state mismatch');
    const deltas=after.map((v,d)=>v-before[d]);
    check(deltas.every((v,d)=>v===(mode==='cheat'||d===3?VALUE:0n)),'Balance delta mismatch');
    check(bonds.every((b,d)=>BigInt(b.reserved)===0n&&BigInt(b.bond)===(mode==='cheat'&&d===0?0n:VALUE*3n)&&b.flagged===(mode==='cheat'&&d===0)),'Bond outcome mismatch');
    evidence.balanceDeltas=deltas.map(String);evidence.bonds=bonds.map(b=>({bond:String(b.bond),reserved:String(b.reserved),flagged:b.flagged}));evidence.finalStatus=final.status;
    evidence.summary={noteValueStroops:String(VALUE),victims:mode==='cheat'?3:0,eachCompensationStroops:mode==='cheat'?String(VALUE):'0',culpritBondAfter:mode==='cheat'?'0':String(VALUE*3n),honestBondsRestored:true};
    return evidence;
  }};
}

let demoState={phase:'idle',mode:'cheat',events:[],transfers:[],session:null,result:null,error:null,progress:'Choose a scenario.'};
export function renderFullCover(panel){
  const view=demoState;
  panel.innerHTML=`<style>
  .fc-intro{display:flex;justify-content:space-between;align-items:end;gap:14px;flex-wrap:wrap}.fc-intro h2{font-size:clamp(28px,5vw,47px);letter-spacing:-.05em;margin:8px 0}.fc-eyebrow{font-size:12px;letter-spacing:1px;text-transform:uppercase;font-weight:800;color:#4e765b}.fc-scenarios{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}.fc-scenarios button{flex:1;min-width:140px;padding:14px}.fc-devices{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0}.fc-device{border:1px solid #c8d3c4;border-radius:16px;background:#fff;padding:14px;min-width:0}.fc-phone{width:37px;height:53px;border:3px solid #24513f;border-radius:8px;background:#e8f4d0;margin-bottom:12px;position:relative}.fc-phone:after{content:'';position:absolute;bottom:3px;left:11px;width:9px;height:3px;border-radius:4px;background:#24513f}.fc-device b,.fc-device small{display:block;overflow-wrap:anywhere}.fc-device small{color:#60736a;margin-top:8px;font-size:12px}.fc-progress{background:#e8ebd9;padding:16px;border-radius:14px;line-height:1.5;overflow-wrap:anywhere}.fc-result{border:1px solid #8eac7a;padding:20px;border-radius:16px;background:#e9f4d1;margin:16px 0}.fc-log{max-height:230px;overflow:auto;padding:8px 12px;border:1px solid #d5dacb;border-radius:12px}.fc-log p{font-size:13px;margin:7px 0}.fc-note{font-size:13px;color:#51665a}.fc-steps{display:flex;gap:8px;flex-wrap:wrap;font-size:12px}.fc-steps span{padding:7px 10px;border:1px solid #c7d1c5;border-radius:20px}.fc-steps .current{background:#24513f;color:white}.fc-action{padding:16px!important;width:100%;margin:12px 0}.fc-links{overflow-wrap:anywhere} @media(max-width:600px){.fc-devices{grid-template-columns:repeat(2,1fr)}}
  </style><div class="fc-intro"><div><div class="fc-eyebrow">CARRY · Full-cover testnet experiment</div><h2>Cheat us.</h2><p>Can a copied offline note steal from three market stalls?</p></div><span class="pill">Test XLM only</span></div>
  <div class="fc-steps"><span data-stage="idle">1. Lock collateral</span><span data-stage="ready">2. No network</span><span data-stage="signed">3. Reconnect</span><span data-stage="done">4. Verify payouts</span></div>
  <div class="fc-scenarios"><button data-mode="cheat">Pay all three with the same note</button><button data-mode="honest">Pay honestly · three hops</button></div>
  <div class="fc-devices"></div><div class="fc-progress" role="status" aria-live="polite"></div><button class="primary fc-action" id="fcNext"></button><div class="fc-result-area"></div><details><summary>Transaction progress and receipts</summary><div class="fc-log"></div></details><p class="fc-note">Four simulated phones in one browser; software keys. Each note is 0.01 test XLM; each member must lock 0.03 test XLM before issuance. Offline signatures use no RPC. This is not a hardware or real-phone test. Early close requires every member to waive future claims; demo accounts do this only after claims are submitted. Keep this page open: disposable keys are in memory, and reloading can abandon test escrow.</p><div class="actions"><button id="fcRecorded">View recorded testnet run · Dec 28, 2026</button><button id="fcReset">New scenario</button></div><p class="fc-note fc-links"><a target="_blank" rel="noopener" href="https://stellar.expert/explorer/testnet/contract/${CONTRACT}">Contract on Stellar testnet</a></p>`;
  const q=s=>panel.querySelector(s);
  function paint(){
    if(!panel.isConnected||!q('#fcNext')||demoState!==view)return;
    const busy=['preparing','signing','settling'].includes(view.phase);
    q('.fc-steps').querySelectorAll('span').forEach(e=>e.classList.toggle('current',e.dataset.stage===({preparing:'idle',signing:'ready',settling:'signed'}[view.phase]??view.phase)));
    q('.fc-scenarios').querySelectorAll('button').forEach(b=>{b.disabled=view.phase!=='idle';b.classList.toggle('primary',b.dataset.mode===view.mode)});
    const devices=q('.fc-devices');devices.replaceChildren();
    for(let d=0;d<4;d++){const card=document.createElement('div');card.className='fc-device';const phone=document.createElement('div');phone.className='fc-phone';phone.setAttribute('aria-hidden','true');const title=document.createElement('b');title.textContent=name(d);const msg=document.createElement('small');
      if(view.result)msg.textContent='Verified payout: '+money(BigInt(view.result.balanceDeltas[d]));
      else if(view.transfers.some(t=>t.to===d))msg.textContent='Good money · signed proof accepted locally';
      else if(view.phase==='ready'||view.phase==='signed')msg.textContent=d===0?'Backed note ready':'Collateral reserved';
      else msg.textContent='Disposable test account';
      card.append(phone,title,msg);devices.append(card)}
    q('.fc-progress').textContent=view.error??view.progress;
    let label={idle:'Prepare four testnet phones',preparing:'Preparing on Stellar…',ready:view.mode==='cheat'?'No network · pay all three':'No network · pass note three times',signing:'Signing offline…',signed:'Network is back · settle on Stellar',settling:'Verifying on Stellar…',done:'Verified on Stellar',failed:'Run stopped · see error and receipts',recorded:'Recorded evidence — not a live run'}[view.phase]??'Continue';
    q('#fcNext').textContent=label;q('#fcNext').disabled=busy||!['idle','ready','signed'].includes(view.phase);q('#fcReset').disabled=busy||['ready','signed'].includes(view.phase);q('#fcRecorded').disabled=busy||['ready','signed'].includes(view.phase);
    const log=q('.fc-log');log.replaceChildren();for(const e of view.events){const p=document.createElement('p');p.textContent=e.label+' ';if(e.hash){const a=document.createElement('a');a.href=link(e.hash);a.target='_blank';a.rel='noopener';a.textContent=e.hash.slice(0,10)+'…';p.append(a)}log.append(p)}
    const area=q('.fc-result-area');area.replaceChildren();if(view.result){const r=view.result,box=document.createElement('div');box.className='fc-result';const h=document.createElement('h3');h.textContent=view.phase==='recorded'?'Recorded Dec 28 · verified testnet run':r.mode==='honest'?'Three hops. One final payout.':'Three stalls, three full payments.';const p=document.createElement('p');p.textContent=(r.mode==='honest'?'All four collateral reservations released.':'Ada’s collateral paid all three victims in full; her bond was exhausted. Honest reservations released.')+' '+r.receipts.length+' confirmed testnet transactions.';box.append(h,p);const a=document.createElement('a');a.href=link(r.receipts.at(-1).hash);a.target='_blank';a.rel='noopener';a.textContent='Inspect final settlement on Stellar';box.append(a);const save=document.createElement('button');save.textContent='Download evidence JSON';save.className='fc-action';save.onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));const dl=document.createElement('a');dl.href=url;dl.download=view.phase==='recorded'?'carry-recorded-testnet.json':'carry-live-'+r.mode+'.json';dl.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};box.append(save);area.append(box)}
  }
  const notify=e=>{if(e.kind==='transfer')view.transfers.push(e);else if(e.kind==='progress')view.progress=e.label;else if(e.kind==='receipt'||e.kind==='submitted')view.events.push({...e,label:(e.kind==='submitted'?'Submitted: ':'Confirmed: ')+e.label});paint()};
  q('.fc-scenarios').querySelectorAll('button').forEach(b=>b.onclick=()=>{view.mode=b.dataset.mode;paint()});
  q('#fcNext').onclick=async()=>{try{if(view.phase==='idle'){view.phase='preparing';view.error=null;paint();view.session=await createLiveDemo(view.mode,notify);view.phase='ready';view.progress='Four accounts, confirmed note and collateral snapshot. Next step uses no RPC.'}
      else if(view.phase==='ready'){view.phase='signing';paint();await view.session.offline();view.phase='signed';view.progress='Local WebCrypto signatures verified. No RPC calls were made in this stage. Nothing is paid yet.'}
      else if(view.phase==='signed'){view.phase='settling';paint();view.result=await view.session.settle();view.phase='done';view.progress='Confirmed ledger balance deltas and final contract state match expected payouts.'}}
    catch(e){view.phase='failed';view.error=e.message+' — prior submitted transactions may still be confirmed. Inspect receipts; do not blindly retry.'}finally{paint()}};
  q('#fcRecorded').onclick=()=>{view.phase='recorded';view.result={...recorded,mode:'cheat'};view.events=recorded.receipts.map(e=>({...e,label:'Recorded: '+e.label}));view.error=null;view.progress='Recorded earlier on Dec 28, 2026. No new transactions are being submitted.';paint()};
  q('#fcReset').onclick=()=>{demoState={phase:'idle',mode:'cheat',events:[],transfers:[],session:null,result:null,error:null,progress:'Choose a scenario.'};renderFullCover(panel)};
  paint();
}
