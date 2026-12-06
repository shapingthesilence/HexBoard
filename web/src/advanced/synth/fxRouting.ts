import {fxTargetIds,fxSourceIds,fxSourceCount,fxRouteCount,fxRow,type FxRack} from './schema.ts';
export function fxRoutingUsage(rack:FxRack){
 let cost=0,connections=0,valid=true;const routes=rack.routes??Array(fxRouteCount).fill(0);
 for(let t=0;t<fxTargetIds.length;++t){const count=routes.slice(t*fxSourceCount,(t+1)*fxSourceCount).filter(Boolean).length;connections+=count;cost+=count;if(count)cost+=[5,6].includes(fxTargetIds[t])?8:2;if(count>4)valid=false;}
 return {cost,connections,valid};
}
export function fxRouteDepth(rack:FxRack,id:number,source:number){const t=fxTargetIds.indexOf(id),s=fxSourceIds.indexOf(source);return t<0||s<0?0:rack.routes?.[t*fxSourceCount+s]??0;}
export function fxRoutePatch(rack:FxRack,id:number,source:number,value:number):FxRack{
 const t=fxTargetIds.indexOf(id),s=fxSourceIds.indexOf(source);if(t<0||s<0)return rack;
 const routes=[...(rack.routes??Array(fxRouteCount).fill(0))];routes[t*fxSourceCount+s]=value;return {...rack,routes};
}

export function removeFx(rack:FxRack,id:number):FxRack{const row=fxRow(id);return {...rack,order:rack.order.filter(v=>v!==id),routes:(rack.routes??Array(fxRouteCount).fill(0)).map((v,i)=>Math.floor(fxTargetIds[Math.floor(i/fxSourceCount)]/4)===row?0:v)};}

/** Moves one effect to a slot among the other effects (0 = first). */
export function moveFx(order:number[],id:number,slot:number):number[]{const rest=order.filter(v=>v!==id);rest.splice(Math.max(0,Math.min(slot,rest.length)),0,id);return rest;}
