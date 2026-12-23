import {describe,it,expect,vi} from 'vitest';
import {crc32,fft,validateAsset} from '../../wavetable/prepare.mjs';
import {convertLegacyTable,factoryReplacement,isLegacyTable,isLegacyTableBytes,legacyTableBytes,rebindTable} from './legacy.ts';
import legacyFactory from './legacy-factory-tables.json';
import {factoryTables} from '../../wavetable/factory.ts';
import {factoryWavetablePresets} from '../factorySounds.ts';
import {P,tableCrc,type WavetablePreset} from '../../wavetableSchema.ts';

vi.mock('../store.ts',()=>({getAsset:async()=>undefined,assetInfo:async()=>undefined,findAssetInfo:async()=>undefined,putAsset:async(a:unknown)=>a}));
const {readSoundFile}=await import('../pack.ts');

/** An HWT1 table: 17 copies, each frame a fundamental and a second harmonic that grows across the frames. */
function hwt1(){
 const bits=[10,10,9,9,8,8,7,7,6,6,5,5,5,5,5,5,5],out=new Uint8Array(legacyTableBytes),v=new DataView(out.buffer);let at=32;
 for(const b of bits)for(let f=0;f<16;f++){const n=1<<b;for(let i=0;i<=n;i++){const x=2*Math.PI*(i%n)/n;v.setInt16(at,Math.round(20000*Math.sin(x)+600*f*Math.sin(2*x)),true);at+=2;}}
 const crc=crc32(out.subarray(32));[0x31545748,1,legacyTableBytes-32,crc,16,17,0,0].forEach((w,i)=>v.setUint32(4*i,w,true));
 return {bytes:out,crc};
}
const harmonics=(bytes:Uint8Array,frame:number)=>{const v=new DataView(bytes.buffer,bytes.byteOffset),re=Float64Array.from({length:1024},(_,i)=>v.getInt16(32+2*(frame*1025+i),true)),im=new Float64Array(1024);fft(re,im);return [1,2].map(h=>Math.hypot(re[h],im[h]));};

describe('Tables from before HWT2 (development only)',()=>{
 it('recognises an HWT1 table and its records',()=>{
  const {bytes}=hwt1();expect(isLegacyTableBytes(bytes)).toBe(true);
  const bad=bytes.slice();bad[100]^=1;expect(isLegacyTableBytes(bad)).toBe(false);
  expect(isLegacyTable({kind:'table',descriptor:0})).toBe(true);expect(isLegacyTable({kind:'table',descriptor:2})).toBe(false);expect(isLegacyTable({kind:'attack',descriptor:0})).toBe(false);
 });
 it('rebuilds an HWT2 table from the old copy that sounds as it did',()=>{
  const {bytes}=hwt1(),next=convertLegacyTable('Old',bytes);
  expect(validateAsset(next.data)).toBe(next.crc);expect(next.descriptor).toBe(2);expect(next.data.length).toBe(174688);
  for(const f of [0,7,15]){const [a1,a2]=harmonics(bytes,f),[b1,b2]=harmonics(next.data,f);expect(b2/b1).toBeCloseTo(a2/a1,3);}
 });
 it('maps every HWT1 factory table to its new version by identity or CRC32',()=>{
  for(const old of legacyFactory as {id:string;crc:number;file:string}[]){
   const byId=factoryReplacement({id:old.id}),byCrc=factoryReplacement({crc:old.crc});
   expect(byId).toBeDefined();expect(byCrc).toBe(byId);expect(byId!.file).toBe(old.file);expect(byId!.crc).not.toBe(old.crc);
  }
  // Tables added since HWT2 have no earlier version to replace.
  const legacyFiles=new Set((legacyFactory as {file:string}[]).map(r=>r.file));
  expect((factoryTables as {file:string}[]).filter(t=>legacyFiles.has(t.file)).length).toBe(legacyFiles.size);
 });
 it('moves a sound to a new table and keeps its other words',()=>{
  const sound=structuredClone(factoryWavetablePresets.find(p=>tableCrc(p as WavetablePreset))!) as WavetablePreset,next={id:'a'.repeat(32),name:'New',crc:0x12345678};
  const moved=rebindTable(sound,next);expect(tableCrc(moved)).toBe(0x12345678);expect(moved.table).toEqual({id:next.id,name:sound.table!.name});
  expect(moved.parameters.filter((_,i)=>i!==P.TableLow&&i!==P.TableHigh)).toEqual(sound.parameters.filter((_,i)=>i!==P.TableLow&&i!==P.TableHigh));
 });
 it('imports a pack exported before HWT2, moving its sounds to the rebuilt table',()=>{
  const {bytes,crc}=hwt1(),base=structuredClone(factoryWavetablePresets.find(p=>tableCrc(p as WavetablePreset))!) as WavetablePreset;
  base.parameters[P.TableLow]=crc&0xffff;base.parameters[P.TableHigh]=crc>>>16;
  const data=btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
  const file=readSoundFile({format:'hexboard.pack.v1',name:'Old pack',sounds:[{folder:'Mine',sound:{...base,table:{id:'b'.repeat(32),name:'Old'}}}],assets:[{kind:'table',id:'b'.repeat(32),name:'Old',crc,descriptor:0,data}]});
  expect(file.assets).toHaveLength(1);expect(file.assets[0].descriptor).toBe(2);
  expect(tableCrc(file.sounds[0].sound as WavetablePreset)).toBe(file.assets[0].crc);expect((file.sounds[0].sound as WavetablePreset).table?.id).toBe(file.assets[0].id);
 });
});
