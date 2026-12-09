// The board's asset index records (Advanced src/update/asset_index.h): 96
// bytes, little-endian, with a CRC32 over the first 92.
import {crc32} from '../wavetable/prepare.mjs';
import type {Asset,AssetKind} from './assets.ts';
export const recordBytes=96,nameBytes=40,collectionBytes=28;
export const kindCode:Record<AssetKind,number>={table:1,attack:2};
/** What the board's rewrite reported (AssetIndex::Change). */
export const BoardChange={Done:0,Failed:1,Full:2,Conflict:3,Missing:4} as const;
export interface BoardAsset {kind:AssetKind;id:string;name:string;collection?:string;factory:boolean;crc:number;descriptor:number}
const hex=(b:Uint8Array)=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
function text(bytes:Uint8Array,value:string){
 // Whole characters only, leaving room for the terminating zero.
 let encoded=new TextEncoder().encode(value);
 while(encoded.length>bytes.length-1){value=value.slice(0,-1);encoded=new TextEncoder().encode(value);}
 bytes.set(encoded);
}
function readText(bytes:Uint8Array){const end=bytes.indexOf(0);if(end<0)throw Error('Invalid asset name from the HexBoard.');return new TextDecoder().decode(bytes.subarray(0,end));}
export function encodeRecord(a:Pick<Asset,'kind'|'id'|'name'|'collection'|'crc'|'descriptor'>,factory=false):Uint8Array{
 const out=new Uint8Array(recordBytes),v=new DataView(out.buffer);
 out[0]=kindCode[a.kind];out[1]=factory?1:0;v.setUint16(2,a.descriptor,true);v.setUint32(4,a.crc>>>0,true);
 for(let i=0;i<16;++i)out[8+i]=parseInt(a.id.slice(2*i,2*i+2),16);
 text(out.subarray(24,24+nameBytes),a.name);if(a.collection)text(out.subarray(64,64+collectionBytes),a.collection);
 v.setUint32(92,crc32(out.subarray(0,92)),true);return out;
}
export function decodeRecord(bytes:Uint8Array):BoardAsset{
 if(bytes.length!==recordBytes)throw Error('Invalid asset record from the HexBoard.');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(v.getUint32(92,true)!==crc32(bytes.subarray(0,92))||(bytes[0]!==1&&bytes[0]!==2)||bytes[1]>1)throw Error('Invalid asset record from the HexBoard.');
 const collection=readText(bytes.subarray(64,64+collectionBytes));
 return {kind:bytes[0]===1?'table':'attack',id:hex(bytes.subarray(8,24)),name:readText(bytes.subarray(24,24+nameBytes)),...(collection?{collection}:{}),factory:bytes[1]===1,crc:v.getUint32(4,true),descriptor:v.getUint16(2,true)};
}
export const idBytes=(id:string)=>Uint8Array.from({length:16},(_,i)=>parseInt(id.slice(2*i,2*i+2),16));
