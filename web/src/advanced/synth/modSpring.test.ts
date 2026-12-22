import {describe,it,expect} from 'vitest';
import {ModSpringPreview,pitchSpringUpgrade,pitchTarget,pitchWords,springHolds,springPatch,springResponse,springReturn,springRise,springSettings,springSource,type SpringSettings} from './modSpring.ts';
import {defaultFx,initialPreset,physicalPresetFromUnknown,validateFx,validateModulation} from './schema.ts';
import {physicalCost,dspAllows} from './dspBudget.ts';
import {parameterPatch,routeDepth,routePatch} from './physicalRoutes.ts';
import {canAssignTarget} from './targetModulation.ts';
const spring=(edit:Partial<SpringSettings>={}):SpringSettings=>({...springSettings(defaultFx()),...edit});
/** Press at 100 ms into a held note, sampling every 12 ms. */
function press(s:SpringSettings,until=1200,release?:number){const state=new ModSpringPreview(),trace:number[]=[];state.advance(s,0,0,1);
 for(let t=12;t<=until;t+=12){const held=release===undefined||t<release;trace.push(state.advance(s,held&&t>=100?1:0,t,1,held));}return trace;}
/** Move the board from 100 ms, sampling every 12 ms as the editor does. */
const move=(s:SpringSettings,motion:(t:number)=>number,until=1600)=>{const state=new ModSpringPreview(),trace:number[]=[];state.advance(s,0,0,1,true,motion(0));
 for(let t=12;t<=until;t+=12)trace.push(state.advance(s,0,t,1,true,motion(t)));return trace;};
