import {modulationCapacity} from './modulationBudget.ts';
/** How full the budget is. The bar itself is a fixed gradient, so this only tints the readout once the fill reaches the warm end. */
export const budgetLevel=(used:number,capacity:number)=>{const f=used/capacity;return f>=.95?'full':f>=.85?'near':'ok';};
/** `flash` counts refusals: each new count flashes the meter, so a change the budget turned down is seen. */
export function ModulationBudget({used,connections,projected,contribution,blocked,capacity=modulationCapacity,label="Modulation",testedUs,mono=false,connectionLimit,flash=0}:{used:number;connections:number;projected?:number;contribution?:number;blocked?:string;capacity?:number;label?:string;testedUs?:number;mono?:boolean;connectionLimit?:number;flash?:number}){
 const extra=Math.max(0,(projected??used)-used),over=!!blocked||(projected??used)>capacity,free=Math.max(0,capacity-used),pct=(v:number)=>Math.max(0,Math.min(100,v/capacity*100)),span=(from:number,to:number)=>({clipPath:`inset(0 ${100-pct(to)}% 0 ${pct(from)}%)`});
 const detail=blocked??(contribution!==undefined?label==="DSP budget"?`${Math.round(contribution/capacity*100)}% from this source`:`${contribution} units from this source`:projected!==undefined?extra?`${label==="DSP budget"?`+${Math.max(1,Math.round(extra/capacity*100))}%`:`+${extra} units`}${over?' · exceeds capacity':''}`:'No additional capacity needed':`${Math.round(free/capacity*100)}% available`);
 return <div className="modulation-budget" data-over={over||undefined} data-level={budgetLevel(used,capacity)} title={`${label}: ${used}/${capacity} ${label==="DSP budget"?(mono?"estimated peak µs (one string)":"estimated peak µs (8 held voices + 2 tails)"):"units"}${testedUs?` · tested peak ${testedUs} µs`:""} · ${connections}${connectionLimit?`/${connectionLimit}`:""} connections. Shared moving targets cost less. This is not a CPU meter.`}>
  <span>{label}</span><div key={flash} data-flash={flash>0||undefined} className="modulation-budget-track" role="meter" aria-label={`${label} used`} aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={Math.min(used,capacity)} aria-valuetext={`${used} of ${capacity} units used. ${detail}`}>
   <i className="budget-used" style={span(0,used)}/>{contribution!==undefined&&<i className="budget-source" style={span(used-contribution,used)}/>}{extra>0&&<i className="budget-preview" style={span(used,used+Math.min(extra,free))}/>}
  </div><output>{detail}</output>
 </div>;
}
