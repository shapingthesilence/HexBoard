import {describe,it,expect} from 'vitest';
import {dspAccepts,dspAllows,dspLimitUs,dspRouteAllows,physicalCost,rackCost,wavetableCost,filterOpen} from './dspBudget.ts';
import {parameterPatch,routePatch} from './physicalRoutes.ts';
import {extensionWord,pairAM,pairFeed,pairWidth,pitchWords,regeneration} from "./modSpring.ts";
import {exciterValues,defaultFx,effectiveParameters,factoryPhysicalPresets,initialPreset,physicalPresetFromUnknown} from './schema.ts';
import {factoryWavetablePresets} from './assets/factorySounds.ts';
import {fxRoutePatch} from './fxRouting.ts';
import {P,S,Warp,initialWavetable,optionValue,validWavetable,withRoute} from './wavetableSchema.ts';
// The board's own prices are compared with these by Advanced's dsp_budget
// suite. These tests are what the prices have to do.
const plain=()=>{const p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);p.modulation.routes.fill(0);p.tiltRoutes.fill(0);return p;};
const set=(...values:[number,number][])=>{const p=initialWavetable();for(const [id,v] of values)p.parameters[id]=v;return p;};
const us=(p:Parameters<typeof wavetableCost>[0])=>wavetableCost(p).us;
describe('DSP estimate',()=>{
 it('fits every factory sound',()=>{for(const p of factoryWavetablePresets)expect(wavetableCost(p).fits,p.name).toBe(true);for(const p of factoryPhysicalPresets)expect(physicalCost(p).fits,p.name).toBe(true);});
 // Render peaks measured on the board, December 8: the estimate stays above them.
 it.each([['Wishful Trees',2665],['Icicle Tears',2645],['Snowmelt',2505],['SuperSawce',2313],['Titanium Tunnel',2250],['Ice Mallet',1981],['Init Patch',570]])('stays above the measured peak of %s',(name,peak)=>{
  expect(us(factoryWavetablePresets.find(sound=>sound.name===name)!)).toBeGreaterThanOrEqual(peak);
 });
 it('lets an over-budget sound be edited only towards a lower cost',()=>{expect(dspAccepts(1000,dspLimitUs)).toBe(true);expect(dspAccepts(1000,dspLimitUs+1)).toBe(false);expect(dspAccepts(3400,3000)).toBe(true);});
 it('charges what is heard: no silent body, no switched-off effect or route',()=>{
  const base=us(initialWavetable()),body=set([P.Resonator,optionValue(P.Resonator,3)],[P.ResonatorMix,20000]),withBody=us(body);
  expect(withBody).toBeGreaterThan(base+500);body.parameters[P.ResonatorMix]=0;expect(us(body)).toBe(base);
  expect(us(withRoute(body,P.ResonatorMix,S.Env1,30000)!.patch)).toBeGreaterThanOrEqual(withBody);
  const rack={...defaultFx(),order:[6,2,0,0,0,0,0,0]},values=rack.values.map(row=>[...row]);values[12][2]=1<<(2-1);
  expect(rackCost(rack)-rackCost({...rack,values})).toBe(220);
  const routed=withRoute(initialWavetable(),P.Cutoff,S.Lfo2,9000)!;expect(us(routed.patch)).toBeGreaterThan(base);
  expect(us({...routed.patch,routes:routed.patch.routes.map((r,i)=>i===routed.index?{...r,bypassed:true}:r)})).toBe(base);
 });
 it('skips an open filter, and charges one that is offset, moved or switched on',()=>{
  const base=us(initialWavetable()),open=set([P.Resonance,0]);expect(filterOpen(open)).toBe(true);open.parameters[P.FilterStereo]=20000;expect(filterOpen(open)).toBe(false);
  expect(us(set([P.FilterStereo,40000]))).toBeGreaterThan(base);expect(filterOpen(set([P.FilterBypass,65535]))).toBe(true);expect(us(set([P.FilterBypass,65535]))).toBeLessThan(base);
  const routed=withRoute(initialWavetable(),P.FilterStereo,S.Lfo1,30000)!.patch;expect(validWavetable(routed)).toBe(true);expect(us(routed)).toBeGreaterThan(base);
 });
 it('charges a warp the same however it is moved, and the drawn curves like their built-in shapes',()=>{
  const warp=(mode:number)=>us(set([P.WarpMode,optionValue(P.WarpMode,mode)]));
  expect(new Set([Warp.BendUp,Warp.BendDown,Warp.Squeeze,Warp.Mirror,Warp.Custom].map(warp)).size).toBe(1);expect(warp(Warp.Sync)).toBeGreaterThan(warp(Warp.BendUp));
  expect(us(set([P.DriveMode,optionValue(P.DriveMode,3)]))).toBe(us(set([P.DriveMode,optionValue(P.DriveMode,4)])));
 });
 it('counts the FX rack as its own stage',()=>{const wet=wavetableCost({...initialWavetable(),effects:{...defaultFx(),order:[2,7]}});expect(wet.stages.fx).toBe(290);expect(wet.us-us(initialWavetable())).toBe(290);});
});
describe('Physical Strings admission',()=>{
 // Same controls as bow_budget_setup.mjs --skybow, measured December 25.
 it('covers ten-voice replacement peaks while leaving room for the measured combinations',()=>{
  const p=structuredClone(initialPreset),m=p.modulation.settings;
  const covers=(peak:number)=>{
    const estimate=physicalCost(p);
    expect(estimate.us).toBeGreaterThanOrEqual(peak);
    expect(estimate.fits).toBe(true);
  };
  p.parameters[0]=65535;p.parameters[3]=65100;
  covers(1815);
  p.parameters[30]=32500;m[pitchWords.partner]=289;covers(2125);
  m[extensionWord(pairAM)]=53000;covers(2217);
  m[extensionWord(pairFeed)]=41000;covers(2254);
  m[extensionWord(regeneration)]=60000;m[extensionWord(pairWidth)]=65535;covers(2401);
  p.effects.order=[2];covers(2518);
  m[extensionWord(regeneration)]=m[extensionWord(pairWidth)]=0;
  p.parameters[21]=exciterValues.ebow;
  expect(physicalCost(p).fits).toBe(false);
  p.effects.order=[];covers(2805);
  m[extensionWord(pairFeed)]=0;
  expect(physicalCost(routePatch(p,pairFeed,1,16000)).us).toBeGreaterThan(physicalCost(p).us+200);
 });
 it('counts a shared eight-voice pool for samples, the rack and feedback features',()=>{
  const p=plain();expect(physicalCost(p).us).toBe(1820);p.sample.enabled=true;p.sample.frames=[0,1000,-1000,0];p.effects.order=[1,2,3,4];
  p.parameters[26]=65535;expect(physicalCost(p).fits).toBe(true);const both=parameterPatch(p,29,65535);both.modulation.settings=[...both.modulation.settings];both.modulation.settings[174]=2;expect(physicalCost(both).fits).toBe(false);expect(dspAllows(p,both)).toBe(false);expect(dspAllows(both,p)).toBe(true);
 });
 it('charges a control once however many sources move it',()=>{
  const base=plain(),one=routePatch(base,5,7,20000),two=routePatch(one,5,8,20000),first=physicalCost(one).us-physicalCost(base).us,second=physicalCost(two).us-physicalCost(one).us;
  expect(physicalCost(two).connections).toBe(2);expect(second).toBeGreaterThan(0);expect(second).toBeLessThan(first);expect(dspRouteAllows(two,5,6)).toBe(true);
  expect(physicalPresetFromUnknown(two).controllerRoutes).toEqual(two.controllerRoutes);
 });
 it('counts rack connections with the sound\'s own',()=>{const p=plain();expect(physicalCost({...p,effects:fxRoutePatch({...p.effects,order:[5]},20,8,1234)}).connections).toBe(physicalCost(p).connections+1);});
 it('does not multiply-attenuate Expression when it is assigned to volume',()=>{
  const p=routePatch(physicalPresetFromUnknown(initialPreset),7,8,65536),base=p.parameters[7]/65535;
  expect(effectiveParameters(p,[0,0,0,0,0,0,0,0,1])[7]).toBeCloseTo(base);expect(effectiveParameters(p,[0,0,0,0,0,0,0,0,.5])[7]).toBeCloseTo(base*.5);
 });
});
