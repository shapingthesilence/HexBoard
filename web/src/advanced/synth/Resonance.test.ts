import {expect,it} from 'vitest';
import {bodyModes,ridgeHeight} from './Resonance.tsx';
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
it('makes slower tails visible farther back',()=>{
  expect(ridgeHeight(100,1,0)).toBe(100);
  expect(ridgeHeight(100,1,1)).toBeCloseTo(Math.sqrt(10),3);
  expect(ridgeHeight(100,2,1)).toBeGreaterThan(ridgeHeight(100,1,1));
});
