import {describe,expect,it} from 'vitest';
import {matchAttack} from './attackMatch.ts';
import {preparePcmChannels} from '../sampleEditing.ts';

// A recording: decaying partials plus noise, its own DC, stereo.
function recording(frames:number,seed=1){
 let n=seed;const noise=()=>{n=(n*1103515245+12345)&0x7fffffff;return n/0x7fffffff-.5;};
 return [0,1].map(ch=>Float32Array.from({length:frames},(_,i)=>{const t=i/32000,e=Math.exp(-t*9);
  return .003+e*(.5*Math.sin(2*Math.PI*(220+ch*3)*t)+.25*Math.sin(2*Math.PI*1310*t+ch)+.15*noise())+.01*noise();}));
}

describe('matching an attack clip to its recording',()=>{
 // Prepared as a shared recording is: DC removed and normalized over all of it.
 const source=recording(8000),full={frames:preparePcmChannels(source,32000,true,0,0),channels:2 as const};
 it('finds the region, fades and level the import editor used',()=>{
  const start=1234,length=2000,region=source.map(c=>c.slice(start,start+length));
  const clip={frames:preparePcmChannels(region,32000,true,5,30),channels:2 as const};
  const m=matchAttack(clip,full)!;
  expect(m.start).toBe(start);expect(m.frames).toBe(length);
  expect(Math.abs(m.fadeIn-160)).toBeLessThanOrEqual(1);expect(Math.abs(m.fadeOut-960)).toBeLessThanOrEqual(2);
  // Only the clip's own DC removal is left over.
  expect(m.residualDb).toBeLessThan(-30);expect(m.gain).toBeGreaterThan(1);
 });
 it('reads the default closing fade and no fade in',()=>{
  const region=source.map(c=>c.slice(0,3000)),clip={frames:preparePcmChannels(region,32000,true,0,2),channels:2 as const};
  const m=matchAttack(clip,full)!;
  expect([m.start,m.fadeIn,m.fadeOut]).toEqual([0,0,64]);expect(m.residualDb).toBeLessThan(-35);
 });
 it('follows a fade out that covers most of the clip',()=>{
  const region=source.map(c=>c.slice(500,3000)),clip={frames:preparePcmChannels(region,32000,true,0,70),channels:2 as const};
  const m=matchAttack(clip,full)!;
  expect(m.start).toBe(500);expect(Math.abs(m.fadeOut-2240)).toBeLessThanOrEqual(6);expect(m.residualDb).toBeLessThan(-30);
 });
 it('refuses another recording and another channel count',()=>{
  const other=recording(3000,99).map(c=>c.map((v,i)=>v*Math.sin(i/7))),clip={frames:preparePcmChannels(other,32000,true,0,2),channels:2 as const};
  const m=matchAttack(clip,full);expect(m===undefined||m.residualDb>-10).toBe(true);
  expect(matchAttack({frames:preparePcmChannels([source[0].slice(0,2000)],32000,true,0,2),channels:1},full)).toBeUndefined();
 });
});
