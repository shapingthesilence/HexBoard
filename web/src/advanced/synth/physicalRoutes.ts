import {physicalIds} from "./modulation.ts";
import {extensionWord,pairAM,regeneration,sweepTarget,pairPitch,pairPan,pairWidth,panCentre,keyRanges,keyRangeWords,contourTarget,contourWord,pitchTarget,pitchWords,routeInSettings,settingsRange,settingsRangePatch,settingsRangeWords,settingsRouteWord,springSigned,springWord} from './modSpring.ts';
import type {PhysicalSynthClient,PhysicalState} from './client.ts';
import type {PhysicalPreset} from './schema.ts';
import {depthWord,wordDepth,wordRange} from './modulation.ts';
import {cellOf,moveCell} from './physicalMatrixData.ts';
/** Physical Strings sources (Mod Spring is the tenth) and targets (Pitch follows the 33 parameters). */
export const physicalSourceCount=physicalIds.length,physicalTargetCount=pairWidth+1;
export interface Routing {routes:number[];tiltRoutes:number[];modulation:{routes:number[];settings?:number[]};controllerRoutes?:number[] }
/** Pitch's routes and every Mod Spring route are kept in the settings block. */
/** A connection's depth word, wherever the sound keeps it: its depth and its range (modulation.ts). */
export function routeWord(p:Routing,id:number,source:number){if(routeInSettings(id,source))return depthWord(Math.round(springSigned(p.modulation.settings?.[settingsRouteWord(id,source)]??32768)*65536),settingsRange(p.modulation.settings,id,source));return source<3?p.routes[id*3+source]:source<5?p.tiltRoutes[id*2+source-3]:source<7?p.modulation.routes[id*2+source-5]:(p.controllerRoutes?.[id*2+source-7]??0);}
export const routeDepth=(p:Routing,id:number,source:number)=>wordDepth(routeWord(p,id,source));
export const routeRange=(p:Routing,id:number,source:number)=>wordRange(routeWord(p,id,source));
// The two exciter pads, across then up. Every bow and sustained exciter shares
// one; Strike, its variants and Sample share the other.
const strikePad=[2,12],bowPad=[23,22];
const bows=(exciter:number)=>exciter>32767;
const sampled=(p:PhysicalPreset)=>p.sample.enabled&&p.sample.frames.length>0;
/** Whether a control is left out for this exciter and Contact mode. Its connections wait: they neither play, show nor
 * cost anything until it is back. Mirrors Advanced src/synth/protocol.h idleControls. */
export function idleControl(p:PhysicalPreset,id:number){
  const bow=bows(p.parameters[21]),contact=Math.round(p.parameters[8]*4/65535);
  if(id===sweepTarget)return false;
  if(id===pairPitch||id===pairPan||id===pairWidth||(id>=pairAM&&id<regeneration))return !p.modulation.settings[pitchWords.partner];
  switch(id){
    case 2:case 12:return bow||sampled(p);
    case 22:case 23:return !bow;
    case 35:case 36:case 37:case 30:return !p.modulation.settings[pitchWords.partner];
    case 32:return bow||!sampled(p);
    case 16:return contact===0;
    case 9:case 10:return contact===0||contact===4;
    case 11:case 13:return contact===0||contact>2;
    case 17:case 18:case 19:case 20:case 24:case 25:return contact!==4;
    default:return false;
  }
}
/** A connection's depth while its control is in use. */
export const playingDepth=(p:PhysicalPreset,id:number,source:number)=>idleControl(p,id)?0:routeDepth(p,id,source);
/** The sound with another exciter. What is connected to the pad stays on it when the pad's controls change, with its
 * range, curve, modifiers and bypass, and replaces what waited there. The knobs keep their own values. */
export function exciterPatch(p:PhysicalPreset,exciter:number,sample=p.sample):PhysicalPreset{
  let next:PhysicalPreset={...parameterPatch(p,21,exciter),sample};
  if(bows(exciter)===bows(p.parameters[21]))return next;
  const [from,to]=bows(exciter)?[strikePad,bowPad]:[bowPad,strikePad],sources=Array.from({length:physicalSourceCount},(_,s)=>s);
  const bypassed={...p.bypassed};
  // An older sound can hold connections for the arriving pad alone: they are what it has.
  if(!from.some(id=>sources.some(s=>routeDepth(p,id,s)||bypassed[`${id}:${s}`])))return next;
  let matrix=p.matrix;
  from.forEach((id,axis)=>sources.forEach(s=>{
    const at=to[axis],held=bypassed[`${id}:${s}`];
    next=routePatch(routePatch(next,at,s,routeDepth(p,id,s),routeRange(p,id,s)),id,s,0);
    delete bypassed[`${id}:${s}`];delete bypassed[`${at}:${s}`];
    if(held)bypassed[`${at}:${s}`]=held;
    if(matrix)matrix=moveCell(moveCell(matrix,cellOf(at,s)),cellOf(id,s),cellOf(at,s));
  }));
  return {...next,matrix,bypassed:Object.keys(bypassed).length?bypassed:undefined};
}
type Board=Pick<PhysicalSynthClient,'parameter'|'route'|'tiltRoute'|'modRoute'|'controllerRoute'|'modSetting'|'setMatrix'|'setSample'>;
export const sendRoute=(board:Board,id:number,source:number,word:number)=>source>=7?board.controllerRoute(id,source-7,word):source>=5?board.modRoute(id,source-5,word):source>=3?board.tiltRoute(id,source-3,word):board.route(id,source,word);
/** What the board needs to go from a sound to the same one with another exciter, in order. The arriving pad's
 * connections go while it is still out of use, and the leaving pad's once it is, so the board weighs the whole change
 * as the exciter lands. */
