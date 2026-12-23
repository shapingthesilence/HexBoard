import {describe, expect, it} from 'vitest';
import {saturate} from './stringDrive.ts';
describe('string bridge saturation', () => {
  it('bounds every shape by the ceiling and never adds loop energy', () => {
    for (const character of [0, 1, 2] as const) for (const scale of [1, .8]) for (let x = -1.5; x <= 1.5; x += .01) {
      const y = saturate(x, character, scale);
      expect(Math.abs(y)).toBeLessThanOrEqual(.25 * scale + 1e-9);
      expect(Math.abs(y)).toBeLessThanOrEqual(Math.abs(x) + 1e-9);
    }
  });
  it('draws Warm as a continuous cubic, Edge as a clip and Fold as a reflection', () => {
    expect(saturate(.375, 0, 1)).toBeCloseTo(.25, 6);
    expect(saturate(.374, 0, 1)).toBeCloseTo(.25, 3);
    expect(saturate(.6, 1, 1)).toBe(.25);
    expect(saturate(.5, 2, 1)).toBeCloseTo(0, 6);
    expect(saturate(-.4, 2, 1)).toBeCloseTo(-.1, 6);
    expect(saturate(2, 2, 1)).toBeCloseTo(-.25, 6);
  });
});

import {driveWords,driveModel,response} from './stringDrive.ts';
const cycle=Array.from({length:128},(_,i)=>i*Math.PI/64);
const basis=Array.from({length:12},(_,i)=>cycle.map(t=>[Math.cos((i+1)*t),Math.sin((i+1)*t)]));
function harmonics(shape:(x:number)=>number){
  const wave=cycle.map(t=>shape(Math.sin(t)));
  return basis.map(pair=>{
    let a=0,b=0;
    for(let j=0;j<128;j++){a+=wave[j]*pair[j][0];b+=wave[j]*pair[j][1];}
    return Math.hypot(a,b)/64;
  });
}
it('keeps original selector bins and all drive models distinct at the wire boundary',()=>{
  expect([0,32768,65535].map(driveModel)).toEqual([0,1,2]);
  expect(driveModel(32767)).toBe(1);
  driveWords.forEach((word,i)=>{
    expect(driveModel(Math.fround(word/65535)*65535)).toBe(i);
    expect(response(i,0)(-.33)).toBe(-.33);
    for(const value of harmonics(response(i,1)))expect(Number.isFinite(value)).toBe(true);
  });
  const octave=harmonics(response(7,1));
  expect(octave[1]).toBeGreaterThan(.6);
  expect(octave[0]).toBeLessThan(.001);
});
