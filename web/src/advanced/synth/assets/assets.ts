// Shared sound assets: prepared wavetables and attack samples, each kept once
// and named by its content (see identity.mjs and Advanced
// docs/asset-library-plan.md). Sounds refer to them by {id, name}.
import {assetId,isAssetId,pcmBytes,pcmFrames} from './identity.mjs';
import {crc32,validateAsset,assetBytes,tableFormat,type TableOptions} from '../wavetable/prepare.mjs';
import {attackDescriptor,attackEncoding,attackWordCount,maxAttackWords,validAttackDescriptor,validateAttack,type AttackEncoding,type AttackSample} from '../wavetableAttack.ts';
export {assetId,isAssetId};
export {tableFormat};
/** The descriptor an asset of this kind has when none is given: tables carry their format. */
export const defaultDescriptor=(kind:AssetKind,descriptor?:number)=>descriptor??(kind==='table'?tableFormat:0);
export type AssetKind='table'|'attack';
export interface AssetRef {id:string;name:string}
/** `data` is the whole HWT2 file for a table and signed 16-bit little-endian
 * PCM for an attack. `descriptor` is the table format (2) for a table and the attack's encoding
 * and word count (the patch's AttackFrames word) for an attack. */
export interface Asset {id:string;kind:AssetKind;name:string;collection?:string;factory?:boolean;crc:number;descriptor:number;data:Uint8Array}
/** What this browser keeps: a table imported here also keeps its original WAV
 * and import settings for editing. Those never leave the browser. */
export interface StoredAsset extends Asset {source?:Uint8Array;options?:TableOptions;updated:number}
export const maxAssetName=80;
const text=(value:unknown,limit:number)=>typeof value==='string'&&value.trim().length>0&&value.length<=limit;
export function assetName(value:string){return value.trim().slice(0,maxAssetName)||'Untitled';}
/** Throws unless the asset is whole and its identity matches its bytes. */
export function validateAssetRecord<T extends Asset>(a:T):T{
 if(!a||(a.kind!=='table'&&a.kind!=='attack')||!text(a.name,maxAssetName)||(a.collection!==undefined&&!text(a.collection,maxAssetName))||!(a.data instanceof Uint8Array)||!Number.isInteger(a.crc)||!Number.isInteger(a.descriptor))throw Error('Invalid sound asset.');
 if(a.kind==='table'){
  // Development only (removed with the table update): HWT1 tables wait for TableUpdate.tsx.
  if(a.descriptor===0)throw Error(`The table “${a.name}” was prepared for earlier HexBoard firmware. Update tables in the Wavetable editor to use it.`);
  if(a.descriptor!==tableFormat||a.data.length!==assetBytes||validateAsset(a.data)!==a.crc)throw Error(`The table “${a.name}” is damaged.`);}
 else{
  if(!a.descriptor||!validAttackDescriptor(a.descriptor)||a.data.length!==attackWordCount(a.descriptor)*2||crc32(a.data)!==a.crc)throw Error(`The attack sample “${a.name}” is damaged.`);
  validateAttack({name:a.name,frames:pcmFrames(a.data),encoding:attackEncoding(a.descriptor) as AttackEncoding});
 }
 if(a.id!==assetId(a.kind,a.descriptor,a.data))throw Error(`“${a.name}” does not match its identity.`);
 return a;
}
export function tableAsset(name:string,data:Uint8Array,collection?:string):Asset{
 const crc=validateAsset(data);return {id:assetId('table',tableFormat,data),kind:'table',name:assetName(name),...(collection?{collection}:{}),crc,descriptor:tableFormat,data};
}
export function attackAsset(sample:AttackSample,collection?:string):Asset{
 const a=validateAttack(sample)!,data=pcmBytes(a.frames),descriptor=attackDescriptor(a);
 return {id:assetId('attack',descriptor,data),kind:'attack',name:assetName(a.name),...(collection?{collection}:{}),crc:crc32(data),descriptor,data};
}
export function attackSample(a:Asset):AttackSample{
 const encoding=attackEncoding(a.descriptor) as AttackEncoding;
 return {id:a.id,name:a.name,frames:pcmFrames(a.data),...(encoding?{encoding}:{})};
}
export {attackId} from '../wavetableAttack.ts';

function base64(bytes:Uint8Array){let out='';for(let at=0;at<bytes.length;at+=8192)out+=String.fromCharCode(...bytes.subarray(at,at+8192));return btoa(out);}
function unbase64(value:unknown,limit:number){
 if(typeof value!=='string'||value.length>Math.ceil(limit/3)*4)throw Error('An asset in this file is too large.');
 try{return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{throw Error('An asset in this file contains invalid data.');}
}
/** An asset as a pack carries it: the prepared bytes and nothing else. */
export interface PackAsset {kind:AssetKind;id:string;name:string;collection?:string;crc:number;descriptor:number;data:string}
export function packAsset(a:Asset):PackAsset{return {kind:a.kind,id:a.id,name:a.name,...(a.collection?{collection:a.collection}:{}),crc:a.crc,descriptor:a.descriptor,data:base64(a.data)};}
export function unpackAsset(value:unknown):Asset{
 const v=value as Partial<PackAsset>;if(!v||typeof v!=='object')throw Error('Invalid asset in this file.');
 const kind=v.kind;if(kind!=='table'&&kind!=='attack')throw Error('This file has an asset of an unknown kind.');
 if(!isAssetId(v.id))throw Error('An asset in this file has no identity.');
 return validateAssetRecord({id:v.id!,kind,name:assetName(String(v.name??'')),...(typeof v.collection==='string'&&v.collection.trim()?{collection:v.collection.trim().slice(0,maxAssetName)}:{}),crc:Number(v.crc),descriptor:Number(v.descriptor),data:unbase64(v.data,kind==='table'?assetBytes:2*maxAttackWords)});
}
