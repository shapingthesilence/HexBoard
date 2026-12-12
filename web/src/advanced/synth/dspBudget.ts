import {pitchTarget,pitchWords,routeInSettings,settingsRangePatch,settingsRouteWord,springWord} from './modSpring.ts';
import {fxRoutingUsage} from './fxRouting.ts';
import {monoEnabled} from './mono.ts';
import {modulationUsage,physicalSourceCount,physicalTargetCount,routeDepth,routeRange} from './modulationBudget.ts';
import {depthWord} from './modulation.ts';
import {fxBypassed,fxRouteCount,fxSourceCount,fxSourceIds,type PhysicalPreset,type FxRack} from './schema.ts';
export const dspCapacity=2873,dspDeadline=2902;
export const effectDspCost=(id:number)=>id===1?60:id===2?220:id===3?40:id===4?200:id===5?200:id===6?86:id===7?70:id===8?60:0;
export function dspUsage(p:PhysicalPreset){
 const mono=monoEnabled(p),routing=modulationUsage(p),fx=fxRoutingUsage(p.effects),bow=p.parameters[21]>32767;
 const enabled=(id:number)=>p.parameters[id]>0||Array.from({length:physicalSourceCount},(_,s)=>routeDepth(p,id,s)).some(Boolean);
 // A source moving Pitch retunes the string as it plays.
 const pitchRouted=[...p.modulation.settings.slice(pitchWords.routes,pitchWords.spring),...p.modulation.settings.slice(pitchWords.secondPitch,pitchWords.ranges)].some(v=>v!==32768);
 // Effects switched off (their bypass bit) run nothing.
 const rack=p.effects.order.reduce((sum,id)=>sum+(id&&fxBypassed(p.effects,id)?0:effectDspCost(id)),(p.effects.values[4][0]>0?80:0)+fx.cost);
 const units=(pitchRouted?(mono?65:200):0)+(mono?650:1250)+rack+(mono?1:3)*routing.units+(bow?(mono?100:350):p.sample.enabled&&p.sample.frames.length?(mono?200:730)+(p.sample.loop?.mode?40:0):0)+(enabled(26)?(mono?40:150):0)+(!bow&&enabled(29)?(mono?55:200):0)+(enabled(28)?(mono?20:60):0)+(p.parameters[8]>0?(mono?25:70):0);
 return {...routing,connections:routing.connections+fx.connections,targetsValid:routing.targetsValid&&fx.valid,units,modulationUnits:routing.units,fits:units<=dspCapacity&&routing.targetsValid&&fx.valid};
}
export function dspAllows(before:PhysicalPreset,after:PhysicalPreset){const a=dspUsage(before),b=dspUsage(after);return b.fits||(b.targetsValid&&b.units<=a.units);}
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
export function dspRouteAllows(p:PhysicalPreset,id:number,source:number,value=2){return dspAllows(p,routePatch(p,id,source,value));}
export function dspSourceContribution(p:PhysicalPreset,source:number){let next=p;for(let id=0;id<physicalTargetCount;++id)if(routeDepth(next,id,source))next=routePatch(next,id,source,0);const s=fxSourceIds.indexOf(source);if(s>=0)next={...next,effects:{...next.effects,routes:(next.effects.routes??Array(fxRouteCount).fill(0)).map((v,i)=>i%fxSourceCount===s?0:v)}};return dspUsage(p).units-dspUsage(next).units;}
export const parameterPatch=(p:PhysicalPreset,id:number,value:number):PhysicalPreset=>id===pitchTarget?({...p,modulation:{...p.modulation,settings:p.modulation.settings.map((v,i)=>i===pitchWords.pitch?value:v)}}):({...p,parameters:p.parameters.map((v,i)=>i===id?value:v)});
export const rackPatch=(p:PhysicalPreset,effects:FxRack):PhysicalPreset=>({...p,effects});
