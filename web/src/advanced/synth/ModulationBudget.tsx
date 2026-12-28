import {useEffect,useRef} from 'react';
import {dspLimitUs} from './dspBudget.ts';
/** How full the budget is. The bar itself is a fixed gradient, so this only tints the readout once the fill reaches the warm end. */
export const budgetLevel=(used:number,capacity:number)=>{const f=used/capacity;return f>=.95?'full':f>=.85?'near':'ok';};
/** `flash` counts refusals: each new count flashes the meter, so a change the budget turned down is seen. */
export function ModulationBudget({used,connections,projected,contribution,blocked,silent=false,capacity=dspLimitUs,label="Modulation",mono=false,connectionLimit,flash=0}:{used:number;connections:number;projected?:number;contribution?:number;blocked?:string;/** The board is not playing this sound. */silent?:boolean;capacity?:number;label?:string;mono?:boolean;connectionLimit?:number;flash?:number}){
 const extra=Math.max(0,(projected??used)-used),over=!!blocked||used>capacity||(projected??used)>capacity,free=Math.max(0,capacity-used),pct=(v:number)=>Math.max(0,Math.min(100,v/capacity*100)),span=(from:number,to:number)=>({clipPath:`inset(0 ${100-pct(to)}% 0 ${pct(from)}%)`});
 const past=label==="DSP budget"&&used>capacity?`${Math.ceil(used/capacity*100)-100}% over`+(silent?' · not playing':' · may drop audio'):undefined;
 const detail=blocked??(projected===undefined&&contribution===undefined?past:undefined)??(contribution!==undefined?label==="DSP budget"?`${Math.round(contribution/capacity*100)}% from this source`:`${contribution} units from this source`:projected!==undefined?extra?`${label==="DSP budget"?`+${Math.max(1,Math.round(extra/capacity*100))}%`:`+${extra} units`}${over?' · exceeds capacity':''}`:'No additional capacity needed':`${Math.round(free/capacity*100)}% available`);
 return <div className="modulation-budget" data-over={over||undefined} data-level={budgetLevel(used,capacity)} title={`${label}: ${used}/${capacity} ${label==="DSP budget"?(mono?"estimated peak µs (one string)":"estimated peak µs (8 held voices + 2 tails)"):"units"} · ${connections}${connectionLimit?`/${connectionLimit}`:""} connections. Shared moving targets cost less. This is not a CPU meter.`}>
  <span>{label}</span><div key={flash} data-flash={flash>0||undefined} className="modulation-budget-track" role="meter" aria-label={`${label} used`} aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={Math.min(used,capacity)} aria-valuetext={`${used} of ${capacity} units used. ${detail}`}>
   <i className="budget-used" style={span(0,used)}/>{contribution!==undefined&&<i className="budget-source" style={span(used-contribution,used)}/>}{extra>0&&<i className="budget-preview" style={span(used,used+Math.min(extra,free))}/>}
  </div><output>{detail}</output>
 </div>;
}

/** A "DSP budget full" notice is true only at the level it was refused at. Given the level the notice was raised at (`at`) and the
 *  refusal count it belongs to (`seen`), say whether to keep it and from what level. Each new refusal measures from its own level. */
export function budgetNoticeStep(state:{at?:number;seen:number},message:string,used:number,alerts:number):{at?:number;seen:number;clear:boolean}{
 if(!message.startsWith('DSP budget full'))return {seen:alerts,clear:false};
 if(state.at===undefined||state.seen!==alerts)return {at:used,seen:alerts,clear:false};
 return used<state.at?{seen:alerts,clear:true}:{...state,clear:false};
}
/** How long a "DSP budget full" notice stays: it speaks of the change just refused, not of later edits. */
export const budgetNoticeMs=4500;
/** Withdraws a "DSP budget full" notice with `clear` after `budgetNoticeMs`, or sooner once the budget comes back down
 *  below where it was refused. Each new refusal shows it for the full time again. */
export function useBudgetNoticeExpiry(message:string,used:number,alerts:number,clear:()=>void){
 const state=useRef<{at?:number;seen:number}>({seen:alerts}),latest=useRef(clear);latest.current=clear;
 useEffect(()=>{const next=budgetNoticeStep(state.current,message,used,alerts);state.current={at:next.at,seen:next.seen};if(next.clear)clear();},[message,used,alerts]);
 const full=message.startsWith('DSP budget full');
 useEffect(()=>{if(!full)return;const timer=setTimeout(()=>latest.current(),budgetNoticeMs);return()=>clearTimeout(timer);},[full,alerts,message]);
}
