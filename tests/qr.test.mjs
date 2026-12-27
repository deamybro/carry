import test from 'node:test';import assert from 'node:assert/strict';import QRCode from 'qrcode';import jsQR from 'jsqr';
import {makeKey,issue,transfer,random} from '../src/protocol.mjs';import {encodePacket,frames,FrameCollector} from '../src/packets.mjs';
test('every five-hop QR frame survives actual raster QR decode',async()=>{
 const issuer=await makeKey(),scope=random(32),policy={scope,issuer:issuer.publicKey};let signer=await makeKey();let n=await issue({scope,owner:signer.publicKey,amount:500,expiry:Math.floor(Date.now()/1000)+3600},issuer);for(let i=0;i<5;i++){const k=await makeKey();n=await transfer(n,signer,{scope,key:k.publicKey,challenge:random(32)},policy);signer=k}
 const encoded=encodePacket({type:'note',note:n}),parts=await frames(encoded),c=new FrameCollector();let result;
 for(const part of parts){const matrix=QRCode.create(part,{errorCorrectionLevel:'M'}).modules;const scale=5,margin=4,size=(matrix.size+margin*2)*scale;const pixels=new Uint8ClampedArray(size*size*4).fill(255);for(let y=0;y<matrix.size;y++)for(let x=0;x<matrix.size;x++)if(matrix.get(y,x))for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){const q=((y+margin)*scale+dy)*size+(x+margin)*scale+dx;pixels[q*4]=pixels[q*4+1]=pixels[q*4+2]=0;}const found=jsQR(pixels,size,size);assert.equal(found?.data,part);result=await c.add(found.data)}
 assert.equal(result.packet,encoded);
});
