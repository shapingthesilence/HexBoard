// Pure preparation shared with native host contracts. No browser audio decoder:
// cycle counts and Serum/Vital CLM metadata must survive decoding exactly.
// HWT2 (Advanced src/synth/wavetable_asset.h): 18 copies half an octave apart, the
// brightest holding 362 harmonics, each a power of two long; the darkest hold 64 samples.
// Each copy fades out its highest harmonics over half an octave (the default) or a
// whole octave (`taper: 'octave'`): softer, with smaller steps between copies.
export const frameCount=16,levelBits=[10,10,10,9,9,8,8,7,7,6,6,6,6,6,6,6,6,6],levelCount=levelBits.length,topHarmonic=256*Math.SQRT2,tableMagic=0x32545748,tableFormat=2;
const maxHarmonic=Math.floor(topHarmonic);
/** The brightest copy a note reads on the board: its top harmonic stays under 24 kHz. */
export const pitchLevel=hz=>Math.max(0,Math.min(levelCount-1,Math.ceil(2*Math.log2(topHarmonic*hz/24000)-1e-4)));
export const payloadBytes=levelBits.reduce((n,b)=>n+16*((1<<b)+1)*2,0),assetBytes=32+payloadBytes;
export function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
export function fft(re,im,inverse=false){
 const n=re.length;if(!n||(n&(n-1))||im.length!==n)throw Error('Invalid transform size.');
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let len=2;len<=n;len*=2){const a=(inverse?2:-2)*Math.PI/len,wr=Math.cos(a),wi=Math.sin(a);for(let at=0;at<n;at+=len){let r=1,t=0;for(let j=0;j<len/2;j++){const b=at+j+len/2,k=at+j,x=re[b]*r-im[b]*t,y=re[b]*t+im[b]*r;re[b]=re[k]-x;im[b]=im[k]-y;re[k]+=x;im[k]+=y;const next=r*wr-t*wi;t=r*wi+t*wr;r=next;}}}
 if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}
}
export function decodeTable(input,options={}){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);if(bytes.length>32*1024*1024)throw Error('Choose a WAV table smaller than 32 MB.');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),text=(p,n)=>String.fromCharCode(...bytes.subarray(p,p+n));
 if(bytes.length<12||text(0,4)!=='RIFF'||text(8,4)!=='WAVE')throw Error('Choose a WAV wavetable exported from Serum or Vital.');
 const end=v.getUint32(4,true)+8;if(end>bytes.length||end<12)throw Error('The WAV file is incomplete.');
 let format,offset=-1,size=0,metadataSize;
 for(let p=12;p+8<=end;){const id=text(p,4),n=v.getUint32(p+4,true),at=p+8;if(at+n>end)throw Error('The WAV contains a truncated chunk.');
  if(id==='fmt '){if(n<16)throw Error('Invalid WAV format.');let type=v.getUint16(at,true);if(type===0xfffe){const guid=[0,0,0,0,16,0,128,0,0,170,0,56,155,113];if(n<40||v.getUint16(at+16,true)<22||!guid.every((b,i)=>bytes[at+26+i]===b))throw Error('Invalid extended WAV format.');type=v.getUint16(at+24,true);}format={type,channels:v.getUint16(at+2,true),align:v.getUint16(at+12,true),bits:v.getUint16(at+14,true)};}
  if(id==='data'){offset=at;size=n;}
  if(id==='clm '){const match=text(at,Math.min(n,512)).match(/<!>\s*(\d+)/);if(match)metadataSize=+match[1];}
  p=at+n+(n&1);
 }
 if(!format||offset<0)throw Error('The WAV needs format and audio data chunks.');
 const {type,channels,align,bits}=format;
 if(![1,2].includes(channels)||!((type===1&&[8,16,24,32].includes(bits))||(type===3&&[32,64].includes(bits)))||align!==channels*bits/8||size%align)throw Error('Use mono/stereo PCM or floating-point WAV audio.');
 const samples=size/align,cycle=options.frameSize??metadataSize??(samples<2048?samples:2048);
 if(!Number.isInteger(cycle)||cycle<32||cycle>8192||(cycle&(cycle-1)))throw Error('Choose a frame size from 32 to 8192 samples (a power of two).');
 if(!samples||samples%cycle||samples/cycle>2048)throw Error(`The audio must contain whole ${cycle}-sample frames. Set the frame size in More options.`);
 const channel=options.channel??'left';if(!['left','right','mix'].includes(channel))throw Error('Invalid channel selection.');
 const result=new Float32Array(samples);
 function sample(p){if(type===3)return bits===32?v.getFloat32(p,true):v.getFloat64(p,true);if(bits===8)return (v.getUint8(p)-128)/128;if(bits===16)return v.getInt16(p,true)/32768;if(bits===32)return v.getInt32(p,true)/2147483648;let x=v.getUint8(p)|v.getUint8(p+1)<<8|v.getUint8(p+2)<<16;return (x&0x800000?x-0x1000000:x)/8388608;}
 for(let i=0;i<samples;i++){const at=offset+i*align,l=sample(at),r=channels===2?sample(at+bits/8):l;if(!Number.isFinite(l)||!Number.isFinite(r))throw Error('The table contains invalid audio samples.');result[i]=channel==='mix'?(l+r)/2:channel==='right'?r:l;}
 return {samples:result,frameSize:cycle,frames:samples/cycle,channels,detectedFrameSize:metadataSize,warnings:!metadataSize&&samples>=2048?['Using 2048 samples per frame, the usual Serum/Vital WAV layout.']:[]};
}
export function prepareTable(input,options={}){
 const source=decodeTable(input,options),first=options.firstFrame??0,last=options.lastFrame??source.frames-1;
 if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||last<first||last>=source.frames)throw Error('Choose a valid source frame range.');
 const reduction=options.reduction??'blend',normalization=options.normalization??'table',taper=options.taper??'half';
 if(!['blend','nearest','spectral'].includes(reduction)||!['table','preserve'].includes(normalization)||!['half','octave'].includes(taper))throw Error('Invalid table preparation settings.');
 const spectra=new Map();
 function spectrum(f){if(spectra.has(f))return spectra.get(f);const n=source.frameSize,re=Float64Array.from(source.samples.subarray(f*n,(f+1)*n)),im=new Float64Array(n);fft(re,im);for(let h=0;h<n;h++){re[h]/=n;im[h]/=n;}if(options.removeDc!==false)re[0]=0;
  if(options.alignPhase){const phase=Math.atan2(im[1],re[1]);if(Math.hypot(re[1],im[1])>1e-9)for(let h=1;h<n/2;h++){const a=-h*phase,x=re[h]*Math.cos(a)-im[h]*Math.sin(a);im[h]=re[h]*Math.sin(a)+im[h]*Math.cos(a);re[h]=x;}}
  const out={re,im};spectra.set(f,out);return out;
 }
 const selected=[];
 for(let f=0;f<16;f++){let pos=first+(last-first)*f/15;if(reduction==='nearest')pos=Math.round(pos);const lo=Math.floor(pos),hi=Math.min(last,lo+1),t=pos-lo,a=spectrum(lo),b=spectrum(hi);const re=new Float64Array(maxHarmonic+1),im=new Float64Array(maxHarmonic+1);
  for(let h=0;h<=maxHarmonic&&h<source.frameSize/2;h++){
   if(reduction==='spectral'&&h){const ma=Math.hypot(a.re[h],a.im[h]),mb=Math.hypot(b.re[h],b.im[h]),pa=Math.atan2(a.im[h],a.re[h]),pb=Math.atan2(b.im[h],b.re[h]);let delta=pb-pa;delta-=2*Math.PI*Math.round(delta/(2*Math.PI));const phase=pa+delta*t,mag=ma+(mb-ma)*t;re[h]=mag*Math.cos(phase);im[h]=mag*Math.sin(phase);}
   else {re[h]=a.re[h]+t*(b.re[h]-a.re[h]);im[h]=a.im[h]+t*(b.im[h]-a.im[h]);}
  }selected.push({re,im});
 }
 if(options.smoothFrames){const old=selected.map(s=>({re:s.re.slice(),im:s.im.slice()}));for(let f=1;f<15;f++)for(let h=0;h<=maxHarmonic;h++){selected[f].re[h]=.25*old[f-1].re[h]+.5*old[f].re[h]+.25*old[f+1].re[h];selected[f].im[h]=.25*old[f-1].im[h]+.5*old[f].im[h]+.25*old[f+1].im[h];}}
 const rendered=[],preview=new Float32Array(16*1024);let peak=0;
 // Each copy fades its top half octave (or octave) with a raised cosine, so adjacent copies blend smoothly.
 for(let level=0;level<levelCount;level++){const n=1<<levelBits[level],cut=topHarmonic/2**(level/2),start=Math.max(1,cut/(taper==='octave'?2:Math.SQRT2)),span=Math.log2(cut/start)||1;
  for(let f=0;f<16;f++){const re=new Float64Array(n),im=new Float64Array(n);re[0]=selected[f].re[0]*n;
   for(let h=1;h<=Math.min(maxHarmonic,Math.floor(cut),n/2-1);h++){const taper=h<=start?1:.5+.5*Math.cos(Math.PI*Math.log2(h/start)/span);re[h]=selected[f].re[h]*n*taper;im[h]=selected[f].im[h]*n*taper;re[n-h]=re[h];im[n-h]=-im[h];}
   fft(re,im,true);for(const x of re)peak=Math.max(peak,Math.abs(x));rendered.push(re);
  }
 }
 if(!(peak>1e-9))throw Error('This frame range contains no audible waveform.');
 // One gain for every frame AND level; spectral pruning can increase peaks.
 const scale=(normalization==='table'?30000/32768:Math.min(peak,30000/32768))/peak;
 const bytes=new Uint8Array(assetBytes),v=new DataView(bytes.buffer);let at=32;
 for(let i=0;i<rendered.length;i++){const frame=rendered[i];for(let j=0;j<=frame.length;j++){const sample=Math.max(-32767,Math.min(32767,Math.round(frame[j%frame.length]*scale*32768)));v.setInt16(at,sample,true);at+=2;if(i<16&&j<1024)preview[i*1024+j]=sample/32768;}}
 const checksum=crc32(bytes.subarray(32));if(!checksum)throw Error('Please adjust the source range and prepare again.');
 for(const [offset,value] of [[0,tableMagic],[4,tableFormat],[8,payloadBytes],[12,checksum],[16,16],[20,levelCount]])v.setUint32(offset,value,true);
 return {bytes,crc:checksum,preview,source,warnings:source.warnings};
}
/** Two seconds of the table on one pitch, read the way the board reads it
 * (Advanced wavetable_engine.cpp): linear between samples, frames and copies.
 * `sweep: 'frames'` scans from the first frame to the last at full Brightness,
 * on the brightest alias-safe copy for the pitch; `sweep: 'brightness'` holds
 * `frame` and turns Brightness from 0 (a sine) up to full, blending copies as
 * the Brightness knob does. */
