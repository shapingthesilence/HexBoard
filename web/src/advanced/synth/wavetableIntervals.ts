import {P,option,optionValue,partialBase,type WavetablePatch} from './wavetableSchema.ts';
import {signedCents} from './valueEntry.ts';
export interface TuningGrid{revision:number;count:number;root:number;period:number;pitches:number[]}
export const defaultTuning:TuningGrid={revision:0,count:12,root:Math.log2(440),period:1,pitches:Array.from({length:12},(_,i)=>i/12)};
export const bipolar=(v:number)=>Math.max(-1,Math.min(1,(v-32768)/32767));
export const intervalValue=(offset:number,range:number)=>Math.round(32768+Math.max(-1,Math.min(1,offset/range))*32767);
export function gridPosition(grid:TuningGrid,pitch:number){
 const cycle=Math.floor((pitch-grid.root)/grid.period),base=grid.root+cycle*grid.period,x=pitch-base;
 let lo=0,hi=grid.count;while(lo+1<hi){const mid=(lo+hi)>>1;if(grid.pitches[mid]<=x)lo=mid;else hi=mid;}
 const low=base+grid.pitches[lo],high=base+(lo+1<grid.count?grid.pitches[lo+1]:grid.period);
 return {low,high,fraction:Math.max(0,Math.min(1,(pitch-low)/(high-low))),degree:lo,cycle};
}
/** A layer's pitch in log2 Hz: a ratio of the root plus a +-2 octave offset. The same in every tuning. */
export function intervalPitch(root:number,amount:number,num:number,den:number){return root+Math.log2(num/den)+2*bipolar(amount);}
export function offsetDescription(value:number){return signedCents(bipolar(value)*2400);}
export function ratioText(n:number,d:number){return d===1?String(n):`${n}/${d}`;}
export function parseRatio(text:string):[number,number]|undefined{
 const parts=text.trim().split(/[/:]/);if(parts.length>2)return;
 const a=Number(parts[0]),b=parts.length===2?Number(parts[1]):1,value=a/b;
 if(!Number.isFinite(value)||a<=0||b<=0||value<1/32||value>32)return;
 if(parts.length===2&&Number.isInteger(a)&&Number.isInteger(b)&&a<=65535&&b<=65535)return [a,b];
 let x=value,h0=0,h1=1,k0=1,k1=0;
 for(let i=0;i<20;++i){const q=Math.floor(x),h=q*h1+h0,k=q*k1+k0;if(h>65535||k>65535)break;h0=h1;h1=h;k0=k1;k1=k;if(Math.abs(h/k-value)<1e-8)break;x=1/(x-q);if(!Number.isFinite(x))break;}
 return h1>0&&k1>0?[h1,k1]:undefined;
}
/** Each partial's seven words: reserved, offset, numerator, denominator, level, decay, pan. */
export function bodyPartials(p:WavetablePatch):number[][]{
 const mode=option(P.Resonator,p.parameters[P.Resonator]);
 if(mode===3)return Array.from({length:4},(_,j)=>p.parameters.slice(partialBase(j),partialBase(j)+7));
 const wood=mode===2,nums=wood?[1,498,1067,20]:[1,689,1351,8933],dens=wood?[1,125,100,1]:[1,250,250,1000];
 const levels=wood?[.38,.32,.2,.1]:[.3,.35,.22,.13],decays=wood?[1,.35,.16,.09]:[1,.7,.45,.28],pans=[-.15,.31,-.47,.63];
 return nums.map((n,j)=>[0,32768,n,dens[j],Math.round(levels[j]*65535),Math.round(decays[j]*65535),Math.round((pans[j]+1)*.5*65535)]);
}
export function customBody<T extends WavetablePatch>(p:T):T{
 const parameters=[...p.parameters];bodyPartials(p).forEach((part,j)=>parameters.splice(partialBase(j),7,...part));parameters[P.Resonator]=optionValue(P.Resonator,3);return {...p,parameters};
}
export function bodyLines(p:WavetablePatch,grid:TuningGrid){
 const amount=p.parameters[P.NaturalTuned]/65535,position=3*p.parameters[P.ResonatorTune]/65535,movement=option(P.BodyMotion,p.parameters[P.BodyMotion]);
 const carrier=intervalPitch(grid.root,p.parameters[P.Coarse],p.parameters[P.CarrierRatioNum],p.parameters[P.CarrierRatioDen])+bipolar(p.parameters[P.Fine])/12;
 return bodyPartials(p).flatMap((part,j)=>{
  const base=intervalPitch(carrier,part[1],part[2],part[3]),near=gridPosition(grid,base),aligned=base+amount*((near.fraction<.5?near.low:near.high)-base);
  let pitch=(movement===0||movement===3?aligned:base)+(movement===3?0:position*grid.period),level=part[4]/65535;
  if(movement===3)level*=.12+1.4*Math.exp(-.8*(j-position)**2);
  const point=gridPosition(grid,pitch);
  if(movement===1)pitch+=amount*((point.fraction<.5?point.low:point.high)-pitch);
  if(movement===2)return [{ratio:2**(pitch+amount*(point.low-pitch)-grid.root),level:level*(1-point.fraction)},{ratio:2**(pitch+amount*(point.high-pitch)-grid.root),level:level*point.fraction}];
  return [{ratio:2**(pitch-grid.root),level}];
 });
}

/** Copy frequencies, low to high, spread evenly around the played note: with an odd count the centre copy plays it. */
export function unisonPitches(p:WavetablePatch,grid:TuningGrid,values:number[]){
 const copies=option(P.Unison,p.parameters[P.Unison])+1,beats=option(P.UnisonMode,p.parameters[P.UnisonMode])===1;
 const carrier=intervalPitch(grid.root,values[P.Coarse]*65535,p.parameters[P.CarrierRatioNum],p.parameters[P.CarrierRatioDen])+bipolar(values[P.Fine]*65535)/12;
 const base=2**carrier;
 const frequencies=Array.from({length:copies},(_,c)=>{
  const position=copies===1?0:2*c/(copies-1)-1;
  return beats?Math.max(.25,Math.min(18000,base+position*(copies-1)/2*8*values[P.BeatRate]**2)):base*2**(position*values[P.Detune]*50/1200);
 });
 return {base,frequencies};
}
