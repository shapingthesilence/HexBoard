import {describe,expect,it} from 'vitest';
import {planConversion,regionWords,sourceFromAsset,sourcesFromOriginal,plainAttack,type SoundUse} from './attackConvert.ts';
import {attackAsset,attackSample,type Asset} from './assets.ts';
import {factoryWavetablePresets} from './factorySounds.ts';
import {preparePcmChannels} from '../sampleEditing.ts';
import {attackRegion,shapedAttack,pcmChannels} from '../attackAudition.ts';
import {AttackEncoding,attackRate} from '../wavetableAttack.ts';
import {P,attackGainDb,type WavetablePreset} from '../wavetableSchema.ts';

// A stereo recording 250 ms long, as an original WAV would decode at 32 kHz.
function original(seed:number){
 let n=seed;const noise=()=>{n=(n*1103515245+12345)&0x7fffffff;return n/0x7fffffff-.5;};
 return [0,1].map(ch=>Float32Array.from({length:8000},(_,i)=>{const t=i/attackRate,e=Math.exp(-t*7);return e*(.6*Math.sin(2*Math.PI*(180+seed*40+ch*2)*t)+.2*Math.sin(2*Math.PI*1900*t+ch)+.2*noise());}));
}
// A clip the import editor makes from part of it.
const clipOf=(name:string,channels:Float32Array[],start:number,frames:number,fadeInMs=0,fadeOutMs=2):Asset=>{
 const part=channels.map(c=>c.slice(start,start+frames));
 return attackAsset({name,frames:preparePcmChannels(part,attackRate,true,fadeInMs,fadeOutMs),encoding:channels.length===2?AttackEncoding.Stereo32:AttackEncoding.Mono32});
};
const base=factoryWavetablePresets[0] as WavetablePreset;
const sound=(name:string,clip:Asset,changed=false):SoundUse=>{
 const parameters=[...base.parameters];parameters[P.AttackFrames]=clip.descriptor;parameters[P.AttackCrcLow]=clip.crc&65535;parameters[P.AttackCrcHigh]=clip.crc>>>16;
 parameters[P.AttackStart]=0;parameters[P.AttackLength]=65535;parameters[P.AttackFadeIn]=0;parameters[P.AttackFadeOut]=changed?800:0;parameters[P.AttackReverse]=0;parameters[P.AttackGain]=0;
 return {key:name,name,sound:{...base,name,parameters,attack:{id:clip.id,name:clip.name}}};
};
// What the converted sound's attack plays (as the board bakes it), against the clip.
function residualDb(converted:WavetablePreset,asset:Asset,clip:Asset){
 const p=converted.parameters,s=attackSample(asset),c=attackSample(clip),ch=asset.descriptor>>14===2?2:1;
 const played=shapedAttack(pcmChannels(s.frames,ch),{start:p[P.AttackStart],length:p[P.AttackLength],fadeIn:p[P.AttackFadeIn],fadeOut:p[P.AttackFadeOut],reverse:false,gain:p[P.AttackGain]});
 const want=pcmChannels(c.frames,ch);let e=0,energy=0;
 for(let k=0;k<ch;++k){expect(played[k].length).toBe(want[k].length);for(let i=0;i<want[k].length;++i){e+=(played[k][i]-want[k][i])**2;energy+=want[k][i]**2;}}
 return 10*Math.log10(e/energy);
}

describe('moving sounds from trimmed attack clips to whole recordings',()=>{
 it('names any part of a recording exactly with Start and Length',()=>{
  for(const total of [2,100,4000,8000,8192])for(const [start,frames] of [[0,total],[0,2],[total-2,2],[Math.floor(total/3),Math.max(2,Math.floor(total/5))]]){
   const w=regionWords(start,frames,total);expect(attackRegion(w.start,w.length,total)).toEqual({start,frames});
  }
 });
 it('makes one recording from an original for every clip cut from it, and keeps the rest',()=>{
  const wav=original(1),other=original(2);
  const a=clipOf('Pluck A',wav,0,3000),b=clipOf('Pluck B',wav,700,1800,5,30),stranger=clipOf('Elsewhere',other,0,2000);
  const clips=new Map([a,b,stranger].map(c=>[c.id,c]));
  const uses=[sound('Lead',a),sound('Pad',b),sound('Bass',b),sound('Odd',stranger),sound('Edited',a,true)];
  const plan=planConversion(uses,clips,sourcesFromOriginal('Pluck',wav));
  expect(plan.newAssets.map(x=>x.name)).toEqual(['Pluck']);
  const recording=plan.newAssets[0];expect(recording.descriptor).toBe(2*0x4000+16000);   // The whole 250 ms stereo original fits.
  expect(plan.sounds.map(s=>s.use.name)).toEqual(['Lead','Pad','Bass']);   // Edited keeps its own settings; Odd has no recording.
  for(const s of plan.sounds){
   const clip=clips.get(s.use.sound.attack!.id!)!;
   expect(s.converted.attack).toEqual({id:recording.id,name:'Pluck'});
   // The recording is the whole original, normalized as one: within 38 dB (factory recordings match at 37–45).
   expect(residualDb(s.converted,recording,clip)).toBeLessThan(-38);
  }
  const pad=plan.sounds[1].converted.parameters;expect(Math.abs(pad[P.AttackFadeIn]/8-160)).toBeLessThanOrEqual(1);expect(Math.abs(pad[P.AttackFadeOut]/8-960)).toBeLessThanOrEqual(2);
  expect(attackGainDb(pad[P.AttackGain])).not.toBe(0);
  const odd=plan.clips.find(c=>c.clip.id===stranger.id)!.outcome;expect(odd.kind).toBe('kept');
  expect(plainAttack(uses[4].sound)).toBe(false);
 });
 it('prefers a factory recording, and points a clip inside a longer clip at it',()=>{
  const wav=original(3),factory=attackAsset({name:'Factory hit',frames:preparePcmChannels(wav.map(c=>c.slice(0,4096)),attackRate,true,0,2),encoding:AttackEncoding.Stereo32});
  const long=clipOf('Long',wav,0,3500),short=clipOf('Short',wav,400,900);
  const clips=new Map([long,short].map(c=>[c.id,c]));
  const plan=planConversion([sound('One',long),sound('Two',short)],clips,[sourceFromAsset('factory',factory),...sourcesFromOriginal('Hit',wav)]);
  expect(plan.newAssets).toEqual([]);
  for(const s of plan.sounds){expect(s.converted.attack?.id).toBe(factory.id);expect(residualDb(s.converted,factory,clips.get(s.use.sound.attack!.id!)!)).toBeLessThan(-35);}
  // Without the factory recording or the original, the short clip uses the long one.
  const alone=planConversion([sound('One',long),sound('Two',short)],clips,[]);
  expect(alone.sounds.map(s=>[s.use.name,s.converted.attack?.name])).toEqual([['Two','Long']]);
 });
});
