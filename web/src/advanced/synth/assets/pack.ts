// Sound files. Every export is a pack: sounds with their folders, and one copy
// of each asset they use that the recipient cannot already have (anything but
// a factory asset). Older files (a sound or a list of sounds carrying its own
// attack audio or `tableAsset`) still import.
import {assetName,attackAsset,attackSample,isAssetId,packAsset,tableAsset,unpackAsset,type Asset,type PackAsset} from './assets.ts';
import {convertLegacyTable,isLegacyTableBytes,legacyTableBytes,rebindTable} from './tableUpdate/legacy.ts';
import {isFactoryAsset} from './factory.ts';
import {getAsset,assetInfo,findAssetInfo,putAsset} from './store.ts';
import {tableCrc,wavetableReferences} from '../wavetableSchema.ts';
import {hasAttackAudio} from '../wavetableAttack.ts';
import {bakedSound,isWavetablePreset,libraryFolder,storedPreset,type SoundPreset} from '../presetLibrary.ts';
import {validateAsset,assetBytes,prepareTable,type TableOptions} from '../wavetable/prepare.mjs';
export const packFormat='hexboard.pack.v1';
export interface PackSound {folder:string;favorite?:boolean;sound:SoundPreset}
export interface Pack {format:typeof packFormat;name:string;sounds:PackSound[];assets:PackAsset[]}
export interface SoundFile {sounds:PackSound[];assets:Asset[]}
/** The folder older files import into. */
export const importsFolder='Imports';

