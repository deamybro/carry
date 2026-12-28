import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {random,makeKey} from '../src/protocol.mjs';
import {CONTRACT} from '../src/full-cover-demo.mjs';
import {createDeviceState,installSnapshot,newRequest,review,beginTransfer,finishTransfer,acceptNote,makeClaim,verifyClaim,canWaive,summary,DRAFT_MS} from '../src/full-cover-device.mjs';
import {encodePacket,decodePacket,frames,FrameCollector} from '../src/packets.mjs';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
const save=async()=>{};
async function setup(N=4){
 const at=Math.floor(Date.now()/1000),keys=await Promise.all(Array.from({length:N},()=>makeKey())),id=random(32),scope=random(32),circle=1234;
 const members=keys.map((k,device)=>({device,address:Keypair.random().publicKey(),tags:[k.publicKey],bond:String(100000*(N-1)),reserved:String(100000*(N-1)),flagged:false}));
 const snap={contract:CONTRACT,scope,circle,sealed:true,members,notes:{[id]:{circle,members:N,value:'100000',reserveEach:String(100000*(N-1)),initial:{device:0,key:keys[0].publicKey},status:0,spendBy:at+3600,claimBy:at+86400}},capturedAt:at,ledgerRange:[1,3]};
 const devices=members.map((m,i)=>{const s=createDeviceState();s.address=m.address;s.anchor={contract:CONTRACT,circle,scope};s.keys[keys[i].publicKey]=keys[i];installSnapshot(s,structuredClone(snap));return s});
 return {devices,id,snap,at};
}
async function pay(a,b,id,saveFn=save){const r=newRequest(b),d=await review(a,id,r),p=await beginTransfer(a,d,saveFn);await acceptNote(b,p,save);return p}
test('four independent snapshots: three offline hops, restart, claim courier and distinct payout',async()=>{
 const {devices:[a,b,c,d],id}=await setup();
 await pay(a,b,id);const restored=structuredClone(b);await pay(restored,c,id);await pay(c,d,id);
 assert.equal(a.rows[id].status,'sent');assert.equal(d.rows[id].hops.length,3);assert.equal(summary(d).held,100000n);
 const claim=await makeClaim(d,id,save);const v=await verifyClaim(a,claim);assert.equal(v.destination,d.address);
 await assert.rejects(verifyClaim(a,{...claim,hops:claim.hops.slice(0,2)}),/signature/);
 assert.equal(d.rows[id].status,'claim-ready');await assert.rejects(review(d,id,newRequest(b)),/not spendable/);
});
test('unknown note, stale snapshot, wrong recipient and replay rejected; refresh cannot resurrect spent note',async()=>{
 const {devices:[a,b,c],id,snap}=await setup();const r=newRequest(b),d=await review(a,id,r),p=await beginTransfer(a,d,save);
 const empty=structuredClone(b);empty.snapshot.notes={};await assert.rejects(acceptNote(empty,p,save),/not independently observed/);
 await assert.rejects(acceptNote(c,p,save),/unused request/);
 await acceptNote(b,p,save);await assert.rejects(acceptNote(structuredClone(b),p,save),/already seen/);
 installSnapshot(a,structuredClone(snap));assert.equal(a.rows[id].status,'sent');await assert.rejects(review(a,id,newRequest(c)),/not spendable/);
});
test('interrupted signing locks original recipient; recovery preserves exact message',async()=>{
 const {devices:[a,b,c],id}=await setup();const r=newRequest(b),d=await review(a,id,r);
 await assert.rejects(beginTransfer(a,d,async()=>{throw Error('simulated crash')}),/simulated crash/);
 assert.equal(a.rows[id].status,'signing');
 const restored=structuredClone(a);await assert.rejects(review(restored,id,newRequest(c)),/not spendable/);
 const p=await finishTransfer(restored,id,save);assert.equal(p.hops[0].challenge,r.challenge);assert.equal(p.hops[0].next.device,b.device);await acceptNote(b,p,save);
});
test('unsigned 45-minute review expiry leaves value; no cyclic recipients or tampered signatures',async()=>{
 const {devices:[a,b,c],id}=await setup();const d=await review(a,id,newRequest(b));await assert.rejects(beginTransfer(a,d,save,d.createdAt+DRAFT_MS),/expired/);assert.equal(a.rows[id].status,'available');
 const p=await pay(a,b,id);await assert.rejects(review(b,id,newRequest(a)),/already saw/);
 const forged=structuredClone(p);forged.hops[0].sig='00'.repeat(64);const clean=structuredClone(c);clean.requests[p.hops[0].challenge]=newRequest(b);await assert.rejects(acceptNote(clean,forged,save),/signature/);
});
test('unregistered recipient and undercollateralized snapshot fail closed',async()=>{
 const {devices:[a,b],id}=await setup();const r=newRequest(b);r.tag.key=(await makeKey()).publicKey;await assert.rejects(review(a,id,r),/not in independent snapshot/);
 a.snapshot.members[2].reserved='0';await assert.rejects(review(a,id,newRequest(b)),/collateral/);
});
test('waiver disabled while holding or signing; enabled after claim observed',async()=>{
 const {devices:[a],id}=await setup();assert.throws(()=>canWaive(a,id,{status:0,claims:[]}),/not been paid/);assert.throws(()=>canWaive(a,id,{status:1,claims:[]}),/unsettled/);
 assert.equal(canWaive(a,id,{status:1,claims:[{device:0}]}),true);
});
test('five-hop QR packet survives independent raster decoding and shuffled frames',async()=>{
 const {devices,id}=await setup(6);let p;for(let i=0;i<5;i++)p=await pay(devices[i],devices[i+1],id);
 const encoded=encodePacket(p),parts=await frames(encoded);assert.ok(parts.length>1&&parts.length<=40);
 const collector=new FrameCollector();let result;for(const part of parts.reverse()){
  const qr=QRCode.create(part,{errorCorrectionLevel:'M'}),n=qr.modules.size,scale=5,margin=4,size=(n+margin*2)*scale,rgba=new Uint8ClampedArray(size*size*4).fill(255);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.modules.get(y,x))for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){const i=4*((y*scale+margin*scale+dy)*size+x*scale+margin*scale+dx);rgba[i]=rgba[i+1]=rgba[i+2]=0}
  const decoded=jsQR(rgba,size,size);assert.equal(decoded?.data,part);result=await collector.add(decoded.data);
 }
 assert.equal(result.done,true);assert.deepEqual(decodePacket(result.packet),p);
});
