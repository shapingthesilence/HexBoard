import {hexBoardGeometry} from '../../../catalogs/hexBoardGeometry.ts';
import type {Recording,Zone} from './prepare.mjs';
/** What a key plays: its first sound and color, and how many sounds share it when there are several. */
export interface Assignment {asset:number;color:string;sounds?:number}
export type KeyMap=Record<number,Assignment>;
// Content geometry contains seven command keys. Advanced scanner IDs contain
// only the 133 playing keys, in alternating rows of nine and ten.
export const samplerKeys=hexBoardGeometry.filter(k=>k.role==='note').map((k,key)=>({...k,key}));
export const sampleColors=['#bb668e','#658eda','#dfad57','#63b899','#9979d4','#d37a55'];
export function assignSequentially(count:number):KeyMap{return Object.fromEntries(samplerKeys.slice(0,count).map((k,i)=>[k.key,{asset:i,color:sampleColors[i%sampleColors.length]}]));}
export function mappedZones(map:KeyMap,count:number,previous:Zone[]=[]):Zone[]{return Object.entries(map).filter(([key,a])=>samplerKeys.some(k=>k.key===+key)&&Number.isInteger(a.asset)&&a.asset>=0&&a.asset<count).map(([key,a])=>({...previous.find(z=>z.key===+key&&z.asset===a.asset),asset:a.asset,key:+key,lowMidi:0,highMidi:127,fixed:true,color:a.color}));}
export function removeRecording(map:KeyMap,index:number):KeyMap{return Object.fromEntries(Object.entries(map).filter(([,a])=>a.asset!==index).map(([k,a])=>[k,{...a,asset:a.asset>index?a.asset-1:a.asset}]));}
/** Next unassigned keys, in board order, for `count` new recordings starting at `firstAsset`. */
export function assignToFreeKeys(map:KeyMap,firstAsset:number,count:number):KeyMap{
 const free=samplerKeys.filter(k=>!map[k.key]).slice(0,count);
 return {...map,...Object.fromEntries(free.map((k,i)=>[k.key,{asset:firstAsset+i,color:sampleColors[(firstAsset+i)%sampleColors.length]}]))};
}
/**
 * Keys for `count` new recordings dropped on `key`: the first takes that key, whatever it held,
 * and the rest the free keys that follow it in board order, then those before it. A key that
 * already had a colour keeps it.
 */
export function assignFromKey(map:KeyMap,key:number,firstAsset:number,count:number):KeyMap{
 const at=samplerKeys.findIndex(k=>k.key===key);if(at<0||count<1)return map;
 const free=[...samplerKeys.slice(at+1),...samplerKeys.slice(0,at)].filter(k=>!map[k.key]).slice(0,count-1);
 return {...map,[key]:{asset:firstAsset,color:map[key]?.color??sampleColors[firstAsset%sampleColors.length]},
  ...Object.fromEntries(free.map((k,i)=>[k.key,{asset:firstAsset+1+i,color:sampleColors[(firstAsset+1+i)%sampleColors.length]}]))};
}
/**
 * A kit's regions for `map`. A key whose first sound is the one `map` names keeps all its
 * sounds and their settings, in `map`'s color. A key given another recording plays that alone,
 * with the settings its first sound had (level, pan, groups and the rest). `mappedZones` by
 * itself keeps settings only for the same recording and knows one sound a key.
 */
export function keyZones(map:KeyMap,count:number,previous:Zone[]=[]):Zone[]{
 return mappedZones(map,count,previous).flatMap(z=>{
  const kept=previous.filter(old=>old.key===z.key);
  if(!kept.length)return [z];
  return kept[0].asset===z.asset?kept.map(old=>({...old,color:z.color})):[{...kept[0],...z,velocityLow:undefined,velocityHigh:undefined,roundRobin:undefined}];
 });
}
/** What each key plays, for the board: its first sound, its color and how many sounds it has. */
export function keyMap(zones:Zone[]):KeyMap{
 const map:KeyMap={};
 for(const z of zones){if(z.key===undefined||z.key===65535)continue;const had=map[z.key];if(had)had.sounds=(had.sounds??1)+1;else map[z.key]={asset:z.asset,color:z.color??'#658eda'};}
 return map;
}
/** The most sounds one key holds: the board gives overlapping regions sixteen places to take turns in. */
export const mostKeySounds=16;
/** A key's sounds, in the order they are stored. */
export const keySounds=(zones:Zone[],key:number)=>zones.filter(z=>z.key===key);
/**
 * How a key's sounds share it: `velocity` when each answers its own band of strikes, `turns`
 * when they all answer every strike and play one after another, `single`, or `custom` for
 * anything else that still plays (bands that each take turns, as an imported kit may have).
 */
