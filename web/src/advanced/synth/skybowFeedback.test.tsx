import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
import {PhysicalSynthEditor} from './PhysicalSynthEditor.tsx';
import {partnerRatios} from './PartnerRatios.tsx';
import {touchHarmonic} from './StringBlocks.tsx';
import {StringMotion} from './stringMotion.ts';
import {detailBase,detailValue,parameterPatch,playingDepth,routeDepth,routePatch} from './physicalRoutes.ts';
import {physicalCost} from './dspBudget.ts';
import {pairPan,pairWidth,extensionWord,partnerPan,partnerRatio,pitchWords,ratioWord,springSource} from './modSpring.ts';
import {Range} from './modulation.ts';
import {effectiveParameters,exciterValues,factoryPhysicalPresets,initPatchName,initialPreset,physicalPresetFromUnknown,validateModulation} from './schema.ts';
import {factoryWavetableSounds} from './assets/factorySounds.ts';

const render=(patch:typeof initialPreset)=>{
  vi.stubGlobal('window',{localStorage:{getItem:(key:string)=>key.endsWith('draft.v1')?JSON.stringify(patch):'[]'}});
  try{return renderToStaticMarkup(createElement(PhysicalSynthEditor));}finally{vi.unstubAllGlobals();}
};
const paired=()=>{const p=structuredClone(initialPreset);p.modulation.settings[pitchWords.partner]=ratioWord(3,2);return p;};

