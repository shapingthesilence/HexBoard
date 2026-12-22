import {expect,it} from 'vitest';
import {bodyModes,partialSeries,ridgeHeight} from './Resonance.tsx';
import {defaultModulation,validateModulation,contourWord,customBodyWord,bodyStart} from './schema.ts';

it('retains earlier settings and validates the appended body switch',()=>{
  const m=defaultModulation();
  expect(validateModulation({...m,settings:m.settings.slice(0,292)})).toEqual(m);
  expect(validateModulation({...m,settings:m.settings.slice(0,326)})).toEqual(m);
  m.settings[contourWord]=65535;
  m.settings[customBodyWord]=1;
  m.settings[bodyStart]=1760;
  m.settings[bodyStart+31]=65535;
  expect(validateModulation(m)).toEqual(m);
  m.settings[customBodyWord]=2;
  expect(()=>validateModulation(m)).toThrow();
});
it('interpolates Hz, level and decay across both endpoints',()=>{
  const w=Array(32).fill(0);
  w[0]=1760;w[1]=0x8080;w[16]=5280;w[17]=0xc000;
  expect(bodyModes(w,.5)[0]).toEqual({hz:440,level:.5,decay:1.25});
  expect(bodyModes(w,1)[0].level).toBe(0);
});
it('keeps the reference pitch and limits displayed partials to the audible band',()=>{
  for(const hz of [55,110,220,440,880,1760])for(const contour of [0,.5,1]){
    const p=partialSeries(1,contour,hz,.05,.8);
    expect(p[0]).toBeCloseTo(1,4);
    expect(p.every((n,i)=>n*hz<=22050&&(!i||n>p[i-1]))).toBe(true);
  }
  expect(partialSeries(1,1,220,0,.8)[7]).toBeGreaterThan(partialSeries(1,0,220,0,.8)[7]);
});

it('draws every mode through Nyquist and makes slower tails visible farther back',()=>{
  const partials=partialSeries(.05,.5,55,.1,.75,Infinity);
  expect(partials.length).toBeGreaterThan(350);
  expect(partials.every((n,i)=>n*55<22050&&(!i||n>partials[i-1]))).toBe(true);
  expect(ridgeHeight(100,1,0)).toBe(100);
  expect(ridgeHeight(100,1,1)).toBeCloseTo(Math.sqrt(10),3);
  expect(ridgeHeight(100,2,1)).toBeGreaterThan(ridgeHeight(100,1,1));
});

it('moves the eighth partial even at low stiffness with the fundamental anchored',()=>{
  for(const hz of [110,220,440])for(const stiffness of [0,.5,.8]){
    const dry=partialSeries(stiffness,0,hz,.06,.75);
    const wet=partialSeries(stiffness,1,hz,.06,.75);
    expect(wet[0]).toBeCloseTo(1,4);
    expect(1200*Math.log2(wet[7]/dry[7])).toBeGreaterThan(200);
  }
});
