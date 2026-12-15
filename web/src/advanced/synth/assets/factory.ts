// Factory assets ship with Sync: the default tables (fetched when used), the
// default attack recordings, and the attacks carried by the factory sounds.
// Packs refer to them by identity and never carry their audio.
import tables from '../wavetable/factory.json';
import recordings from '../attack-samples/factory-attacks.json';
import factoryPack from './factory-wavetable-pack.json';
import {validateAsset,tableFormat,type TableOptions} from '../wavetable/prepare.mjs';
import {attackAsset,defaultDescriptor,unpackAsset,type Asset,type AssetKind,type StoredAsset} from './assets.ts';
import type {AttackEncoding} from '../wavetableAttack.ts';
export interface FactoryAssetRow {id:string;kind:AssetKind;name:string;collection?:string;crc:number;descriptor:number}
const tableRows=tables as {id:string;name:string;group:string;crc:number;file:string;source:string|null;options:object}[];
const attacks:Asset[]=[
 ...(recordings as {name:string;frames:number[];encoding:number;source:{collection?:string}}[]).map(r=>attackAsset({name:r.name,frames:r.frames,encoding:r.encoding as AttackEncoding},r.source.collection)),
 ...(factoryPack as {assets:unknown[]}).assets.map(unpackAsset).filter(a=>a.kind==='attack')
].map(a=>({...a,factory:true}));
/** Every factory asset, without its audio. */
export const factoryAssets:FactoryAssetRow[]=[
 ...tableRows.map(t=>({id:t.id,kind:'table' as const,name:t.name,collection:t.group,crc:t.crc,descriptor:tableFormat})),
 ...attacks.map(({data:_,...a})=>a)
].filter((a,i,all)=>all.findIndex(b=>b.id===a.id)===i);
/** A factory table whose original WAV ships with Sync, so its import settings can be edited. */
export const hasFactorySource=(id:string|undefined)=>!!id&&tableRows.some(t=>t.id===id&&!!t.source);
export const isFactoryAsset=(id:string|undefined)=>!!id&&factoryAssets.some(a=>a.id===id);
/** A factory attack recording (Attack Layers), as opposed to a clip the factory
 * pack carries. Clips stay factory assets so sounds that name them still play. */
const recordingIds=new Set(attacks.filter(a=>a.collection!=='Factory sounds').map(a=>a.id));
export const isFactoryRecording=(id:string|undefined)=>!!id&&recordingIds.has(id);
/** Factory assets a board needs and the library lists: every table and
 * recording, and the clips a default sound still plays. Earlier clips stay
 * resolvable by identity but are not installed or listed. */
export const currentFactoryAssets=():FactoryAssetRow[]=>{
 const played=new Set((factoryPack as {sounds:{sound:{attack?:{id?:string}}}[]}).sounds.map(r=>r.sound.attack?.id).filter(Boolean));
 return factoryAssets.filter(a=>a.kind==='table'||recordingIds.has(a.id)||played.has(a.id));
};
export function findFactoryAsset(kind:AssetKind,crc:number,descriptor?:number){const d=defaultDescriptor(kind,descriptor);return factoryAssets.find(a=>a.kind===kind&&a.crc===crc&&a.descriptor===d);}
const fetched=new Map<string,Promise<StoredAsset>>();
async function fetchTable(row:typeof tableRows[number],source:boolean):Promise<StoredAsset>{
 const base=`${import.meta.env.BASE_URL}advanced-wavetables/${row.file}`;
 // A table that arrived prepared has no WAV to fetch.
 const responses=await Promise.all([fetch(`${base}.hwt`),...(source&&row.source?[fetch(`${base}.wav`)]:[])]);
 if(responses.some(r=>!r.ok))throw Error('Could not load the default table. Check your connection and retry.');
 const [data,wav]=await Promise.all(responses.map(async r=>new Uint8Array(await r.arrayBuffer())));
 if(validateAsset(data)!==row.crc)throw Error('The default table failed its integrity check. Reload Sync and retry.');
 return {id:row.id,kind:'table',name:row.name,collection:row.group,factory:true,crc:row.crc,descriptor:tableFormat,data,...(wav?{source:wav,options:row.options as TableOptions}:{}),updated:0};
}
/** A factory asset with its audio. `source` also fetches a table's original WAV, for editing its import settings. */
export async function factoryAsset(id:string,source=false):Promise<StoredAsset|undefined>{
 const attack=attacks.find(a=>a.id===id);if(attack)return {...attack,updated:0};
 const row=tableRows.find(t=>t.id===id);if(!row)return undefined;
 const key=`${id}${source?'+source':''}`;
 let pending=fetched.get(key);if(!pending){pending=fetchTable(row,source);fetched.set(key,pending);pending.catch(()=>fetched.delete(key));}
 return pending;
}
