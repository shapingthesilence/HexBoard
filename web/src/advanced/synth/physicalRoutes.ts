import {coarseTarget,pitchTarget,pitchWords,routeInSettings,settingsRange,settingsRangePatch,settingsRouteWord,springSigned,springWord} from './modSpring.ts';
import type {PhysicalPreset} from './schema.ts';
import {depthWord,wordDepth,wordRange} from './modulation.ts';
/** Physical Strings sources (Mod Spring is the tenth) and targets (Pitch follows the 33 parameters). */
export const physicalSourceCount=12,physicalTargetCount=coarseTarget+1;
export interface Routing {routes:number[];tiltRoutes:number[];modulation:{routes:number[];settings?:number[]};controllerRoutes?:number[] }
/** Pitch's routes and every Mod Spring route are kept in the settings block. */
/** A connection's depth word, wherever the sound keeps it: its depth and its range (modulation.ts). */
export function routeWord(p:Routing,id:number,source:number){if(routeInSettings(id,source))return depthWord(Math.round(springSigned(p.modulation.settings?.[settingsRouteWord(id,source)]??32768)*65536),settingsRange(p.modulation.settings,id,source));return source<3?p.routes[id*3+source]:source<5?p.tiltRoutes[id*2+source-3]:source<7?p.modulation.routes[id*2+source-5]:(p.controllerRoutes?.[id*2+source-7]??0);}
export const routeDepth=(p:Routing,id:number,source:number)=>wordDepth(routeWord(p,id,source));
export const routeRange=(p:Routing,id:number,source:number)=>wordRange(routeWord(p,id,source));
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
export const parameterPatch=(p:PhysicalPreset,id:number,value:number):PhysicalPreset=>id>=pitchTarget?({...p,modulation:{...p.modulation,settings:p.modulation.settings.map((v,i)=>i===(id===pitchTarget?pitchWords.pitch:pitchWords.coarse)?value:v)}}):({...p,parameters:p.parameters.map((v,i)=>i===id?value:v)});
