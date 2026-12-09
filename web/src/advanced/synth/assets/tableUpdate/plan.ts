// Development only, removed once the producer's sounds use HWT2 tables.
// Finds every table prepared before HWT2 (in this browser, on the HexBoard and
// in the sounds that use them), works out what replaces each, then replaces
// it: the new table is stored and installed where the old one was, every
// sound that used the old one is saved again pointing at the new one, and the
// old copy is erased. Nothing is erased before its sounds read back the new
// table, and a table nothing can replace is left as it was.
import type {PhysicalSynthClient,DevicePresetLabel} from '../../client.ts';
import {getAsset,listAssets,putAsset,removeAsset} from '../store.ts';
import {isAssetId,type Asset,type StoredAsset} from '../assets.ts';
import {factoryAssets} from '../factory.ts';
import {tableFormat,type TableOptions} from '../../wavetable/prepare.mjs';
import {readLibrary,putLibraryPreset,isWavetablePreset,type LibraryPreset} from '../../presetLibrary.ts';
import {tableCrc,wavetableFromUnknown,type WavetablePreset} from '../../wavetableSchema.ts';
import {wavetableDraftKey} from '../../editorDraft.ts';
import {convertLegacyTable,factoryReplacement,isLegacyFactoryCrc,isLegacyTable,rebindTable} from './legacy.ts';
import {prepareOffThread} from './prepare.ts';

const wavetableGroup=3*1024;
export type Medium='flash'|'sd';
export interface BoardSound {slot:number;medium:1|2;label:DevicePresetLabel;tableName:string}
/** One table that needs replacing, by the CRC32 its sounds name it by. */
export interface LegacyTable {
 crc:number;name:string;
 /** The browser's HWT1 copy, with its original WAV and import settings when it was imported here. */
 browser?:StoredAsset;
 /** The board's index records of it. */
 board:{medium:Medium;id:string;factory:boolean}[];
 browserSounds:LibraryPreset[];boardSounds:BoardSound[];draft:boolean;
}
export type Replacement=
 |{kind:'factory';asset:Asset}
 |{kind:'original';asset:Asset;source:Uint8Array;options:TableOptions;added:boolean}
 |{kind:'oldCopy';asset:Asset}
 |{kind:'none'};
export interface Original {name:string;bytes:Uint8Array;options?:TableOptions}
export const updateDoneKey='hexboard.tableUpdate.board.v1';

/** Sounds in this browser and its legacy tables. Cheap: no HexBoard. */
export async function scanBrowser(){
 const tables=new Map<number,LegacyTable>();
 const add=(crc:number,name:string)=>{crc>>>=0;let t=tables.get(crc);if(!t){t={crc,name,board:[],browserSounds:[],boardSounds:[],draft:false};tables.set(crc,t);}return t;};
 for(const a of (await listAssets('table')).filter(isLegacyTable))add(a.crc,a.name).browser=a;
 // A table is current when this browser or Sync's factory tables hold it as HWT2.
 const current=new Set([...(await listAssets('table')).filter(a=>a.descriptor===tableFormat).map(a=>a.crc>>>0),...factoryAssets.filter(a=>a.kind==='table').map(a=>a.crc>>>0)]);
 const stale=(crc:number)=>!!crc&&!current.has(crc>>>0)&&(tables.has(crc>>>0)||isLegacyFactoryCrc(crc));
 for(const row of await readLibrary()){
  if(!isWavetablePreset(row.preset))continue;const crc=tableCrc(row.preset);
  if(stale(crc))add(crc,row.preset.table?.name??factoryReplacement({crc})?.name??'Unnamed table').browserSounds.push(row);
 }
 const draft=readDraft();
 if(draft&&stale(tableCrc(draft)))add(tableCrc(draft),draft.table?.name??'Unnamed table').draft=true;
 return {tables,current};
}
function readDraft(){try{const raw=localStorage.getItem(wavetableDraftKey);return raw?wavetableFromUnknown(JSON.parse(raw)):undefined;}catch{return undefined;}}

/** Adds the HexBoard: its legacy index records and every stored Wavetable
 * sound whose table is not a current one. Stops the synth while it reads. */
export async function scanBoard(client:PhysicalSynthClient,found:Awaited<ReturnType<typeof scanBrowser>>,progress?:(text:string)=>void){
 const {tables,current}=found;
 const add=(crc:number,name:string)=>{crc>>>=0;let t=tables.get(crc);if(!t){t={crc,name,board:[],browserSounds:[],boardSounds:[],draft:false};tables.set(crc,t);}return t;};
 for(const medium of ['flash','sd'] as const){
  let rows;try{rows=await client.boardAssets(medium);}catch{continue;}
  for(const r of rows){if(r.kind!=='table')continue;if(isLegacyTable(r))add(r.crc,r.name).board.push({medium,id:r.id,factory:r.factory});else current.add(r.crc>>>0);}
 }
 let read=0;
 for(const medium of [1,2] as const){
  try{const state=await client.presetCatalog(0,wavetableGroup,medium);if(state.medium!==medium)continue;}catch{continue;}
  for(const folder of await client.presetFolders()){
   if(!folder.mask)continue;
   const base=wavetableGroup+folder.index*32,labels=new Map<number,DevicePresetLabel>();
   await client.browsePresetFolder(base,medium,()=>{},rows=>{for(const r of rows)labels.set(r.id,r.label);});
   for(let row=0;row<32;++row){
    if(!((folder.mask>>>row)&1))continue;
    const slot=base+row,label=labels.get(slot);if(!label)continue;
    try{
     const s=await client.storedBoardAssets(slot,medium),crc=s.tableCrc>>>0;progress?.(`Reading HexBoard sounds (${++read})…`);
     if(!crc||current.has(crc))continue;
     const name=s.names.table||factoryReplacement({crc})?.name||tables.get(crc)?.name||'Unnamed table';
     add(crc,name).boardSounds.push({slot,medium,label:{...label,folder:label.folder||folder.name},tableName:s.names.table});
    }catch{/* Unreadable: left as it is. */}
   }
  }
 }
 return found;
}

