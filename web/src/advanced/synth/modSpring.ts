import {fromPhysical,rangeCount,ranged} from './modulation.ts';
// Mod Spring: a modulation source every Advanced engine and the FX rack share.
// A selected input drives a weighted, damped spring, and the spring's
// displacement is the source's value. Its settings live in the sound's rack.
// Mirrors src/synth/mod_spring.h in HexBoard Advanced.

/** Where the spring's settings live in the rack: [row, column]. */
export const springCells={input:[13,0],return:[13,1],weight:[13,2],bounce:[13,3],direction:[12,3]} as const;
/** Pressure is per note; Rock and Shake move every note and the rack together. */
export const springInputNames=['Pressure','Rock','Shake'] as const;
export const springDirectionNames=['Both ways','Positive only','Negative only'] as const;
/** Input, return, weight, bounce: Pressure, a 0.4 s return, a quick weight, no bounce. */
export const springRowDefaults=()=>[0,23200,16384,0];
export interface SpringSettings {input:number;direction:number;return:number;weight:number;bounce:number}
export const springSettings=(rack:{values:number[][]}):SpringSettings=>({input:rack.values[13]?.[0]??0,return:rack.values[13]?.[1]??23200,weight:rack.values[13]?.[2]??16384,bounce:rack.values[13]?.[3]??0,direction:rack.values[12]?.[3]??0});

/** The rack with one spring setting changed. */
export function springPatch<R extends {values:number[][]}>(rack:R,setting:keyof SpringSettings,value:number):R{const [row,column]=springCells[setting],values=rack.values.map(r=>[...r]);values[row][column]=value;return {...rack,values};}

const step=512/44100,onsetSeconds=.05,knee=.02;
export const springSigned=(v:number)=>Math.max(-1,(v-32768)/32767);
export const springWord=(depth:number)=>Math.round(32768+Math.max(-1,Math.min(1,depth/65536))*32767);
export const springReturn=(v:number)=>.03+2.97*(v/65535)**2;
/** Return at its maximum holds the spring: Pressure while held, motion until the board moves the other way. */
export const springHolds=(v:number)=>v/65535>=.9995;
export const springHertz=(v:number)=>20*2**(-3.3*v/65535);
export const springDamping=(v:number)=>Math.exp(-1.9*v/65535);
/** Time for a critically damped spring to cover 90% of a step. */
export const springRise=(v:number)=>3.89/(2*Math.PI*springHertz(v));

// Physical Strings keeps Pitch and Mod Spring's routes in its modulation
// settings, after the eighteen envelope/LFO words: Pitch, Pitch's depth from
// each of the ten sources, then Mod Spring's depth to each of the 33
// parameters. Signed words are centred on 32768.
export const pitchWords={pitch:18,routes:19,spring:29, secondMod:62, secondRoutes:80, secondPitch:146, ranges:148,coarse:158,coarseRoutes:159,coarseRanges:171,touchNode:173,partner:174,pickup:175,partnerTune:176,partnerMix:177,partnerTone:178,surface:179} as const;
export const pitchTarget=33,coarseTarget=34,coarseSpan=24,springSource=9,secondModSource=10,pitchCents=200;
export const pitchSettingDefaults=()=>Array(44).fill(32768) as number[];
/** The settings word that holds a Physical Strings route kept in the settings block. */
export const contourTarget=43,contourWord=292,contourRoutes=326;
export const keySource=12,keyRoutes=contourRoutes+14,keyRanges=keyRoutes+contourTarget+1,keyRangeWords=Math.ceil((contourTarget+1)/8);
export const extensions=keyRanges+keyRangeWords,extStride=16;
export const pairAM=44,pairRing=45,pairFeed=46,pairPoint=47,regeneration=48,sweepTarget=49,pairPitch=50,pairPan=51,pairWidth=52;
export const extensionTargets=[pairAM,pairRing,pairFeed,pairPoint,regeneration,sweepTarget,pairPitch,pairPan,pairWidth];
/** One lone word, partnerAlone, sits before Pan. */
export const extensionWord=(id:number)=>extensions+(id-pairAM)*extStride+(id>=pairPan?1:0);
/** 0: String's Offset and Fine move both strings. 1: only the main string. */
export const partnerAlone=extensionWord(pairPan)-1;
/** Pan: 0 is String right and Partner left, 100 is together, 200 is String left and Partner right. */
export const partnerPan=extensionWord(pairPan),panCentre=100;
export const keyTarget=(id:number)=>id>=0&&id<=contourTarget&&![8,21,27,31,39,40,41,42].includes(id);
export const detailTargets=[35,36,37,38,39,40,41,42,contourTarget], bodyTarget=39;
export const detailStart=(id:number)=>id===contourTarget?contourRoutes:180+(id-35)*14;
export const ratioWord=(n:number,d:number)=>256+16*(n-1)+d-1;
export const partnerRatio=(id:number)=>id>=256?((id>>4&15)+1)/((id&15)+1):[0,1.004,1.5,2.001,1][id];
export const routeInSettings=(id:number,source:number)=>id>=coarseTarget||id===pitchTarget||source===springSource||source>=secondModSource;
export const settingsRouteWord=(id:number,source:number)=>{
  if(id>=pairAM)return extensionWord(id)+1+source;
  if(source===keySource)return keyRoutes+id;
  if(id>=35)return detailStart(id)+source;
  if(id===coarseTarget)return pitchWords.coarseRoutes+source;
  if(source>=secondModSource)return (id===pitchTarget?pitchWords.secondPitch:pitchWords.secondRoutes+2*id)+source-secondModSource;
  return id===pitchTarget?pitchWords.routes+source:pitchWords.spring+id;
};

