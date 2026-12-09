// Offline asset preparation; runtime imports only the generated PCM JSON.
import {readFile,writeFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {preparePcmChannels,sampleChecksum} from '../src/advanced/synth/sampleEditing.ts';
import {assetId,pcmBytes} from '../src/advanced/synth/assets/identity.mjs';
const base=new URL('../src/advanced/synth/attack-samples/',import.meta.url),sources=JSON.parse(await readFile(new URL('sources.json',base),'utf8'));
// An attack holds 8192 words at 32 kHz: 256 ms mono, or 128 ms stereo.
const sampleRate=32000,maxWords=8192,output=[];
function decodeWav(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),tag=at=>String.fromCharCode(...bytes.subarray(at,at+4));
 if(tag(0)!=='RIFF'||tag(8)!=='WAVE')throw Error('Not a WAV file');
 let format,data;
 for(let at=12;at+8<=bytes.length;){const size=view.getUint32(at+4,true);if(tag(at)==='fmt ')format=at+8;else if(tag(at)==='data')data={at:at+8,size:Math.min(size,bytes.length-at-8)};at+=8+size+(size&1);}
 if(format===undefined||!data)throw Error('WAV has no audio');
 let kind=view.getUint16(format,true);const count=view.getUint16(format+2,true),rate=view.getUint32(format+4,true),bits=view.getUint16(format+14,true),step=bits/8;
 if(kind===0xfffe)kind=view.getUint16(format+24,true);
 if(!count||!((kind===1&&[16,24,32].includes(bits))||(kind===3&&bits===32)))throw Error('Unsupported WAV encoding');
 const frames=Math.floor(data.size/(step*count)),channels=Array.from({length:count},()=>new Float32Array(frames));
 for(let i=0;i<frames;++i)for(let ch=0;ch<count;++ch){const at=data.at+(i*count+ch)*step;
  channels[ch][i]=kind===3?view.getFloat32(at,true):bits===16?view.getInt16(at,true)/32768:bits===32?view.getInt32(at,true)/2147483648:((view.getUint8(at)|view.getUint8(at+1)<<8|view.getInt8(at+2)<<16)/8388608);}
 return {sampleRate:rate,channels};
}
// Windowed-sinc resampling with the cutoff below the lower of the two Nyquist rates.
function resample(source,from){
 const ratio=from/sampleRate,cutoff=.45/Math.max(1,ratio),count=Math.floor(source.length/ratio),radius=32;
 return Float32Array.from({length:count},(_,i)=>{const at=i*ratio,center=Math.floor(at);let sum=0,weight=0;
  for(let j=center-radius;j<=center+radius;++j){const d=j-at;if(Math.abs(d)>radius)continue;const x=2*Math.PI*cutoff*d,w=(d?Math.sin(x)/x:1)*(.5+.5*Math.cos(Math.PI*d/radius));sum+=(source[j]??0)*w;weight+=w;}
  return weight?sum/weight:0;});
}
for(const row of sources){
 const bytes=await readFile(new URL('sources/'+encodeURIComponent(row.file),base));if(createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw Error('Changed attack source '+row.file);
 const wav=decodeWav(bytes);let channels=wav.channels.slice(0,2).map(c=>resample(c,wav.sampleRate));
 const stereo=channels;
 // Stereo while both channels fit; a sample too long for that is mixed to mono, then trimmed to the limit.
 if(channels.length===2&&channels[0].length*2>maxWords)channels=[Float32Array.from(channels[0],(v,i)=>(v+channels[1][i])/2)];
 channels=channels.map(c=>c.subarray(0,Math.floor(maxWords/channels.length)));
 // The import editor's own DC removal, normalization and closing fade; the start is left as recorded.
 const frames=preparePcmChannels(channels,sampleRate,true,0,2),encoding=channels.length===2?2:1;
 output.push({id:assetId('attack',encoding*0x4000+frames.length,pcmBytes(frames)),name:row.name,frames,encoding,source:row,crc:sampleChecksum(frames)});
 console.log(`${row.name}: ${channels.length===2?'stereo':'mono'}, ${frames.length} words, ${(channels[0].length/sampleRate*1000).toFixed(1)} ms`);
 // A layer the default sounds play in stereo also has its first 128 ms in
 // stereo (their clips were cut from there), beside the longer mono one.
 if(row.stereoStart&&stereo.length===2&&channels.length===1){
  const window=stereo.map(c=>c.subarray(0,maxWords/2)),pcm=preparePcmChannels(window,sampleRate,true,0,2);
  output.push({id:assetId('attack',2*0x4000+pcm.length,pcmBytes(pcm)),name:`${row.name} stereo`,frames:pcm,encoding:2,source:row,crc:sampleChecksum(pcm)});
  console.log(`${row.name} stereo: ${pcm.length} words, ${(window[0].length/sampleRate*1000).toFixed(1)} ms`);
 }
}
await writeFile(new URL('factory-attacks.json',base),JSON.stringify(output)+'\n');
