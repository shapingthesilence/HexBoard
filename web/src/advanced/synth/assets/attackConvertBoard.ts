// Using whole recordings for the sounds stored on a HexBoard: reads each
// Wavetable sound's attack without loading it, reads every clip once (from
// this browser when it has it, else by recalling a sound that plays it), plans
// with the same rules as the browser, then installs the recordings and saves
// each converted sound back into its own slot. Clips stay on the board.
import type {PhysicalSynthClient,DevicePresetLabel} from '../client.ts';
import {planConversion,plainAttack,convertedSound,type ConversionPlan,type Source,type SoundUse} from './attackConvert.ts';
import {attackAsset,type Asset} from './assets.ts';
import {findAsset,putAsset} from './store.ts';
import {findFactoryAsset,isFactoryAsset,isFactoryRecording} from './factory.ts';
import {factorySources} from './attackConvertBrowser.ts';
import {isWavetablePreset} from '../presetLibrary.ts';
import {factoryWavetablePresets} from './factorySounds.ts';
import {P,attackDefaults,type WavetablePreset} from '../wavetableSchema.ts';

const wavetableGroup=3*1024;
export interface BoardSound {slot:number;medium:1|2;label:DevicePresetLabel;crc:number;descriptor:number;attackName:string}
export interface BoardConversion {plan:ConversionPlan;sounds:Map<string,BoardSound>}
const key=(s:Pick<BoardSound,'slot'|'medium'>)=>`${s.medium}:${s.slot}`;

/** Every stored Wavetable sound that plays its own attack clip (not a factory
 * recording; earlier factory pack clips count as clips). */
export async function boardClipSounds(client:PhysicalSynthClient,progress?:(text:string)=>void,only?:(s:BoardSound)=>boolean){
 const out:BoardSound[]=[];
 for(const medium of [1,2] as const){
  try{const state=await client.presetCatalog(0,wavetableGroup,medium);if(state.medium!==medium)continue;}catch{continue;}
  for(const folder of await client.presetFolders()){
   if(!folder.mask)continue;
   // Names come with browsing the folder (the main caches them as it reads).
   const base=wavetableGroup+folder.index*32,labels=new Map<number,DevicePresetLabel>();
   await client.browsePresetFolder(base,medium,()=>{},rows=>{for(const r of rows)labels.set(r.id,r.label);});
   for(let row=0;row<32;++row){
    if(!((folder.mask>>>row)&1))continue;
    const slot=base+row,label=labels.get(slot);if(!label)continue;
    try{
     const s=await client.storedBoardAssets(slot,medium);if(!s.attackFrames||!s.attackCrc)continue;
     if(isFactoryRecording(findFactoryAsset('attack',s.attackCrc>>>0,s.attackFrames)?.id))continue;
     const sound={slot,medium,label:{...label,folder:label.folder||folder.name},crc:s.attackCrc>>>0,descriptor:s.attackFrames,attackName:s.names.attack};
     if(!only||only(sound))out.push(sound);
     progress?.(`Reading HexBoard sounds (${out.length})…`);
    }catch{/* Unreadable: left as it is. */}
   }
  }
 }
 return out;
}
async function recall(client:PhysicalSynthClient,s:BoardSound){
 const state=await client.presetCatalog(2,s.slot,s.medium);
 if(state.missing)throw Error(`“${s.label.name}” is missing its attack recording on the HexBoard.`);
 const p=await client.readSound(s.label.name);if(!isWavetablePreset(p))throw Error(`“${s.label.name}” is not a Wavetable sound.`);
 return p;
}
/** What converting the board's sounds would do, with these originals. */
/** `only` limits it to some sounds (a test's own). */
export async function planBoardConversion(client:PhysicalSynthClient,originals:Source[],progress?:(text:string)=>void,only?:(s:BoardSound)=>boolean):Promise<BoardConversion>{
 const found=await boardClipSounds(client,progress,only),clips=new Map<string,Asset>(),byAttack=new Map<string,string>();
 const base=factoryWavetablePresets[0] as WavetablePreset,uses:SoundUse[]=[];
 for(const s of found){
  const attack=`${s.crc}:${s.descriptor}`;let id=byAttack.get(attack);
  if(!id){
   // The clip: from this browser when it has it, else as the board plays it.
   let clip:Asset|undefined=await findAsset('attack',s.crc,s.descriptor).catch(()=>undefined);
   if(!clip){progress?.(`Reading the attack of “${s.label.name}”…`);const p=await recall(client,s);if(!p.attack?.frames)continue;clip=attackAsset({...p.attack,frames:p.attack.frames,name:s.attackName||`${s.label.name} attack`});}
   id=clip.id;byAttack.set(attack,id);clips.set(id,clip);
  }
  // Planned as playing the whole clip; each sound is checked when it is saved.
  const parameters=[...base.parameters];parameters.splice(P.AttackStart,6,...attackDefaults());parameters[P.AttackFrames]=s.descriptor;parameters[P.AttackCrcLow]=s.crc&65535;parameters[P.AttackCrcHigh]=s.crc>>>16;
  uses.push({key:key(s),name:s.label.name,sound:{...base,name:s.label.name,parameters,attack:{id,name:clips.get(id)!.name}}});
 }
 progress?.('Comparing clips with the recordings…');
 await new Promise(r=>setTimeout(r,30));
 return {plan:planConversion(uses,clips,[...factorySources(),...originals]),sounds:new Map(found.map(s=>[key(s),s]))};
}
/** Installs the recordings, then saves each converted sound in its slot. */
export async function applyBoardConversion(client:PhysicalSynthClient,{plan,sounds}:BoardConversion,progress?:(text:string,done?:number,total?:number)=>void){
 let saved=0;const skipped:string[]=[];
 for(const c of plan.clips){
  if(c.outcome.kind!=='converted')continue;
  const {asset,match}=c.outcome,factory=isFactoryAsset(asset.id);
  if(!factory)await putAsset(asset);   // The browser keeps the recording too, to send it.
  for(const use of c.sounds){
   const s=sounds.get(use.key);if(!s)continue;
   progress?.(`Converting “${s.label.name}” (${saved+skipped.length+1} of ${plan.sounds.length})…`,saved+skipped.length,plan.sounds.length);
   // Factory recordings belong on flash with the rest; a new one beside its sound.
   await client.installBoardAsset(asset,factory||s.medium===1?'flash':'sd',factory);
   const p=await recall(client,s);
   if(!plainAttack(p)){skipped.push(s.label.name);continue;}
   const converted=convertedSound(p,asset,match);
   await client.loadWavetableSound(converted);
   await client.saveDevicePreset(converted,s.slot,{name:s.label.name,folder:s.label.folder,favorite:s.label.favorite},s.medium);
   ++saved;
  }
 }
 return {saved,skipped};
}
