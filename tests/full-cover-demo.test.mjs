import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {makeKey,random,verify,hash} from '../src/protocol.mjs';
import {makeProofs,genesis,transferWords,claimWords,VALUE,CONTRACT} from '../src/full-cover-demo.mjs';
const setup=async()=>{const keys=await Promise.all(Array.from({length:4},()=>makeKey()));const snapshot={scope:random(32),note:random(32),circle:2147483648,tags:keys.map((k,device)=>({device,key:k.publicKey})),payouts:Array.from({length:4},()=>Keypair.random().publicKey())};return{keys,snapshot}};
async function validate(p,s){
 let owner=0,parent=await genesis(s.scope,s.note,s.circle,s.tags[0].key);
 for(let i=0;i<p.chain.length;i++){const h=p.chain[i],words=transferWords(s.scope,s.note,parent,i+1,h.next,h.challenge);assert.equal(await verify(s.tags[owner].key,words,h.sig),true);parent=await hash(words);owner=h.next.device}
 assert.equal(p.owner,owner);assert.equal(p.parent,parent);
 assert.equal(await verify(s.tags[owner].key,claimWords(s.scope,s.note,parent,p.chain.length+1,s.payouts[owner]),p.sig),true);
 assert.equal(await verify(s.tags[owner].key,claimWords(s.scope,s.note,parent,p.chain.length+1,s.payouts[(owner+1)%4]),p.sig),false);
}
test('honest three-hop proof signs and verifies entirely offline',async()=>{const {keys,snapshot}=await setup();const events=[];const p=await makeProofs(snapshot,keys,'honest',e=>events.push(e));assert.equal(p.length,1);assert.deepEqual(p[0].chain.map(h=>h.next.device),[1,2,3]);assert.equal(events.length,3);await validate(p[0],snapshot)});
test('cheat-first generates four conflicting valid terminal proofs',async()=>{const {keys,snapshot}=await setup();const p=await makeProofs(snapshot,keys,'cheat');assert.deepEqual(p.map(x=>x.owner),[0,1,2,3]);assert.deepEqual(p.map(x=>x.chain.length),[0,1,1,1]);for(const x of p)await validate(x,snapshot);assert.equal(new Set(p.map(x=>x.parent)).size,4)});
test('wrong signing key and unsupported scenario are rejected',async()=>{const {keys,snapshot}=await setup();await assert.rejects(makeProofs(snapshot,[keys[1],...keys.slice(1)],'honest'),/mismatch/);await assert.rejects(makeProofs(snapshot,keys,'bogus'),/Unsupported/)});
test('fixed test-only configuration',()=>{assert.equal(VALUE,100000n);assert.match(CONTRACT,/^C[A-Z2-7]{55}$/)});
