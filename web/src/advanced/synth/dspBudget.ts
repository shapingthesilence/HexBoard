import {driveModel} from './stringDrive.ts';
import {delayHeardLate,exciterValues,fxBypassed,fxDelay,fxDelayRow,fxRouteCount,fxSourceCount,fxSourceIds,fxTargetIds,type FxRack,type PhysicalPreset} from './schema.ts';
import {pitchWords,coarseTarget,pitchTarget} from './modSpring.ts';
import {monoEnabled} from './mono.ts';
import {idleControl,physicalSourceCount,physicalTargetCount,playingDepth,routeDepth,routePatch} from './physicalRoutes.ts';
import {voiceTarget,rackCell} from './physicalMatrixData.ts';
import {attackEncoding,AttackEncoding} from './wavetableAttack.ts';
import {P,Warp,openResonance,option,rackConnection,routeActive,sourceCount,unusedModifier,type WavetablePatch} from './wavetableSchema.ts';
// What a sound costs to play: microseconds of an audio block's 2,902 µs, at the
// worst moment, for eight held voices and two releasing tails. Each thing a
// player can switch on has one price. The board checks edits with the same
// prices (Advanced src/synth/dsp_budget.h), and its dsp_budget suite prices the
// same sounds with both, so change them together.
export const dspLimitUs=2873;
/** Whether an edit fits, or at least makes an over-budget sound no dearer. */
export const dspAccepts=(before:number,after:number)=>after<=dspLimitUs||after<=before;

// Distortion, Reverb, Volume Steps, Chorus, Filter, Ensemble, EQ, Crusher, Delay.
const effectUs=[0,60,220,40,200,200,86,70,60,120],rackConnectionUs=3;
// Steady lines are read ahead in the background. A source on the Delay's Time keeps the repeats gliding, and a gliding
// block waits for its reads, of up to half as much again.
const delayMovingUs=95,delayTimeRoutes=fxTargetIds.indexOf(fxDelayRow*4)*fxSourceCount;
const delayMoving=(rack:FxRack)=>rack.order.includes(fxDelay)&&!fxBypassed(rack,fxDelay)&&(rack.routes??[]).slice(delayTimeRoutes,delayTimeRoutes+fxSourceCount).some(Boolean);
// An Offset reads the late side's line once more each block, and that read glides too while a source moves Time.
const delayOffsetUs=40,delayOffsetMovingUs=15,delayLate=(rack:FxRack)=>rack.order.includes(fxDelay)&&!fxBypassed(rack,fxDelay)&&delayHeardLate(rack);
export const rackCost=(rack:FxRack)=>rack.order.reduce((us,id)=>us+(id&&fxBypassed(rack,id)?0:effectUs[id]),0)+rackConnectionUs*(rack.routes??[]).filter(Boolean).length+(delayMoving(rack)?delayMovingUs:0)+(delayLate(rack)?delayOffsetUs+(delayMoving(rack)?delayOffsetMovingUs:0):0);

export type WavetableStage='oscillator'|'osc2'|'warp'|'unison'|'layers'|'sub'|'resonator'|'drive'|'filter'|'amp'|'fx'|'output';
export interface WavetableCost {us:number;stages:Record<WavetableStage,number>;fits:boolean}
const moved=(p:WavetablePatch,id:number)=>p.routes.some(r=>routeActive(r)&&r.destination===id);
export const wavetableAmountActive=(p:WavetablePatch,id:number)=>p.parameters[id]>0||moved(p,id);
/** True when the filter is skipped: switched off, or an open low-pass with no resonance or movement. */
export const filterOpen=(p:WavetablePatch)=>option(P.FilterBypass,p.parameters[P.FilterBypass])===1||option(P.FilterMode,p.parameters[P.FilterMode])===0&&p.parameters[P.Cutoff]>=65470&&p.parameters[P.Resonance]<openResonance&&
  p.parameters[P.KeyTrack]===0&&p.parameters[P.FilterStereo]===32768&&![P.Cutoff,P.Resonance,P.KeyTrack,P.FilterStereo].some(id=>moved(p,id));
