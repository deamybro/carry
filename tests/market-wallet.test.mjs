import test from 'node:test';import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {newMarketWallet,descriptor,verifyMarketNote,receiveRequest,reviewMarket,sendMarket,receiveMarket,recoverMarketTransfer,AMOUNT} from '../src/market-wallet.mjs';
import {makeKey,hex,random} from '../src/protocol.mjs';
import {tagWords,marketGenesis} from '../src/market-wire.mjs';
import {encodePacket,decodePacket,frames,FrameCollector} from '../src/packets.mjs';
const save=async()=>{};
const client=()=>newMarketWallet();
async function setup(){const a=client(),b=client(),c=client(),checker=Keypair.random(),scope=random(32);
 const anchor={contract:'CCCKAXQNGB63GCEFN2NASDMITARGORNFDQDNSUV66FZ45AKAK6FVE5GK',scope,market:1,head:a.address,checker:hex(checker.rawPublicKey())};
 a.checkerSecret=checker.secret();
 for(const [device,s] of [a,b,c].entries()){s.anchor=anchor;s.device=device;s.admitted=s.bonded=true;for(let i=0;i<3;i++){const k=await makeKey(),until=Math.floor(Date.now()/1000)+7*86400,t={device,key:k.publicKey,until,cert:hex(checker.sign(tagWords(scope,1,device,k.publicKey,until)))};s.keys[k.publicKey]=k;s.tags.push(t)}}
 const initial=a.tags.shift(),id=random(32),spendBy=Math.floor(Date.now()/1000)+86400,eligible=[a,b,c].map((s,device)=>({device,address:s.address}));
 const n={scope,market:1,id,value:AMOUNT,spendBy,claimBy:spendBy+7*86400,initial,eligible,loadHash:random(32),owner:initial,parent:await marketGenesis(scope,id,1,initial.key),hops:[]};n.backing=hex(checker.sign(descriptor(n)));a.notes[id]={note:n,status:'available'};return {a,b,c,n,checker};}
test('market note chains validate, payment survives serializing, rejects replay and tampering, forwards offline',async()=>{const {a,b,c,n}=await setup();const r=await receiveRequest(b,save);const p=await sendMarket(a,n.id,r,save);const encoded=encodePacket(p);const chunks=await frames(encoded),f=new FrameCollector();let out;for(const x of chunks.reverse())out=await f.add(x);assert(out.done);await receiveMarket(b,decodePacket(out.packet),save);await assert.rejects(()=>receiveMarket(b,p,save));await assert.rejects(()=>verifyMarketNote({...p.note,value:2*AMOUNT},a.anchor));const r2=await receiveRequest(c,save),p2=await sendMarket(b,n.id,r2,save);await receiveMarket(c,p2,save);assert.equal(c.notes[n.id].note.hops.length,2);assert.equal(a.notes[n.id].status,'sent');assert.equal(b.notes[n.id].status,'sent');assert.equal(c.notes[n.id].status,'available');const bad=structuredClone(p2.note);bad.eligible[0].address=c.address;await assert.rejects(()=>verifyMarketNote(bad,a.anchor));});
test('invalid recipient does not lock; interrupted software signing recovers identical intent',async()=>{const {a,b,n}=await setup(),r=await receiveRequest(b,save);const bad=structuredClone(r);bad.tag.cert='00'.repeat(64);await assert.rejects(()=>sendMarket(a,n.id,bad,save));assert.equal(a.notes[n.id].status,'available');a.notes[n.id].status='locked';a.notes[n.id].pending=r;const p=await recoverMarketTransfer(a,n.id,save);await receiveMarket(b,p,save);assert.equal(b.notes[n.id].status,'available');});