// Those depths fill their words, so the ranges of the second envelope's and
// LFO's connections and of everything onto Pitch follow them, two bits each,
// eight to a word. Zero reads the source as it comes.
export const settingsRangeWords=10,settingsRangeCount=78;
const rangeIndex=(id:number,source:number)=>id>=pairAM?source:source===keySource?id:id>=coarseTarget?source:id===pitchTarget?66+source:source>=secondModSource?2*id+source-secondModSource:-1;
export function settingsRange(settings:number[]|undefined,id:number,source:number){
  const at=rangeIndex(id,source);return at<0?0:(settings?.[(id>=pairAM?extensionWord(id)+14:source===keySource?keyRanges:id>=35?detailStart(id)+12:id===coarseTarget?pitchWords.coarseRanges:pitchWords.ranges)+Math.floor(at/8)]??0)>>2*(at%8)&3;
}
/** The settings word that holds a connection's range, and its value with that range changed; undefined when it has none. */
export function settingsRangePatch(settings:number[],id:number,source:number,range:number){
  const at=rangeIndex(id,source);if(at<0)return undefined;
  const word=(id>=pairAM?extensionWord(id)+14:source===keySource?keyRanges:id>=35?detailStart(id)+12:id===coarseTarget?pitchWords.coarseRanges:pitchWords.ranges)+Math.floor(at/8),shift=2*(at%8);return {word,value:settings[word]&~(3<<shift)|range<<shift};
}
export const validSettingsRanges=(settings:number[])=>
  extensionTargets.every(id=>Array.from({length:16},(_,src)=>settingsRange(settings,id,src))
    .every((range,src)=>!range||(src<13&&range<rangeCount&&ranged(fromPhysical(src)))))&&
  Array.from({length:keyRangeWords*8},(_,id)=>settings[keyRanges+Math.floor(id/8)]>>2*(id%8)&3).every((range,id)=>
    (keyTarget(id)||id>contourTarget||settings[keyRoutes+id]===32768)&&(!range||(keyTarget(id)&&range<rangeCount)))&&
  [coarseTarget,...detailTargets].every(id=>Array.from({length:16},(_,at)=>settings[(id>=35?detailStart(id)+12:pitchWords.coarseRanges)+Math.floor(at/8)]>>2*(at%8)&3)
  .every((range,at)=>!range||(range<rangeCount&&at<12&&ranged(fromPhysical(at)))))&&
  Array.from({length:settingsRangeWords*8},(_,at)=>settings[pitchWords.ranges+Math.floor(at/8)]>>2*(at%8)&3)
  .every((range,at)=>!range||(range<rangeCount&&at<settingsRangeCount&&(at<66||ranged(fromPhysical(at-66)))));