export function wavetableCost(p:WavetablePatch&{effects?:FxRack}):WavetableCost {
  const choice=(id:number)=>option(id,p.parameters[id]),on=(id:number)=>wavetableAmountActive(p,id);
  const copies=choice(P.Unison)+1,warp=choice(P.WarpMode);
  // Each copy blends two spectral levels unless the table plays fully bright.
  const copy=p.parameters[P.Brightness]<65470||moved(p,P.Brightness)||warp?275:175;
  const stereoAttack=choice(P.TransientShape)===3&&attackEncoding(p.parameters[P.AttackFrames])===AttackEncoding.Stereo32;
  // Routes and their modifiers, and a little more for one read through a drawn curve.
  const route=(us:number,r:{curve?:number})=>us+(r.curve?10:6);
  const modifiers=p.modifiers.filter(m=>m.source!==sourceCount&&m.depth!==0&&(m.route<rackConnection?routeActive(p.routes[m.route]):!!p.effects?.routes?.[m.route-rackConnection]));
  const stages:Record<WavetableStage,number>={
    oscillator:400+copy,
    unison:(copies-1)*copy,
    warp:!warp?0:warp===Warp.Sync||warp===Warp.Pwm?80+40*copies:15+32*copies,
    osc2:on(P.Osc2Level)||on(P.PhaseMod)?(choice(P.Osc2Shape)===5?225:85)+(on(P.PhaseMod)?95:0):0,
    sub:on(P.Sub)?[30,30,80,45][choice(P.SubShape)]:0,  // Sine, triangle, square, saw.
    layers:(on(P.Noise)?20:0)+(on(P.Transient)?stereoAttack?140:75:0),
    resonator:on(P.ResonatorMix)&&choice(P.Resonator)?choice(P.BodyMotion)===2?890:530:0,
    filter:filterOpen(p)?0:(choice(P.FilterMode)>=3?210:85)+(p.parameters[P.FilterStereo]!==32768||moved(p,P.FilterStereo)?25:0),
    drive:[0,240,240,290,290][choice(P.DriveMode)],
    amp:modifiers.reduce(route,p.routes.filter(routeActive).reduce(route,0)),
    fx:p.effects?rackCost(p.effects):0,
    output:0
  };
  const us=Object.values(stages).reduce((a,b)=>a+b,0);
  return {us,stages,fits:us<=dspLimitUs};
}
/** Share of the estimate attributable to one modulation source's routes. */
export function wavetableSourceCost(p:WavetablePatch&{effects?:FxRack},source:number){
  const without={...p,routes:p.routes.map(r=>r.source===source?{source:sourceCount,destination:0,depth:0}:r),modifiers:p.modifiers.map(m=>m.source===source?unusedModifier():m)};
  return wavetableCost(p).us-wavetableCost(without).us;
}

