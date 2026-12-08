import {validatePerformance,type PerformanceConfig} from './performanceSchema.ts';
import {physicalPresetFromUnknown,defaultSample,type PhysicalPreset,type PhysicalVelocityEngine} from './schema.ts';
import {classicFromUnknown,type ClassicPreset} from './classicSchema.ts';
import {bakedWavetable,tableCrc,wavetableFromUnknown,wavetableFormat,type WavetablePreset} from './wavetableSchema.ts';
import {wavetableDraftKey} from './editorDraft.ts';
import {exportTable,importTable,presetTable,putTable,tableReference} from './wavetable/library.ts';
export type SoundPreset=(PhysicalPreset|ClassicPreset|WavetablePreset)&{performance?:PerformanceConfig;velocityEngine?:PhysicalVelocityEngine};
export const isWavetablePreset=(p:SoundPreset):p is WavetablePreset=>p.format===wavetableFormat;
export const isPhysicalPreset=(p:SoundPreset):p is PhysicalPreset=>p.format==='hexboard.physical.v26';
export const presetDraftKey=(engine:number)=>engine===7?wavetableDraftKey:engine<4?'hexboard.physical.draft.v1':`hexboard.advanced.${engine}.draft`;
export interface LibraryPreset {id:string;folder:string;favorite:boolean;updated:number;preset:SoundPreset}
/** A sound as it plays, for every save (browser, HexBoard, file): bypassed
 * connections and muted layers are left out rather than saved bypassed. */
