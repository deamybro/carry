import {inspect} from './protocol.mjs';
import {createReceipt,verifyReceipt} from './receipts.mjs';
// Compare signed intent, not ECDSA bytes (multiple signatures for one intent are not a fork).
const sameHop=(a,b)=>a.parent===b.parent&&a.hop===b.hop&&a.next===b.next&&a.challenge===b.challenge;
export const extendsTrail=(next,previous)=>next.id===previous.id&&next.chain.length>=previous.chain.length&&previous.chain.every((h,i)=>sameHop(h,next.chain[i]));
export async function receiveNote(state,n){
 const s=await inspect(n,state.policy),r=state.requests[s.owner];
 const old=state.notes.find(x=>x.id===n.id);
 if(old&&!state.spent.includes(n.id))throw Error('Note already received (no balance added)');
 if(!r||!state.keys[s.owner]||n.chain.at(-1)?.challenge!==r.challenge)throw Error('Note does not match an unused receiving request');
 if(old||state.spent.includes(n.id)){
  const prior=state.journal?.[n.id]?.at(-1)?.packet?.note;
  if(!old||!prior||!extendsTrail(prior,old)||!extendsTrail(n,prior)||n.chain.length<=prior.chain.length)throw Error('Returning note does not extend saved outgoing transfer; possible replay or fork');
 }
 // Sign receipt with a separate, request-bound software key, never the one-use ownership key.
 const ack=state.ackKeys?.[s.owner];
 const receipt=await createReceipt(n,ack,state.policy);
 state.receipts??={};
 if(receipt)state.receipts[s.parent]=receipt;
 if(old){const last=state.journal[n.id].at(-1);last.delivery='returned';}
 state.notes=state.notes.filter(x=>x.id!==n.id).concat(n);
 state.spent=state.spent.filter(id=>id!==n.id);delete state.requests[s.owner];if(state.ackKeys)delete state.ackKeys[s.owner];
 return s;
}
export function recordPending(state,n,request){
 state.journal??={};state.journal[n.id]??=[];
 if(state.spent.includes(n.id))throw Error('Note already locked or spent');
 const item={status:'pending',note:n,request,createdAt:Date.now()};state.journal[n.id].push(item);state.spent.push(n.id);return item;
}
export function recordSigned(state,item,n){item.packet={type:'note',note:n};item.status='signed';item.delivery='unconfirmed';state.outbox=item.packet;return item.packet;}
export function migrate(state){state.journal??={};const n=state.outbox?.note;if(n&&state.spent.includes(n.id)&&!state.journal[n.id]?.length){state.journal[n.id]=[{status:'signed',packet:state.outbox}]}return state;}

export async function acceptReceipt(state,r){
 const rows=state.journal?.[r.id]||[];
 for(const row of rows)if(row.packet?.note){const n=row.packet.note;
  const s=await inspect(n,{...state.policy,allowExpired:true});if(s.parent!==r.parent)continue;
  await verifyReceipt(n,r,state.policy);if(row.delivery!=='returned')row.delivery='confirmed';row.receipt=r;return row;
 }
 throw Error('No matching saved outgoing transfer');
}
export function transferRows(state){return Object.values(state.journal||{}).flat().map(x=>({item:x,note:x.packet?.note||x.note})).filter(x=>x.note);}
