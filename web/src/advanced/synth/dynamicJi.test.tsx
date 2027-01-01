import {describe,expect,it,vi} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodePresetSyncFrame,encodeDefaultPresetSyncFrame} from '../../protocol/index.ts';
import type {MidiMessageListener,MidiTransport} from '../../midi/types.ts';
import {PhysicalSynthClient} from './client.ts';
import {DynamicJiControl} from './DynamicJiControl.tsx';
import {applyJiEdit,decodeJiState,publishJiSound,ratioName,recallPlaying,samePlaying,setPlayingEditor,useJi,type JiState} from './dynamicJi.ts';
import {decodeJi,defaultJi,encodeJi,storedJi,validateJi,type JiSettings} from './jiSettings.mjs';
import {defaultPerformance,usePerformance,S} from './performanceSchema.ts';
import {soundSignature,storedPreset} from './presetLibrary.ts';
import {factoryPhysicalPresets} from './schema.ts';
import {decodeJiRecord,jiRecord} from './sampler/encode.mjs';

const tuned:JiSettings={movement:1,drift:4,leader:2,purity:65,glideMs:450,purityRoutes:[0,-300,0,0],glideRoutes:[0,0,0,1000],shareComma:true};
const pairs=(ji:JiSettings)=>Array.from(encodeJi(ji)).flatMap(v=>[v>>7,v&127]);
const text=(value:string)=>[value.length,...Array.from(value,c=>c.charCodeAt(0))];
const reply=(s:JiState)=>[17,2,+s.on|+s.own<<1,s.autoGlideMs>>7,s.autoGlideMs&127,s.changes,...pairs(s.sound),...pairs(s.mine),s.ratios>>7,s.ratios&127,s.tables.length,...text(s.tuning),...s.tables.flatMap(text)];
const board=():JiState=>({on:true,own:false,autoGlideMs:300,changes:0,sound:defaultJi(),mine:defaultJi(),ratios:5,tuning:'31 EDO',tables:['Barbershop','Odd']});

