// Development only, removed with the board's reader for its first sound files:
// rewrites every sound stored on the HexBoard in its current format, in place.
// Each keeps its slot, name, favorite and recording, and none is loaded.
import type {DevicePresetLabel,PhysicalSynthClient} from '../client.ts';

export interface SoundUpdate {updated:number;failed:string[]}
/** Preset job 9: a sound already in the current format is left as it is. */
const updateAction=9;
/** Where Physical Strings' and Wavetable's sounds start on each medium. */
const engineGroups=[0,3*1024];
export async function updateBoardSounds(client:PhysicalSynthClient,progress?:(label:string,done:number,total:number)=>void):Promise<SoundUpdate>{
 const before=await client.status(),resume=before.state!=='stopped';if(resume)await client.stopAndWait();
 const sounds:{slot:number;medium:1|2;label:DevicePresetLabel}[]=[],out:SoundUpdate={updated:0,failed:[]};
 try{
  for(const medium of [1,2] as const)for(const base of engineGroups){
   // A medium the board cannot read (no card) holds no sounds to update.
   try{const state=await client.presetCatalog(0,base,medium);if(state.medium!==medium)continue;}catch{continue;}
   for(const folder of await client.presetFolders()){
    if(!folder.mask)continue;progress?.('Reading sounds',sounds.length,0);
    const at=base+folder.index*32,labels=new Map<number,DevicePresetLabel>();
    await client.browsePresetFolder(at,medium,()=>{},rows=>{for(const r of rows)labels.set(r.id,r.label);});
    for(const [slot,label] of labels)sounds.push({slot,medium,label});
   }
  }
  for(const [n,s] of sounds.entries()){
   progress?.(`Updating “${s.label.name}”`,n,sounds.length);
   try{await client.presetCatalog(updateAction,s.slot,s.medium);++out.updated;}catch{out.failed.push(s.label.name);}
  }
  return out;
 }finally{if(resume)await client.start(before.instrument);}
}
