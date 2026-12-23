import {describe,expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {Range,depthWord,fromPhysical,keptRange,rangeChoices,ranged,readSource,shownRange,validWord,wordDepth,wordRange} from './modulation.ts';
import {RangeSelect,bypassStore,withBypassed} from './modulationGestures.tsx';
import {routeDepth,routePatch,routeRange} from './physicalRoutes.ts';
import {fxReading,fxRouteDepth,fxRoutePatch,fxRouteRange,fxSwings} from './fxRouting.ts';
import {defaultFx,defaultModulation,effectiveParameters,initialPreset,physicalPresetFromUnknown,validBypassed,validateFx,validateModulation} from './schema.ts';
import {coarseTarget,pitchTarget,pitchWords,settingsRange} from './modSpring.ts';
import {P,S,effectiveWavetable,initialWavetable,routeKey,routeSwings,validWavetable,wavetableFromWords,wavetableWords,withRoute,withSource} from './wavetableSchema.ts';

// Mirrors Advanced tests/modulation_test.cpp.
describe('connection ranges',()=>{
  it('packs a range above a depth, which stands alone without one',()=>{
    for(const depth of [-65536,-1,0,1,30000,65536])for(const range of [0,1,2]){
      const word=depthWord(depth,range);
      expect(wordDepth(word)).toBe(depth);expect(wordRange(word)).toBe(depth?range:0);if(!range)expect(word).toBe(depth);
      expect(validWord(word,S.Lfo1)).toBe(true);expect(validWord(word,S.TiltX)).toBe(!depth||!range);
      expect(word+65536).toBeGreaterThanOrEqual(0);expect(word+65536).toBeLessThan(2**21);
    }
    for(const bad of [-65537,65537,1<<18,3*(1<<18)+5,1.5])expect(validWord(bad,S.Velocity)).toBe(false);
    expect([0,1,2,5,6,8,10,11].every(id=>ranged(fromPhysical(id)))).toBe(true);expect([3,4,7,9].some(id=>ranged(fromPhysical(id)))).toBe(false);
  });
  it('reads velocity about its middle and one LFO either way',()=>{
    expect(readSource(.5,S.Velocity,Range.Bipolar)).toBe(0);expect(readSource(1,S.Velocity,Range.Bipolar)).toBe(1);expect(readSource(0,S.Velocity,Range.Bipolar)).toBe(-1);
    expect(readSource(.7,S.Velocity,Range.Unipolar)).toBe(.7);expect(readSource(.5,S.Velocity,Range.Bipolar,undefined,x=>x*x)).toBe(-.5);
    const both={unipolar:false,level:1},up={unipolar:true,level:1};
    expect(readSource(-1,S.Lfo1,Range.Unipolar,both)).toBe(0);expect(readSource(1,S.Lfo2,Range.Unipolar,both)).toBe(1);
    expect(readSource(0,S.Lfo1,Range.Bipolar,up)).toBe(-1);expect(readSource(-.4,S.Lfo1,Range.Bipolar,both)).toBe(-.4);
    // Before its delay ends an LFO moves nothing, read either way.
    expect(readSource(0,S.Lfo1,Range.Unipolar,{unipolar:false,level:0})).toBe(0);expect(readSource(0,S.Lfo1,Range.Bipolar,{unipolar:true,level:0})).toBe(0);
  });
  it('offers the choices that mean something for each source',()=>{
    expect(rangeChoices(S.Velocity).map(c=>c.label)).toEqual(['Unipolar','Bipolar']);expect(rangeChoices(S.Lfo1)).toHaveLength(3);expect(rangeChoices(S.TiltX)).toEqual([]);
    expect(shownRange(S.Velocity,Range.Unipolar)).toBe(Range.Source);expect(keptRange(S.Joystick,Range.Bipolar)).toBe(0);expect(keptRange(S.Lfo2,Range.Unipolar)).toBe(Range.Unipolar);
    const html=(source:number)=>renderToStaticMarkup(createElement(RangeSelect,{label:'range',source,value:0,onChange:()=>{}}));
    expect(html(S.Pedal)).toContain('Bipolar');expect(html(S.KeyTracking)).toContain('Bipolar');expect(html(S.Spring)).toBe('');
  });
});
describe('ranges in each kind of sound',()=>{
  it('keeps a Wavetable route range through its key, depth edits and another source',()=>{
    const p=withRoute(initialWavetable(),P.Cutoff,S.Lfo1,20000)!.patch,i=p.routes.findIndex(r=>r.source===S.Lfo1);
    p.routes[i]={...p.routes[i],curve:2,range:Range.Unipolar};
    expect(routeKey(S.Lfo1,P.Cutoff,true,2,2)).toBe(S.Lfo1<<8|P.Cutoff|1<<12|2<<13|2<<16);
    expect(validWavetable(p)).toBe(true);expect(wavetableFromWords(wavetableWords(p))).toEqual(p);
    expect(withRoute(p,P.Cutoff,S.Lfo1,5000)!.patch.routes[i].range).toBe(Range.Unipolar);
    expect(routeSwings(p.routes[i],p)).toBe(false);expect(withSource(p.routes[i],S.Lfo2).range).toBe(Range.Unipolar);
    expect(withSource(p.routes[i],S.TiltX)).toEqual({source:S.TiltX,destination:P.Cutoff,depth:20000,curve:2});
    expect(validWavetable({...p,routes:p.routes.map((r,j)=>j===i?{...r,source:S.TiltX}:r)})).toBe(false);
    // One LFO, two ranges.
    const two=withRoute({...p,routes:p.routes.map((r,j)=>j===i?{...r,curve:undefined}:r)},P.Detune,S.Lfo1,20000)!.patch,sources=Array(14).fill(0);sources[S.Lfo1]=-1;
    const values=effectiveWavetable(two,sources);
    expect(values[P.Cutoff]).toBeCloseTo(two.parameters[P.Cutoff]/65535);expect(values[P.Detune]).toBeCloseTo(Math.max(0,two.parameters[P.Detune]/65535-20000/65536));
  });
  it('keeps a Physical range wherever its depth is stored',()=>{
    // Velocity, Env 1, expression, then LFO 2 and Pitch, whose ranges are in the settings.
    for(const [id,source] of [[5,0],[5,5],[5,8],[5,11],[30,11],[pitchTarget,0],[pitchTarget,10],[coarseTarget,6],[coarseTarget,11]]){
      const p=routePatch(initialPreset,id,source,20000,Range.Bipolar);
      expect(routeDepth(p,id,source)/65536).toBeCloseTo(20000/65536,4);expect(routeRange(p,id,source)).toBe(Range.Bipolar);
      expect(routeRange(routePatch(p,id,source,-9000),id,source)).toBe(Range.Bipolar);
      expect(routeDepth(physicalPresetFromUnknown(JSON.parse(JSON.stringify(p))),id,source)).toBe(routeDepth(p,id,source));
      const gone=routePatch(p,id,source,0);expect(routeRange(gone,id,source)).toBe(0);expect(gone.modulation.settings.slice(pitchWords.ranges)).toEqual(initialPreset.modulation.settings.slice(pitchWords.ranges));
    }
    const p=routePatch(initialPreset,12,0,32768,Range.Bipolar),base=p.parameters[12]/65535;
    expect(effectiveParameters(p,[.5,0,0])[12]).toBeCloseTo(base);expect(effectiveParameters(p,[0,0,0])[12]).toBeCloseTo(Math.max(0,base-.5));
    // Level swings about unity when read both ways, and is closed by an envelope read up from nothing.
    const level=(range:number)=>effectiveParameters(routePatch(initialPreset,7,5,65536,range),[0,0,0,0,0,.5])[7]/(initialPreset.parameters[7]/65535);
    expect(level(Range.Source)).toBeCloseTo(.5);expect(level(Range.Bipolar)).toBeCloseTo(1);
    expect(()=>physicalPresetFromUnknown({...initialPreset,tiltRoutes:initialPreset.tiltRoutes.map((v,i)=>i===0?depthWord(5000,1):v)})).toThrow();
  });
  it('loads modulation saved before ranges, and refuses one where none belongs',()=>{
    const m=defaultModulation(),old={...m,settings:m.settings.slice(0,pitchWords.ranges)};
    expect(validateModulation(old)).toEqual(m);
    const bad=[...m.settings];bad[pitchWords.ranges]=3;expect(()=>validateModulation({...m,settings:bad})).toThrow();
    const tilt=routePatch(initialPreset,pitchTarget,3,20000,Range.Bipolar).modulation;expect(settingsRange(tilt.settings,pitchTarget,3)).toBe(1);expect(()=>validateModulation(tilt)).toThrow();
  });
  it('keeps a rack range, with only the global sources',()=>{
    const rack=fxRoutePatch({...defaultFx(),order:[5]},20,6,30000,Range.Unipolar);
    expect(fxRouteDepth(rack,20,6)).toBe(30000);expect(fxRouteRange(rack,20,6)).toBe(Range.Unipolar);expect(validateFx(rack).routes).toEqual(rack.routes);
    expect(fxRouteRange(fxRoutePatch(rack,20,6,-100),20,6)).toBe(Range.Unipolar);expect(fxReading(rack,20,6,-1,[false,false])).toBe(0);
    expect(fxRoutePatch(rack,20,0,5000)).toBe(rack);expect(()=>validateFx(fxRoutePatch(rack,20,3,5000,Range.Bipolar))).toThrow();
    expect([6,11].map(i=>fxSwings(rack,i,[true,false]))).toEqual([false,true]);
  });
  it('holds a bypassed connection’s range with its depth',()=>{
    let preset:{bypassed?:Record<string,number>}={};
    const store=()=>bypassStore({routes:preset.bypassed,update:change=>{preset=withBypassed(preset,change);}},'fx:');
    store().set(20,6,-12000,Range.Unipolar);expect(store().depth(20,6)).toBe(-12000);expect(store().range(20,6)).toBe(Range.Unipolar);
    store().set(20,6,9000);expect(store().range(20,6)).toBe(Range.Unipolar);expect(validBypassed(preset.bypassed)).toEqual(preset.bypassed);
    store().move(20,6,11);expect([store().depth(20,11),store().range(20,11)]).toEqual([9000,Range.Unipolar]);
    store().move(20,11,7);expect([store().depth(20,7),store().range(20,7)]).toEqual([9000,0]);
  });
});
