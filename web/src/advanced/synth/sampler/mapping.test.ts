import {describe,it,expect} from 'vitest';
import {mappedZones,sliceRecording,assignSequentially,findHits,sliceAt,assignToFreeKeys,assignFromKey,keyZones,moveKey,samplerKeys,keyMap,keySounds,sharing,soundsClash,splitByVelocity,takeTurns,addSounds,removeSound,soundEarlier,mostKeySounds} from './mapping.ts';
import {preparePatch} from './prepare.mjs';
import type {Recording,Zone} from './prepare.mjs';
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
 it('lets several sounds share a key, by velocity or in turn, and writes a kit the board can read',async()=>{
  const pad=(asset:number,key:number,more={}):Zone=>({asset,key,lowMidi:0,highMidi:127,fixed:true,color:'#112233',...more});
  let zones:Zone[]=[pad(0,4,{choke:2,cutBy:1,gain:.8}),pad(1,9)];
  // A second sound joins by velocity: the first keeps the soft strikes. It takes the key's color and groups.
  zones=addSounds(zones,4,[2]);
  expect(keySounds(zones,4).map(z=>[z.asset,z.velocityLow,z.velocityHigh,z.roundRobin,z.choke,z.cutBy,z.color])).toEqual([[0,1,63,undefined,2,1,'#112233'],[2,64,127,undefined,2,1,'#112233']]);
  expect(sharing(keySounds(zones,4))).toBe('velocity');expect(sharing(keySounds(zones,9))).toBe('single');
  expect(keySounds(zones,4)[0].gain).toBe(.8);expect(zones.map(z=>z.key)).toEqual([4,4,9]);   // In place, the other key untouched.
  // A third splits the range in three; moving it earlier makes it the middle band.
  zones=addSounds(zones,4,[3]);
  expect(keySounds(zones,4).map(z=>[z.asset,z.velocityLow,z.velocityHigh])).toEqual([[0,1,42],[2,43,84],[3,85,127]]);
  zones=soundEarlier(zones,keySounds(zones,4)[2]);
  expect(keySounds(zones,4).map(z=>[z.asset,z.velocityLow,z.velocityHigh])).toEqual([[0,1,42],[3,43,84],[2,85,127]]);
  // Taking turns: every sound answers every strike, in the order listed; a new one joins the round.
  zones=takeTurns(zones,4);
  expect(keySounds(zones,4).map(z=>[z.asset,z.velocityLow,z.roundRobin])).toEqual([[0,undefined,undefined],[3,undefined,1],[2,undefined,2]]);
  expect(sharing(keySounds(zones,4))).toBe('turns');expect(soundsClash(keySounds(zones,4))).toBe(false);
  zones=addSounds(zones,4,[1]);expect(keySounds(zones,4).map(z=>z.roundRobin??0)).toEqual([0,1,2,3]);
  // The board's picture: the first sound, the color and how many share the key.
  expect(keyMap(zones)).toEqual({4:{asset:0,color:'#112233',sounds:4},9:{asset:1,color:'#112233'}});
  // Editing through the picture keeps a key's sounds; a new color reaches them all; another recording replaces them.
  expect(keySounds(keyZones({...keyMap(zones),4:{asset:0,color:'#abcdef'}},4,zones),4).map(z=>[z.asset,z.color])).toEqual([[0,'#abcdef'],[3,'#abcdef'],[2,'#abcdef'],[1,'#abcdef']]);
  expect(keySounds(keyZones({...keyMap(zones),4:{asset:3,color:'#112233'}},4,zones),4)).toEqual([pad(3,4,{choke:2,cutBy:1,gain:.8,velocityLow:undefined,velocityHigh:undefined,roundRobin:undefined})]);
  expect(keySounds(moveKey(zones,4,20),20)).toHaveLength(4);
  // Removing: those left share as before; the last one is a plain key again.
  zones=removeSound(zones,keySounds(zones,4)[1]);expect(keySounds(zones,4).map(z=>[z.asset,z.roundRobin??0])).toEqual([[0,0],[2,1],[1,2]]);
  const prepared=await preparePatch({name:'Layers',assets:[0,1,2,3].map(i=>({name:`Hit ${i}`,rate:44100,rootMidi:60,mode:2 as const,channels:[Float32Array.from({length:2000},(_,n)=>Math.sin(n*(i+1)*.05)*.4)]})),zones:splitByVelocity(zones,4)});
  expect(prepared.bytes.length).toBeGreaterThan(0);
  zones=removeSound(zones,keySounds(zones,4)[2]);zones=removeSound(zones,keySounds(zones,4)[1]);
  expect(keySounds(zones,4)).toEqual([pad(0,4,{choke:2,cutBy:1,gain:.8,velocityLow:undefined,velocityHigh:undefined,roundRobin:undefined})]);
  // By hand: bands that overlap with the same turn clash, and are named so before a file is written.
  const clash=[pad(0,4,{velocityLow:1,velocityHigh:80}),pad(1,4,{velocityLow:60,velocityHigh:127})];
  expect(sharing(clash)).toBe('custom');expect(soundsClash(clash)).toBe(true);
  await expect(preparePatch({assets:[0,1].map(()=>({rate:44100,rootMidi:60,mode:2 as const,channels:[new Float32Array(2000).fill(.1)]})),zones:clash})).rejects.toThrow(/overlap/);
  // A hand-made arrangement is left as it is; a sound added to it gets a turn of its own.
  const made=[pad(0,4,{velocityLow:1,velocityHigh:60}),pad(1,4,{velocityLow:61,velocityHigh:127}),pad(2,4,{velocityLow:61,velocityHigh:127,roundRobin:1})];
  expect(sharing(made)).toBe('custom');expect(soundsClash(made)).toBe(false);
  const more=addSounds(made,4,[3]);expect(keySounds(more,4)[3].roundRobin).toBe(2);expect(soundsClash(keySounds(more,4))).toBe(false);
  // Sixteen is the most; an empty key simply takes what it is given.
  let many:Zone[]=[pad(0,4)];many=addSounds(many,4,Array.from({length:30},()=>1),'turns');expect(keySounds(many,4)).toHaveLength(mostKeySounds);expect(soundsClash(keySounds(many,4))).toBe(false);
  expect(addSounds([],7,[2,3],'turns','#445566').map(z=>[z.key,z.asset,z.roundRobin??0,z.color])).toEqual([[7,2,0,'#445566'],[7,3,1,'#445566']]);
 });
});
