import {describe,it,expect} from 'vitest';
import {dspAccepts,dspAllows,dspLimitUs,dspRouteAllows,physicalCost,rackCost,wavetableCost,filterOpen} from './dspBudget.ts';
import {parameterPatch,routePatch} from './physicalRoutes.ts';
import {extensionWord,pairAM,pairFeed,pairWidth,pitchWords,regeneration} from "./modSpring.ts";
import {type PhysicalPreset,exciterValues,defaultFx,effectiveParameters,factoryPhysicalPresets,initialPreset,physicalPresetFromUnknown} from './schema.ts';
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
 // Worst peaks on the board, December 28: ten voices with chords replacing ringing notes.
 const word=(id:number,value:number)=>(p:PhysicalPreset)=>{p.modulation.settings[id]=value;},knob=(id:number,value:number)=>(p:PhysicalPreset)=>{p.parameters[id]=value;};
 const parts={
  partner:(p:PhysicalPreset)=>{knob(30,32500)(p);word(pitchWords.partner,289)(p);},am:word(extensionWord(pairAM),53000),feed:word(extensionWord(pairFeed),41000),
  hold:word(extensionWord(regeneration),60000),width:word(extensionWord(pairWidth),65535),pickup:word(pitchWords.pickup,2),surface:word(pitchWords.surface,60),
  drive:(p:PhysicalPreset)=>{knob(26,30000)(p);knob(27,0)(p);},fold:(p:PhysicalPreset)=>{knob(26,30000)(p);knob(27,54532)(p);},pin:knob(29,30000),irregularity:knob(28,30000),
  bounce:knob(8,16384),rattle:knob(8,32768),mute:knob(8,49151),marbles:(p:PhysicalPreset)=>{knob(8,65535)(p);knob(17,60000)(p);},body:(p:PhysicalPreset)=>{p.effects.values[4]=[65535,32767,0,18000];},reverb:(p:PhysicalPreset)=>{p.effects.order=[2];}};
 type Part=keyof typeof parts;
 const ringing=(exciter:keyof typeof exciterValues,...on:Part[])=>{const p=structuredClone(initialPreset);p.parameters[0]=65535;p.parameters[3]=65100;p.parameters[21]=exciterValues[exciter];p.effects.order=[];p.effects.values[4][0]=0;on.forEach(k=>parts[k](p));return p;};
 it.each<[number,keyof typeof exciterValues,...Part[]]>([
  [2701,'jet','am','feed','partner','reverb'],[2696,'brush','bounce','fold','partner'],
  [2681,'jet','body','fold','hold','mute','pin','reverb'],[2679,'strike','body','bounce','feed','fold','hold','partner'],
  [2675,'reed','body','fold','mute','pickup','reverb'],[2662,'jet','am','body','feed','partner'],
  [2659,'strike','body','fold','marbles','partner','reverb'],[2627,'pluck','body','fold','hold','marbles','pickup','reverb','surface'],
  [2617,'natural','am','body','fold','hold','partner','width'],[2610,'clean','am','body','feed','hold','partner','width'],
  [2607,'strike','am','feed','fold','hold','mute','partner','width'],[2606,'natural','fold','mute','partner','width'],
  [2605,'natural','am','feed','mute','partner'],[2602,'reed','fold','mute','partner'],
  [2591,'jet','body','fold','marbles'],[2585,'brush','fold','marbles','partner'],
  [2583,'reed','marbles','partner'],[2583,'ebow','fold','mute','pickup','reverb'],
  [2574,'ebow','am','feed','partner'],[2553,'reed','am','feed','partner'],
  [2539,'natural','bounce','fold','reverb'],[2507,'strike','am','body','feed','fold','partner','reverb'],
  [2500,'jet','fold','hold','partner'],[2499,'scrape','body','fold','mute','partner','reverb'],
  [2477,'strike','fold','hold','partner','pickup','rattle'],[2472,'reed','bounce','hold','reverb'],
  [2472,'reed','drive','partner','pickup'],[2444,'reed','body','partner','reverb'],
  [2441,'natural','fold','marbles','pickup'],[2433,'ebow','am','partner','pickup'],
  [2428,'ebow','mute','partner'],[2423,'reed','drive','hold','rattle','reverb','surface'],
  [2412,'reed','body','fold','irregularity','mute','pin','reverb'],[2412,'tremolo','body','fold','mute','pickup','reverb'],
  [2404,'clean','fold','marbles','pickup'],[2398,'strike','body','fold','partner','pickup','pin','surface'],
  [2380,'natural','am','feed','partner'],[2362,'clean','body','fold','hold','partner'],
  [2355,'double','body','bounce','fold','reverb','surface'],[2347,'strike','body','fold','marbles','pin','reverb'],
  [2327,'reed','marbles'],[1857,'ebow'],
  [1795,'reed'],[1781,'jet'],
  [1557,'strike'],[1455,'natural'],
  [1429,'brush'],[1368,'clean'],
 ])('fits a sound that played cleanly, above its %i µs peak: %s %s %s %s %s %s %s %s',(peak,exciter,...on)=>{
  const {us,fits}=physicalCost(ringing(exciter,...on));expect(us).toBeGreaterThan(peak);expect(fits).toBe(true);
 });
 it.each<[number,keyof typeof exciterValues,...Part[]]>([
  [3042,'pluck','am','feed','fold','hold','marbles','partner','pin','width'],[2953,'jet','bounce','fold','pickup','reverb','surface'],
  [2906,'brush','body','bounce','fold','pickup','pin','reverb','surface'],[2904,'reed','body','fold','marbles','pin','reverb'],
  [2899,'ebow','body','bounce','fold','pin','reverb'],[2830,'ebow','body','fold','hold','irregularity','mute','pickup','reverb'],
  [2769,'ebow','am','feed','mute','partner'],[2719,'ebow','am','fold','hold','partner','width'],
  [2719,'brush','am','feed','fold','hold','mute','partner','width'],
 ])('refuses a sound that ran dry at %i µs: %s %s %s %s %s %s %s %s %s',(_peak,exciter,...on)=>expect(physicalCost(ringing(exciter,...on)).fits).toBe(false));
 it('charges a route onto Feed like the knob',()=>{
  const still=ringing('ebow','partner','am');expect(physicalCost(routePatch(still,pairFeed,1,16000)).us).toBeGreaterThan(physicalCost(still).us+180);
 });
 it('leaves mono sounds and recorded exciters at their own prices',()=>{
  const sampled=(...on:Part[])=>{const p=ringing('strike',...on);p.sample.enabled=true;p.sample.frames=[0,1000];return physicalCost(p).us;};
  expect(sampled()).toBeGreaterThanOrEqual(2005);expect(sampled('fold','pin','mute')).toBeGreaterThanOrEqual(2421);expect(sampled('pin')-sampled()).toBe(110);
  const mono=ringing('strike','fold');mono.mono={...mono.mono!,flags:1};const plainMono=ringing('strike');plainMono.mono={...plainMono.mono!,flags:1};expect(physicalCost(mono).us-physicalCost(plainMono).us).toBe(90);
 });
 it('counts a shared eight-voice pool for samples, the rack and feedback features',()=>{
  const p=plain();expect(physicalCost(p).us).toBe(1625);p.sample.enabled=true;p.sample.frames=[0,1000,-1000,0];p.effects.order=[1,2,3,4];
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