export function sharing(sounds:Zone[]):'single'|'velocity'|'turns'|'custom'{
 if(sounds.length<2)return 'single';
 const full=sounds.every(z=>(z.velocityLow??1)===1&&(z.velocityHigh??127)===127),places=new Set(sounds.map(z=>z.roundRobin??0));
 if(full&&places.size===sounds.length)return 'turns';
 const bands=[...sounds].sort((a,b)=>(a.velocityLow??1)-(b.velocityLow??1));
 if(places.size===1&&bands.every((z,i)=>(z.velocityLow??1)<=(z.velocityHigh??127)&&(!i||(z.velocityLow??1)>(bands[i-1].velocityHigh??127))))return 'velocity';
 return 'custom';
}
/** Two of a key's sounds answer the same strike with the same turn: the board would have to choose, and Sync refuses to write that. */
export const soundsClash=(sounds:Zone[])=>sounds.some((a,i)=>sounds.some((b,j)=>j<i&&(a.roundRobin??0)===(b.roundRobin??0)&&(a.velocityLow??1)<=(b.velocityHigh??127)&&(b.velocityLow??1)<=(a.velocityHigh??127)));
const onKey=(zones:Zone[],key:number,change:(sounds:Zone[])=>Zone[]):Zone[]=>{
 const sounds=keySounds(zones,key);if(!sounds.length)return zones;
 const next=change(sounds),at=zones.indexOf(sounds[0]),rest=zones.filter(z=>z.key!==key);
 return [...rest.slice(0,Math.min(at,rest.length)),...next,...rest.slice(Math.min(at,rest.length))];
};
/** Gives each of a key's sounds an even band of velocity, the first the softest strikes. */
export function splitByVelocity(zones:Zone[],key:number):Zone[]{
 return onKey(zones,key,sounds=>sounds.map((z,i)=>({...z,roundRobin:undefined,velocityLow:1+Math.floor(i*127/sounds.length),velocityHigh:Math.floor((i+1)*127/sounds.length)})));
}
/** Lets a key's sounds take turns: each answers every strike, in the order listed. */
export function takeTurns(zones:Zone[],key:number):Zone[]{
 return onKey(zones,key,sounds=>sounds.map((z,i)=>({...z,velocityLow:undefined,velocityHigh:undefined,roundRobin:i||undefined})));
}
// Sharing again after the sounds changed: bands or turns for the new count; a hand-made arrangement is left alone.
const shareAs=(zones:Zone[],key:number,how:ReturnType<typeof sharing>):Zone[]=>how==='turns'?takeTurns(zones,key):how==='custom'?zones:splitByVelocity(zones,key);
/**
 * Adds recordings to a key as further sounds, up to sixteen. They share the key as its sounds
 * already do; a key with one sound starts `as` asked (by velocity unless told otherwise). The
 * new sounds take the key's color and groups. A key with nothing on it is given them outright.
 */
