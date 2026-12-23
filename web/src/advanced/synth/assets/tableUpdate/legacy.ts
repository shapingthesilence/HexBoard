// Development only, removed once the producer's sounds use HWT2 tables: the
// pieces Sync needs to recognise tables prepared before HWT2 (HWT1: 17 copies,
// 256 harmonics on top, 134,720 bytes) and to replace them.
//
// A table is best prepared again from its original WAV. When none is left,
// its old copy still holds every harmonic the brightest HWT1 copy kept, so it
// can stand in as the source: the sound stays as it was, without the new top
// half octave.
import legacyFactory from './legacy-factory-tables.json';
import {factoryTables} from '../../wavetable/factory.ts';
import {crc32,prepareTable,type TableOptions} from '../../wavetable/prepare.mjs';
import {tableAsset,type Asset} from '../assets.ts';
import {P,tableCrc,type WavetablePreset} from '../../wavetableSchema.ts';

export const legacyTableBytes=134720,legacyDescriptor=0;
const legacyBits=[10,10,9,9,8,8,7,7,6,6,5,5,5,5,5,5,5],legacyPayload=legacyBits.reduce((n,b)=>n+16*((1<<b)+1)*2,0);

/** True for a whole, intact HWT1 file. */
export function isLegacyTableBytes(bytes:Uint8Array){
 if(!(bytes instanceof Uint8Array)||bytes.length!==legacyTableBytes)return false;
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 return v.getUint32(0,true)===0x31545748&&v.getUint32(4,true)===1&&v.getUint32(8,true)===legacyPayload&&v.getUint32(20,true)===17&&crc32(bytes.subarray(32))===v.getUint32(12,true);
}
/** A record (browser, pack or board index) that names an HWT1 table. */
export const isLegacyTable=(a:{kind:string;descriptor:number})=>a.kind==='table'&&a.descriptor===legacyDescriptor;

const legacyRows=legacyFactory as {id:string;name:string;file:string;crc:number}[];
const factoryRows=factoryTables as {id:string;name:string;file:string;crc:number;options:TableOptions}[];
/** The factory table that replaces an HWT1 factory table, found by its old identity or CRC32. */
export function factoryReplacement(old:{id?:string;crc?:number}){
 const row=legacyRows.find(r=>r.id===old.id||(old.crc!==undefined&&r.crc===old.crc>>>0));
 return row&&factoryRows.find(r=>r.file===row.file);
}
export const isLegacyFactoryCrc=(crc:number)=>legacyRows.some(r=>r.crc===crc>>>0);

/** The brightest HWT1 copy's 16 frames as a 32-bit float WAV of 1,024-sample frames. */
export function legacySource(bytes:Uint8Array){
 if(!isLegacyTableBytes(bytes))throw Error('This is not a table from the earlier format.');
 const frames=16,size=1024,data=frames*size*4,out=new Uint8Array(44+data),v=new DataView(out.buffer),pcm=new DataView(bytes.buffer,bytes.byteOffset+32,bytes.byteLength-32);
 const text=(at:number,s:string)=>[...s].forEach((c,i)=>out[at+i]=c.charCodeAt(0));
 text(0,'RIFF');v.setUint32(4,out.length-8,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,3,true);v.setUint16(22,1,true);
 v.setUint32(24,44100,true);v.setUint32(28,44100*4,true);v.setUint16(32,4,true);v.setUint16(34,32,true);text(36,'data');v.setUint32(40,data,true);
 for(let f=0;f<frames;++f)for(let i=0;i<size;++i)v.setFloat32(44+4*(f*size+i),pcm.getInt16(2*(f*(size+1)+i),true)/32768,true);
 return out;
}
export const legacySourceOptions:TableOptions={frameSize:1024,reduction:'nearest',normalization:'table'};
/** An HWT2 table made from an HWT1 table's own audio: it plays as before. */
export function convertLegacyTable(name:string,bytes:Uint8Array,collection?:string):Asset{
 return tableAsset(name,prepareTable(legacySource(bytes),legacySourceOptions).bytes,collection);
}

/** The sound with its table words and reference moved to `table`. */
export function rebindTable(sound:WavetablePreset,table:{id:string;name:string;crc:number}):WavetablePreset{
 const parameters=[...sound.parameters];parameters[P.TableLow]=table.crc&0xffff;parameters[P.TableHigh]=table.crc>>>16;
 return {...sound,parameters,table:{id:table.id,name:sound.table?.name??table.name}};
}
export const usesTable=(sound:WavetablePreset,crc:number)=>tableCrc(sound)===crc>>>0;
