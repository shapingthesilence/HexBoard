// This browser's asset library: every table and attack sample once, by
// identity. Factory assets come from Sync itself and are never stored here.
import {defaultDescriptor,validateAssetRecord,tableAsset,type Asset,type AssetKind,type StoredAsset} from './assets.ts';
import {factoryAsset,factoryAssets,findFactoryAsset} from './factory.ts';
const databaseName='hexboard.assets.v1';
const cache=new Map<string,StoredAsset>();
function remember(a:StoredAsset){cache.delete(a.id);if(cache.size>=8)cache.delete(cache.keys().next().value!);cache.set(a.id,a);}
function open(name:string,upgrade:(db:IDBDatabase)=>void):Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>upgrade(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('Could not open the sound asset library. Allow browser storage and retry.'));});
}
async function request<T>(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>IDBRequest<T>|void):Promise<T>{
 await (moved??=moveTables().catch(error=>{moved=undefined;throw error;}));
 return raw(mode,action);
}
async function raw<T>(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>IDBRequest<T>|void):Promise<T>{
 const db=await open(databaseName,db=>db.createObjectStore('assets',{keyPath:'id'}));
 try{return await new Promise<T>((resolve,reject)=>{const tx=db.transaction('assets',mode),r=action(tx.objectStore('assets'));let result:T;if(r)r.onsuccess=()=>{result=r.result;};tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(Error('The sound asset library could not be saved. Free some browser storage and retry.'));});}
 finally{db.close();}
}

// Development only (removed before launch): tables imported before the asset
// library lived in their own database under random ids. Copy each across by
// identity, keeping its WAV and import settings; the old database is kept.
const movedKey='hexboard.assets.tablesMoved';
let moved:Promise<void>|undefined;
async function moveTables(){
 try{if(localStorage.getItem(movedKey))return;}catch{return;}
 const old=await open('hexboard.wavetable.tables',db=>db.createObjectStore('tables',{keyPath:'id'}));
 let rows:{name:string;prepared:Uint8Array;source?:Uint8Array;options?:object}[];
 try{rows=await new Promise((resolve,reject)=>{const tx=old.transaction('tables','readonly'),r=tx.objectStore('tables').getAll();tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(Error('Could not read the earlier table library.'));});}
 finally{old.close();}
 // A copy of a factory table needs nothing stored: the factory one is the same bytes.
 const assets=rows.flatMap(row=>{try{const a=tableAsset(row.name,row.prepared);return factoryAssets.some(f=>f.id===a.id)?[]:[{...a,source:row.source,options:row.options,updated:Date.now()} as StoredAsset];}catch{return [];}});
 await raw('readwrite',store=>{for(const a of assets){const r=store.get(a.id);r.onsuccess=()=>{if(!r.result)store.put(a);};}});
 try{localStorage.setItem(movedKey,'1');}catch{/* Moving again only finds the same tables. */}
}

/** An asset by identity: a factory asset, or one stored in this browser. */
export async function getAsset(id:string):Promise<StoredAsset|undefined>{
 const factory=await factoryAsset(id);if(factory)return {...factory,updated:0};
 if(cache.has(id))return cache.get(id);
 const row=await request<StoredAsset|undefined>('readonly',s=>s.get(id));
 if(row){validateAssetRecord(row);remember(row);}
 return row;
}
export type AssetInfo=Omit<Asset,'data'>;
/** What an asset is, without fetching its audio: enough to name it in a sound or tell it is here. */
export async function assetInfo(id:string):Promise<AssetInfo|undefined>{
 const factory=factoryAssets.find(a=>a.id===id);if(factory)return {...factory,factory:true};
 const a=cache.get(id)??await request<StoredAsset|undefined>('readonly',s=>s.get(id));if(!a)return undefined;
 const {data:_,source:__,options:___,...info}=a;return info;
}
/** Like findAsset, without fetching a factory table's audio. */
export async function findAssetInfo(kind:AssetKind,crc:number,given?:number):Promise<AssetInfo|undefined>{
 if(!crc)return undefined;const descriptor=defaultDescriptor(kind,given);
 const factory=findFactoryAsset(kind,crc,descriptor);if(factory)return {...factory,factory:true};
 const a=(await listAssets(kind)).find(a=>a.crc===crc&&a.descriptor===descriptor);if(!a)return undefined;
 const {data:_,source:__,options:___,...info}=a;return info;
}
/** Every asset of a kind stored in this browser, without the factory ones. */
export async function listAssets(kind?:AssetKind):Promise<StoredAsset[]>{
 const rows=await request<StoredAsset[]>('readonly',s=>s.getAll());
 return rows.filter(a=>!kind||a.kind===kind).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
}
/** An asset with this CRC32 (and attack descriptor): for sounds that name
 * their assets only by the patch's words. Factory assets come first. */
export async function findAsset(kind:AssetKind,crc:number,given?:number):Promise<StoredAsset|undefined>{
 if(!crc)return undefined;const descriptor=defaultDescriptor(kind,given);
 const factory=findFactoryAsset(kind,crc,descriptor);if(factory)return getAsset(factory.id);
 return (await listAssets(kind)).find(a=>a.crc===crc&&a.descriptor===descriptor);
}
/** Stores the asset unless this browser already has it. An asset already here
 * keeps its name; a table gains the original WAV it lacked. Returns what is stored. */
export async function putAsset(asset:Asset&Partial<StoredAsset>):Promise<StoredAsset>{
 validateAssetRecord(asset);
 if(factoryAssets.some(a=>a.id===asset.id))return (await getAsset(asset.id))!;
 const {factory:_,...value}=asset,next:StoredAsset={...value,updated:asset.updated??Date.now()};
 let stored=next;
 await request('readwrite',s=>{const r=s.get(asset.id);r.onsuccess=()=>{const old=r.result as StoredAsset|undefined;stored=old?{...old,...(!old.source&&next.source?{source:next.source,options:next.options}:{})}:next;s.put(stored);};});
 remember(stored);return stored;
}
export async function renameAsset(id:string,name:string){
 const a=await getAsset(id);if(!a||a.factory)throw Error('Only your own assets can be renamed.');
 const next={...a,name:name.trim().slice(0,80)||a.name};await request('readwrite',s=>s.put(next));remember(next);return next;
}
export async function removeAsset(id:string){cache.delete(id);await request('readwrite',s=>s.delete(id));}