const sameName=(a:string,b:string)=>a.toLowerCase().replace(/\.[a-z0-9]+$/,'').replace(/[^a-z0-9]/g,'')===b.toLowerCase().replace(/[^a-z0-9]/g,'');
/** The added WAV a table's name matches, if any. */
export const matchOriginal=(t:LegacyTable,originals:Original[])=>originals.find(o=>sameName(o.name,t.name));

/** What replaces the table: the new factory table, its original WAV prepared
 * again (kept in this browser, or added now), or its old copy. */
export async function replacement(t:LegacyTable,original?:Original):Promise<Replacement>{
 const factory=factoryReplacement({id:t.browser?.id,crc:t.crc})??(t.board.some(b=>b.factory)?factoryReplacement({id:t.board[0].id}):undefined);
 if(factory){const asset=await getAsset(factory.id);if(asset)return {kind:'factory',asset};}
 const source=original?.bytes??t.browser?.source;
 if(source){
  const options=original?.options??t.browser?.options??{};
  const prepared=await prepareOffThread(source,options);
  const {tableAsset}=await import('../assets.ts');
  return {kind:'original',asset:tableAsset(t.name,prepared,t.browser?.collection),source,options,added:!!original};
 }
 if(t.browser)return {kind:'oldCopy',asset:convertLegacyTable(t.name,t.browser.data,t.browser.collection)};
 return {kind:'none'};
}

async function recall(client:PhysicalSynthClient,s:BoardSound){
 await client.presetCatalog(2,s.slot,s.medium);
 const p=await client.readSound(s.label.name);if(!isWavetablePreset(p))throw Error(`“${s.label.name}” is not a Wavetable sound.`);
 return p;
}
export interface UpdateResult {tables:number;browserSounds:number;boardSounds:number;left:string[];failed:string[]}
/** Replaces each table that has a replacement. `step` reports progress. */
export async function applyUpdate(rows:{table:LegacyTable;replacement:Replacement}[],client?:PhysicalSynthClient,step?:(text:string,done:number,total:number)=>void):Promise<UpdateResult>{
 const result:UpdateResult={tables:0,browserSounds:0,boardSounds:0,left:[],failed:[]};
 const total=rows.reduce((n,r)=>n+1+r.table.browserSounds.length+(client?r.table.boardSounds.length:0),0);let done=0;
 const tick=(text:string)=>step?.(text,done++,total);
 for(const {table:t,replacement:r} of rows){
  if(r.kind==='none'){result.left.push(t.name);continue;}
  const next=r.asset,ref={id:next.id,name:next.name,crc:next.crc};
  tick(`Storing ${t.name}…`);
  try{
   // The browser keeps the new table (with its WAV, to edit it later); factory tables come from Sync.
   if(r.kind!=='factory')await putAsset({...next,...(r.kind==='original'?{source:r.source,options:r.options}:{})} as Asset&Partial<StoredAsset>);
   for(const row of t.browserSounds){tick(`Saving ${row.preset.name}…`);await putLibraryPreset({...row,updated:Date.now(),preset:rebindTable(row.preset as WavetablePreset,ref)});++result.browserSounds;}
   if(t.draft){const d=readDraft();if(d&&tableCrc(d)===t.crc)localStorage.setItem(wavetableDraftKey,JSON.stringify(rebindTable(d,ref)));}
   if(client&&(t.board.length||t.boardSounds.length)){
    const factory=r.kind==='factory',media=new Set<Medium>([...t.board.map(b=>b.medium),...t.boardSounds.map(s=>s.medium===1?'flash' as const:'sd' as const)]);
    for(const medium of factory?['flash' as const]:media)await client.installBoardAsset(next,medium,factory);
    for(const s of t.boardSounds){
     tick(`Saving ${s.label.name} on the HexBoard…`);
     const p=rebindTable(await recall(client,s),ref);
     await client.loadWavetableSound(p);
     await client.saveDevicePreset(p,s.slot,{name:s.label.name,folder:s.label.folder,favorite:s.label.favorite},s.medium);
     ++result.boardSounds;
    }
    for(const b of t.board)await client.eraseBoardAsset(b.medium,b.id).catch(()=>undefined);
   }
   // Erased last: every sound that used the old copy now names the new one.
   if(t.browser&&isAssetId(t.browser.id))await removeAsset(t.browser.id);
   ++result.tables;
  }catch(error){result.failed.push(`${t.name}: ${error instanceof Error?error.message:String(error)}`);}
 }
 return result;
}
