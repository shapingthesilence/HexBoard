import {describe,it,expect} from 'vitest';
import {partialAmountFor,partialOctaves,partialRing,ratioChoices} from './WavetableIntervalControls.tsx';
import {parseRatio} from './wavetableIntervals.ts';

const part=(num=1,den=1)=>[0,32768,num,den,30000,40000,32768];
describe('partials picture',()=>{
 it('retunes a dragged partial by its offset and keeps its ratio',()=>{
  const fifth=part(3,2),moved=[...fifth];moved[1]=partialAmountFor(fifth,1);
  expect(partialOctaves(moved)).toBeCloseTo(1,3);expect(moved.slice(2,4)).toEqual([3,2]);
  expect(partialOctaves(fifth)).toBeCloseTo(Math.log2(1.5),10);
 });
 it('draws longer trails for longer decays',()=>{
  expect(partialRing(.5,1,0)).toBe(.5);
  expect(partialRing(.5,1,1)).toBeGreaterThan(partialRing(.5,.2,1)*10);
 });
 it('offers only valid ratios',()=>{for(const [ratio] of ratioChoices)expect(parseRatio(ratio)).toBeDefined();});
});
