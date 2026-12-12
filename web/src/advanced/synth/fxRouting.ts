import {depthWord,fromPhysical,lfoBank,readSource,wordDepth,wordRange} from './modulation.ts';
import {fxTargetIds,fxSourceIds,fxSourceCount,fxRouteCount,fxRow,fxShared,fxSharedRow,type FxRack} from './schema.ts';
export function fxRoutingUsage(rack:FxRack){
 let cost=0,connections=0,valid=true;const routes=rack.routes??Array(fxRouteCount).fill(0);
 for(let t=0;t<fxTargetIds.length;++t){const count=routes.slice(t*fxSourceCount,(t+1)*fxSourceCount).filter(Boolean).length;connections+=count;cost+=count;if(count)cost+=[5,6].includes(fxTargetIds[t])?8:2;}
 return {cost,connections,valid};
}
/** A connection's depth word: its depth and its range (modulation.ts). */
export function fxRouteWord(rack:FxRack,id:number,source:number){const t=fxTargetIds.indexOf(id),s=fxSourceIds.indexOf(source);return t<0||s<0?0:rack.routes?.[t*fxSourceCount+s]??0;}
export const fxRouteDepth=(rack:FxRack,id:number,source:number)=>wordDepth(fxRouteWord(rack,id,source));
export const fxRouteRange=(rack:FxRack,id:number,source:number)=>wordRange(fxRouteWord(rack,id,source));
/** What a rack connection reads of its source's value: lfoUnipolar is each LFO's own switch, levels their delays and fades so far. */
export function fxReading(rack:FxRack,id:number,source:number,value:number,lfoUnipolar?:readonly boolean[],levels?:readonly number[]){
 const from=fromPhysical(source),bank=lfoBank(from);
 return readSource(value,from,fxRouteRange(rack,id,source),bank<0?undefined:{unipolar:!!lfoUnipolar?.[bank],level:levels?.[bank]??1});
}
/** Whether a rack source swings both ways as it comes. A tilt made one-sided for the whole sound rises from zero. */
export const fxSwings=(rack:FxRack,source:number,lfoUnipolar?:readonly boolean[])=>{
 const bank=lfoBank(fromPhysical(source));
 return source===3||source===4?!rack.values[fxSharedRow]?.[source===3?fxShared.tiltX:fxShared.tiltY]:bank>=0?!lfoUnipolar?.[bank]:source===7||source===9;
};
/** The rack with one connection at a depth; its range stays as it was unless one is given. */
export function fxRoutePatch(rack:FxRack,id:number,source:number,depth:number,range=fxRouteRange(rack,id,source)):FxRack{
 const t=fxTargetIds.indexOf(id),s=fxSourceIds.indexOf(source);if(t<0||s<0)return rack;
 const routes=[...(rack.routes??Array(fxRouteCount).fill(0))];routes[t*fxSourceCount+s]=depthWord(depth,range);return {...rack,routes};
}

export function removeFx(rack:FxRack,id:number):FxRack{const row=fxRow(id);return {...rack,order:rack.order.filter(v=>v!==id),routes:(rack.routes??Array(fxRouteCount).fill(0)).map((v,i)=>Math.floor(fxTargetIds[Math.floor(i/fxSourceCount)]/4)===row?0:v)};}

/** Moves one effect to a slot among the other effects (0 = first). */
export function moveFx(order:number[],id:number,slot:number):number[]{const rest=order.filter(v=>v!==id);rest.splice(Math.max(0,Math.min(slot,rest.length)),0,id);return rest;}

export const rackDragOffset=256;
export const rackInputTarget=32;
export function rackRouteCount(rack:FxRack,source:number){
 return fxTargetIds.reduce((count,id)=>count+Number(!!fxRouteDepth(rack,id,source)),0);
}
export function rackDrop(rack:FxRack,target:number,source:number,depth:number){
 const id=target-rackDragOffset;
 if(!fxTargetIds.includes(id)||!fxSourceIds.includes(source)||fxRouteDepth(rack,id,source))return rack;
 return fxRoutePatch(rack,id,source,depth);
}