it('shows Solo in Partner and marks String muted while only Partner is heard',()=>{
  const both=render(paired());
  expect(both).toMatch(/class="partner-solo" aria-pressed="false"/);expect(both).not.toContain('Muted · Unmute');
  const solo=paired();solo.modulation.settings[pitchWords.partnerMix]=100;solo.parameters[29]=30000;const html=render(solo);
  expect(html).toMatch(/class="partner-solo" aria-pressed="true"/);expect(html).toContain('Muted · Unmute');expect(html).toContain('String · muted');
  expect(html).toContain('Touch and Surface work on String, which is muted');
  // A connection to Balance can bring String back, so the box does not claim it is silent.
  expect(render(routePatch(solo,36,1,-30000))).not.toContain('Muted · Unmute');
  // Without a partner nothing is muted.
  solo.modulation.settings[pitchWords.partner]=0;expect(render(solo)).not.toContain('Muted · Unmute');
});
it('lists common Partner ratios by interval, lowest first, all within the two fields',()=>{
  const cents=partnerRatios.map(r=>r.n/r.d);expect(cents).toEqual([...cents].sort((a,b)=>a-b));
  for(const {n,d} of partnerRatios){expect(Math.max(n,d)).toBeLessThanOrEqual(16);expect(partnerRatio(ratioWord(n,d))).toBeCloseTo(n/d);}
  expect(partnerRatios).toContainEqual({n:2,d:1,name:'Octave up'});expect(partnerRatios).toContainEqual({n:4,d:1,name:'2 octaves up'});
  expect(render(paired())).toContain('aria-label="Common ratios"');
});
it('pans String and Partner apart with one knob, centered in every earlier sound',()=>{
  const p=paired();expect(p.modulation.settings[partnerPan]).toBe(100);expect(render(p)).toContain('aria-label="Pan"');
  p.modulation.settings[partnerPan]=160;expect(render(p)).toContain('Pair R 60%');
  p.modulation.settings[partnerPan]=0;expect(render(p)).toContain('Pair L 100%');
  p.modulation.settings[partnerPan]=201;expect(()=>validateModulation(p.modulation)).toThrow();
});
it('modulates Pan like the knobs beside it, and keeps it in sounds saved before that',()=>{
  const p=paired();expect(render(p)).toMatch(new RegExp(`data-mod-target="${pairPan}"[^>]*data-modulatable="true"`));
  for(const pan of [0,1,37,100,163,200]){const next=parameterPatch(p,pairPan,Math.round(pan*65535/200));expect(next.modulation.settings[partnerPan]).toBe(pan);expect(detailValue(pairPan,detailBase(next,pairPan))).toBe(pan);}
  for(let source=0;source<13;++source){
    const routed=routePatch(p,pairPan,source,-20000);
    expect(routed.modulation.settings[partnerPan+1+source]).not.toBe(32768);expect(Math.abs(routeDepth(routed,pairPan,source)+20000)).toBeLessThan(3);
    expect(validateModulation(routed.modulation)).toEqual(routed.modulation);
    expect(physicalCost(routed).us).toBeGreaterThan(physicalCost(p).us);
    routed.modulation.settings[pitchWords.partner]=0;expect(playingDepth(routed,pairPan,source)).toBe(0);
  }
  p.modulation.settings[partnerPan]=160;
  const old=validateModulation({...p.modulation,settings:p.modulation.settings.slice(0,partnerPan+1)});
  expect(old).toEqual(p.modulation);
});
it('widens the Partner alone, off in every earlier sound, and modulates and prices it',()=>{
  const p=paired(),word=extensionWord(pairWidth);expect(word).toBe(519);expect(p.modulation.settings[word]).toBe(0);
  const html=render(p);expect(html).toContain('aria-label="Partner Width"');expect(html).toMatch(new RegExp(`data-mod-target="${pairWidth}"[^>]*data-modulatable="true"`));
  const wide=parameterPatch(p,pairWidth,65535);expect(wide.modulation.settings[word]).toBe(65535);expect(render(wide)).toContain('100%');
  expect(wide.parameters[15]).toBe(p.parameters[15]);  // String keeps its own width.
  expect(physicalCost(wide).us-physicalCost(p).us).toBe(80);
  for(let source=0;source<13;++source){
    const routed=routePatch(p,pairWidth,source,20000);
    expect(routed.modulation.settings[word+1+source]).not.toBe(32768);expect(validateModulation(routed.modulation)).toEqual(routed.modulation);
    expect(physicalCost(routed).us).toBeGreaterThan(physicalCost(p).us+80);
    routed.modulation.settings[pitchWords.partner]=0;expect(playingDepth(routed,pairWidth,source)).toBe(0);
  }
  p.modulation.settings[pitchWords.partner]=0;const alone=parameterPatch(p,pairWidth,65535);expect(physicalCost(alone).us).toBe(physicalCost(p).us);
  const old=validateModulation({...p.modulation,settings:p.modulation.settings.slice(0,519)});expect(old).toEqual(p.modulation);
});
it('puts the dragged dot under the pointer, catches whole harmonics and stays on the string',()=>{
  expect(touchHarmonic(300,0)).toBe(2);expect(touchHarmonic(301.5,0)).toBe(2);expect(touchHarmonic(210,0)).toBe(3);
  expect(touchHarmonic(250,0)).toBeCloseTo(540/220);expect(touchHarmonic(30+540*3/5.5,2)).toBeCloseTo(5.5);
  for(let node=0;node<7;++node)for(const x of [-50,30,31,300,569,570,900]){const h=touchHarmonic(x,node);expect(h).toBeGreaterThanOrEqual(2);expect(h).toBeLessThanOrEqual(8);expect(h).toBeGreaterThan(node+1);}
  expect(render(initialPreset)).toMatch(/role="slider"[^>]*aria-label="Touch position"/);
});
it('lifts the bow off the string gradually when the key is released',()=>{
  const v=initialPreset.parameters.map(n=>n/65535);v[21]=1;v[22]=1;
  const motion=new StringMotion(),at=(t:number,held:boolean)=>motion.frame(t,{values:v,held,key:1,velocity:.8,playing:true,exciter:'clean'});
  let held=at(1,true);for(let i=1;i<=30;++i)held=at(1+i/30,true);
  const heights:number[]=[];let last=held;
  for(let i=1;i<=10;++i){last=at(2+i/30,false);heights.push(last.tip.y);expect(last.active).toBe(true);}
  const string=(f:typeof held)=>Number(f.path.match(/L300.0,([\d.]+)/)?.[1]);
  expect(Number.isFinite(string(last))).toBe(true);
  // One frame after release it has barely moved; it is fully clear within a quarter second.
  const free=new StringMotion();const rest=free.frame(1,{values:v,held:false,key:null,velocity:0,playing:false,exciter:'clean'});
  expect(rest.tip.y).toBeCloseTo(76);expect(Math.abs(heights[0]-held.tip.y)).toBeLessThan(9);expect(last.tip.angle).toBe(0);
});
it('lets every source move Volume, closing it from nothing and keeping envelope shapes',()=>{
  const base=initialPreset.parameters[7]/65535,sources=(values:Record<number,number>)=>Array.from({length:13},(_,i)=>values[i]??0);
  const gain=(p:typeof initialPreset,values:Record<number,number>)=>effectiveParameters(p,sources(values))[7]/base;
  for(let source=0;source<13;++source)expect(()=>physicalPresetFromUnknown(routePatch(initialPreset,7,source,30000))).not.toThrow();
  expect(gain(routePatch(initialPreset,7,0,65536),{0:.25})).toBeCloseTo(.25);
  expect(gain(routePatch(initialPreset,7,1,65536),{1:0})).toBe(0);
  expect(gain(routePatch(initialPreset,7,0,-65536),{0:.25})).toBeCloseTo(1.75);
  expect(gain(routePatch(initialPreset,7,2,65536),{2:0})).toBeCloseTo(1);
  expect(gain(routePatch(initialPreset,7,springSource,65536),{[springSource]:-.5})).toBeCloseTo(.5);
  expect(gain(routePatch(routePatch(initialPreset,7,0,65536),7,5,65536),{0:.5,5:.5})).toBeCloseTo(.25);
  expect(gain(routePatch(initialPreset,7,0,65536,Range.Bipolar),{0:.5})).toBeCloseTo(1);
});
it('starts SkyBow and LunaWave from an Init Patch with nothing connected',()=>{
  const init=factoryPhysicalPresets.find(p=>p.name===initPatchName)!;
  expect(factoryWavetableSounds.some(r=>r.sound.name===initPatchName)).toBe(true);
  expect(init.parameters[21]).toBe(exciterValues.pluck);expect(init.effects.order).toEqual([]);expect(init.effects.values[4][0]).toBe(0);
  for(const id of [8,26,28,29])expect(init.parameters[id]).toBe(0);
  expect(init.modulation.settings[pitchWords.partner]).toBe(0);expect(physicalCost(init).connections).toBe(0);
});