// Sounds saved before Mod Spring kept a Pitch Spring in 24 settings words:
// Source, Amount, Return, Bounce, eighteen route depths onto Amount and
// Return, Weight and Direction.
const oldSpring={source:18,amount:19,return:20,bounce:21,weight:40,direction:41} as const;
export const oldSpringDefaults=[0,32768,23200,0,...Array(18).fill(32768),16384,0];
/** Superseded settings: 40 words (Warble becomes Bounce, new words take defaults) or the 44-word draft with key-edge amounts. */
export const springUpgrade=(settings:number[])=>settings.length===40?[...settings,...oldSpringDefaults.slice(22)]:settings.length===44?settings.slice(0,42):settings;
/** v24 offered seven sources: Tilt X/Y become Rock, the rest Pressure. A v25 Shake becomes Rock. */
export const springSourceUpgrade=(word:number,v25=false)=>(v25?word>=32768:word===10922||word===21844)?32768:0;
/** v23/v24 named Direction by gesture: with a downward bend it keeps its pitch side by swapping. */
export function springLegacyDirection(settings:number[],current:boolean){settings[oldSpring.source]=springSourceUpgrade(settings[oldSpring.source],current);if(!current&&settings[oldSpring.amount]<32768&&settings[oldSpring.direction])settings[oldSpring.direction]=settings[oldSpring.direction]===32768?65535:32768;}
/**
 * A 42-word Pitch Spring becomes a Mod Spring route onto Pitch at the old
 * Amount, and its response moves into the rack's values. Routes onto Amount
 * and Return have no counterpart and are dropped (`dropped` counts them).
 */
export function pitchSpringUpgrade(settings:number[],rackValues:number[][]){
 const next=[...settings.slice(0,18),...pitchSettingDefaults()],values=rackValues.map(row=>[...row]),amount=settings[oldSpring.amount];
 const dropped=settings.slice(22,40).filter(v=>v!==32768).length;
 if(amount===32768)return {settings:next,values,dropped};
 next[pitchWords.routes+springSource]=amount;
 values[13]=[settings[oldSpring.source]>=32768?1:0,settings[oldSpring.return],settings[oldSpring.weight],settings[oldSpring.bounce]];
 // Direction named the side of the tuned pitch; the spring's own side is the
 // other one when the bend is downward.
 const side=Math.round(settings[oldSpring.direction]*2/65535),down=amount<32768;
 values[12][3]=side===0?0:(side===1)!==down?1:2;
 return {settings:next,values,dropped};
}

interface Poles {a1:number;a2:number;b0:number}
const poles=(s:SpringSettings):Poles=>{const w=2*Math.PI*springHertz(s.weight)*step,z=springDamping(s.bounce),r=Math.exp(-z*w),a1=2*r*Math.cos(w*Math.sqrt(Math.max(0,1-z*z))),a2=r*r;return {a1,a2,b0:1-a1+a2};};
/** One spring, advanced in firmware-sized steps. Output is displacement, −1.75…1.75. */
export class SpringState {
 private input=0;private center=0;private held=0;private y1=0;private y2=0;private age=0;
 /** Motion inputs are absolute, so a note started mid-gesture swings into it. */
 seed(input:number,x:number){this.input=this.center=this.held=input===0?x:0;this.y1=this.y2=this.age=0;}
 step(s:SpringSettings,p:Poles,x:number,released:boolean){
  const ret=s.return/65535,holds=ret>=.9995,release=step/(springReturn(s.return)/Math.LN10+step),pressure=s.input===0;
  if(pressure){if(released)x=this.held;else this.held=x;}
  this.input+=(x-this.input)*step/(.01+step);
  let gesture:number;
  if(pressure){
   if(this.age<onsetSeconds){this.age+=step;if(!holds)this.input=this.center=x;}
   gesture=this.input-this.center;
   if(!holds)this.center+=gesture*release;
   if(Math.abs(gesture)<1e-6){gesture=0;if(!holds)this.center=this.input;}
   gesture*=2;
  }else{
   // Kick: follow a movement outward at once, then ease back over Return.
   if(this.input>=0?this.input>=this.center:this.input<=this.center)this.center=this.input;else if(!holds)this.center+=(this.input-this.center)*release;
   gesture=this.center;
  }
  let target=Math.max(-1,Math.min(1,gesture));
  if(Math.abs(target)<1e-6)target=0;
  if((s.direction===1&&target<0)||(s.direction===2&&target>0))target=0;
  target*=Math.abs(target)/(Math.abs(target)+knee);
  let y=p.a1*this.y1-p.a2*this.y2+p.b0*target;
  y=Math.max(-1.75,Math.min(1.75,y));
  if(target===0&&Math.abs(y)<1e-6&&Math.abs(this.y1)<1e-6)y=0;
  this.y2=this.y1;this.y1=y;return y;
 }
}
/** UI approximation for the selected note, never hardware telemetry. */
export class ModSpringPreview {
 private state=new SpringState();private input=-1;private key:unknown;private last=0;private pending=0;value=0;
 /** `pressure` is the displayed note's, 0…1; `motion` the board's Rock or Shake, −1…1. */
 advance(s:SpringSettings,pressure:number,now:number,key:unknown,held=true,motion=0){
  const x=s.input===0?pressure:motion;
  if(this.input!==s.input||this.key!==key){const onset=this.key!==key;this.input=s.input;this.key=key;this.state.seed(s.input,onset&&s.input===0?0:x);this.value=0;this.last=now;this.pending=0;}
  this.pending+=Math.max(0,Math.min(.06,(now-this.last)/1000));this.last=now;
  if(this.pending>=step){const p=poles(s);while(this.pending>=step){this.pending-=step;this.value=this.state.step(s,p,x,!held);}}
  return Math.abs(this.value)<1e-4?0:this.value;
 }
}
export interface SpringResponse {bend:Float32Array;gesture:Float32Array;marks:{at:number;label:string}[];seconds:number;peak:number}
/**
 * The spring's answer to a standard gesture. Pressure: strike, press in, ease
 * off, let go. Rock: a quick rock and back (the lane shows the board's
 * angle). Shake: a push up and a push down (the lane shows the push).
 */
