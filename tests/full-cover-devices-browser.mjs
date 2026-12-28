import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {CONTRACT} from '../src/full-cover-demo.mjs';
import {random} from '../src/protocol.mjs';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||await (await import('@sparticuz/chromium')).default.executablePath(),headless:true,args:['--no-sandbox']});
const base='http://127.0.0.1:'+(process.env.CARRY_TEST_PORT||4174);
const devices=[];const out='full-cover-device-evidence';await fs.mkdir(out,{recursive:true});
async function open(i){
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'}),page=await context.newPage();
 page.on('pageerror',e=>console.error('PAGEERROR',i,e.message));page.on('dialog',d=>d.accept());
 await page.goto(base);await page.getByRole('button',{name:'Offline market · independent devices',exact:true}).click();
 await page.getByRole('heading',{name:'Offline market'}).waitFor();
 await page.waitForFunction(()=>navigator.serviceWorker.controller,{timeout:60000});
 const device={context,page,i};devices.push(device);return device;
}
async function state(d){
 return d.page.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('carry-full-cover-v1',1);r.onsuccess=()=>{const t=r.result.transaction('device','readonly'),g=t.objectStore('device').get('state');g.onsuccess=()=>{const s=g.result;if(!s)return resolve(null);const {secret,keys,...safe}=s;resolve({...safe,keyCount:Object.keys(keys).length})};g.onerror=reject};r.onerror=reject}));
}
async function reload(d){
 await d.page.reload();await d.page.getByRole('button',{name:'Offline market · independent devices',exact:true}).click();await d.page.getByRole('heading',{name:'Offline market'}).waitFor();
}
async function action(d,name,expected,{packet=false,paste}={}){
 const p=d.page;if(await p.locator('#exchange').isVisible())await p.locator('#close').click();
 if(paste!==undefined)await p.locator('#incoming').fill(paste);
 await p.locator('#status').evaluate(el=>{el.textContent='';el.className=''});
 await p.getByRole('button',{name,exact:true}).click();
 await p.waitForFunction(expected=>{const el=document.querySelector('#status');return Boolean(el?.textContent)&&(el.classList.contains('error')||el.textContent.includes(expected))},expected,{timeout:240000});
 const msg=await p.locator('#status').innerText();assert.ok(msg.includes(expected),name+': '+msg);
 if(packet){await p.locator('#exchange').waitFor({state:'visible'});return p.locator('#packet').inputValue()}
}
async function transfer(a,b){
 const request=await action(b,'Create offline receive request','Share your receiving request',{packet:true});
 await action(a,'Review send','Unsigned review expires',{paste:request});
 const packet=await action(a,'Sign reviewed transfer','Signed and saved',{packet:true});
 await action(b,'Process received packet','Good money',{paste:packet});
 return packet;
}
async function fixture(){
 const at=Math.floor(Date.now()/1000),id=random(32),scope=random(32),circle=5934,addresses=devices.map(()=>Keypair.random().publicKey());
 const pub=[];
 for(const d of devices)pub.push(await d.page.evaluate(async()=>{
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const key=Array.from(new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey)),x=>x.toString(16).padStart(2,'0')).join('');
  await new Promise((resolve,reject)=>{const r=indexedDB.open('carry-full-cover-v1',1);r.onsuccess=()=>{const t=r.result.transaction('device','readwrite');t.objectStore('device').put({keys:{[key]:{publicKey:key,privateKey:keys.privateKey}},version:1,rev:1,requests:{},rows:{},seen:{},waivers:{},receipts:[]},'state');t.oncomplete=resolve;t.onerror=reject}});return key;
 }));
 const members=pub.map((key,device)=>({device,address:addresses[device],tags:[key],bond:'300000',reserved:'300000',flagged:false}));
 const snapshot={contract:CONTRACT,scope,circle,sealed:true,members,notes:{[id]:{circle,members:4,value:'100000',reserveEach:'300000',initial:{device:0,key:pub[0]},status:0,spendBy:at+3600,claimBy:at+7200,claims:[],cleared:[]}},ledgerRange:[1,1],capturedAt:at};
 for(const d of devices){
  await d.page.evaluate(({snapshot,device,id})=>new Promise((resolve,reject)=>{const r=indexedDB.open('carry-full-cover-v1',1);r.onsuccess=()=>{const t=r.result.transaction('device','readwrite'),o=t.objectStore('device'),g=o.get('state');g.onsuccess=()=>{const s=g.result;s.address=snapshot.members[device].address;s.device=device;s.anchor={contract:snapshot.contract,scope:snapshot.scope,circle:snapshot.circle};s.snapshot=snapshot;if(device===0){s.rows[id]={id,hops:[],status:'available',value:'100000',source:'loaded'};s.seen[id]=true}o.put(s,'state')};t.oncomplete=resolve;t.onerror=reject}}),{snapshot,device:d.i,id});
  await reload(d);
 }
 return id;
}
try{
 for(let i=0;i<4;i++)await open(i);const [a,b,c,d]=devices;
 let id;
 if(process.env.CARRY_LIVE==='1'){
  const anchor=await action(a,'Create circle online','Circle created',{packet:true});
  for(const peer of [b,c,d]){
   const join=await action(peer,'Process received packet','Circle independently verified',{packet:true,paste:anchor});
   const invite=await action(a,'Process received packet','Approved this exact admission',{packet:true,paste:join});
   await action(peer,'Process received packet','Admitted and registered',{paste:invite});
   console.log('PASS independent member joined',peer.i,(await state(peer)).address);
  }
  for(const peer of devices)await action(peer,'Deposit 0.03 test XLM','Saved.');
  await action(a,'Load 0.01 test XLM note','Note loaded');
  for(const peer of devices)await action(peer,'Get ready · refresh Stellar snapshot','Snapshot saved independently');
  id=Object.keys((await state(a)).rows)[0];
  const snapshots=await Promise.all(devices.map(state));
  assert.equal(new Set(snapshots.map(x=>x.address)).size,4);assert.ok(snapshots.every(x=>x.snapshot.notes[id].value==='100000'&&x.snapshot.notes[id].status===0));
  console.log('PASS independent real Stellar snapshots',id);
 }else{id=await fixture();console.log('FIXTURE ONLY: local independent-device browser test, no Stellar claim')}
 for(const peer of devices)await peer.context.setOffline(true);
 await reload(a);await reload(b);
 const ab=await transfer(a,b);
 await reload(a);assert.equal((await state(a)).rows[id].status,'sent');
 const again=await action(a,'Reshow saved transfer','Saved.',{packet:true});assert.equal(again,ab);
 await reload(b);assert.equal((await state(b)).rows[id].status,'available');
 await action(b,'Process received packet','already seen',{paste:ab});assert.equal((await state(b)).rows[id].hops.length,1);
 await transfer(b,c);await reload(c);await transfer(c,d);await reload(d);
 const claim=await action(d,'Prepare claim / ask a friend','Claim saved',{packet:true});
 assert.equal((await state(d)).rows[id].hops.length,3);assert.equal((await state(d)).rows[id].status,'claim-ready');
 for(const peer of devices)await peer.page.screenshot({path:out+'/offline-'+peer.i+'.png',fullPage:true});
 console.log('PASS offline reload, persisted QR, replay rejection, three hops, terminal claim');
 if(process.env.CARRY_LIVE==='1'){
  // Courier A alone reconnects, submits D's terminal proof. D's browser stays offline.
  await a.context.setOffline(false);await action(a,'Process received packet','Claim filed',{paste:claim});
  console.log('PASS live courier submitted claim', (await state(a)).receipts.at(-1).hash);
  for(const peer of devices){await peer.context.setOffline(false);await action(peer,'Get ready · refresh Stellar snapshot','Snapshot saved independently')}
  assert.equal((await state(d)).rows[id].status,'settled');
  for(const peer of devices)await action(peer,'All clear (irrevocable)','Saved.');
  await action(a,'Close when eligible','Closure verified');
  for(const peer of devices)await action(peer,'Get ready · refresh Stellar snapshot','Snapshot saved independently');
  const results=await Promise.all(devices.map(state));
  assert.ok(results.every(x=>x.snapshot.notes[id].status===2&&x.snapshot.members.every(m=>m.reserved==='0'&&m.bond==='300000')));
  // Do not export local secrets, private keys or unsent auth entries.
  const evidence={network:'testnet',hardware:'four isolated browser contexts; software keys',id,devices:results.map(x=>({address:x.address,device:x.device,snapshot:x.snapshot,receipts:x.receipts,rows:x.rows}))};
  await fs.writeFile(out+'/evidence.json',JSON.stringify(evidence,null,2));
  for(const peer of devices)await peer.page.screenshot({path:out+'/settled-'+peer.i+'.png',fullPage:true});
  console.log('PASS live close, all reservations released',results[0].receipts.at(-1).hash);
 }
}finally{await browser.close()}
