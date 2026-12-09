// Moving sounds off trimmed attack clips: each clip that is part of a longer
// recording (a factory recording, an original WAV the player adds, or another
// clip) is replaced by that recording with Start, Length, Fade and Gain
// settings that play what the clip did. Sounds whose clip matches nothing,
// or whose attack settings were already changed, stay as they are; no asset
// is removed. Pure planning: the callers read and write libraries.
import {matchAttack,type AttackMatch,type Pcm} from './attackMatch.ts';
import {attackAsset,attackSample,type Asset} from './assets.ts';
import {preparePcmChannels} from '../sampleEditing.ts';
import {AttackEncoding,attackChannels,attackEncoding,maxAttackWords,attackRate,type AttackSample} from '../wavetableAttack.ts';
import {P,attackGainWord,optionValue,type WavetablePreset} from '../wavetableSchema.ts';

/** Residual (dB below the clip) the settings may leave: two resamplings of one
 * file differ by about −37 to −42 dB; another take by far more. */
export const acceptResidualDb=-30;

/** Where a clip's audio can come from. */
export type SourceKind='factory'|'original'|'clip';
export interface Source {kind:SourceKind;name:string;pcm:Pcm;encoding:AttackEncoding;
 /** The asset itself (factory recordings and clips); originals become new assets. */
 asset?:Asset;
 /** An original's unprepared audio, per channel, at the attack rate. */
 channels?:Float32Array[];}
export interface SoundUse {key:string;name:string;sound:WavetablePreset}
export type Outcome =
 | {kind:'converted';source:SourceKind;sourceName:string;asset:Asset;match:AttackMatch}
 | {kind:'kept';reason:string;best?:{sourceName:string;residualDb:number}};
export interface ClipPlan {clip:Asset;sounds:SoundUse[];outcome:Outcome}
export interface ConversionPlan {clips:ClipPlan[];newAssets:Asset[];sounds:{use:SoundUse;converted:WavetablePreset}[]}

const pcmOf=(a:AttackSample):Pcm=>({frames:a.frames,channels:attackChannels(a.encoding??0) as 1|2});
export const sourceFromAsset=(kind:'factory'|'clip',asset:Asset):Source=>{const s=attackSample(asset);return {kind,name:asset.name,pcm:pcmOf(s),encoding:(s.encoding??0) as AttackEncoding,asset};};
/** An original as the import editor would read it: 32 kHz, per channel; a
 * stereo file also offers its mono mix (a clip folded to mono). */
export function sourcesFromOriginal(name:string,channels:Float32Array[]):Source[]{
 const out:Source[]=[];const layouts=channels.length===2?[channels,[Float32Array.from(channels[0],(v,i)=>(v+channels[1][i])/2)]]:[channels.slice(0,1)];
 for(const layout of layouts){
  let peak=0;for(const c of layout)for(const v of c)peak=Math.max(peak,Math.abs(v));if(!peak)continue;
  const n=layout[0].length,frames=new Array<number>(n*layout.length);
  for(let i=0;i<n;++i)for(let k=0;k<layout.length;++k)frames[i*layout.length+k]=Math.round(layout[k][i]/peak*.85*32767);
  out.push({kind:'original',name,pcm:{frames,channels:layout.length as 1|2},encoding:layout.length===2?AttackEncoding.Stereo32:AttackEncoding.Mono32,channels:layout});
 }
 return out;
}

/** Whether a sound plays its whole attack as recorded (nothing to carry over). */
export function plainAttack(p:WavetablePreset){
 const w=p.parameters;return !w[P.AttackStart]&&w[P.AttackLength]===65535&&!w[P.AttackFadeIn]&&!w[P.AttackFadeOut]&&!w[P.AttackReverse]&&!w[P.AttackGain];
}
/** Start and Length words that play exactly `start`..`start+frames` of `total`. */
export function regionWords(start:number,frames:number,total:number){
 if(start===0&&frames===total)return {start:0,length:65535};
 const region=(s:number,l:number)=>{const at=Math.min(total-2,Math.floor(s*total/65536));return {start:at,frames:Math.max(2,Math.min(total-at,Math.floor((l*total+65535)/65536)))};};
 let s=Math.ceil(start*65536/total);while(s>0&&region(s-1,65535).start>=start)--s;while(region(s,65535).start<start)++s;
 let l=Math.max(0,Math.floor((frames-1)*65536/total));while(l<65535&&region(s,l).frames<frames)++l;
 if(region(s,l).start!==start||region(s,l).frames!==frames)throw Error('This part of the recording cannot be named exactly.');
 return {start:s,length:l};
}
/** The sound playing `asset` with the settings that reproduce its clip. */
export function convertedSound(p:WavetablePreset,asset:Asset,m:AttackMatch):WavetablePreset{
 const parameters=[...p.parameters],total=(asset.descriptor&0x3fff)/attackChannels(attackEncoding(asset.descriptor)),words=regionWords(m.start,m.frames,total);
 parameters[P.AttackFrames]=asset.descriptor;parameters[P.AttackCrcLow]=asset.crc&65535;parameters[P.AttackCrcHigh]=asset.crc>>>16;
 parameters[P.AttackStart]=words.start;parameters[P.AttackLength]=words.length;
 parameters[P.AttackFadeIn]=Math.min(65535,m.fadeIn*8);parameters[P.AttackFadeOut]=Math.min(65535,m.fadeOut*8);
 parameters[P.AttackReverse]=optionValue(P.AttackReverse,0);parameters[P.AttackGain]=attackGainWord(20*Math.log10(m.gain));
 return {...p,parameters,attack:{id:asset.id,name:asset.name}};
}

