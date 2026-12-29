import {describe,it,expect} from 'vitest';
import {mappedZones,sliceRecording,assignSequentially,findHits,sliceAt,assignToFreeKeys,assignFromKey,keyZones,moveKey,samplerKeys} from './mapping.ts';
import {preparePatch} from './prepare.mjs';
import type {Recording} from './prepare.mjs';
describe('Sampler key editing and slices',()=>{
 it('preserves existing per-key sound settings when editing an assignment color',()=>{const old={asset:0,key:9,color:'#112233',release:780,attack:35,gain:.7,pan:-.3,choke:3};const zones=mappedZones({9:{asset:0,color:'#abcdef'},10:{asset:1,color:'#aabbcc'}},2,[old]);expect(zones[0]).toMatchObject({...old,color:'#abcdef'});expect(zones[1].release).toBeUndefined();expect(old.color).toBe('#112233');expect(mappedZones({9:{asset:1,color:'#abcdef'}},2,[old])[0].release).toBeUndefined();});
 it('slices retained audio and resets old trim/loop coordinates without touching PCM',async()=>{const data=Float32Array.from({length:1024},(_,i)=>i/2048);const a:Recording={id:'source',name:'Trimmed reed',rate:44100,rootMidi:69.0123,channels:[data,data],start:100,end:900,mode:1,loopStart:300,loopEnd:850,crossfade:3};const slices=sliceRecording(a,4);expect(slices).toHaveLength(4);expect(new Set(slices.map(s=>s.id)).size).toBe(4);expect(slices[0].channels[0]).toEqual(data.slice(100,300));for(const s of slices){expect(s).toMatchObject({start:0,end:200,rootMidi:69.0123,mode:2,crossfade:0});expect(s.loopStart).toBeUndefined();expect(s.loopEnd).toBeUndefined();}expect(a.channels[0]).toBe(data);await expect(preparePatch({assets:slices,zones:mappedZones(assignSequentially(slices.length),slices.length)})).resolves.toBeDefined();});
 it('finds percussive hits and starts each slice just before its attack',()=>{const rate=44100,data=new Float32Array(rate*2);const hits=[0,22050,48000,70000];for(const h of hits)for(let i=0;i<4000;i++)data[h+i]=Math.sin(i*.3)*Math.exp(-i/900)*.8;const found=findHits({channels:[data],rate,rootMidi:60});expect(found).toHaveLength(4);found.slice(1).forEach((f,i)=>{expect(f).toBeLessThanOrEqual(hits[i+1]);expect(hits[i+1]-f).toBeLessThan(512);});expect(findHits({channels:[data],rate,rootMidi:60},2)).toHaveLength(2);const slices=sliceAt({channels:[data],rate,rootMidi:60,name:'Loop'},found);expect(slices.map(s=>s.end)).toEqual(found.map((f,i)=>(found[i+1]??data.length)-f));});
 it('assigns new slices to free keys without moving existing assignments',()=>{const map={0:{asset:0,color:'#111111'},2:{asset:1,color:'#222222'}};const next=assignToFreeKeys(map,2,3);expect(next[0]).toEqual(map[0]);expect(next[2]).toEqual(map[2]);expect([next[1].asset,next[3].asset,next[4].asset]).toEqual([2,3,4]);});
 it('puts recordings dropped on a key there and on the free keys after it, leaving the rest of the kit alone',()=>{
  const map={0:{asset:0,color:'#111111'},5:{asset:1,color:'#222222'},6:{asset:2,color:'#333333'}};
  const next=assignFromKey(map,5,3,3);
  expect(next[0]).toEqual(map[0]);expect(next[6]).toEqual(map[6]);
  expect(next[5]).toEqual({asset:3,color:'#222222'});            // The key keeps its colour with its new sound.
  expect(next[7].asset).toBe(4);expect(next[8].asset).toBe(5);     // Key 6 is taken; the others follow it.
  expect(Object.keys(next)).toHaveLength(5);
  // On the last key the rest wrap to the first free ones; with no room left they stay unmapped.
  const last=samplerKeys.at(-1)!.key,wrapped=assignFromKey(map,last,3,2);expect(wrapped[last].asset).toBe(3);expect(wrapped[1].asset).toBe(4);
  const full=Object.fromEntries(samplerKeys.map(k=>[k.key,{asset:0,color:'#000000'}]));expect(Object.values(assignFromKey(full,9,1,3)).filter(a=>a.asset>0)).toEqual([{asset:1,color:'#000000'}]);
  expect(assignFromKey(map,999,3,1)).toBe(map);
 });
 it('keeps a key\'s own settings when its recording is replaced, and moves them with it',()=>{
  const zones=[{asset:0,key:4,color:'#112233',gain:.6,pan:-.4,choke:2,cutBy:1,tuneCents:-200,lowMidi:0,highMidi:127,fixed:true},{asset:1,key:9,color:'#445566',gain:1.2,lowMidi:0,highMidi:127,fixed:true}];
  const replaced=keyZones({4:{asset:2,color:'#112233'},9:{asset:1,color:'#445566'}},3,zones);
  expect(replaced[0]).toMatchObject({asset:2,key:4,gain:.6,pan:-.4,choke:2,cutBy:1,tuneCents:-200,color:'#112233'});
  expect(replaced[1]).toEqual(zones[1]);
  // A new key starts plain.
  expect(keyZones({4:{asset:0,color:'#112233'},20:{asset:2,color:'#abcdef'}},3,zones)[1]).toEqual({asset:2,key:20,lowMidi:0,highMidi:127,fixed:true,color:'#abcdef'});
  // Moving to a free key, and swapping with a taken one.
  expect(moveKey(zones,4,30).map(z=>[z.key,z.asset,z.gain])).toEqual([[30,0,.6],[9,1,1.2]]);
  expect(moveKey(zones,4,9).map(z=>[z.key,z.asset,z.gain])).toEqual([[9,0,.6],[4,1,1.2]]);
  expect(moveKey(zones,4,4)).toBe(zones);expect(moveKey(zones,4,999)).toBe(zones);
 });
});
