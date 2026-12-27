import {concat,unhex,hash,random,makeKey,sign,verify,inspect} from './protocol.mjs';
const enc=new TextEncoder();
export async function receiptChallenge(scope,owner,receiptKey,nonce){
 return hash(concat(enc.encode('CARRY/receipt-key/v1'),unhex(scope,32),unhex(owner,65),unhex(receiptKey,65),unhex(nonce,32)));
}
export async function newReceivingRequest(scope,owner){
 const ack=await makeKey(),nonce=random(32);
 const request={type:'request',scope,key:owner,challenge:await receiptChallenge(scope,owner,ack.publicKey,nonce)};
 return {request,ack:{key:ack,nonce}};
}
function words(r){return concat(enc.encode('CARRY/received/v1'),unhex(r.scope,32),unhex(r.id,32),unhex(r.parent,32),unhex(r.owner,65),unhex(r.ackKey,65),unhex(r.nonce,32))}
export async function createReceipt(n,ack,policy){
 if(!ack)return null;const s=await inspect(n,policy),r={type:'receipt',scope:n.scope,id:n.id,parent:s.parent,owner:s.owner,ackKey:ack.key.publicKey,nonce:ack.nonce};
 if(await receiptChallenge(r.scope,r.owner,r.ackKey,r.nonce)!==n.chain.at(-1)?.challenge)throw Error('Receipt key does not match request');
 r.sig=await sign(ack.key.privateKey,words(r));return r;
}
export async function verifyReceipt(n,r,policy){
 if(r?.type!=='receipt'||r.scope!==n.scope||r.id!==n.id)throw Error('Receipt does not match payment');
 const s=await inspect(n,{...policy,allowExpired:true});
 if(r.parent!==s.parent||r.owner!==s.owner||await receiptChallenge(r.scope,r.owner,r.ackKey,r.nonce)!==n.chain.at(-1)?.challenge||!await verify(r.ackKey,words(r),r.sig))throw Error('Invalid receipt or wrong payment');
 return true;
}
