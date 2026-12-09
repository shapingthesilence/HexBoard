import {describe,it,expect,vi,beforeEach} from 'vitest';
import {crc32} from '../../wavetable/prepare.mjs';
import {legacyTableBytes} from './legacy.ts';
import type {StoredAsset} from '../assets.ts';
import type {LibraryPreset} from '../../presetLibrary.ts';
import {factoryWavetablePresets} from '../factorySounds.ts';
import {P,tableCrc,type WavetablePreset} from '../../wavetableSchema.ts';

const stored=new Map<string,StoredAsset>(),library=new Map<string,LibraryPreset>(),log:string[]=[];
vi.mock('../store.ts',()=>({
 getAsset:async(id:string)=>stored.get(id),
 listAssets:async(kind?:string)=>[...stored.values()].filter(a=>!kind||a.kind===kind),
 putAsset:async(a:StoredAsset)=>{log.push(`put ${a.name}`);stored.set(a.id,a);return a;},
 removeAsset:async(id:string)=>{log.push(`remove ${stored.get(id)?.name}`);stored.delete(id);},
}));
vi.mock('../../presetLibrary.ts',async()=>({
 isWavetablePreset:(p:{format:string})=>p.format.startsWith('hexboard.wavetable.'),
 readLibrary:async()=>[...library.values()],
 putLibraryPreset:async(e:LibraryPreset)=>{log.push(`save ${e.preset.name}`);library.set(e.id,e);},
}));
const {scanBrowser,replacement,applyUpdate}=await import('./plan.ts');

function hwt1(seed:number){
 const bits=[10,10,9,9,8,8,7,7,6,6,5,5,5,5,5,5,5],out=new Uint8Array(legacyTableBytes),v=new DataView(out.buffer);let at=32;
 for(const b of bits)for(let f=0;f<16;f++){const n=1<<b;for(let i=0;i<=n;i++){v.setInt16(at,Math.round(9000*Math.sin(2*Math.PI*(i%n)*seed/n)),true);at+=2;}}
 const crc=crc32(out.subarray(32));[0x31545748,1,legacyTableBytes-32,crc,16,17,0,0].forEach((w,i)=>v.setUint32(4*i,w,true));return {bytes:out,crc};
}
function oldAsset(name:string,seed:number):StoredAsset{const {bytes,crc}=hwt1(seed);return {id:`${seed}`.padStart(32,'0'),kind:'table',name,crc,descriptor:0,data:bytes,updated:1};}
function sound(name:string,crc:number):LibraryPreset{
 const p=structuredClone(factoryWavetablePresets[0]) as WavetablePreset;p.parameters[P.TableLow]=crc&0xffff;p.parameters[P.TableHigh]=crc>>>16;
 return {id:name,folder:'Mine',favorite:false,updated:1,preset:{...p,name,table:{id:'0'.repeat(31)+'1',name:'x'}}};
}
beforeEach(()=>{stored.clear();library.clear();log.length=0;});

describe('Updating tables to HWT2 (development only)',()=>{
 it('finds old tables and their sounds in this browser, and replaces each before erasing it',async()=>{
  const a=oldAsset('Shimmer',3),b=oldAsset('Grit',5);stored.set(a.id,a);stored.set(b.id,b);
  for(const s of [sound('One',a.crc),sound('Two',a.crc),sound('Three',b.crc)])library.set(s.id,s);
  const {tables}=await scanBrowser();expect([...tables.values()].map(t=>[t.name,t.browserSounds.length])).toEqual([['Shimmer',2],['Grit',1]]);
  const rows=await Promise.all([...tables.values()].map(async table=>({table,replacement:await replacement(table)})));
  expect(rows.map(r=>r.replacement.kind)).toEqual(['oldCopy','oldCopy']);
  const result=await applyUpdate(rows);
  expect(result).toMatchObject({tables:2,browserSounds:3,left:[],failed:[]});
  expect(log).toEqual(['put Shimmer','save One','save Two','remove Shimmer','put Grit','save Three','remove Grit']);
  const next=[...stored.values()];expect(next.map(x=>[x.name,x.descriptor])).toEqual([["Shimmer",2],["Grit",2]]);
  for(const id of ['One','Two','Three'])expect(next.some(x=>x.crc===tableCrc(library.get(id)!.preset as WavetablePreset))).toBe(true);
 });
 it('prepares a table again from its original WAV when it has one, and leaves a table nothing replaces',async()=>{
  const wav=new Uint8Array(44+2048*4),v=new DataView(wav.buffer),text=(at:number,s:string)=>[...s].forEach((c,i)=>wav[at+i]=c.charCodeAt(0));
  text(0,'RIFF');v.setUint32(4,wav.length-8,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,3,true);v.setUint16(22,1,true);v.setUint32(24,44100,true);v.setUint32(28,176400,true);v.setUint16(32,4,true);v.setUint16(34,32,true);text(36,'data');v.setUint32(40,2048*4,true);
  for(let i=0;i<2048;i++)v.setFloat32(44+4*i,.5*Math.sin(2*Math.PI*i/2048)+.1*Math.sin(2*Math.PI*300*i/2048),true);
  const a={...oldAsset('Bright',7),source:wav,options:{frameSize:2048}};stored.set(a.id,a);
  const r=await replacement({crc:a.crc,name:a.name,browser:a,board:[],browserSounds:[],boardSounds:[],draft:false});
  expect(r.kind).toBe('original');
  const none=await replacement({crc:1234,name:'Gone',board:[{medium:'sd',id:'c'.repeat(32),factory:false}],browserSounds:[],boardSounds:[],draft:false});
  expect(none.kind).toBe('none');
  const result=await applyUpdate([{table:{crc:1234,name:'Gone',board:[],browserSounds:[],boardSounds:[],draft:false},replacement:none}]);
  expect(result.left).toEqual(['Gone']);expect(log).toEqual([]);
 });
});