export function springResponse(s:SpringSettings,points=240):SpringResponse {
 const pressure=s.input===0,rock=s.input===1;
 const stage=springHolds(s.return)?.7:Math.max(.45,Math.min(2.4,1.5*springReturn(s.return)+2*springRise(s.weight)));
 const lead=.3*stage,times=[lead,lead+stage,lead+2*stage],seconds=lead+2.8*stage,steps=Math.ceil(seconds/step),p=poles(s),state=new SpringState();
 const bend=new Float32Array(points),gesture=new Float32Array(points);let peak=0;state.seed(s.input,0);
 // Pressure: the strike lands lightly, a deliberate press follows, then eases
 // part of the way back so letting go still has pressure to release.
 const rest=pressure?.25:0,back=pressure?.5:0,moveTime=.15,kick=.6;
 const ramp=(t:number,from:number,to:number,start:number,length:number)=>from+(to-from)*Math.max(0,Math.min(1,(t-start)/length));
 const angle=(t:number)=>{const u=(start:number)=>Math.max(0,Math.min(1,(t-start)/moveTime));return .5-.5*Math.cos(Math.PI*u(times[0]))-(.5-.5*Math.cos(Math.PI*u(times[1])));};
 const pulse=(t:number,start:number)=>t>=start&&t<start+moveTime?Math.sin(Math.PI*(t-start)/moveTime):0;
 for(let n=0,next=0;n<steps;++n){const t=n*step,released=pressure&&t>=times[2];
  let x:number,lane:number;
  if(!pressure){x=kick*(pulse(t,times[0])-pulse(t,times[1]));lane=rock?angle(t):.5+.5*x/kick;}
  else{x=t<times[0]?ramp(t,0,rest,0,.02):t<times[1]?ramp(t,rest,1,times[0],.07):ramp(t,1,back,times[1],.07);lane=released?0:x;}
  const y=state.step(s,p,x,released);peak=Math.max(peak,Math.abs(y));
  for(;next<points&&next/(points-1)*seconds<=t+step;++next){bend[next]=y;gesture[next]=lane;}
 }
 const marks=pressure?[{at:0,label:'strike'},{at:times[0]/seconds,label:'press in'},{at:times[1]/seconds,label:'ease off'},{at:times[2]/seconds,label:'let go'}]:
  rock?[{at:times[0]/seconds,label:'rock'},{at:times[1]/seconds,label:'back'}]:[{at:times[0]/seconds,label:'shake up'},{at:times[1]/seconds,label:'shake down'}];
 return {bend,gesture,seconds,peak,marks};
}