const preference:Record<SourceKind,number>={factory:0,original:1,clip:2};
/** Plans the change for every clip in use. `clips` maps each clip's id to its
 * asset; `uses` lists the sounds (their attack names the clip). */
export function planConversion(uses:SoundUse[],clips:Map<string,Asset>,sources:Source[]):ConversionPlan{
 const byClip=new Map<string,SoundUse[]>();
 for(const u of uses){const id=u.sound.attack?.id;if(id&&clips.has(id))byClip.set(id,[...(byClip.get(id)??[]),u]);}
 // Every stored clip is also a candidate recording for the shorter ones.
 const clipSources=[...byClip.keys()].map(id=>sourceFromAsset('clip',clips.get(id)!));
 const all=[...sources,...clipSources];
 type Found={source:Source;match:AttackMatch};
 const found=new Map<string,Found>(),best=new Map<string,Found>(),reasons=new Map<string,string>();
 for(const [id,sounds] of byClip){
  const clip=clips.get(id)!,sample=attackSample(clip),encoding=(sample.encoding??0) as AttackEncoding;
  if(encoding===AttackEncoding.Mono16){reasons.set(id,'16 kHz recording (made before 32 kHz attacks)');continue;}
  if(!sounds.some(u=>plainAttack(u.sound))){reasons.set(id,'Its sounds already use attack settings');continue;}
  const pcm=pcmOf(sample);let chosen:Found|undefined,closest:Found|undefined;
  for(const source of all){
   if(source.asset?.id===id||source.encoding!==encoding)continue;
   if(source.kind==='clip'&&source.pcm.frames.length<=pcm.frames.length)continue;
   const match=matchAttack(pcm,source.pcm);if(!match)continue;
   const f={source,match};if(!closest||match.residualDb<closest.match.residualDb)closest=f;
   if(match.residualDb>acceptResidualDb)continue;
   if(!chosen||preference[source.kind]<preference[chosen.source.kind]||(preference[source.kind]===preference[chosen.source.kind]&&match.residualDb<chosen.match.residualDb))chosen=f;
  }
  if(chosen)found.set(id,chosen);else{reasons.set(id,closest?'Closest recording differs too much':'No recording contains it');if(closest)best.set(id,closest);}
 }
 // A clip that is itself moving to a recording carries the clips inside it along:
 // match those to that recording directly (they are part of it too).
 for(const [id,f] of found)if(f.source.kind==='clip'){
  const root=found.get(f.source.asset!.id);
  if(root){const m=matchAttack(pcmOf(attackSample(clips.get(id)!)),root.source.pcm);if(m&&m.residualDb<=acceptResidualDb)found.set(id,{source:root.source,match:m});}
 }
 // Originals become recordings of their own, each a window within the attack
 // limit around the parts its clips use; clips then match their window again.
 const newAssets:Asset[]=[],assetFor=new Map<string,Asset>(),finalMatch=new Map<string,AttackMatch>();
 const originals=new Map<Source,string[]>();
 for(const [id,f] of found)if(f.source.kind==='original')originals.set(f.source,[...(originals.get(f.source)??[]),id]);
 for(const [source,ids] of originals){
  const channels=source.channels!,limit=Math.floor(maxAttackWords/channels.length);
  const sorted=[...ids].sort((a,b)=>found.get(a)!.match.start-found.get(b)!.match.start);
  const windows:{begin:number;end:number;ids:string[]}[]=[];
  for(const id of sorted){
   const m=found.get(id)!.match,last=windows.at(-1);
   if(last&&Math.max(last.end,m.start+m.frames)-last.begin<=limit){last.end=Math.max(last.end,m.start+m.frames);last.ids.push(id);}
   else windows.push({begin:m.start,end:m.start+m.frames,ids:[id]});
  }
  windows.forEach((w,i)=>{
   // As long as the limit allows from where the first clip starts, so the
   // recording keeps what follows for later trimming.
   const end=Math.min(channels[0].length,w.begin+limit);
   const frames=preparePcmChannels(channels.map(c=>c.subarray(w.begin,end)),attackRate,true,0,0);
   const asset=attackAsset({name:windows.length>1?`${source.name} ${i+1}`:source.name,frames,encoding:source.encoding});
   newAssets.push(asset);
   for(const id of w.ids){
    const m=matchAttack(pcmOf(attackSample(clips.get(id)!)),pcmOf(attackSample(asset)));
    if(m&&m.residualDb<=acceptResidualDb){assetFor.set(id,asset);finalMatch.set(id,m);}
    else{found.delete(id);reasons.set(id,'Did not match its prepared recording');}
   }
  });
 }
 for(const [id,f] of found)if(!assetFor.has(id)&&f.source.asset){assetFor.set(id,f.source.asset);finalMatch.set(id,f.match);}
 const plans:ClipPlan[]=[],sounds:ConversionPlan['sounds']=[];
 for(const [id,list] of byClip){
  const clip=clips.get(id)!,asset=assetFor.get(id),m=finalMatch.get(id),f=found.get(id);
  if(asset&&m&&f){
   plans.push({clip,sounds:list,outcome:{kind:'converted',source:f.source.kind,sourceName:asset.name,asset,match:m}});
   for(const use of list)if(plainAttack(use.sound))sounds.push({use,converted:convertedSound(use.sound,asset,m)});
  }else{const b=best.get(id);plans.push({clip,sounds:list,outcome:{kind:'kept',reason:reasons.get(id)??'Not converted',...(b?{best:{sourceName:b.source.name,residualDb:b.match.residualDb}}:{})}});}
 }
 return {clips:plans,newAssets:newAssets.filter(a=>[...assetFor.values()].includes(a)),sounds};
}