export function exciterEdits(was:PhysicalPreset,next:PhysicalPreset){
  const edits:[string,(board:Board)=>Promise<PhysicalState>][]=[],old=was.modulation.settings,settings=next.modulation.settings;
  const [shown,left]=bows(next.parameters[21])?[bowPad,strikePad]:[strikePad,bowPad];
  const setting=(i:number)=>{if(settings[i]!==old[i])edits.push([`ms${i}`,board=>board.modSetting(i,settings[i])]);};
  const connections=(pad:number[])=>{for(const id of pad)for(let s=0;s<physicalSourceCount;++s){
    if(routeInSettings(id,s)){setting(settingsRouteWord(id,s));continue;}
    const word=routeWord(next,id,s);
    if(word!==routeWord(was,id,s))edits.push([`r${id}:${s}`,board=>sendRoute(board,id,s,word)]);
  }};
  for(let i=0;i<settingsRangeWords;++i)setting(pitchWords.ranges+i);
  for(let i=0;i<keyRangeWords;++i)setting(keyRanges+i);
  connections(shown);
  const matrix=next.matrix;if(matrix&&matrix!==was.matrix)edits.push(['matrix',board=>board.setMatrix(matrix)]);
  edits.push(['p21',board=>board.parameter(21,next.parameters[21])]);
  if(next.sample.enabled!==was.sample.enabled)edits.push(['sample',board=>board.setSample(next.sample)]);
  connections(left);
  return edits;
}
/** The sound with one connection at a depth. Its range stays as it was unless one is given; one that is removed leaves none behind. */
export function routePatch(p:PhysicalPreset,id:number,source:number,depth:number,range=routeRange(p,id,source)):PhysicalPreset{
 const word=depthWord(depth,range),put=(values:number[],at:number)=>values.map((v,i)=>i===at?word:v);
 if(routeInSettings(id,source)){
  const settings=p.modulation.settings.map((v,i)=>i===settingsRouteWord(id,source)?springWord(depth):v),ranged=settingsRangePatch(settings,id,source,depth?range:0);
  if(ranged)settings[ranged.word]=ranged.value;
  return {...p,modulation:{...p.modulation,settings}};
 }
 return source<3?{...p,routes:put(p.routes,id*3+source)}:source<5?{...p,tiltRoutes:put(p.tiltRoutes,id*2+source-3)}:source<7?{...p,modulation:{...p.modulation,routes:put(p.modulation.routes,id*2+source-5)}}
  :{...p,controllerRoutes:put(p.controllerRoutes??Array(66).fill(0),id*2+source-7)};
}
/** Position at a fraction of the string: 0 is a half, 6 an eighth. */
export const fractionPosition=(node:number)=>Math.round(node*65535/6);
// The knobs and previews share a normalized scale. Keep storage in cents and percent.
export function detailBase(p:PhysicalPreset,id:number){
  // Sounds saved before Position keep one of seven fixed fractions.
  if(id===sweepTarget&&p.modulation.settings[pitchWords.touchNode]<7)return fractionPosition(p.modulation.settings[pitchWords.touchNode]);
  if(id===pairPan)return Math.round(p.modulation.settings[extensionWord(id)]*65535/(2*panCentre));
  if(id>=pairAM)return p.modulation.settings[extensionWord(id)];
  if(id===contourTarget)return p.modulation.settings[contourWord];
  if(id>=39){const word=p.effects.values[4][id-39];return id===40?65535-word:word;}
  const v=p.modulation.settings[pitchWords.partnerTune+id-35];
  return Math.round(65535*(id===35?v/4800:id===38?(100+(v>100?100-v:v))/200:v/100));
}
export function detailValue(id:number,word:number){
  if(id===pairPan)return Math.round(word*2*panCentre/65535);
  if(id>=39)return id===40?65535-word:word;
  if(id===38){const v=Math.round(word*200/65535)-100;return v<0?100-v:v;}
  return Math.round(word*(id===35?4800:100)/65535);
}
export const parameterPatch=(p:PhysicalPreset,id:number,value:number):PhysicalPreset=>id>=39&&id<contourTarget?
  {...p,effects:{...p.effects,values:p.effects.values.map((row,i)=>i!==4?row:row.map((v,j)=>j===id-39?detailValue(id,value):v))}}:
  id>=35?{...p,modulation:{...p.modulation,settings:p.modulation.settings.map((v,i)=>id===sweepTarget&&i===pitchWords.touchNode?7:i===(id>=pairAM?extensionWord(id):id===contourTarget?contourWord:pitchWords.partnerTune+id-35)?detailValue(id,value):v)}}:
  id>=pitchTarget?({...p,modulation:{...p.modulation,settings:p.modulation.settings.map((v,i)=>i===(id===pitchTarget?pitchWords.pitch:pitchWords.coarse)?value:v)}}):({...p,parameters:p.parameters.map((v,i)=>i===id?value:v)});
