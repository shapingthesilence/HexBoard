import {describe,it,expect} from 'vitest';
import {attackKey,boardAssetUse} from './boardUse.ts';
import {initialWavetable,P} from '../wavetableSchema.ts';
import type {PhysicalSynthClient} from '../client.ts';

describe('HexBoard asset use',()=>{
 it('counts every stored Wavetable sound on both media and the held one; an unreadable card is skipped',async()=>{
  const held=initialWavetable();held.parameters[P.TableLow]=0x5555;
  const stored:Record<string,{tableCrc:number;attackFrames:number;attackCrc:number}>={
   '1:3072':{tableCrc:0x1111,attackFrames:0x4000|800,attackCrc:0xaaaa},
   '1:3105':{tableCrc:0,attackFrames:0,attackCrc:0},
   '2:3104':{tableCrc:0x2222,attackFrames:0x8000|900,attackCrc:0xbbbb},
  };
  let medium=0;
  const client={
   presetCatalog:async(_action:number,_slot:number,m:number)=>{medium=m;return {medium:m};},
   presetFolders:async()=>medium===1?[{index:0,name:'',mask:1},{index:1,name:'Pads',mask:0b11}]:[{index:1,name:'Keys',mask:1}],
   storedBoardAssets:async(slot:number,m:number)=>{const s=stored[`${m}:${slot}`];if(!s)throw Error('unreadable');return {...s,names:{tableCrc:0,attackCrc:0,table:'',attack:''}};},
   readWavetable:async()=>({patch:held}),
  } as unknown as PhysicalSynthClient;
  const use=await boardAssetUse(client);
  expect([...use.tables].sort((a,b)=>a-b)).toEqual([0x1111,0x2222,0x5555]);
  expect(use.attacks.has(attackKey(0xaaaa,0x4000|800))&&use.attacks.has(attackKey(0xbbbb,0x8000|900))).toBe(true);
  expect(use.attacks.has(attackKey(0xbbbb,0x4000|900))).toBe(false); // The same CRC with another layout is another asset.
  expect(use.sounds).toBe(3);expect(use.unreadable).toBe(1);
 });
});