import {pairPitch,pairAM,pairFeed,pairWidth,regeneration,extensionWord} from "./modSpring.ts";
export function physicalCost(p:PhysicalPreset){
  const mono=monoEnabled(p),price=(poly:number,one:number)=>mono?one:poly,v=p.parameters,bow=v[21]>32767;
  const moves=Array.from({length:physicalTargetCount},(_,id)=>Array.from({length:physicalSourceCount},(_,s)=>playingDepth(p,id,s)).filter(Boolean).length);
  const plays=(cell:number)=>rackCell(cell)||!idleControl(p,voiceTarget(cell));
  const on=(id:number)=>v[id]>0||moves[id]>0;
  // A polyphonic string is priced from its own measured peaks, December 28:
  // what each part adds to a string alone, and to one with its Partner. The
  // total is the peak plus 170 us, so the limit falls where the output begins
  // to run dry. Mono sounds and recorded exciters keep the earlier prices.
  const string=!mono&&(bow||!(p.sample.enabled&&p.sample.frames.length)),pair=!!p.modulation.settings[pitchWords.partner],mode=v[21];
  const now=(alone:number,paired:number,poly:number,one:number)=>string?pair?paired:alone:price(poly,one),body=now(85,140,145,145);
  let us=string?1625:price(1250,650);
  if(p.effects.values[4][0])us+=body;
  if(bow){
    if(mode===exciterValues.reed)us+=now(305,505,600,150);
    else if(mode===exciterValues.jet)us+=now(390,465,600,150);
    else if(mode===exciterValues.ebow)us+=now(330,530,600,150);
    else if(mode===exciterValues.brush)us+=now(40,230,350,100);
    else us+=now(25,340,350,100);
  }
  else if(p.sample.enabled&&p.sample.frames.length)us+=price(770,200);
  else if(mode===exciterValues.double)us+=price(200,55);
  else if(mode===exciterValues.scrape)us+=price(60,20);
  if(on(26))us+=driveModel(v[27])>=3?now(180,200,350,90):now(150,150,150,40);          // Drive.
  if(on(29))us+=now(70,200,110,30);
  if(pair)us+=now(0,250,310,80);
  if(moves[38]||p.modulation.settings[pitchWords.surface])us+=now(30,30,145,40);
  if(p.modulation.settings[pitchWords.pickup])us+=now(240,150,135,40);
  if(on(28))us+=now(20,20,60,20);           // Irregularity.
  // Contact. Bounce and Marbles cost most on a string that is always driven.
  const contact=Math.round(v[8]*4/65535);
  if(contact===1)us+=bow?now(585,540,70,25):now(225,380,70,25);
  else if(contact===2)us+=now(205,290,70,25);
  else if(contact===3)us+=now(185,220,70,25);
  else if(contact===4)us+=bow?now(550,390,70,25):now(340,415,70,25);
  // Each control something moves, and each connection to it; Pitch retunes the string.
  const enabled=(id:number)=>moves[id]||(!idleControl(p,id)&&p.modulation.settings[extensionWord(id)]);
  if(enabled(pairAM))us+=now(0,105,65,20);
  if(enabled(pairFeed))us+=now(0,mode===exciterValues.brush?75:185,180,55);
  if(enabled(pairWidth))us+=now(0,80,80,25);
  if(enabled(regeneration))us+=now(65,65,135,40);
  moves.forEach((n,id)=>{
    if(!n)return;
    if(id>=39&&id<43){
      us+=3*n;
      if(id!==39)us+=now(10,10,30,30);
      else if(!p.effects.values[4][0])us+=body;
      return;
    }
    if(id===43)us+=now(60,60,120,40)+price(3,1)*n;
    else if(id>=35)us+=(id===35||(id===pairPitch&&!moves[35])?now(40,40,90,25):now(5,5,16,5))+price(3,1)*n;
    else if(id===pitchTarget||(id===coarseTarget&&!moves[pitchTarget]))us+=now(40,40,200,65)+now(2,2,3,1)*n;
    else us+=(id===coarseTarget?price(16,5):now(5,5,16,5))+now(2,2,3,1)*n;
  });
  if(p.matrix){
    for(let i=0;i<48;i++)if(p.matrix[i]&&plays(p.matrix[i]&1023))us+=price(5,2);
    for(let i=48;i<96;i+=3)if(p.matrix[i]&&p.matrix[i+2]&&plays(p.matrix[i]-1))us+=price(p.matrix[i+1]>>4?10:6,3);
  }
  us+=rackCost(p.effects);
  return {us,connections:moves.reduce((a,b)=>a+b,0)+(p.effects.routes??[]).filter(Boolean).length,fits:us<=dspLimitUs};
}
export const dspAllows=(before:PhysicalPreset,after:PhysicalPreset)=>dspAccepts(physicalCost(before).us,physicalCost(after).us);
export const dspRouteAllows=(p:PhysicalPreset,id:number,source:number,value=2)=>dspAllows(p,routePatch(p,id,source,value));
export function dspSourceContribution(p:PhysicalPreset,source:number){
  let next=p;for(let id=0;id<physicalTargetCount;++id)if(routeDepth(next,id,source))next=routePatch(next,id,source,0);
  const s=fxSourceIds.indexOf(source);
  if(s>=0)next={...next,effects:{...next.effects,routes:(next.effects.routes??Array(fxRouteCount).fill(0)).map((v,i)=>i%fxSourceCount===s?0:v)}};
  return physicalCost(p).us-physicalCost(next).us;
}
