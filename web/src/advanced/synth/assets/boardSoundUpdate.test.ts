import {describe,it,expect} from 'vitest';
import {updateBoardSounds} from './boardSoundUpdate.ts';
import type {PhysicalSynthClient} from '../client.ts';

describe('HexBoard sound update',()=>{
 const board=(state:string,broken:number[]=[])=>{
  const calls:string[]=[];let medium=0,base=0;
  const folders:Record<string,{index:number;name:string;mask:number}[]>={'1:0':[{index:0,name:'',mask:0}],'1:3072':[{index:2,name:'Keys',mask:0b101}],'2:0':[{index:0,name:'Strings',mask:1}]};
  const client={
   status:async()=>({state,instrument:7}),stopAndWait:async()=>{calls.push('stop');},start:async(i:number)=>{calls.push(`start ${i}`);},
   // The card holds Physical Strings sounds only: its Wavetable folders cannot be read.
   presetCatalog:async(action:number,slot:number,m:number)=>{
    if(action===0){if(m===2&&slot===3072)throw Error('no folder');medium=m;base=slot;return {medium:m};}
    if(broken.includes(slot))throw Error('Preset operation failed.');calls.push(`${action} ${m}:${slot}`);return {medium:m};},
   presetFolders:async()=>folders[`${medium}:${base}`],
   browsePresetFolder:async(at:number,_m:number,_p:unknown,names:(rows:unknown[])=>void)=>{const f=folders[`${medium}:${base}`].find(x=>base+x.index*32===at)!;names([0,1,2].filter(r=>(f.mask>>r)&1).map(r=>({id:at+r,label:{name:`Sound ${at+r}`}})));},
  } as unknown as PhysicalSynthClient;
  return {client,calls};
 };
 it('updates every sound of both engines on both media, and plays again',async()=>{
  const {client,calls}=board('playing'),seen:string[]=[];
  expect(await updateBoardSounds(client,label=>seen.push(label))).toEqual({updated:3,failed:[]});
  expect(calls).toEqual(['stop','9 1:3136','9 1:3138','9 2:0','start 7']);expect(seen).toContain('Updating “Sound 3138”');
 });
 it('names a sound it could not update and goes on; a stopped synth stays stopped',async()=>{
  const {client,calls}=board('stopped',[3136]);
  expect(await updateBoardSounds(client)).toEqual({updated:2,failed:['Sound 3136']});expect(calls).toEqual(['9 1:3138','9 2:0']);
 });
});
