import type {Patch} from './prepare.mjs';

// One autosaved working draft per sampler target, kept in this browser only.
export interface SamplerDraft {id:'advanced'|'classic';patch:Patch;template:string;savedAt:string}

let database:Promise<IDBDatabase>|undefined;
function open(){
 database??=new Promise((resolve,reject)=>{
  const request=indexedDB.open('hexboard-sampler-drafts-v1',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('drafts',{keyPath:'id'});
  request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();database=undefined;};resolve(request.result);};
  request.onerror=()=>{database=undefined;reject(request.error);};
  request.onblocked=()=>{database=undefined;reject(new Error('Close other HexBoard tabs to restore the sampler draft.'));};
 });
 return database;
}
// A large sound's audio is more than a browser will store as one record (about 127 MB), so each
// recording's audio is a record of its own beside the draft, and only recordings whose audio
// changed are written again.
interface StoredDraft extends SamplerDraft {parts?:number}
interface StoredAudio {id:string;channels:Float32Array[]}
const audioKey=(id:string,index:number)=>`${id}/audio/${String(index).padStart(5,'0')}`;
/** The draft without its audio, and the audio of each recording apart. */
export function splitDraft(id:SamplerDraft['id'],patch:Patch,template:string,savedAt=new Date().toISOString()){
 const head:StoredDraft={id,patch:{...patch,preparedSource:undefined,assets:patch.assets.map(a=>({...a,channels:[]}))},template,savedAt,parts:patch.assets.length};
 return {head,audio:patch.assets.map((a,index)=>({id:audioKey(id,index),channels:a.channels}) satisfies StoredAudio)};
}
/** The draft put back together. A draft stored before audio was kept apart is already whole. */
export function joinDraft(head:StoredDraft,audio:(StoredAudio|undefined)[]):SamplerDraft|undefined{
 if(head.parts===undefined)return head;
 if(audio.length<head.parts||audio.slice(0,head.parts).some(part=>!part))return undefined;
 const {parts,...draft}=head;
 return {...draft,patch:{...head.patch,assets:head.patch.assets.map((a,index)=>({...a,channels:audio[index]!.channels}))}};
}
// The audio last written or read for each record, to tell what has not changed.
const kept=new Map<string,Float32Array[]>();
const same=(a:Float32Array[]|undefined,b:Float32Array[])=>!!a&&a.length===b.length&&a.every((channel,i)=>channel===b[i]);
async function transaction<T>(mode:IDBTransactionMode,work:(store:IDBObjectStore)=>()=>T):Promise<T>{
 const db=await open();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('drafts',mode),result=work(tx.objectStore('drafts'));
  tx.oncomplete=()=>resolve(result());
  tx.onerror=tx.onabort=()=>reject(tx.error??new Error('Draft storage failed.'));
 });
}
const allAudio=(id:string)=>IDBKeyRange.bound(`${id}/audio/`,`${id}/audio/~`);
export const samplerDrafts={
 async load(id:SamplerDraft['id']):Promise<SamplerDraft|undefined>{
  const stored=await transaction('readonly',store=>{const head=store.get(id),audio=store.getAll(allAudio(id));return ()=>({head:head.result as StoredDraft|undefined,audio:audio.result as StoredAudio[]});});
  if(!stored.head)return undefined;
  const draft=joinDraft(stored.head,stored.audio);
  if(draft&&stored.head.parts!==undefined)stored.audio.forEach(part=>kept.set(part.id,part.channels));
  return draft;
 },
 async save(id:SamplerDraft['id'],patch:Patch,template:string){
  const {head,audio}=splitDraft(id,patch,template),changed=audio.filter(part=>!same(kept.get(part.id),part.channels));
  await transaction('readwrite',store=>{
   for(const part of changed)store.put(part);
   store.delete(IDBKeyRange.bound(audioKey(id,audio.length),`${id}/audio/~`));
   store.put(head);
   return ()=>undefined;
  });
  for(const part of changed)kept.set(part.id,part.channels);
  for(const key of [...kept.keys()])if(key.startsWith(`${id}/audio/`)&&key>=audioKey(id,audio.length))kept.delete(key);
 },
 async remove(id:SamplerDraft['id']){
  await transaction('readwrite',store=>{store.delete(id);store.delete(allAudio(id));return ()=>undefined;});
  for(const key of [...kept.keys()])if(key.startsWith(`${id}/audio/`))kept.delete(key);
 },
};
/** A draft is worth keeping once it holds audio. */
export const draftWorthSaving=(patch:Patch)=>patch.assets.length>0;
