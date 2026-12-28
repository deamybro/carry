// Device-local protocol for the immutable full-cover contract. No RPC in this module.
import {makeKey,sign,verify,random,hash,unhex} from './protocol.mjs';
import {CONTRACT,genesis,transferWords,claimWords,VALUE} from './full-cover-demo.mjs';
export const FACE=String(VALUE);
export const DRAFT_MS=45*60*1000;
const check=(x,m)=>{if(!x)throw Error(m)};
const account=x=>typeof x==='string'&&/^G[A-Z2-7]{55}$/.test(x);
const int=(x,max=0xffffffff)=>Number.isInteger(x)&&x>=0&&x<=max;
const sec=()=>Math.floor(Date.now()/1000);
const own=(o,k)=>Object.hasOwn(o,k);
export function createDeviceState(){return {version:1,keys:{},requests:{},rows:{},seen:{},waivers:{},receipts:[],rev:0}}
export async function freshTag(s){const k=await makeKey();s.keys[k.publicKey]=k;return k.publicKey}
export function checkSnapshot(snap){
 check(snap?.contract===CONTRACT&&int(snap.circle)&&/^([0-9a-f]{2}){32}$/.test(snap.scope),'Wrong pinned contract or circle');
 check(Array.isArray(snap.members)&&snap.members.length>=3&&snap.members.length<=8&&snap.sealed,'Circle is not sealed');
 check(new Set(snap.members.map(m=>m.address)).size===snap.members.length,'Duplicate member');
 const keys=new Set();
 for(const [i,m] of snap.members.entries()){
  check(m.device===i&&account(m.address)&&Array.isArray(m.tags)&&m.tags.length>0&&m.tags.length<=128,'Invalid registered member');
  for(const key of m.tags){unhex(key,65);check(key.startsWith('04')&&!keys.has(key),'Duplicate or malformed tag');keys.add(key)}
  check(BigInt(m.bond)>=BigInt(m.reserved)&&BigInt(m.reserved)>=0n,'Invalid collateral');
 }
 check(snap.notes&&typeof snap.notes==='object','Missing note list');
 return snap;
}
function tagIn(snap,t){check(t&&int(t.device,7)&&snap.members[t.device]?.tags.includes(t.key),'Tag not in independent snapshot');unhex(t.key,65);return t}
export function noteInfo(snap,id,{now=sec(),claim=false}={}){
 checkSnapshot(snap);unhex(id,32);check(own(snap.notes,id),'Note was not independently observed on Stellar; refresh while online');
 const n=snap.notes[id];check(n.circle===snap.circle&&n.members===snap.members.length&&BigInt(n.value)>0n&&BigInt(n.reserveEach)===BigInt(n.value)*BigInt(n.members-1),'Wrong note backing');
 check(n.status===0||(claim&&n.status===1),'Note was not available at snapshot');
 check(Number.isSafeInteger(n.spendBy)&&Number.isSafeInteger(n.claimBy)&&n.claimBy>n.spendBy,'Bad note window');
 check(now>=snap.capturedAt-60,'Device clock moved backwards; refresh online');
 check(claim?now<=n.claimBy:now<n.spendBy,'Note window elapsed');
 if(!claim)check(snap.members.every(m=>!m.flagged&&BigInt(m.reserved)>=BigInt(n.reserveEach)),'Member flagged or insufficient collateral in snapshot');
 tagIn(snap,n.initial);return n;
}
export async function inspectPath(snap,id,hops,opts={}){
 const n=noteInfo(snap,id,opts);check(Array.isArray(hops)&&hops.length<=5,'Hop limit');
 let owner=n.initial,parent=await genesis(snap.scope,id,snap.circle,owner.key);const seen=new Set([owner.device]);
 for(const [i,h] of hops.entries()){
  tagIn(snap,h.next);check(!seen.has(h.next.device),'Member already saw this note');unhex(h.challenge,32);unhex(h.sig,64);
  const words=transferWords(snap.scope,id,parent,i+1,h.next,h.challenge);
  check(await verify(owner.key,words,h.sig),'Invalid ownership signature');parent=await hash(words);owner=h.next;seen.add(owner.device);
 }
 return {owner,parent,seen,n};
}
function scopeOf(s,p){check(p?.contract===CONTRACT&&p.scope===s.snapshot?.scope&&p.circle===s.snapshot?.circle,'Packet belongs to a different contract or circle')}
export function installSnapshot(s,snap,{now=sec()}={}){
 checkSnapshot(snap);check(s.anchor?.circle===snap.circle&&s.anchor?.scope===snap.scope,'Wrong joined circle');
 const device=snap.members.findIndex(m=>m.address===s.address);check(device>=0,'This wallet is not admitted');s.device=device;
 for(const [id,n] of Object.entries(snap.notes)){
  if(n.status!==0||n.initial.device!==device||!s.keys[n.initial.key]||own(s.seen,id)||own(s.rows,id))continue;
  if(now>=n.spendBy||snap.members.some(m=>m.flagged||BigInt(m.reserved)<BigInt(n.reserveEach)))continue;
  // Initial note is accepted only from the chain, never from another phone.
  noteInfo(snap,id,{now});s.rows[id]={id,hops:[],status:'available',source:'loaded',value:n.value};s.seen[id]=true;
 }
 s.snapshot=snap;return snap;
}
export function newRequest(s){
 const snap=s.snapshot;checkSnapshot(snap);const m=snap.members[s.device];check(m?.address===s.address&&!m.flagged,'Refresh or member flagged');
 const key=m.tags.find(k=>s.keys[k]);check(key,'No locally held registered key');
 const r={type:'fc-request',contract:CONTRACT,scope:snap.scope,circle:snap.circle,tag:{device:s.device,key},challenge:random(32)};
 s.requests[r.challenge]=r;return r;
}
export async function review(s,id,r,now=Date.now()){
 scopeOf(s,r);check(r.type==='fc-request','Expected receive request');
 const row=s.rows[id];check(row?.status==='available','Note is not spendable');
 const p=await inspectPath(s.snapshot,id,row.hops,{now:Math.floor(now/1000)});
 check(p.owner.device===s.device&&s.keys[p.owner.key],'Not your note');tagIn(s.snapshot,r.tag);unhex(r.challenge,32);
 check(!p.seen.has(r.tag.device)&&row.hops.length<5,'Recipient already saw note or hop limit');
 return {id,request:structuredClone(r),parent:p.parent,createdAt:now,expiresAt:now+DRAFT_MS};
}
export async function beginTransfer(s,d,save,now=Date.now()){
 check(d&&now>=d.createdAt&&now<d.expiresAt,'Unsigned review expired; note still available');
 const next=await review(s,d.id,d.request,now);check(next.parent===d.parent,'Review no longer matches note');
 const row=s.rows[d.id];row.status='signing';row.pending=structuredClone(d.request);await save();
 return finishTransfer(s,d.id,save,now);
}
export async function finishTransfer(s,id,save,now=Date.now()){
 const row=s.rows[id];check(row?.status==='signing'&&row.pending,'No pending transfer');
 // After a crash re-sign ONLY the exact same message. Never change recipient.
 const snap=s.snapshot,p=await inspectPath(snap,id,row.hops,{now:Math.floor(now/1000),claim:true});
 const r=row.pending;scopeOf(s,r);tagIn(snap,r.tag);check(!p.seen.has(r.tag.device)&&row.hops.length<5,'Invalid locked recipient');
 const words=transferWords(snap.scope,id,p.parent,row.hops.length+1,r.tag,r.challenge);
 const sig=await sign(s.keys[p.owner.key].privateKey,words);check(await verify(p.owner.key,words,sig),'Signing failed');
 const packet={type:'fc-note',contract:CONTRACT,scope:snap.scope,circle:snap.circle,id,hops:[...row.hops,{next:r.tag,challenge:r.challenge,sig}]};
 row.packet=packet;row.status='sent';delete row.pending;await save();return packet;
}
export async function acceptNote(s,p,save,now=sec()){
 scopeOf(s,p);check(p.type==='fc-note','Expected signed note');unhex(p.id,32);check(!own(s.seen,p.id)&&!own(s.rows,p.id),'Note already seen on this device');
 const path=await inspectPath(s.snapshot,p.id,p.hops,{now});const last=p.hops.at(-1),r=last&&s.requests[last.challenge];
 check(r&&r.tag.device===s.device&&r.tag.key===path.owner.key&&path.owner.device===s.device&&s.keys[path.owner.key],'Does not match your unused request');
 s.seen[p.id]=true;s.rows[p.id]={id:p.id,hops:structuredClone(p.hops),status:'available',source:'received',value:path.n.value};delete s.requests[last.challenge];await save();return s.rows[p.id];
}
export async function makeClaim(s,id,save,now=sec()){
 const row=s.rows[id];check(row&&['available','claim-signing','claim-ready'].includes(row.status),'Note not available for claim');
 if(row.claim)return row.claim;
 const snap=s.snapshot,p=await inspectPath(snap,id,row.hops,{now,claim:true});check(p.owner.device===s.device&&s.keys[p.owner.key],'Not your claim');
 row.status='claim-signing';await save();
 const destination=snap.members[s.device].address;
 const sig=await sign(s.keys[p.owner.key].privateKey,claimWords(snap.scope,id,p.parent,row.hops.length+1,destination));
 const packet={type:'fc-claim',contract:CONTRACT,scope:snap.scope,circle:snap.circle,id,hops:structuredClone(row.hops),sig};
 row.claim=packet;row.status='claim-ready';await save();return packet;
}
export async function verifyClaim(s,p,now=sec()){
 scopeOf(s,p);check(p.type==='fc-claim','Expected signed claim');
 const path=await inspectPath(s.snapshot,p.id,p.hops,{now,claim:true});const destination=s.snapshot.members[path.owner.device].address;
 check(await verify(path.owner.key,claimWords(s.snapshot.scope,p.id,path.parent,p.hops.length+1,destination),p.sig),'Claim signature or payout invalid');
 return {device:path.owner.device,destination,value:path.n.value};
}
export function canWaive(s,id,liveNote){
 check(liveNote.status===1,'Principal has not been paid');
 const row=s.rows[id];check(!row||row.status==='sent'||liveNote.claims.some(c=>c.device===s.device),'This device still holds an unsettled note');
 return true;
}
export function summary(s){
 const sum=(rows)=>rows.reduce((n,r)=>n+BigInt(r.value),0n);
 const rows=Object.values(s.rows);return {received:sum(rows.filter(r=>r.source==='received')),forwarded:sum(rows.filter(r=>r.status==='sent')),held:sum(rows.filter(r=>['available','claim-signing','claim-ready'].includes(r.status))),interrupted:sum(rows.filter(r=>r.status==='signing')),settled:sum(rows.filter(r=>r.status==='settled'))};
}