const kick=(t:number)=>t>=100&&t<250?.6*Math.sin(Math.PI*(t-100)/150):0;
describe('Mod Spring',()=>{
 it('keeps its settings in the rack, with three inputs and three directions',()=>{const rack=defaultFx();expect(springSettings(rack)).toEqual({input:0,direction:0,return:23200,weight:16384,bounce:0});
  for(const input of [0,1,2])expect(springSettings(validateFx(springPatch(rack,'input',input))).input).toBe(input);
  for(const direction of [0,1,2])expect(springSettings(validateFx(springPatch(rack,'direction',direction))).direction).toBe(direction);
  expect(()=>validateFx(springPatch(rack,'input',3))).toThrow();expect(()=>validateFx(springPatch(rack,'direction',3))).toThrow();
  expect(springPatch(rack,'bounce',5).values[13][3]).toBe(5);expect(rack.values[13][3]).toBe(0);
  expect(springReturn(23200)).toBeCloseTo(.402,2);expect(springHolds(65535)).toBe(true);expect(springHolds(65000)).toBe(false);expect(springRise(0)).toBeLessThan(springRise(65535));});
 it('gives Physical Strings a Pitch word, ten Pitch routes and 33 spring routes',()=>{const s=initialPreset.modulation.settings;expect(s).toHaveLength(470);expect(s.slice(18,62)).toEqual(Array(44).fill(32768));
  expect(()=>validateModulation({...initialPreset.modulation,settings:s.map((v,i)=>i===pitchWords.spring+8?40000:v)})).toThrow();
  expect(validateModulation({...initialPreset.modulation,settings:s.map((v,i)=>i===pitchWords.spring+2?40000:v)}).settings[pitchWords.spring+2]).toBe(40000);});
 it('counts Pitch and spring routes in the same budget and supports more than four sources',()=>{let p=structuredClone(initialPreset);const before=physicalCost(p);
  p=routePatch(p,pitchTarget,8,32768);expect(Math.abs(routeDepth(p,pitchTarget,8)-32768)).toBeLessThanOrEqual(2);expect(physicalCost(p).connections).toBe(before.connections+1);expect(physicalCost(p).us).toBeGreaterThan(before.us+190);
  for(const s of [3,4,6])p=routePatch(p,pitchTarget,s,32768);expect(canAssignTarget(p,pitchTarget,springSource)).toBe(true);expect(dspAllows(p,routePatch(p,pitchTarget,springSource,32768))).toBe(true);p=routePatch(p,pitchTarget,8,0);expect(routeDepth(p,pitchTarget,8)).toBe(0);
  // The Pitch knob alone, and the spring's own response, cost nothing.
  expect(physicalCost(parameterPatch(structuredClone(initialPreset),pitchTarget,50000)).us).toBe(before.us);
  // Mod Spring onto a parameter is one more connection, stored in the settings block.
  const routed=routePatch(structuredClone(initialPreset),2,springSource,-20000);expect(routed.modulation.settings[pitchWords.spring+2]).toBeLessThan(32768);expect(Math.abs(routeDepth(routed,2,springSource)+20000)).toBeLessThanOrEqual(2);
  expect(physicalCost(routed).connections).toBe(before.connections+1);expect(physicalPresetFromUnknown(routed).modulation.settings).toEqual(routed.modulation.settings);});
 it('eases into a press, settles, and reverses when the key eases off',()=>{const trace=press(spring()),peak=Math.max(...trace),at=trace.indexOf(peak);
  expect(peak).toBeGreaterThan(.9);expect(peak).toBeLessThan(1);expect(trace[8]).toBeLessThan(.35*peak);for(let i=9;i<=at;++i)expect(trace[i]).toBeGreaterThanOrEqual(trace[i-1]);
  expect(Math.abs(trace[trace.length-1])).toBeLessThan(.025);expect(Math.min(...trace)).toBeGreaterThanOrEqual(0);});
 it('overshoots with Bounce, and rings about rest with a short Return',()=>{const plain=Math.max(...press(spring())),bouncy=press(spring({bounce:65535}));
  expect(Math.max(...bouncy)).toBeGreaterThan(1.3*plain);const ring=press(spring({bounce:65535,return:0}));expect(Math.min(...ring)).toBeLessThan(-.025);expect(Math.abs(ring[ring.length-1])).toBeLessThan(.005);});
 it('limits the spring to one side and holds it at maximum Return',()=>{expect(Math.max(...press(spring({direction:2})).map(Math.abs))).toBe(0);
  const held=press(spring({return:65535}));expect(held[held.length-1]).toBeGreaterThan(.95);});
 it('treats letting go as a release, not a gesture',()=>{const relaxed=press(spring(),2400,1500);expect(Math.min(...relaxed)).toBeGreaterThanOrEqual(0);expect(Math.abs(relaxed[relaxed.length-1])).toBeLessThan(.005);});
 it('ignores the strike itself',()=>{const state=new ModSpringPreview(),s=spring();state.advance(s,.8,0,12);expect(state.advance(s,.8,12,12)).toBe(0);});
 it('kicks on a rock or a shake and eases back over Return, ignoring key pressure',()=>{for(const input of [1,2]){const trace=move(spring({input}),kick),peak=Math.max(...trace),at=trace.indexOf(peak);
  expect(peak).toBeGreaterThan(.2);expect(trace[at+10]).toBeGreaterThan(.025);expect(Math.abs(trace[trace.length-1])).toBeLessThan(.005);
  const longer=move(spring({input,return:50000}),kick);expect(longer[at+30]).toBeGreaterThan(trace[at+30]);
  expect(Math.max(...press(spring({input})).map(Math.abs))).toBe(0);expect(Math.max(...move(spring({input,direction:2}),kick))).toBe(0);}});
 it('draws a standard gesture for each input',()=>{const r=springResponse(spring());expect(r.marks.map(m=>m.label)).toEqual(['strike','press in','ease off','let go']);expect(Math.max(...r.bend)).toBeGreaterThan(.4);expect(Math.min(...r.bend)).toBeLessThan(-.2);expect(Math.abs(r.bend[r.bend.length-1])).toBeLessThan(.1);
  const rock=springResponse(spring({input:1}));expect(rock.marks.map(m=>m.label)).toEqual(['rock','back']);expect(Math.max(...rock.gesture)).toBeCloseTo(1,1);expect(Math.max(...rock.bend)).toBeGreaterThan(.2);expect(Math.min(...rock.bend)).toBeLessThan(-.2);
  expect(springResponse(spring({input:2})).marks.map(m=>m.label)).toEqual(['shake up','shake down']);
  expect(Math.min(...springResponse(spring({input:1,direction:1})).bend)).toBeGreaterThanOrEqual(0);});

 // Sounds saved before Mod Spring kept a Pitch Spring in 42 settings words.
 const oldSettings=(edit:Record<number,number>={})=>[...initialPreset.modulation.settings.slice(0,18),0,32768,23200,0,...Array(18).fill(32768),16384,0].map((v,i)=>edit[i]??v);
 const old=(format:string,edit:Record<number,number>={},length=42)=>({...structuredClone(initialPreset),format,modulation:{...initialPreset.modulation,settings:oldSettings(edit).slice(0,length)}});
 it('turns a v25 Pitch Spring into a Mod Spring route onto Pitch, with its response in the rack',()=>{
  const p=physicalPresetFromUnknown(old('hexboard.physical.v25',{18:32768,19:50000,20:1000,21:2000,40:3000,41:32768,22:60000}));
  expect(p.format).toBe('hexboard.physical.v26');expect(p.modulation.settings).toHaveLength(470);expect(p.modulation.settings[pitchWords.routes+springSource]).toBe(50000);expect(p.modulation.settings[pitchWords.pitch]).toBe(32768);
  // The route onto the old Amount has no counterpart.
  expect(p.modulation.settings[pitchWords.routes]).toBe(32768);expect(springSettings(p.effects)).toEqual({input:1,direction:1,return:1000,weight:3000,bounce:2000});
  // An unused spring leaves the rack's defaults alone.
  const idle=physicalPresetFromUnknown(old('hexboard.physical.v25'));expect(idle.modulation.settings.slice(18,62)).toEqual(Array(44).fill(32768));expect(springSettings(idle.effects)).toEqual(springSettings(defaultFx()));
  expect(pitchSpringUpgrade(oldSettings({19:50000,22:60000,31:1}),defaultFx().values).dropped).toBe(2);});
 it('keeps the pitch side of a one-way spring when the bend was downward',()=>{
  const direction=(amount:number,word:number)=>springSettings(physicalPresetFromUnknown(old('hexboard.physical.v25',{19:amount,41:word})).effects).direction;
  expect(direction(50000,32768)).toBe(1);expect(direction(10000,32768)).toBe(2);expect(direction(50000,65535)).toBe(2);expect(direction(10000,65535)).toBe(1);expect(direction(10000,0)).toBe(0);});
 it('upgrades v23 and v24 sounds through the same path',()=>{
  const v23=physicalPresetFromUnknown(old('hexboard.physical.v23',{19:50000,21:40000},40));expect(springSettings(v23.effects).bounce).toBe(40000);expect(v23.modulation.settings[pitchWords.routes+springSource]).toBe(50000);
  const input=(source:number)=>springSettings(physicalPresetFromUnknown(old('hexboard.physical.v24',{18:source,19:50000})).effects).input;
  expect(input(10922)).toBe(1);expect(input(21844)).toBe(1);for(const other of [0,32766,43688,54610,65535])expect(input(other)).toBe(0);
  // v24 named Direction by gesture: with a downward bend it swapped sides.
  expect(springSettings(physicalPresetFromUnknown(old('hexboard.physical.v24',{19:10000,41:32768})).effects).direction).toBe(1);
  // A v25 Shake (removed then) loads as Rock, and the 44-word draft is trimmed first.
  expect(springSettings(physicalPresetFromUnknown(old('hexboard.physical.v25',{18:65535,19:50000})).effects).input).toBe(1);
  const draft=old('hexboard.physical.v25',{19:50000});draft.modulation.settings.push(0,0);expect(physicalPresetFromUnknown(draft).modulation.settings).toHaveLength(470);
  const original=old('hexboard.physical.v24',{18:10922});physicalPresetFromUnknown(original);expect(original.modulation.settings[18]).toBe(10922);});
});