export function bakedSound(p:SoundPreset):SoundPreset{
 if(isWavetablePreset(p))return bakedWavetable(p);
 if(isPhysicalPreset(p)&&p.bypassed){const {bypassed:_,...rest}=p;return rest;}
 return p;
}
export const presetEngine=(p:SoundPreset):2|4|5|7=>isWavetablePreset(p)?7:p.format==='hexboard.advanced.v2'?p.engine:2;
// Only the selected exciter owns a resident asset. Editing can retain an import
// temporarily, but saving/loading a sound never carries an unused PCM buffer.
export function storedPreset(value:unknown):SoundPreset {
 const data=value as {format?:unknown;performance?:unknown;velocityEngine?:number}|undefined;
 const format=data?.format,performance=data?.performance===undefined?undefined:validatePerformance(data.performance);
 if(typeof format==='string'&&format.startsWith('hexboard.wavetable.')){
  const velocity=data?.velocityEngine,velocityEngine=velocity!==undefined&&Number.isInteger(velocity)&&velocity>=0&&velocity<=4?velocity as PhysicalVelocityEngine:undefined;
  return {...wavetableFromUnknown(value),performance,velocityEngine};
 }
 const p=format==='hexboard.advanced.v2'?classicFromUnknown(value):physicalPresetFromUnknown(value);
 if(p.format==='hexboard.advanced.v2')return {...p,performance};
 return {...p,performance,sample:p.sample.enabled&&p.sample.frames.length&&p.parameters[21]<=32767?p.sample:defaultSample()};
}
export function libraryFolder(value:string){return value.trim().split('/').map(v=>v.trim()).filter(Boolean).join('/').slice(0,120);}
export function libraryEntry(value:unknown):LibraryPreset {
 const v=value as LibraryPreset;if(!v||typeof v.id!=='string'||!v.id||typeof v.folder!=='string'||typeof v.favorite!=='boolean'||!Number.isFinite(v.updated))throw Error('Invalid library entry.');
 return {id:v.id,folder:libraryFolder(v.folder),favorite:v.favorite,updated:v.updated,preset:storedPreset(v.preset)};
}
const database='hexboard.advanced.presets.v1';
function open():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open(database,1);r.onupgradeneeded=()=>{r.result.createObjectStore('presets',{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('Could not open the computer preset library.'));});}
async function transaction<T>(store:'presets',mode:IDBTransactionMode,run:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{const db=await open();try{return await new Promise<T>((resolve,reject)=>{const tx=db.transaction(store,mode),request=run(tx.objectStore(store));let value:T;request.onsuccess=()=>{value=request.result;};tx.oncomplete=()=>resolve(value);tx.onerror=tx.onabort=()=>reject(Error('Preset storage failed. Check available browser storage.'));});}finally{db.close();}}
export const putLibraryPreset=(entry:LibraryPreset)=>transaction('presets','readwrite',s=>s.put(libraryEntry({...entry,preset:bakedSound(entry.preset)})));
export const removeLibraryPreset=(id:string)=>transaction('presets','readwrite',s=>s.delete(id));
let legacyWavetables:Promise<void>|undefined;
async function moveLegacyWavetables(){
 const key='hexboard.wavetable.presets.v3';let raw:string|null;
 try{raw=localStorage.getItem(key);}catch{return;}
 if(!raw)return;
 let values:unknown;try{values=JSON.parse(raw);}catch{return;}
 if(!Array.isArray(values))return;
 const entries=values.flatMap((value,index)=>{
  try{return [{id:`legacy-wavetable-${index}`,folder:'',favorite:false,updated:0,preset:wavetableFromUnknown(value)}];}
  catch{return [];}
 });
 await transaction('presets','readwrite',s=>{for(const entry of entries){const saved=s.get(entry.id);saved.onsuccess=()=>{if(!saved.result)s.put(entry);};}return s.count();});
 try{if(entries.length===values.length&&localStorage.getItem(key)===raw)localStorage.removeItem(key);}catch{/* The originals remain available. */}
}
export async function readLibrary():Promise<LibraryPreset[]>{
 await (legacyWavetables??=moveLegacyWavetables().catch(error=>{legacyWavetables=undefined;throw error;}));
 return (await transaction('presets','readonly',s=>s.getAll())).map(libraryEntry);
}
function download(data:unknown,name:string){const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`${name.replace(/[^a-z0-9_-]/gi,'_')}.hexboard.json`;a.click();URL.revokeObjectURL(url);}
async function portablePreset(value:unknown){
 const p=bakedSound(storedPreset(value));
 if(!isWavetablePreset(p)||!tableCrc(p))return p;
 const asset=await presetTable(tableCrc(p),p.table?.id);
 if(!asset)throw Error('Import the table into this browser before exporting a portable sound.');
 return {...p,tableAsset:exportTable(asset)};
}
export async function downloadPreset(value:unknown){const p=await portablePreset(value);download(p,p.name);}
export async function downloadPresets(values:unknown[],name:string){download(await Promise.all(values.map(portablePreset)),name);}
// Import accepts a single exported sound or an exported selection (array).
export function importedPresets(data:unknown):SoundPreset[]{return (Array.isArray(data)?data:[data]).map(storedPreset);}
export async function importPortablePreset(value:unknown):Promise<SoundPreset>{
 const p=storedPreset(value);
 if(!isWavetablePreset(p)||!tableCrc(p))return p;
 const packaged=(value as {tableAsset?:unknown}).tableAsset;
 if(packaged){
  const asset=importTable(packaged);
  if(asset.crc!==tableCrc(p))throw Error('The table does not match this sound.');
  return {...p,table:await putTable({...asset,id:crypto.randomUUID()})};
 }
 const table=await tableReference(tableCrc(p));
 if(!table)throw Error('This sound is missing its table. Import the table or export the sound with its table included.');
 return {...p,table:{id:table.id,name:table.name}};
}
// Pick an action, then fold the ••• menu away.
export const closeMenu=(e:{currentTarget:Element})=>e.currentTarget.closest('details')?.removeAttribute('open');
export const folderName=(folder:string)=>folder||'Unfiled';
export const presetName=(value:string)=>value.trim().slice(0,60)||'Untitled';
// Favorites is a filter, not a folder; it cannot collide with a normalized path.
export const favoritesFilter='\u0000favorites';
export function filterEntries(rows:LibraryPreset[],folder:string|null,query:string){
 const q=query.trim().toLowerCase();
 return rows.filter(r=>(folder===null||(folder===favoritesFilter?r.favorite:r.folder===folder))&&(!q||`${r.preset.name} ${r.folder}`.toLowerCase().includes(q)))
  .sort((a,b)=>a.folder.localeCompare(b.folder)||a.preset.name.localeCompare(b.preset.name,undefined,{numeric:true}));
}
export function folderCounts(rows:LibraryPreset[]){const counts=new Map<string,number>();for(const r of rows)counts.set(r.folder,(counts.get(r.folder)??0)+1);return [...counts].sort(([a],[b])=>a.localeCompare(b));}
export function sameName(rows:LibraryPreset[],engine:number,name:string,folder:string,except?:string){return rows.find(r=>r.id!==except&&presetEngine(r.preset)===engine&&r.folder===folder&&r.preset.name===name);}
/** Names are the same sound's name when they match apart from case and outer spaces. */
export const sameSoundName=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
/** Saving under the stored name updates the linked browser sound in place. A
 * new name makes a new sound and leaves the linked one alone. Either way, a
 * save that lands on another sound's name names the entry it would overwrite. */
export function browserSaveTarget(rows:LibraryPreset[],engine:number,linked:string|undefined,name:string,folder:string){
 const linkedRow=linked?rows.find(r=>r.id===linked&&presetEngine(r.preset)===engine):undefined;
 const own=linkedRow&&sameSoundName(linkedRow.preset.name,name)?linkedRow:undefined,conflict=sameName(rows,engine,name,folder,own?.id);
 return own?{id:own.id,favorite:own.favorite,remove:conflict?.id,conflict}:{id:conflict?.id,favorite:conflict?.favorite??false,conflict};
}
/** A short fingerprint of everything a save would store. Two sounds with the
 * same fingerprint save identically, so it tells whether the sound in the
 * editor still matches what was last saved or loaded. A tested voice limit is
 * left out: it is measured, not edited. */
export function soundSignature(value:unknown):string|undefined{
 let text:string;
 try{text=JSON.stringify({...storedPreset(value),voiceBudget:undefined});}catch{return undefined;}
 let hash=0x811c9dc5;
 for(let i=0;i<text.length;++i){hash^=text.charCodeAt(i);hash=Math.imul(hash,0x01000193);}
 return `${(hash>>>0).toString(36)}.${text.length.toString(36)}`;
}
/** A name no other sound in the folder uses: the name itself, or the name with the next free number. */
export function uniqueSoundName(taken:readonly string[],name:string){
 if(!taken.includes(name))return name;
 const base=name.replace(/ \d+$/,'');
 for(let n=2;;++n){const next=`${base.slice(0,60-String(n).length-1)} ${n}`;if(!taken.includes(next))return next;}
}