export function renderScan(bytes,{hz=261.6256,seconds=2,rate=44100,gain=.5,sweep='frames',frame=0}={}){
 validateAsset(bytes);if(!['frames','brightness'].includes(sweep))throw Error('Invalid preview sweep.');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),copies=[];let offset=32;
 for(const b of levelBits){const n=1<<b,table=new Float32Array(16*(n+1));for(let i=0;i<table.length;i++)table[i]=v.getInt16(offset+i*2,true)/32768;copies.push({n,table});offset+=table.length*2;}
 const read=(level,f,p)=>{const {n,table}=copies[level],x=p*n,k=Math.floor(x),t=x-k,a=f*(n+1)+k;return table[a]+t*(table[a+1]-table[a]);};
 const safe=pitchLevel(hz),held=Math.max(0,Math.min(15,Math.round(frame))),length=Math.round(seconds*rate),out=new Float32Array(length),step=hz/rate,fade=Math.min(length/2,Math.round(.005*rate));let phase=0;
 for(let i=0;i<length;i++){const s=i/Math.max(1,length-1),edge=Math.min(1,i/fade,(length-1-i)/fade);let value;
  if(sweep==='brightness'){const level=Math.max(safe,(levelCount-1)*(1-s)),lo=Math.min(Math.floor(level),levelCount-2),t=Math.min(1,level-lo),x=read(lo,held,phase);value=x+t*(read(lo+1,held,phase)-x);}
  else {const pos=15*s,f=Math.min(14,Math.floor(pos)),ft=pos-f,x=read(safe,f,phase);value=x+ft*(read(safe,f+1,phase)-x);}
  out[i]=gain*edge*value;phase+=step;if(phase>=1)phase-=1;}
 return out;
}
/** One frame of one copy (`level` may fall between copies, blended as the board
 * blends them), as `points` samples over a cycle: for drawing what is heard. */
