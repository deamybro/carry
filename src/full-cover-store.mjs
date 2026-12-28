// Separate durable store with compare-and-swap revision, including nonextractable WebCrypto keys.
// The compare-and-swap prevents two tabs from publishing different signatures from a stale row.
import {createDeviceState} from './full-cover-device.mjs';
let db;
async function open(){
 if(db)return db;
 db=await new Promise((resolve,reject)=>{const r=indexedDB.open('carry-full-cover-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('device');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 return db;
}
export async function readDevice(){
 const d=await open();return new Promise((resolve,reject)=>{const t=d.transaction('device','readonly'),r=t.objectStore('device').get('state');r.onsuccess=()=>resolve(r.result??createDeviceState());r.onerror=()=>reject(r.error)});
}
export async function saveDevice(s){
 const d=await open(),rev=s.rev;
 await new Promise((resolve,reject)=>{
  const t=d.transaction('device','readwrite'),o=t.objectStore('device'),r=o.get('state');let stale=false;
  r.onsuccess=()=>{if((r.result?.rev??0)!==rev){stale=true;t.abort();return}o.put({...s,rev:rev+1},'state')};
  t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(stale?Error('Another tab changed this device. Reopen from saved state.'):t.error||Error('Storage write aborted'));
 });s.rev=rev+1;
}