export function addSounds(zones:Zone[],key:number,assets:number[],as:'velocity'|'turns'='velocity',color='#658eda'):Zone[]{
 const had=keySounds(zones,key),room=assets.slice(0,Math.max(0,mostKeySounds-had.length));if(!room.length)return zones;
 const first=had[0],how=had.length>1?sharing(had):as;
 const added=room.map(asset=>({asset,key,lowMidi:0,highMidi:127,fixed:true,color:first?.color??color,...(first?.choke?{choke:first.choke}:{}),...(first?.cutBy!==undefined?{cutBy:first.cutBy}:{})} as Zone));
 const next=first?onKey(zones,key,sounds=>[...sounds,...added]):[...zones,...added];
 // Past the first sound a hand-made arrangement gets a turn of its own, so nothing clashes.
 return how==='custom'?onKey(next,key,sounds=>sounds.map((z,i)=>i<had.length?z:{...z,roundRobin:Math.min(15,Math.max(0,...had.map(h=>h.roundRobin??0))+1+i-had.length)})):shareAs(next,key,how);
}
/** Takes one sound off a key; those left share it as before. */
export function removeSound(zones:Zone[],zone:Zone):Zone[]{
 const key=zone.key;if(key===undefined||!zones.includes(zone))return zones;
 const how=sharing(keySounds(zones,key)),next=zones.filter(z=>z!==zone),left=keySounds(next,key);
 return left.length===1?onKey(next,key,sounds=>sounds.map(z=>({...z,velocityLow:undefined,velocityHigh:undefined,roundRobin:undefined}))):shareAs(next,key,how);
}
/** Moves one of a key's sounds a place earlier: softer, or sooner in turn. */
export function soundEarlier(zones:Zone[],zone:Zone):Zone[]{
 const key=zone.key;if(key===undefined)return zones;
 const sounds=keySounds(zones,key),at=sounds.indexOf(zone);if(at<1)return zones;
 const how=sharing(sounds);
 return shareAs(onKey(zones,key,all=>{const next=[...all];[next[at-1],next[at]]=[next[at],next[at-1]];return next;}),key,how);
}
/** Moves the sound on key `from` to key `to`, with its settings; a sound already there takes `from`. */
export function moveKey(zones:Zone[],from:number,to:number):Zone[]{
 if(from===to||!samplerKeys.some(k=>k.key===to))return zones;
 return zones.map(z=>z.key===from?{...z,key:to}:z.key===to?{...z,key:from}:z);
}
/** Equal-length slice starts across the retained audio. */
export function equalSlicePoints(source:Recording,count:number):number[]{
 const start=source.start??0,end=source.end??source.channels[0].length,length=end-start;
 if(!Number.isInteger(count)||count<2||count>64||length<count*4||start<0||end>source.channels[0].length)throw Error('Choose 2–64 slices with at least four retained frames each.');
 return Array.from({length:count},(_,i)=>start+Math.floor(i*length/count));
}
/**
 * Slice starts at percussive hits: frames where short-term energy jumps well
 * above the preceding level. Each start is moved back to the quietest frame
 * just before the hit so slices begin without a click. Always includes the
 * retained start; keeps the strongest hits when there are more than `max`.
 */
export function findHits(source:Recording,max=32,sensitivity=.5):number[]{
 const start=source.start??0,end=source.end??source.channels[0].length,hop=256,minGap=Math.round(source.rate*.06);
 const level:number[]=[];
 for(let at=start;at<end;at+=hop){let sum=0,n=0;for(let i=at;i<Math.min(end,at+hop);i++){let x=0;for(const c of source.channels)x+=c[i];x/=source.channels.length;sum+=x*x;n++;}level.push(Math.sqrt(sum/Math.max(1,n)));}
 const peak=Math.max(...level,1e-9),ratio=2.6-1.6*Math.max(0,Math.min(1,sensitivity)),floor=peak*(.12-.1*Math.max(0,Math.min(1,sensitivity)));
 const hits:{frame:number;strength:number}[]=[];
 for(let i=1;i<level.length;i++){
  const before=Math.max(level[i-1],(level[i-2]??0)*.8,peak*1e-3),strength=level[i]/before;
  if(level[i]<floor||strength<ratio)continue;
  let frame=start+i*hop,quiet=Infinity;
  for(let f=Math.max(start,frame-hop);f<frame;f++){const x=Math.abs(source.channels[0][f]);if(x<quiet){quiet=x;frame=f;}}
  const last=hits.at(-1);
  if(last&&frame-last.frame<minGap){if(strength>last.strength)hits[hits.length-1]={frame,strength};continue;}
  if(frame-start<minGap)continue;
  hits.push({frame,strength});
 }
 return [start,...hits.sort((a,b)=>b.strength-a.strength).slice(0,Math.max(0,max-1)).map(h=>h.frame).sort((a,b)=>a-b)];
}
/** Split the retained audio at `points` (frame starts, ascending). */
export function sliceAt(source:Recording,points:number[]):Recording[]{
 const end=source.end??source.channels[0].length,starts=[...new Set(points)].filter(p=>p>=0&&p<end).sort((a,b)=>a-b);
 if(starts.length<2)throw Error('Need at least two slices.');
 return starts.map((first,i)=>{const last=starts[i+1]??end;return {...source,id:`${source.id??source.name??'Recording'}:slice:${i}`,name:`${source.name??'Recording'} · ${i+1}`,channels:source.channels.map(c=>c.slice(first,last)),mode:2,start:0,end:last-first,loopStart:undefined,loopEnd:undefined,crossfade:0};});
}
export function sliceRecording(source:Recording,count:number):Recording[]{return sliceAt(source,equalSlicePoints(source,count));}