describe('Dynamic JI settings',()=>{
 it('keeps the HexBoard’s 24 bytes exactly',()=>{
  expect(Array.from(encodeJi(tuned))).toEqual([1,4,2,65,0xc2,1,0,0,0xd4,0xfe,0,0,0,0,0,0,0,0,0,0,0xe8,3,1,0]);
  expect(decodeJi(encodeJi(tuned))).toEqual(tuned);expect(decodeJi(encodeJi(defaultJi()))).toEqual(defaultJi());
  for(const bad of [{...tuned,purity:101},{...tuned,glideMs:1001},{...tuned,drift:5},{...tuned,purityRoutes:[0,0,0]},{...tuned,glideRoutes:[0,0,0,1001]},{...tuned,shareComma:1},undefined])expect(()=>validateJi(bad)).toThrow();
 });
 it('is carried by a sound, and left out at the defaults so older sounds stay unchanged',()=>{
  const plain=storedPreset(factoryPhysicalPresets[0]),sound=storedPreset({...plain,dynamicJi:tuned});
  expect(sound.dynamicJi).toEqual(tuned);expect(storedPreset(JSON.parse(JSON.stringify(sound))).dynamicJi).toEqual(tuned);
  expect(storedJi(defaultJi())).toBeUndefined();expect(soundSignature({...plain,dynamicJi:defaultJi()})).toBe(soundSignature(plain));expect(soundSignature(sound)).not.toBe(soundSignature(plain));
  expect(()=>storedPreset({...plain,dynamicJi:{...tuned,purity:-1}})).toThrow();
  const {shareComma:_,...older}=tuned;expect(storedJi(older)).toEqual({...tuned,shareComma:false}); // Saved before Share comma existed.
  expect(storedJi({...defaultJi(),shareComma:true})).toEqual({...defaultJi(),shareComma:true});
 });
 it('has a checked record in sampler instruments',()=>{
  const record=jiRecord(tuned);expect(record).toHaveLength(28);expect(decodeJiRecord(record)).toEqual(tuned);
  const earlier=jiRecord({...tuned,shareComma:false});expect(Array.from(earlier.slice(22,24))).toEqual([0,0]); // As records were before Share comma.
  const damaged=record.slice();damaged[3]^=1;expect(()=>decodeJiRecord(damaged)).toThrow();
 });
});
describe('Dynamic JI on the HexBoard',()=>{
 it('reads the whole state and refuses one that does not add up',()=>{
  const state={...board(),own:true,changes:2,sound:tuned,ratios:129};
  expect(decodeJiState(reply(state))).toEqual(state);
  expect(()=>decodeJiState(reply({...state,ratios:130}))).toThrow();expect(()=>decodeJiState(reply(state).slice(0,-1))).toThrow();expect(()=>decodeJiState([...reply(state),0])).toThrow();
  expect(ratioName(7,[])).toBe('7-limit');expect(ratioName(129,state.tables)).toBe('Odd');
 });
 const connect=(answer:(data:number[])=>number[]|number|undefined)=>{
  const listeners=new Set<MidiMessageListener>(),sent:number[][]=[];
  const transport:MidiTransport={label:'test', connected: true,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},async send(bytes){
   const frame=decodePresetSyncFrame(bytes);sent.push(frame.payload.slice(1));const payload=answer(frame.payload.slice(1));
   queueMicrotask(()=>listeners.forEach(fn=>fn(Uint8Array.from(encodeDefaultPresetSyncFrame(Array.isArray(payload)?0x5f:7,frame.transactionId,Array.isArray(payload)?payload:[frame.message,payload??13,0,0,0,0])))));
  }} as MidiTransport;
  return {client:new PhysicalSynthClient(transport),sent};
 };
 it('sends one change at a time and returns what the board then has',async()=>{
  let state=board();const {client,sent}=connect(()=>reply(state));
  try{
   state={...state,ratios:128};expect(await client.dynamicJi({ratios:128})).toEqual(state);expect(sent).toEqual([[98],[98,4,1,0]]);
   await client.dynamicJi({switch:false});await client.dynamicJi({own:true});await client.dynamicJi({undo:true});await client.dynamicJi({arrive:tuned});
   expect(sent.slice(2)).toEqual([[98,0,0],[98,1,1],[98,5],[98,6,...pairs(tuned)]]);
  }finally{client.close();}
 });
 it('tells a refused change from a HexBoard that does not share Dynamic JI',async()=>{
  const old=connect(()=>undefined);try{expect(await old.client.dynamicJi()).toBeUndefined();expect(await old.client.dynamicJi({switch:true})).toBeUndefined();expect(old.sent).toHaveLength(1);}finally{old.client.close();}
  const current=connect(data=>data.length>1?undefined:reply(board()));try{await expect(current.client.dynamicJi({ratios:130})).rejects.toThrow(/Dynamic JI change/);expect(await current.client.dynamicJi()).toEqual(board());}finally{current.client.close();}
 });
 it('waits for a HexBoard that is loading a sound instead of taking it for an old one',async()=>{
  let busy=3;const {client,sent}=connect(()=>busy-->0?8:reply(board()));
  try{expect(await client.dynamicJi({own:true})).toEqual(board());expect(sent).toHaveLength(5);busy=2;expect(await client.dynamicJi({switch:true})).toEqual(board());expect(sent.slice(-3)).toEqual([[98,0,1],[98,0,1],[98,0,1]]);}finally{client.close();}
 });
 it('shows a change at once, and only what it changes',()=>{
  const state=board();expect(applyJiEdit(state,{mine:tuned})).toEqual({...state,mine:tuned});expect(applyJiEdit(state,{own:true}).sound).toEqual(state.sound);
  expect(applyJiEdit({...state,changes:3},{arrive:tuned})).toEqual({...state,sound:tuned,changes:0});expect(applyJiEdit(state,{undo:true})).toEqual(state);
 });
});
describe('Dynamic JI beside the arpeggiator',()=>{
 const render=(state:JiState,connected:boolean)=>renderToStaticMarkup(createElement(DynamicJiControl,{state,connected,onEdit:()=>undefined}));
 it('names the tuning’s ratios and whose settings apply',()=>{
  const html=render({...board(),ratios:128},true);expect(html).toContain('Barbershop');expect(html).toContain('From sound');expect(html).toContain('aria-pressed="true"');
  expect(render({...board(),own:true},true)).toContain('Mine');
  const apart=render(board(),false);expect(apart).not.toContain('5-limit');expect(apart).toContain('Connect HexBoard');
 });
 it('gives a sound opened elsewhere to the row, or to the editors without one',()=>{
  const next={performance:defaultPerformance(),velocityEngine:4 as const,dynamicJi:tuned};next.performance.values[S.gate]=40;
  const row=vi.fn();setPlayingEditor(row);recallPlaying(next);expect(row).toHaveBeenCalledWith(next);setPlayingEditor(undefined);
  recallPlaying(next);let gate=0,ji:JiSettings|undefined;
  function Read(){gate=usePerformance().values[S.gate];ji=useJi().sound;return null;}
  renderToStaticMarkup(createElement(Read));expect(gate).toBe(40);expect(ji).toEqual(tuned);publishJiSound(defaultJi());
 });
 it('compares what a sound keeps, not the board’s own follow setting',()=>{
  const a={performance:defaultPerformance(),velocityEngine:0 as const,dynamicJi:defaultJi()},b=structuredClone(a);
  b.performance.values[S.formerFollow]=1;expect(samePlaying(a,b)).toBe(true);b.performance.values[S.gate]=20;expect(samePlaying(a,b)).toBe(false);
  expect(samePlaying(a,{...a,dynamicJi:tuned})).toBe(false);
 });
});