export function tableWave(bytes,{level=0,frame=0,points=256}={}){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),at=Math.max(0,Math.min(levelCount-1,level)),lo=Math.min(Math.floor(at),levelCount-2),t=at-lo,f=Math.max(0,Math.min(15,Math.round(frame))),out=new Float32Array(points);
 let offset=32;for(let l=0;l<lo;l++)offset+=16*((1<<levelBits[l])+1)*2;
 const sample=(l,base,p)=>{const n=1<<levelBits[l],x=p*n,k=Math.floor(x),u=x-k,a=base+(f*(n+1)+k)*2,y=v.getInt16(a,true);return (y+u*(v.getInt16(a+2,true)-y))/32768;};
 const next=offset+16*((1<<levelBits[lo])+1)*2;
 for(let i=0;i<points;i++){const p=i/points,x=sample(lo,offset,p);out[i]=t>0?x+t*(sample(lo+1,next,p)-x):x;}
 return out;
}
export function validateAsset(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length!==assetBytes)throw Error('Invalid prepared table size.');const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(v.getUint32(0,true)!==tableMagic||v.getUint32(4,true)!==tableFormat||v.getUint32(8,true)!==payloadBytes||!v.getUint32(12,true)||v.getUint32(16,true)!==16||v.getUint32(20,true)!==levelCount||v.getUint32(24,true)||v.getUint32(28,true)||crc32(bytes.subarray(32))!==v.getUint32(12,true))throw Error('The prepared table is damaged or uses another format.');
 let at=32;for(const b of levelBits)for(let f=0;f<16;f++){const end=at+(1<<b)*2;if(v.getInt16(at,true)!==v.getInt16(end,true))throw Error('Invalid table frame boundary.');at=end+2;}return v.getUint32(12,true);
}
