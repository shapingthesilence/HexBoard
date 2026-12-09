// Shared sound assets (tables, attack samples) are named by content: the first
// 128 bits of SHA-256 over the kind byte, the 16-bit descriptor (little-endian)
// and the payload. Identical bytes give the same identity everywhere.
// Mirrors Advanced src/synth/asset_identity.h. Synchronous, so a sound can be
// read and checked without waiting on the browser's crypto service.
export const AssetKind={table:1,attack:2};
const K=new Uint32Array([
 0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
 0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
 0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
 0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
/** SHA-256 of the given byte arrays, read one after another. */
export function sha256(...parts){
 const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
 const w=new Uint32Array(64),block=new Uint8Array(64);let fill=0,total=0;
 const compress=()=>{
  for(let i=0;i<16;++i)w[i]=block[4*i]<<24|block[4*i+1]<<16|block[4*i+2]<<8|block[4*i+3];
  for(let i=16;i<64;++i){const a=w[i-15],b=w[i-2];w[i]=((a>>>7|a<<25)^(a>>>18|a<<14)^a>>>3)+((b>>>17|b<<15)^(b>>>19|b<<13)^b>>>10)+w[i-7]+w[i-16];}
  let a=h[0],b=h[1],c=h[2],d=h[3],e=h[4],f=h[5],g=h[6],k=h[7];
  for(let i=0;i<64;++i){
   const t1=k+((e>>>6|e<<26)^(e>>>11|e<<21)^(e>>>25|e<<7))+(e&f^~e&g)+K[i]+w[i]|0,t2=((a>>>2|a<<30)^(a>>>13|a<<19)^(a>>>22|a<<10))+(a&b^a&c^b&c)|0;
   k=g;g=f;f=e;e=d+t1|0;d=c;c=b;b=a;a=t1+t2|0;
  }
  h[0]+=a;h[1]+=b;h[2]+=c;h[3]+=d;h[4]+=e;h[5]+=f;h[6]+=g;h[7]+=k;
 };
 for(const part of parts)for(let i=0;i<part.length;){const n=Math.min(64-fill,part.length-i);block.set(part.subarray(i,i+n),fill);fill+=n;i+=n;total+=n;if(fill===64){compress();fill=0;}}
 block[fill++]=0x80;if(fill>56){block.fill(0,fill);compress();fill=0;}
 block.fill(0,fill,56);const bits=total*8;
 for(let i=0;i<8;++i)block[63-i]=Math.floor(bits/2**(8*i))&255;compress();
 const out=new Uint8Array(32);for(let i=0;i<8;++i){out[4*i]=h[i]>>>24;out[4*i+1]=h[i]>>>16&255;out[4*i+2]=h[i]>>>8&255;out[4*i+3]=h[i]&255;}
 return out;
}
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
/** The asset's identity: 32 lowercase hex digits. `kind` is 'table' or 'attack'. */
export function assetId(kind,descriptor,payload){
 const code=AssetKind[kind];if(!code)throw Error('Unknown asset kind.');
 if(!Number.isInteger(descriptor)||descriptor<0||descriptor>65535)throw Error('Invalid asset descriptor.');
 return hex(sha256(Uint8Array.of(code,descriptor&255,descriptor>>>8),payload).subarray(0,16));
}
export const isAssetId=value=>typeof value==='string'&&/^[0-9a-f]{32}$/.test(value);
/** Signed 16-bit little-endian PCM, as the board stores an attack. */
export function pcmBytes(frames){const bytes=new Uint8Array(frames.length*2),view=new DataView(bytes.buffer);frames.forEach((v,i)=>view.setInt16(2*i,v,true));return bytes;}
export function pcmFrames(bytes){if(bytes.length%2)throw Error('Attack audio has an odd byte count.');const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return Array.from({length:bytes.length/2},(_,i)=>view.getInt16(2*i,true));}
