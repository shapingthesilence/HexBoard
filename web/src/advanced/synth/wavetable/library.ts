// Prepared tables, kept in the shared asset library (../assets/store.ts) by
// identity. A table imported in this browser also keeps its original WAV and
// import settings here, for editing; those never leave the browser.
import {findAsset,getAsset,listAssets,putAsset} from '../assets/store.ts';
import {factoryAsset} from '../assets/factory.ts';
import {isAssetId,packAsset,tableAsset,type StoredAsset} from '../assets/assets.ts';
import {validateAsset,assetBytes,tableFormat,type TableOptions} from './prepare.mjs';
export interface TableRef {id:string;name:string;crc?:number}
export interface TableAsset extends TableRef {crc:number;prepared:Uint8Array;source?:Uint8Array;options:TableOptions}
const asTable=(a:StoredAsset):TableAsset=>({id:a.id,name:a.name,crc:a.crc,prepared:a.data,...(a.source?{source:a.source}:{}),options:a.options??{}});
/** The tables stored in this browser (factory tables are listed separately). */
export async function listTables():Promise<TableRef[]>{return (await listAssets('table')).filter(a=>a.descriptor===tableFormat).map(a=>({id:a.id,name:a.name,crc:a.crc}));}
/** A table by identity. `source` also fetches a factory table's original WAV, for editing its import settings. */
export async function getTable(id:string,source=false):Promise<TableAsset|undefined>{
 if(!isAssetId(id))return undefined;
 const a=source?await factoryAsset(id,true)??await getAsset(id):await getAsset(id);
 return a?.kind==='table'?asTable(a):undefined;
}
export async function tableReference(crc:number):Promise<TableRef|undefined>{const a=await findAsset('table',crc);return a&&{id:a.id,name:a.name,crc:a.crc};}
/** The table a sound uses: by identity, or by its patch's CRC for a sound saved before identities. */
export async function presetTable(crc:number,id?:string):Promise<TableAsset|undefined>{
 if(!crc)return undefined;
 if(isAssetId(id)){const a=await getTable(id!);return a?.crc===crc?a:undefined;}
 const a=await findAsset('table',crc);return a&&asTable(a);
}
/** Stores a prepared table under its identity; returns it as stored. */
export async function putTable(table:{name:string;prepared:Uint8Array;source?:Uint8Array;options?:TableOptions}):Promise<TableAsset>{
 const a=tableAsset(table.name,table.prepared);
 return asTable(await putAsset({...a,...(table.source?{source:table.source,options:table.options??{}}:{})}));
}
/** A table on its own, as a pack: the prepared table only. */
export function exportTable(a:TableAsset){return {format:'hexboard.pack.v1',name:a.name,sounds:[],assets:[packAsset(tableAsset(a.name,a.prepared))]};}
function bytes(value:unknown,limit:number){if(typeof value!=='string'||value.length>Math.ceil(limit/3)*4)throw Error('The table file is too large.');try{return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{throw Error('The table file contains invalid audio data.');}}
/** Reads a table file from before packs (format hexboard.table.v1), which also carried the original WAV. */
export function importTable(value:unknown):TableAsset{
 const a=value as Record<string,unknown>;if(!a||a.format!=='hexboard.table.v1')throw Error('This is not a HexBoard table file.');
 const prepared=bytes(a.prepared,assetBytes),crc=validateAsset(prepared),t=tableAsset(String(a.name??'Imported table'),prepared);
 return {id:t.id,name:t.name,crc,prepared,source:a.source===undefined?undefined:bytes(a.source,32*1024*1024),options:(a.options??{}) as TableOptions};
}
