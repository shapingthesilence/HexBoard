import {describe,it,expect} from 'vitest';
import {prepareTable,decodeTable,validateAsset,fft,assetBytes,levelBits,levelCount,renderScan,tableWave} from './prepare.mjs';
import {exportTable,importTable} from './library.ts';
import {unpackAsset} from '../assets/assets.ts';
import {fanCenter} from '../WavetableVisuals.tsx';
function wav({size=2048,frames=2,channels=1,bits=32,float=true,clm=true,sample=(f:number,i:number)=>.4*Math.cos(2*Math.PI*i/size)*(1+f)}={}){
 const metadata=`<!>${size} 10000000 synthetic`,extra=clm?8+metadata.length+(metadata.length&1):0,align=channels*bits/8,out=new Uint8Array(44+extra+size*frames*align),v=new DataView(out.buffer),text=(at:number,s:string)=>[...s].forEach((c,i)=>out[at+i]=c.charCodeAt(0));text(0,'RIFF');v.setUint32(4,out.length-8,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,float?3:1,true);v.setUint16(22,channels,true);v.setUint32(24,44100,true);v.setUint32(28,44100*align,true);v.setUint16(32,align,true);v.setUint16(34,bits,true);let data=36;if(clm){text(data,'clm ');v.setUint32(data+4,metadata.length,true);text(data+8,metadata);data+=extra;}text(data,'data');v.setUint32(data+4,size*frames*align,true);data+=8;
 for(let f=0;f<frames;f++)for(let i=0;i<size;i++)for(let ch=0;ch<channels;ch++){const x=sample(f,i)*(ch?-1:1),at=data+((f*size+i)*channels+ch)*bits/8;if(float){if(bits===64)v.setFloat64(at,x,true);else v.setFloat32(at,x,true);}else if(bits===8)v.setUint8(at,Math.round(x*127+128));else if(bits===16)v.setInt16(at,Math.round(x*32767),true);else if(bits===24){const q=Math.round(x*8388607);out[at]=q&255;out[at+1]=(q>>8)&255;out[at+2]=(q>>16)&255;}else v.setInt32(at,Math.round(x*2147483647),true);}
 return out;
}
const rms=(x:ArrayLike<number>)=>Math.sqrt(Array.from(x).reduce((s,v)=>s+v*v,0)/x.length);
describe('Serum/Vital-compatible table preparation',()=>{
 it('accepts standard extensible float WAV and rejects unrelated subtype GUIDs',()=>{const original=wav({frames:1,clm:false}),extended=new Uint8Array(original.length+24);extended.set(original.subarray(0,36));extended.set(original.subarray(36),60);const v=new DataView(extended.buffer);v.setUint32(4,extended.length-8,true);v.setUint32(16,40,true);v.setUint16(20,0xfffe,true);v.setUint16(36,22,true);v.setUint16(38,32,true);extended.set([3,0,0,0,0,0,16,0,128,0,0,170,0,56,155,113],44);expect(decodeTable(extended).samples[0]).toBeCloseTo(.4);extended[46]=1;expect(()=>decodeTable(extended)).toThrow(/extended WAV/);});

 for(const bits of [8,16,24,32])it(`decodes ${bits}-bit PCM and CLM geometry`,()=>{const d=decodeTable(wav({bits,float:false,size:512}));expect(d.frames).toBe(2);expect(d.frameSize).toBe(512);expect(d.samples[0]).toBeCloseTo(.4,2);});
 for(const bits of [32,64])it(`decodes ${bits}-bit float WAV tables`,()=>expect(decodeTable(wav({bits})).samples[0]).toBeCloseTo(.4,6));
 it('uses the conventional 2048 frame size without metadata and permits an override',()=>{const b=wav({clm:false,frames:3});expect(decodeTable(b).frames).toBe(3);expect(decodeTable(b,{frameSize:1024}).frames).toBe(6);});
 it('handles left/right choice without accidentally cancelling stereo tables',()=>{const b=wav({channels:2});expect(decodeTable(b).samples[0]).toBeCloseTo(.4);expect(decodeTable(b,{channel:'right'}).samples[0]).toBeCloseTo(-.4);expect(()=>prepareTable(b,{channel:'mix'})).toThrow(/no audible/);});
 it('rejects truncated chunks, incomplete cycles and non-finite samples',()=>{const b=wav();expect(()=>decodeTable(b.slice(0,-1))).toThrow(/incomplete/);expect(()=>decodeTable(b,{frameSize:8192})).toThrow(/whole/);expect(()=>decodeTable(wav({sample:()=>NaN}))).toThrow(/invalid audio/);});
 it('keeps endpoints and applies a single gain to all frames and levels',()=>{const r=prepareTable(wav());expect(r.bytes.length).toBe(assetBytes);expect(validateAsset(r.bytes)).toBe(r.crc);const first=r.preview.subarray(0,1024),last=r.preview.subarray(15*1024);expect(rms(last)/rms(first)).toBeCloseTo(2,3);expect(Math.max(...r.preview)).toBeLessThanOrEqual(30000/32768);});
 it('makes a single cycle usable throughout the scan',()=>{const r=prepareTable(wav({frames:1}));expect(Array.from(r.preview.subarray(0,1024))).toEqual(Array.from(r.preview.subarray(15*1024)));});
 it('reduces a selected frame range and keeps its endpoints',()=>{const b=wav({frames:33,sample:(f,i)=>.01*(f+1)*Math.cos(2*Math.PI*i/2048)});const r=prepareTable(b,{firstFrame:8,lastFrame:24,normalization:'preserve'});expect(r.preview[0]).toBeCloseTo(.09,4);expect(r.preview[15*1024]).toBeCloseTo(.25,4);expect(()=>prepareTable(b,{firstFrame:24,lastFrame:8})).toThrow(/valid source/);});
 it('offers true spectral morphing and optional phase alignment',()=>{const b=wav({sample:(f,i)=>.4*Math.cos(2*Math.PI*i/2048+f*Math.PI)});const linear=prepareTable(b),spectral=prepareTable(b,{reduction:'spectral'}),aligned=prepareTable(b,{alignPhase:true});expect(rms(spectral.preview.subarray(7*1024,8*1024))).toBeGreaterThan(rms(linear.preview.subarray(7*1024,8*1024)) * 8);expect(rms(aligned.preview.subarray(7*1024,8*1024))).toBeCloseTo(rms(aligned.preview.subarray(0,1024)),3);});
 it('writes HWT2: 18 power-of-two copies, 362 harmonics on top, each fading its top half octave',()=>{
  expect(assetBytes).toBe(174688);expect(levelBits).toEqual([10,10,10,9,9,8,8,7,7,6,6,6,6,6,6,6,6,6]);
  // Harmonics 200, 300 and 370 at equal strength: the top copy keeps 200 whole, fades 300 and drops 370.
  const r=prepareTable(wav({frames:1,sample:(_f,i)=>[200,300,370].reduce((x,h)=>x+.2*Math.cos(2*Math.PI*h*i/2048),0)})),v=new DataView(r.bytes.buffer);
  expect(v.getUint32(0,true)).toBe(0x32545748);expect(v.getUint32(4,true)).toBe(2);expect(v.getUint32(20,true)).toBe(18);
  const re=Float64Array.from({length:1024},(_,i)=>v.getInt16(32+i*2,true)),im=new Float64Array(1024);fft(re,im);const amp=(h:number)=>Math.hypot(re[h],im[h]);
  expect(amp(300)/amp(200)).toBeCloseTo(.5+.5*Math.cos(2*Math.PI*Math.log2(300/(256*Math.SQRT2/Math.SQRT2))),2);
  expect(amp(370)/amp(200)).toBeLessThan(1e-3);
 });
 it('fades the top octave instead when asked, keeping the top harmonic count',()=>{
  // Harmonics 150, 200 and 300: a full-octave fade on the top copy starts at 181, so it also softens 200.
  const b=wav({frames:1,sample:(_f,i)=>[150,200,300].reduce((x,h)=>x+.2*Math.cos(2*Math.PI*h*i/2048),0)});
  const top=(options:object)=>{const v=new DataView(prepareTable(b,options).bytes.buffer),re=Float64Array.from({length:1024},(_,i)=>v.getInt16(32+i*2,true)),im=new Float64Array(1024);fft(re,im);return (h:number)=>Math.hypot(re[h],im[h]);};
  const half=top({}),octave=top({taper:'octave'}),start=256*Math.SQRT2/2,fade=(h:number)=>.5+.5*Math.cos(Math.PI*Math.log2(h/start));
  expect(half(200)/half(150)).toBeCloseTo(1,3);
  expect(octave(200)/octave(150)).toBeCloseTo(fade(200),2);expect(octave(300)/octave(150)).toBeCloseTo(fade(300),2);
  expect(octave(300)/octave(150)).toBeLessThan(half(300)/half(150));
  expect(prepareTable(b,{taper:'half'}).crc).toBe(prepareTable(b).crc);
  expect(()=>prepareTable(b,{taper:'third' as never})).toThrow(/settings/);
 });
 it('preserves fundamental gain in every spectral level and removes unsafe harmonics',()=>{const r=prepareTable(wav({frames:1,sample:(_f,i)=>.3*Math.cos(2*Math.PI*i/2048)+.2*Math.sin(40*Math.PI*i/2048)})),v=new DataView(r.bytes.buffer);let offset=32,fundamental=0;
  for(let l=0;l<levelBits.length;l++){const n=1<<levelBits[l],re=Float64Array.from({length:n},(_,i)=>v.getInt16(offset+i*2,true)/32768),im=new Float64Array(n);fft(re,im);const amp=2*Math.hypot(re[1],im[1])/n;if(!l)fundamental=amp;expect(amp).toBeCloseTo(fundamental,4);if(l>=9)expect(2*Math.hypot(re[20%n],im[20%n])/n).toBeLessThan(.0001);offset+=16*(n+1)*2;}
 });
 it('exports only the prepared table, and still reads tables exported with their WAV',()=>{const source=wav(),r=prepareTable(source),a={id:'test-table',name:'Test',crc:r.crc,source,prepared:r.bytes,options:{}};const pack=JSON.parse(JSON.stringify(exportTable(a)));expect(pack.format).toBe('hexboard.pack.v1');expect(pack.sounds).toEqual([]);const restored=unpackAsset(pack.assets[0]);expect(restored.data).toEqual(r.bytes);expect(JSON.stringify(pack)).not.toContain('source');
  const b64=(b:Uint8Array)=>{let t='';for(let i=0;i<b.length;i+=8192)t+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(t);};const legacy=importTable({format:'hexboard.table.v1',id:'old',name:'Old',crc:r.crc,options:{frameSize:2048},source:b64(source),prepared:b64(r.bytes)});expect(legacy.prepared).toEqual(r.bytes);expect(legacy.source).toEqual(source);expect(legacy.id).toBe(restored.id);
  const bad=r.bytes.slice();bad[50]^=1;expect(()=>importTable({format:'hexboard.table.v1',name:'Bad',prepared:b64(bad)})).toThrow();});
 it('scans the prepared table over two seconds at middle C from the level the board would read',()=>{const r=prepareTable(wav({sample:(f,i)=>.4*Math.cos(2*Math.PI*i/2048)*(1+f)})),scan=renderScan(r.bytes);expect(scan.length).toBe(88200);expect(Math.abs(scan[0])).toBe(0);expect(Math.abs(scan[scan.length-1])).toBeLessThan(1e-6);expect(rms(scan.subarray(78000,86000))/rms(scan.subarray(2000,10000))).toBeGreaterThan(1.6);
  const sine=renderScan(prepareTable(wav({frames:1})).bytes,{hz:441,seconds:.5}),re=Float64Array.from(sine.subarray(4096,8192)),im=new Float64Array(4096);fft(re,im);const peak=re.reduce((best,_x,k)=>k&&k<2048&&Math.hypot(re[k],im[k])>Math.hypot(re[best],im[best])?k:best,1);expect(peak*44100/4096).toBeCloseTo(441,-1);expect(()=>renderScan(new Uint8Array(4))).toThrow(/size/);});
 it('keeps high harmonics on low preview notes that middle C must drop',()=>{const r=prepareTable(wav({frames:1,sample:(_f,i)=>.3*Math.cos(2*Math.PI*i/2048)+.2*Math.cos(200*Math.PI*i/2048)}));
  const share=(hz:number)=>{const x=renderScan(r.bytes,{hz,seconds:.5}),re=Float64Array.from(x.subarray(4096,12288)),im=new Float64Array(8192);fft(re,im);const bin=(f:number)=>{const k=Math.round(f*8192/44100);let m=0;for(let j=k-3;j<=k+3;j++)m=Math.max(m,Math.hypot(re[j],im[j]));return m;};return bin(100*hz)/bin(hz);};
  expect(share(65.406)).toBeGreaterThan(.5);expect(share(261.6256)).toBeLessThan(.01);});
 it('sweeps Brightness from a sine to every harmonic the note keeps, on the chosen frame',()=>{
  const r=prepareTable(wav({sample:(f,i)=>(.3*Math.cos(2*Math.PI*i/2048)+.2*Math.cos(20*Math.PI*i/2048))*(1+3*f)}));
  const sweep=(frame:number)=>renderScan(r.bytes,{hz:65.406,sweep:'brightness',frame});
  const share=(x:Float32Array,at:number)=>{const re=Float64Array.from(x.subarray(at,at+8192)),im=new Float64Array(8192);fft(re,im);const bin=(f:number)=>{const k=Math.round(f*8192/44100);let m=0;for(let j=k-3;j<=k+3;j++)m=Math.max(m,Math.hypot(re[j],im[j]));return m;};return bin(10*65.406)/bin(65.406);};
  const first=sweep(0),last=sweep(15);expect(first.length).toBe(88200);
  const full=share(renderScan(r.bytes,{hz:65.406,frame:0}),2000);expect(full).toBeGreaterThan(.3);
  expect(share(first,500)).toBeLessThan(.01*full);expect(share(first,79000)).toBeCloseTo(full,1);
  expect(rms(last.subarray(79000,87000))/rms(first.subarray(79000,87000))).toBeGreaterThan(3);
  expect(()=>renderScan(r.bytes,{sweep:'sideways' as never})).toThrow(/sweep/);
 });
 it('draws any copy of a frame, blending between copies',()=>{
  const r=prepareTable(wav({frames:1,sample:(_f,i)=>.3*Math.cos(2*Math.PI*i/2048)+.2*Math.cos(200*Math.PI*i/2048)}));
  const top=tableWave(r.bytes,{points:1024});top.forEach((x,i)=>expect(x).toBeCloseTo(r.preview[i],4));
  const dark=tableWave(r.bytes,{level:levelCount-1,points:64}),peak=Math.max(...dark);dark.forEach((x,i)=>expect(x).toBeCloseTo(peak*Math.cos(2*Math.PI*i/64),2));
  const mid=tableWave(r.bytes,{level:levelCount-1.5,points:64}),a=tableWave(r.bytes,{level:levelCount-2,points:64});mid.forEach((x,i)=>expect(x).toBeCloseTo((a[i]+dark[i])/2,5));
 });
});
it('shifts the complete fan inward without reducing width or moving the main frame',()=>{for(const frame of [0,1,7,14,15]){const center=fanCenter(frame,4,7);expect(center-4).toBeGreaterThanOrEqual(0);expect(center+4).toBeLessThanOrEqual(15);expect((center+4)-(center-4)).toBe(8);}expect(fanCenter(0,4,7)).toBe(4);expect(fanCenter(15,4,7)).toBe(11);expect(fanCenter(0,4,1)).toBe(0);});
