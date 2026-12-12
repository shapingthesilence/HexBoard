import {pitchTarget,routeInSettings,settingsRange,settingsRouteWord,springSigned} from './modSpring.ts';
import {depthWord,wordDepth,wordRange} from './modulation.ts';
// Matches main/audio src/synth/modulation_budget.h and DspBudget::withSpring.
// Capacity units bound patch complexity; they are deliberately not presented
// as measured CPU percentage.
/** Physical Strings sources (Mod Spring is the tenth) and targets (Pitch follows the 33 parameters). */
export const modulationCapacity=96;
export const physicalSourceCount=12,physicalTargetCount=34;
export interface Routing {routes:number[];tiltRoutes:number[];modulation:{routes:number[];settings?:number[]};controllerRoutes?:number[] }
export function destinationCost(id:number){if(id>=33)return 8;return id===7||id===32?1:[0,1,3,6].includes(id)?8:[5,14,15].includes(id)?6:[2,10,11,12,13,22,23,24,25,26].includes(id)?4:2;}
/** Pitch's routes and every Mod Spring route are kept in the settings block. */
/** A connection's depth word, wherever the sound keeps it: its depth and its range (modulation.ts). */
export function routeWord(p:Routing,id:number,source:number){if(routeInSettings(id,source))return depthWord(Math.round(springSigned(p.modulation.settings?.[settingsRouteWord(id,source)]??32768)*65536),settingsRange(p.modulation.settings,id,source));return source<3?p.routes[id*3+source]:source<5?p.tiltRoutes[id*2+source-3]:source<7?p.modulation.routes[id*2+source-5]:(p.controllerRoutes?.[id*2+source-7]??0);}
export const routeDepth=(p:Routing,id:number,source:number)=>wordDepth(routeWord(p,id,source));
export const routeRange=(p:Routing,id:number,source:number)=>wordRange(routeWord(p,id,source));
export function modulationUsage(p:Routing,edit?:{id:number;source:number;value:number}){
 let units=0,connections=0,sources=0,targetsValid=true;
 for(let id=0;id<physicalTargetCount;++id){let bits=0,count=0;for(let source=0;source<physicalSourceCount;++source){const value=edit?.id===id&&edit.source===source?edit.value:routeDepth(p,id,source);if(value){bits|=1<<source;++count;++connections;++units;}}
  // Velocity- and release-only routes do not keep rebuilding a parameter; any route moves Pitch.
  if(id===pitchTarget?count:bits&0xffa)units+=destinationCost(id);sources|=bits;}
 for(let source=1;source<physicalSourceCount;++source)if(source!==2&&(sources&(1<<source)))units+=source===5||source===6||source>=10?2:1;
 return {units,connections,targetsValid,fits:targetsValid};
}
export function budgetAllows(p:Routing,id:number,source:number,value=1){const before=modulationUsage(p),after=modulationUsage(p,{id,source,value});return after.fits||(after.targetsValid&&after.units<=before.units&&after.connections<=before.connections);}
export function sourceContribution(p:Routing,source:number){const copy={routes:[...p.routes],tiltRoutes:[...p.tiltRoutes],modulation:{routes:[...p.modulation.routes],settings:p.modulation.settings?[...p.modulation.settings]:undefined},controllerRoutes:[...(p.controllerRoutes??Array(66).fill(0))]};for(let id=0;id<physicalTargetCount;++id){if(routeInSettings(id,source)){if(copy.modulation.settings)copy.modulation.settings[settingsRouteWord(id,source)]=32768;}else if(source<3)copy.routes[id*3+source]=0;else if(source<5)copy.tiltRoutes[id*2+source-3]=0;else if(source<7)copy.modulation.routes[id*2+source-5]=0;else copy.controllerRoutes[id*2+source-7]=0;}return modulationUsage(p).units-modulationUsage(copy).units;}
