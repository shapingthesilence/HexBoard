import recordings from './attack-samples/factory-attacks.json';
import {sampleChecksum} from './sampleEditing.ts';
import {assetId,isAssetId,pcmBytes} from './assets/identity.mjs';
export {isAssetId};
export {sampleChecksum};
// 512 ms mono or 256 ms stereo at 32 kHz (Advanced src/synth/wavetable_patch.h):
// the 14-bit word count's largest even value. 16 kHz Mono16 attacks keep 4,096.
export const attackRate=32000, legacyAttackRate=16000, maxAttackWords=16382, legacyAttackWords=4096;
export const AttackEncoding={Mono16:0,Mono32:1,Stereo32:2} as const;
export type AttackEncoding=typeof AttackEncoding[keyof typeof AttackEncoding];
/** An attack sample with its audio. `id` is its asset identity (assets/identity.mjs). */
export interface AttackSample{name:string;frames:number[];encoding?:AttackEncoding;id?:string}
/** A sound's attack: the sample itself, or only its identity and name when the
 * audio lives in the asset library (saved sounds and packs). */
export interface WavetableAttack{name:string;id?:string;frames?:number[];encoding?:AttackEncoding}
export const hasAttackAudio=(a:WavetableAttack|undefined):a is AttackSample=>!!a?.frames;
export const attackEncoding=(descriptor:number)=>descriptor>>>14;
export const attackWordCount=(descriptor:number)=>descriptor&0x3fff;
export const attackChannels=(encoding:number)=>encoding===AttackEncoding.Stereo32?2:1;
export const attackSampleRate=(encoding:number)=>encoding===AttackEncoding.Mono16?legacyAttackRate:attackRate;
export const attackDescriptor=(sample?:AttackSample)=>sample?(sample.encoding??0)*0x4000+sample.frames.length:0;
export function validAttackDescriptor(descriptor:number){
 const encoding=attackEncoding(descriptor),words=attackWordCount(descriptor),channels=attackChannels(encoding);
 if(!words)return descriptor===0;
 return encoding<=AttackEncoding.Stereo32&&words<=(encoding===AttackEncoding.Mono16?legacyAttackWords:maxAttackWords)&&words%channels===0&&words>=2*channels;
}
export function validateAttack(value:unknown):AttackSample|undefined{
 if(value===undefined)return undefined;
 const a=value as AttackSample,encoding=a?.encoding??AttackEncoding.Mono16;
 if(!a||typeof a.name!=='string'||!a.name.trim()||a.name.length>80||!Array.isArray(a.frames)||
    !Number.isInteger(encoding)||encoding<0||encoding>AttackEncoding.Stereo32||
    a.frames.length<attackSampleRate(encoding)/200*attackChannels(encoding)||
    a.frames.length>maxAttackWords||!validAttackDescriptor(attackDescriptor(a))||
    a.frames.some(v=>!Number.isInteger(v)||v<-32768||v>32767))throw Error('Use a 5–512 ms mono or 5–256 ms stereo attack sample.');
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
/** The default attack layers (see attack-samples/README.md): stereo where the
 * layer is short enough for it, mono otherwise. */
export const factoryAttackSamples:AttackSample[]=recordings.map(({name,frames,encoding})=>({name,frames,encoding:encoding as AttackEncoding}));
/** The asset identity of an attack sample held as audio. */
export const attackId=(sample:AttackSample)=>assetId('attack',attackDescriptor(sample),pcmBytes(sample.frames));