const unbase64=(value:string)=>{try{return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{throw Error('The table file contains invalid audio data.');}};
function legacyTable(value:unknown){
 const a=value as {format?:unknown;name?:unknown;prepared?:unknown;source?:unknown;options?:unknown};
 if(!a||a.format!=='hexboard.table.v1'||typeof a.prepared!=='string'||a.prepared.length>Math.ceil(legacyTableBytes/3)*4)throw Error('This is not a HexBoard table file.');
 const data=unbase64(a.prepared),name=typeof a.name==='string'?a.name:'Imported table';
 if(data.length===assetBytes){validateAsset(data);return tableAsset(name,data);}
 // Development only (the table update): a table file from before HWT2 is
 // prepared again from the WAV it carries, else from its own audio.
 if(!isLegacyTableBytes(data))throw Error('The table file contains invalid audio data.');
 if(typeof a.source==='string'&&a.source.length<=Math.ceil(32*1024*1024/3)*4){try{return tableAsset(name,prepareTable(unbase64(a.source),(a.options??{}) as TableOptions).bytes);}catch{/* Its own audio below. */}}
 return convertLegacyTable(name,data);
}
/** Development only (the table update): a pack's HWT1 tables, prepared again
 * from their own audio, and its sounds moved to them. */
function updatePack(sounds:PackSound[],raw:unknown[]):{sounds:PackSound[];assets:Asset[]}{
 const moved=new Map<number,Asset>(),assets=raw.map(value=>{
  const v=value as Partial<PackAsset>;
  if(v?.kind!=='table'||v.descriptor!==0||typeof v.data!=='string')return unpackAsset(value);
  const bytes=unbase64(v.data);if(!isLegacyTableBytes(bytes))throw Error('A table in this file is damaged.');
  const next=convertLegacyTable(assetName(String(v.name??'')),bytes,typeof v.collection==='string'?v.collection:undefined);moved.set(Number(v.crc)>>>0,next);return next;
 });
 return {assets,sounds:sounds.map(s=>{if(!isWavetablePreset(s.sound))return s;const next=moved.get(tableCrc(s.sound));return next?{...s,sound:rebindTable(s.sound,next)}:s;})};
}
/** Reads any importable file: its sounds (attack audio left out) and the assets it carries. */
export function readSoundFile(value:unknown):SoundFile{
 const v=value as {format?:unknown;sounds?:unknown;assets?:unknown};
 if(v&&typeof v==='object'&&!Array.isArray(v)&&v.format===packFormat){
  if(!Array.isArray(v.sounds)||!Array.isArray(v.assets))throw Error('This pack is incomplete.');
  const sounds=v.sounds.map(raw=>{const s=raw as {folder?:unknown;favorite?:unknown;sound?:unknown};if(!s||typeof s!=='object'||typeof s.folder!=='string')throw Error('This pack has a sound without a folder.');return {folder:libraryFolder(s.folder),favorite:s.favorite===true,sound:storedPreset(s.sound)};});
  return updatePack(sounds,v.assets);
 }
 if(v&&typeof v==='object'&&!Array.isArray(v)&&v.format==='hexboard.table.v1')return {sounds:[],assets:[legacyTable(v)]};
 const assets:Asset[]=[],sounds:PackSound[]=[];
 for(const raw of Array.isArray(value)?value:[value]){
  let sound=storedPreset(raw);
  if(isWavetablePreset(sound)){
   if(hasAttackAudio(sound.attack))assets.push(attackAsset(sound.attack));
   const packaged=(raw as {tableAsset?:unknown}).tableAsset;
   if(packaged){
    const table=legacyTable(packaged),prepared=unbase64(String((packaged as {prepared?:unknown}).prepared)),named=new DataView(prepared.buffer).getUint32(12,true);
    // A table prepared again (development only, the table update) names a new CRC32.
    if(named!==tableCrc(sound))throw Error('The table does not match this sound.');
    assets.push(table);sound=table.crc===named?{...sound,table:{id:table.id,name:table.name}}:rebindTable(sound,table);
   }
  }
  sounds.push({folder:importsFolder,sound});
 }
 return {sounds,assets:assets.filter((a,i)=>assets.findIndex(b=>b.id===a.id)===i)};
}

/** The asset a reference names: by identity, or for a sound saved before
 * identities (a random or factory id), the asset its patch words name. */
async function referencedTable(sound:SoundPreset,carried:Asset[]=[]){
 if(!isWavetablePreset(sound)||!tableCrc(sound))return undefined;
 const id=sound.table?.id;
 if(isAssetId(id))return carried.find(a=>a.id===id)??await assetInfo(id!);
 return carried.find(a=>a.kind==='table'&&a.crc===tableCrc(sound))??await findAssetInfo('table',tableCrc(sound));
}
/** A sound as it is saved and shared: baked, its attack stored in the asset
 * library and named by identity, its table named by identity when this
 * browser has it. */
export async function savedSound(value:SoundPreset,carried:Asset[]=[]):Promise<SoundPreset>{
 const sound=bakedSound(value);if(!isWavetablePreset(sound))return sound;
 if(hasAttackAudio(sound.attack)&&!isFactoryAsset(sound.attack.id))await putAsset(attackAsset(sound.attack));
 // A sound on Basic Shapes names no table.
 if(!tableCrc(sound)){const {table:_,...rest}=sound;return wavetableReferences(rest);}
 const table=await referencedTable(sound,carried);
 return wavetableReferences(table?{...sound,table:{id:table.id,name:sound.table?.name??table.name}}:sound);
}
/** A sound ready to play or edit: its attack audio looked up when the sound
 * names it only by identity. A missing attack stays a reference. */
export async function playableSound<T extends SoundPreset>(sound:T):Promise<T>{
 if(!isWavetablePreset(sound)||!sound.attack||hasAttackAudio(sound.attack))return sound;
 const ref=sound.attack,asset=await getAsset(ref.id!).catch(()=>undefined);
 return asset?.kind==='attack'?{...sound,attack:{...attackSample(asset),name:ref.name}}:sound;
}
/** Which of a sound's assets cannot be found here, by name. */
export async function missingAssets(sound:SoundPreset):Promise<string[]>{
 if(!isWavetablePreset(sound))return [];const missing:string[]=[];
 if(tableCrc(sound)&&!await referencedTable(sound).catch(()=>undefined))missing.push(`table “${sound.table?.name??'unnamed'}”`);
 if(sound.attack&&!hasAttackAudio(sound.attack)&&!await assetInfo(sound.attack.id!).catch(()=>undefined))missing.push(`attack “${sound.attack.name}”`);
 return missing;
}

/** The pack for these sounds. Fails if a sound uses an asset this browser does not have. */
/** `progress` hears how many sounds are packed so far. */
export async function soundPack(name:string,rows:PackSound[],progress?:(done:number,total:number)=>void):Promise<Pack>{
 const sounds:PackSound[]=[],assets=new Map<string,PackAsset>();
 for(const row of rows){
  progress?.(sounds.length,rows.length);
  const sound=await savedSound(row.sound);
  if(isWavetablePreset(sound)){
   const ids:[string|undefined,string][]=[[sound.attack?.id,`attack “${sound.attack?.name}”`]];
   if(tableCrc(sound)){const table=await referencedTable(sound);if(!table)throw Error(`“${sound.name}” uses a table this browser does not have. Import it, then export again.`);ids.push([table.id,`table “${table.name}”`]);}
   for(const [id,what] of ids){
    if(!id||isFactoryAsset(id)||assets.has(id))continue;
    const asset=await getAsset(id);if(!asset)throw Error(`“${sound.name}” uses the ${what}, which this browser does not have. Import it, then export again.`);
    assets.set(id,packAsset(asset));
   }
  }
  sounds.push({folder:libraryFolder(row.folder),...(row.favorite?{favorite:true}:{}),sound});
 }
 return {format:packFormat,name,sounds,assets:[...assets.values()]};
}
/** Adds a file's assets to this browser's library and returns its sounds,
 * named by identity, ready to file under their folders. */
export async function importSoundFile(value:unknown):Promise<PackSound[]>{
 const file=readSoundFile(value);
 for(const asset of file.assets)await putAsset(asset);
 const sounds:PackSound[]=[];
 for(const row of file.sounds)sounds.push({...row,sound:await savedSound(row.sound,file.assets)});
 return sounds;
}
