const enc = new TextEncoder();
export const hex = b => Array.from(new Uint8Array(b), x=>x.toString(16).padStart(2,'0')).join('');
export const unhex = (s,n) => {if(typeof s!=='string'||!/^([0-9a-f]{2})+$/.test(s)|| (n && s.length!==2*n))throw Error('Invalid hex field');return Uint8Array.from(s.match(/../g),x=>parseInt(x,16));};
export const concat = (...a)=>Uint8Array.from(a.flatMap(x=>Array.from(x)));
export const hash = async b=>hex(await crypto.subtle.digest('SHA-256',b));
export const random = n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const u32=n=>{if(!Number.isInteger(n)||n<0||n>0xffffffff)throw Error('Invalid integer');const b=new ArrayBuffer(4);new DataView(b).setUint32(0,n);return new Uint8Array(b)};
const u64=n=>{if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid amount');const b=new ArrayBuffer(8);new DataView(b).setBigUint64(0,BigInt(n));return new Uint8Array(b)};
export const message=(scope,id,parent,hop,action,target,challenge)=>concat(enc.encode('CARRY/v1'),unhex(scope,32),unhex(id,32),unhex(parent,32),u32(hop),Uint8Array.of(action),action===1?unhex(target,65):enc.encode(target),unhex(challenge,32));
export const genesis=async note=>hash(concat(enc.encode('CARRY/genesis/v1'),unhex(note.scope,32),unhex(note.id,32),unhex(note.owner,65)));
export const certificateMessage=n=>concat(enc.encode('CARRY/issue/v1'),unhex(n.scope,32),unhex(n.id,32),unhex(n.owner,65),u64(n.amount),u64(n.expiry),u32(n.maxHops));
const ORDER=BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
export function normalize(sig){const b=new Uint8Array(sig instanceof ArrayBuffer?sig.slice(0):sig);if(b.length!==64)throw Error('Invalid signature');const s=BigInt('0x'+hex(b.slice(32)));if(s>ORDER/2n)b.set(unhex((ORDER-s).toString(16).padStart(64,'0'),32),32);return b}
export async function makeKey(){const k=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);return {privateKey:k.privateKey,publicKey:hex(await crypto.subtle.exportKey('raw',k.publicKey))}}
export async function sign(key,data){if(key?.nativeAlias){if(!globalThis.carryNativeSign)throw Error("Native signer unavailable");return hex(normalize(unhex(await globalThis.carryNativeSign(key.nativeAlias,hex(data)),64)))}return hex(normalize(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,data)))}
export async function verify(pub,data,sig){try{const k=await crypto.subtle.importKey('raw',unhex(pub,65),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},k,unhex(sig,64),data)}catch{return false}}
export async function issue({scope,owner,amount,expiry,maxHops=5},issuer){if(!Number.isSafeInteger(amount)||amount<=0||!Number.isInteger(maxHops)||maxHops<1||maxHops>5)throw Error('Invalid note');const n={scope,id:random(32),owner,amount,expiry,maxHops,chain:[]};n.cert=await sign(issuer.privateKey,certificateMessage(n));return n}
export async function inspect(n,{issuer,scope,now=Math.floor(Date.now()/1000),allowExpired=false}){
 if(n.scope!==scope||!Number.isSafeInteger(n.amount)||n.amount<=0||!Number.isSafeInteger(n.expiry)||(!allowExpired&&now>=n.expiry)||!Number.isInteger(n.maxHops)||n.maxHops<1||n.maxHops>5||!Array.isArray(n.chain)||n.chain.length>n.maxHops)throw Error('Note policy failed');
 if(!await verify(issuer,certificateMessage(n),n.cert))throw Error('Invalid issuance certificate');
 let owner=n.owner,parent=await genesis(n),hop=0;
 const seen=new Set([owner]);
 for(const x of n.chain){hop++;if(x.parent!==parent||x.hop!==hop||seen.has(x.next))throw Error('Invalid chain or reused ownership key');const m=message(n.scope,n.id,parent,hop,1,x.next,x.challenge);if(!await verify(owner,m,x.sig))throw Error('Invalid ownership signature');parent=await hash(m);owner=x.next;seen.add(owner)}
 return {owner,parent,hop};
}
export async function prepareTransfer(n,key,request,policy){const s=await inspect(n,policy);if(!key||s.owner!==key.publicKey||s.hop>=n.maxHops||request.scope!==n.scope)throw Error('Not spendable');if([n.owner,...n.chain.map(h=>h.next)].includes(request.key))throw Error('Recipient must use a fresh key');await crypto.subtle.importKey('raw',unhex(request.key,65),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);const m=message(n.scope,n.id,s.parent,s.hop+1,1,request.key,request.challenge);return {s,m}}
export async function transfer(n,key,request,policy){const {s,m}=await prepareTransfer(n,key,request,policy);const sig=await sign(key.nativeAlias?key:key.privateKey,m);const out={...n,chain:[...n.chain,{parent:s.parent,hop:s.hop+1,next:request.key,challenge:request.challenge,sig}]};await inspect(out,policy);return out}
export async function fork(a,b,policy){await inspect(a,policy);await inspect(b,policy);if(a.id!==b.id)return null;for(let i=0;i<Math.min(a.chain.length,b.chain.length);i++){const x=a.chain[i],y=b.chain[i];if(x.parent!==y.parent)return null;if(x.next!==y.next||x.challenge!==y.challenge)return {note:a.id,hop:i+1,parent:x.parent,first:x,second:y};}return null}
export async function redemption(n,key,destination,policy){const s=await inspect(n,{...policy,allowExpired:true});if(s.owner!==key.publicKey||!(/^[GC][A-Z2-7]{55}$/.test(destination)))throw Error('Invalid owner or destination');const challenge='00'.repeat(32);const m=message(n.scope,n.id,s.parent,s.hop+1,2,destination,challenge);return {destination,signature:await sign(key.nativeAlias?key:key.privateKey,m),parent:s.parent,hop:s.hop+1}}
