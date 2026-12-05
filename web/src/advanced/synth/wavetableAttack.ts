import recordings from './attack-samples/factory-attacks.json';
import {preparePcmChannels,sampleChecksum} from './sampleEditing.ts';
export {sampleChecksum};
export const attackRate=32000, legacyAttackRate=16000, maxAttackWords=8192;
export const AttackEncoding={Mono16:0,Mono32:1,Stereo32:2} as const;
export type AttackEncoding=typeof AttackEncoding[keyof typeof AttackEncoding];
export interface AttackSample{name:string;frames:number[];encoding?:AttackEncoding}
export const attackEncoding=(descriptor:number)=>descriptor>>>14;
export const attackWordCount=(descriptor:number)=>descriptor&0x3fff;
export const attackChannels=(encoding:number)=>encoding===AttackEncoding.Stereo32?2:1;
export const attackSampleRate=(encoding:number)=>encoding===AttackEncoding.Mono16?legacyAttackRate:attackRate;
export const attackDescriptor=(sample?:AttackSample)=>sample?(sample.encoding??0)*0x4000+sample.frames.length:0;
export function validAttackDescriptor(descriptor:number){
 const encoding=attackEncoding(descriptor),words=attackWordCount(descriptor),channels=attackChannels(encoding);
 if(!words)return descriptor===0;
 return encoding<=AttackEncoding.Stereo32&&words<=(encoding===AttackEncoding.Mono16?maxAttackWords/2:maxAttackWords)&&words%channels===0&&words>=2*channels;
}
export function validateAttack(value:unknown):AttackSample|undefined{
 if(value===undefined)return undefined;
 const a=value as AttackSample,encoding=a?.encoding??AttackEncoding.Mono16;
 if(!a||typeof a.name!=='string'||!a.name.trim()||a.name.length>80||!Array.isArray(a.frames)||
    !Number.isInteger(encoding)||encoding<0||encoding>AttackEncoding.Stereo32||
    a.frames.length<attackSampleRate(encoding)/200*attackChannels(encoding)||
    a.frames.length>maxAttackWords||!validAttackDescriptor(attackDescriptor(a))||
    a.frames.some(v=>!Number.isInteger(v)||v<-32768||v>32767))throw Error('Use a 5–256 ms mono or 5–128 ms stereo attack sample.');
 return {name:a.name.trim(),frames:[...a.frames],...(encoding?{encoding}:{})};
}
// Legacy presets contain only their 16 kHz PCM. Keep the original samples and
// insert a midpoint between them when the player reapplies an old recording.
export function upgradeLegacyAttack(sample:AttackSample):AttackSample{
 if(sample.encoding)return sample;
 const pcm=sample.frames,frames=new Array<number>(pcm.length*2);
 for(let i=0;i<pcm.length;++i){
  frames[2*i]=pcm[i];
  frames[2*i+1]=Math.round((pcm[i]+(pcm[i+1]??pcm[i]))/2);
 }
 return {...sample,frames,encoding:AttackEncoding.Mono32};
}
/** An attack sample is taken to be recorded at middle C. Attack pitch offsets
 * its playback by up to three octaves either way: in Fixed pitch that is all
 * that moves it, and Follow note also tracks the played note from that root.
 * The built-in click, tonal pop and air puff follow from their own pitch.
 * Mirrors Advanced src/synth/wavetable_patch.h. */
export const attackRootHz=261.625565,builtInAttackRootHz=[220,900,220],attackPitchRange=3600,attackPitchCentre=32768;
export const attackPitchCents=(word:number)=>Math.max(-1,Math.min(1,(word-attackPitchCentre)/32767))*attackPitchRange;
export const attackPitchWord=(cents:number)=>Math.round(attackPitchCentre+Math.max(-1,Math.min(1,cents/attackPitchRange))*32767);
function texture(name:string,kind:number):AttackSample{
 let random=0x6d2b79f5,low=0;const n=kind===2?8192:4096;
 const pcm=Float32Array.from({length:n},(_,i)=>{random^=random<<13;random^=random>>>17;random^=random<<5;const noise=(random|0)/2147483648,t=i/attackRate;low+=.09*(noise-low);
  return kind===0?(noise-low)*Math.exp(-t/ .018)*(i%166<22?.9:.15):kind===1?Math.round(noise*4)/4*Math.exp(-t/.032)*Math.sin(2*Math.PI*1370*t):(.6*Math.sin(2*Math.PI*(550*t+3000*t*t))+.4*noise)*(i/n)**2;
 });
 return {name,frames:preparePcmChannels([pcm],attackRate,true,kind===2?20:1,4),encoding:AttackEncoding.Mono32};
}
export const factoryAttackSamples=[texture('Paper grain',0),texture('Digital grit',1),texture('Reverse shimmer',2),...recordings.map(({name,frames})=>({name,frames,encoding:AttackEncoding.Mono32}))];
