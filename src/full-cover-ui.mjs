import {readDevice,saveDevice} from './full-cover-store.mjs';
import {FullCoverClient} from './full-cover-client.mjs';
import {newRequest,review,beginTransfer,finishTransfer,acceptNote,makeClaim,verifyClaim,summary} from './full-cover-device.mjs';

const amount=v=>(Number(v)/1e7).toFixed(2)+' test XLM';
const short=x=>x.slice(0,8)+'…'+x.slice(-5);
const txLink=h=>'https://stellar.expert/explorer/testnet/tx/'+h;
export async function renderDevice(panel,io){
 let draft=null,running=false;
 const q=s=>panel.querySelector(s),say=io.status;
 const run=fn=>async()=>{
  if(running)return;running=true;Array.from(panel.querySelectorAll('button')).forEach(b=>b.disabled=true);
  try{
   const action=async()=>{const s=await readDevice(),save=()=>saveDevice(s),client=new FullCoverClient(s,save);return fn(s,save,client)};
   const result=navigator.locks?await navigator.locks.request('carry-full-cover-device',action):await action();
   await draw();if(result?.packet)await io.packet(result.packet);say(result?.message||'Saved.');
  }catch(e){await draw();say(e.message,true)}finally{running=false}
 };
 function element(tag,text,parent,className){const el=document.createElement(tag);el.textContent=text;if(className)el.className=className;parent.append(el);return el}
 function button(parent,label,fn,primary=false){const b=element('button',label,parent,primary?'primary':'');b.onclick=run(fn);return b}
 const read=()=>io.get();
 async function draw(){
  if(!panel.isConnected)return;io.stopScan();
  const s=await readDevice(),a=s.anchor,snap=s.snapshot,rows=Object.values(s.rows),totals=summary(s);
  panel.innerHTML='<div class="section-head"><div><p class="eyebrow">CARRY · testnet circle</p><h2>Offline market</h2><p>Each device reads Stellar itself. Software keys, not verified hardware. Test XLM only.</p></div></div><div class="notice"><b>Independent device experiment</b><span>Carry only backed notes you personally downloaded from Stellar. Signed payments cannot be cancelled by silence; keep the original packet. Closing this page is safe after a saved result, but deleting browser data can lose keys.</span></div><div id="fcWalletInfo"></div><div id="fcActions"></div><hr><h3>Exchange a packet</h3>'+io.input('Scan, paste or open the received packet')+'<div class="actions" id="fcExchange"></div><hr><h3>My notes</h3><div id="fcRows"></div><h3>On-chain receipts</h3><div id="fcReceipts"></div>';
  io.installScan();
  const info=q('#fcWalletInfo'),actions=q('#fcActions'),exchange=q('#fcExchange'),list=q('#fcRows'),receipts=q('#fcReceipts');
  if(s.address)element('p','Disposable account: '+short(s.address),info);
  if(a)element('p','Circle '+a.circle+(s.device>=0?' · member '+s.device:' · awaiting admission'),info);
  if(snap){
   element('p','Independent snapshot · ledger '+snap.ledgerRange.join('–')+' · '+Object.keys(snap.notes).length+' notes',info);
   const times=Object.values(snap.notes).filter(n=>n.status===0&&n.spendBy>Date.now()/1000).map(n=>n.spendBy);
   if(times.length)element('p','Ready until '+new Date(Math.min(...times)*1000).toLocaleString(),info);
   const grid=element('div','',info,'notice');for(const [k,v] of Object.entries(totals))element('span',k+': '+amount(v),grid);
   for(const m of snap.members)element('small','Member '+m.device+' · bond '+amount(m.bond)+' · reserved '+amount(m.reserved)+(m.flagged?' · flagged':''),info);
  }
  if(s.lastSubmission){
   const line=element('p','Unresolved submission: ',info);const link=element('a',short(s.lastSubmission.hash),line);link.href=txLink(s.lastSubmission.hash);link.target='_blank';link.rel='noopener';
   button(actions,'Check pending transaction',async(_s,_save,c)=>({message:'Status: '+await c.reconcile()}));
  }
  if(!a)button(actions,'Create circle online',async(_s,_save,c)=>({packet:await c.create(),message:'Circle created. Share this invitation with peers.'}),true);
  if(a&&s.device<0)button(actions,'Reopen join request',async(_s,_save,c)=>({packet:await c.joinRequest({type:'fc-circle',...a})}));
  if(a?.organizer===s.address){
   button(actions,'Share circle',async(_s,_save,c)=>({packet:c.anchorPacket()}));
   button(actions,'Resume organizer setup',async(_s,_save,c)=>({packet:await c.create()}));
  }
  if(s.device>=0){
   button(actions,'Register my key online',async(_s,_save,c)=>{await c.register();return {message:'Own software key registered'}});
   button(actions,'Deposit 0.03 test XLM',async(_s,_save,c)=>{if(!confirm('Lock 0.03 test XLM as collateral? Each 0.01 note in a four-member circle reserves 0.03 from each member.'))return {message:'Deposit cancelled'};await c.deposit()});
   button(actions,'Load 0.01 test XLM note',async(_s,_save,c)=>{await c.load();return {message:'Note loaded and independently read from Stellar. Every member must refresh.'}},true);
   button(actions,'Get ready · refresh Stellar snapshot',async(_s,_save,c)=>{await c.refresh();return {message:'Snapshot saved independently. New notes loaded later require another refresh.'}},true);
   button(actions,'Withdraw free collateral',async(_s,_save,c)=>{await c.withdraw();return {message:'Unreserved collateral withdrawn on Stellar'}});
   button(actions,'Keep browser storage',async()=>{const kept=await navigator.storage?.persist?.();return {message:kept?'Persistent storage granted. Do not clear browser data.':'Storage persistence not granted. Install home-screen app; avoid private mode.'}});
  }
  if(snap)button(actions,'Create offline receive request',async(s,save)=>{const packet=newRequest(s);await save();return {packet,message:'Share your receiving request with payer.'}},true);
  button(exchange,'Process received packet',async(s,save,c)=>{
   const p=read();
   if(p.type==='fc-circle')return {packet:await c.joinRequest(p),message:'Circle independently verified. Share this join request with organizer.'};
   if(p.type==='fc-join')return {packet:await c.approve(p),message:'Approved this exact admission. Share invite with member.'};
   if(p.type==='fc-invite'){await c.accept(p);return {message:'Admitted and registered on Stellar. Deposit collateral next.'}}
   if(p.type==='fc-note'){await acceptNote(s,p,save);return {message:'Good money · accepted from independent snapshot. Waiting to settle.'}}
   if(p.type==='fc-claim'){
    const v=await verifyClaim(s,p);if(!confirm('Submit '+amount(v.value)+' claim payable only to '+short(v.destination)+'?'))return {message:'Claim not submitted'};
    await c.submitClaim(p);return {message:'Claim filed for '+short(v.destination)+'. Check Stellar for principal or pending compensation.'}
   }
   throw Error('To pay, paste the receiving request then select Review send on a note.');
  },true);
  if(!rows.length)element('p','No local notes yet. Load online or accept a previously observed note.',list);
  for(const row of rows){
   const card=element('article','',list);element('b',amount(row.value)+' · '+short(row.id),card);element('small',row.status+' · '+row.hops.length+' hop(s)',card);
   const controls=element('div','',card,'actions');
   if(row.status==='available'){
    button(controls,'Review send',async(s)=>{draft=await review(s,row.id,read());return {message:'Review '+amount(row.value)+' to member '+draft.request.tag.device+'. Unsigned review expires in 45 minutes.'}});
    if(draft?.id===row.id){
     button(controls,'Sign reviewed transfer',async(s,save)=>{const d=draft;draft=null;return {packet:await beginTransfer(s,d,save),message:'Signed and saved. Share exactly this packet; cannot cancel offline.'}},true);
     button(controls,'Cancel unsigned review',async()=>{draft=null;return {message:'Cancelled before signing. Note remains available.'}});
    }
    button(controls,'Prepare claim / ask a friend',async(s,save)=>({packet:await makeClaim(s,row.id,save),message:'Claim saved. Anyone may submit it, but only your registered address is paid.'}));
   }
   if(row.status==='signing')button(controls,'Recover exact transfer',async(s,save)=>({packet:await finishTransfer(s,row.id,save),message:'Exact locked recipient recovered. Never sign a replacement.'}));
   if(row.packet)button(controls,'Reshow saved transfer',async()=>({packet:row.packet}));
   if(['claim-ready','claim-signing'].includes(row.status)){
    button(controls,'Reshow / recover claim',async(s,save)=>({packet:await makeClaim(s,row.id,save)}));
    button(controls,'Submit my claim online',async(s,save,c)=>{await c.submitClaim(await makeClaim(s,row.id,save));return {message:'Claim filed; verify receipt and compensation status.'}},true);
   }
  }
  if(snap)for(const [id,n] of Object.entries(snap.notes)){
   const card=element('article','',list);element('small','Circle note '+short(id)+' · '+(n.status===0?'open':n.status===1?'principal paid':n.status===2?'closed':'unresolved'),card);
   if(!s.waivers[id]&&n.status===1&&!['available','signing','claim-signing','claim-ready'].includes(s.rows[id]?.status)){
    button(card,'All clear (irrevocable)',async(_s,_save,c)=>{if(!confirm('I hold no unsettled claim for this note. Waive any future claims on it?'))return {message:'All clear cancelled'};await c.waive(id)});
   }
   if(n.status<=1)button(card,'Close when eligible',async(_s,_save,c)=>{await c.close(id);return {message:'Closure verified on Stellar'}});
  }
  for(const r of s.receipts.slice().reverse()){const line=element('p',r.label+' · '+r.status+' ',receipts);const a=element('a',short(r.hash),line);a.href=txLink(r.hash);a.target='_blank';a.rel='noopener'}
 }
 await draw();
}
