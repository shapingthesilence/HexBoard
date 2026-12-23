// Using whole recordings for the sounds in this browser: reads the library and
// its attack clips, offers the factory recordings and any originals the
// player adds, and saves the converted sounds and new recordings. Clips stay
// in the library (Sync lists them unused once nothing plays them).
import {planConversion,sourceFromAsset,sourcesFromOriginal,plainAttack,type ConversionPlan,type Source,type SoundUse} from './attackConvert.ts';
import {attackAsset,isAssetId,type Asset} from './assets.ts';
import {getAsset,putAsset} from './store.ts';
import {isFactoryRecording} from './factory.ts';
import {readLibrary,putLibraryPreset,isWavetablePreset,type LibraryPreset} from '../presetLibrary.ts';
import {factoryAttackSamples,attackRate} from '../wavetableAttack.ts';
import type {WavetablePreset} from '../wavetableSchema.ts';

export const conversionReviewedKey='hexboard.attackConversion.v1';
export interface BrowserConversion {plan:ConversionPlan;entries:Map<string,LibraryPreset>}

/** Sounds playing their own whole clip (not a factory recording; earlier
 * factory pack clips count as clips): the ones a conversion can move. */
export async function convertibleSounds(){
 return (await readLibrary()).filter((r):r is LibraryPreset&{preset:WavetablePreset}=>{
  if(!isWavetablePreset(r.preset))return false;const id=r.preset.attack?.id;
  return !!id&&isAssetId(id)&&!isFactoryRecording(id)&&plainAttack(r.preset);
 });
}
export const factorySources=():Source[]=>factoryAttackSamples.map(s=>sourceFromAsset('factory',attackAsset(s)));

/** An original recording as the import editor reads it: decoded by the
 * browser and rendered at the attack rate (stereo files also offer their mix). */
export async function decodeOriginal(file:File):Promise<Source[]>{
 if(file.size>64*1024*1024)throw Error(`“${file.name}” is over 64 MB.`);
 const context=new AudioContext();
 try{
  const decoded=await context.decodeAudioData(await file.arrayBuffer());
  if(decoded.numberOfChannels>2)throw Error(`“${file.name}” has more than two channels.`);
  if(decoded.duration>30)throw Error(`“${file.name}” is longer than 30 seconds; trim it to the part the attacks came from.`);
  const channels=decoded.numberOfChannels,offline=new OfflineAudioContext(channels,Math.max(1,Math.ceil(decoded.duration*attackRate)),attackRate);
  const source=offline.createBufferSource();source.buffer=decoded;source.connect(offline.destination);source.start(0);
  const rendered=await offline.startRendering();
  return sourcesFromOriginal(file.name.replace(/\.[^.]+$/,''),Array.from({length:channels},(_,c)=>rendered.getChannelData(c).slice()));
 }catch(error){throw error instanceof Error&&error.name!=='EncodingError'?error:Error(`“${file.name}” is not an audio file this browser can read.`);}
 finally{await context.close();}
}

/** What converting the browser library would do, with these originals. */
export async function planBrowserConversion(originals:Source[]):Promise<BrowserConversion>{
 const rows=await convertibleSounds(),entries=new Map(rows.map(r=>[r.id,r] as const)),clips=new Map<string,Asset>();
 for(const r of rows){const id=r.preset.attack!.id!;if(clips.has(id))continue;const a=await getAsset(id);if(a?.kind==='attack')clips.set(id,a);}
 const uses:SoundUse[]=rows.map(r=>({key:r.id,name:r.preset.name,sound:r.preset}));
 return {plan:planConversion(uses,clips,[...factorySources(),...originals]),entries};
}
/** Saves the new recordings, then each converted sound in place. */
export async function applyBrowserConversion({plan,entries}:BrowserConversion){
 for(const a of plan.newAssets)await putAsset(a);
 let saved=0;
 for(const s of plan.sounds){const entry=entries.get(s.use.key);if(!entry)continue;await putLibraryPreset({...entry,updated:Date.now(),preset:s.converted});++saved;}
 localStorage.setItem(conversionReviewedKey,'done');
 return saved;
}
