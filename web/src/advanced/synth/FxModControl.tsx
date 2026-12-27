import {useState} from 'react';
import {Knob,KnobValue,sourceColors,sourceShortNames} from './SynthControls.tsx';
import {depthParser,depthPercent,readoutParser} from './valueEntry.ts';
import {effectDescription,effectName,physicalSources,fxRow,fxSourceIds,fxTargetIds,fxKnobValue,fxStoredValue,fxNeutral,sharedFx,type FxRack} from './schema.ts';
import {fxReading,fxRouteDepth,fxRoutePatch,fxRouteRange,fxSwings,rackDragOffset,rackDrop} from './fxRouting.ts';
import {fromPhysical,keptRange,swings} from './modulation.ts';
import {KnobRoutes,RouteMenu,SourceMenu,dropDepth,bypassStore,type BypassEdit,type SourceDrag} from './modulationGestures.tsx';
import {PreviewSelect} from './SynthVisualPreview.tsx';
export interface FxTargeting {tool:'value'|'modulate';source:number;values:number[];finish:()=>void;focus?:()=>void;/** Whether each LFO's own switch is set to unipolar. */lfoUnipolar?:readonly boolean[];previewSource?:(source:number)=>number;highlight?:number;drag?:SourceDrag}
/** One rack knob. `id` is the effect whose card shows it; `shared` says its value
 * lives in the rack's shared row instead of that effect's own (Room size on
 * the reverb, and the input gain, which has no card: `id` sharedFx). */
export function FxModControl({rack,id:card,param,label,shared=card===sharedFx,busy,onChange,targeting,canApply,onPreview,bypass:bypassEdit}:{rack:FxRack;id:number;param:number;label:string;shared?:boolean;busy:boolean;onChange:(rack:FxRack)=>void;targeting?:FxTargeting;canApply:(rack:FxRack)=>boolean;onPreview?:(rack?:FxRack)=>void;bypass?:BypassEdit}){
 const [menu,setMenu]=useState<{source:number;x:number;y:number}>(),[sourceMenu,setSourceMenu]=useState<{x:number;y:number}>();
 const id=shared?sharedFx:card,row=fxRow(id),destination=row*4+param;
 const fullLabel=card===sharedFx?label:`${effectName(card)} ${label}`;
 const source=targeting?.source??-1,assigning=targeting?.tool==='modulate',modulatable=fxSourceIds.includes(source)&&fxTargetIds.includes(destination);
 const depth=fxRouteDepth(rack,destination,source),base=fxKnobValue(id,param,rack.values[row][param]);
 const routes=fxSourceIds.map(i=>({i,label:physicalSources[i],depth:fxRouteDepth(rack,destination,i),range:fxRouteRange(rack,destination,i),bipolar:swings(fxRouteRange(rack,destination,i),fxSwings(rack,i,targeting?.lfoUnipolar))})).filter(r=>r.depth);
 const bypass=bypassStore(bypassEdit,"fx:");
 const shownRoutes=fxSourceIds.flatMap(i=>{
  const active=routes.find(r=>r.i===i),depth=bypass.depth(destination,i);
  return active?[active]:depth?[{i,label:physicalSources[i],depth,range:bypass.range(destination,i),bipolar:false}]:[];
 });
 const menuRoute=shownRoutes.find(r=>r.i===menu?.source);
 const setRouteDepth=(source:number,depth:number,range?:number)=>{
  if(busy)return;
  const next=fxRoutePatch(rack,destination,source,depth,range);
  if(depth===0||canApply(next)){onChange(next);return true;}
  return false;
 };
 const candidate=fxRoutePatch(rack,destination,source,depth||1);
 const blocked=assigning&&(!modulatable||!canApply(candidate));
 const hint=assigning&&!modulatable?'FX use global sources: tilt, LFO, joystick or expression':blocked?'DSP budget full · reduce another feature':undefined;
 const drag=targeting?.drag,highlight=targeting?.highlight,droppable=fxTargetIds.includes(destination),dragId=rackDragOffset+destination;
 const dropPatch=drag&&rackDrop(rack,dragId,drag.source,dropDepth);
 const canDrop=!!drag&&(!!fxRouteDepth(rack,destination,drag.source)||(dropPatch!==rack&&!!dropPatch&&canApply(dropPatch)));
 const preview=()=>{targeting?.focus?.();if(assigning&&modulatable)onPreview?.(candidate);};
 let effective=base/65535;for(const route of routes)effective+=route.depth/65536*fxReading(rack,destination,route.i,targeting?.values[route.i]??0,targeting?.lfoUnipolar);effective=Math.max(0,Math.min(1,effective));
 return <div className="physical-control" data-mod-target={droppable?dragId:undefined} data-drop={drag&&droppable?(canDrop?"ok":"blocked"):undefined} data-drop-hover={drag?.target===dragId||undefined} data-source-route={highlight===undefined?undefined:shownRoutes.some(r=>r.i===highlight)?"yes":droppable&&fxSourceIds.includes(highlight)?"no":"unavailable"} data-modulatable={modulatable||undefined} data-route-full={blocked||undefined} data-unavailable={assigning&&!modulatable||undefined} title={hint} onPointerEnter={preview} onFocusCapture={preview} onPointerLeave={()=>onPreview?.()} onBlurCapture={()=>onPreview?.()}>
  <strong>{label}</strong><div className="knob-wrap">
  <PreviewSelect fallback={effective} select={(sources,levels) => Math.max(0, Math.min(1, base/65535 + routes.reduce((sum, r) => sum + r.depth/65536 * fxReading(rack, destination, r.i, sources[targeting?.previewSource?.(r.i)??r.i] ?? 0, targeting?.lfoUnipolar, levels), 0)))}>{value => <Knob key={assigning?`route-${source}`:'value'} label={assigning&&modulatable?`${physicalSources[source]} to ${fullLabel}`:fullLabel} value={assigning&&modulatable?depth:base} min={assigning&&modulatable?-65536:0} max={assigning&&modulatable?65536:65535} baseValue={base} effectiveValue={value} routes={routes} neutral={assigning&&modulatable?undefined:fxNeutral(id,param)} disabled={busy||blocked} onSourceMenu={!assigning&&fxTargetIds.includes(destination)?(x,y)=>{setMenu(undefined);setSourceMenu({x,y});}:undefined} onChange={value=>{
   if(assigning)setRouteDepth(source,Math.round(value));
   else{const values=rack.values.map(row=>[...row]);values[row][param]=fxStoredValue(id,param,Math.round(value),rack);onChange({...rack,values});}
  }} onRelease={()=>{if(assigning){targeting?.finish();onPreview?.();}}}/>}</PreviewSelect>
  </div>
  <KnobValue label={assigning&&modulatable?`${physicalSources[source]} to ${fullLabel}`:fullLabel} disabled={busy||blocked}
   text={assigning&&modulatable?depthPercent(depth):effectDescription(id,param,base,rack)} parse={assigning&&modulatable?depthParser:readoutParser(v=>effectDescription(id,param,v,rack))}
   onCommit={value=>{
    if(assigning){setRouteDepth(source,value);targeting?.finish();onPreview?.();return;}
    const values=rack.values.map(row=>[...row]);values[row][param]=fxStoredValue(id,param,value,rack);onChange({...rack,values});
   }}/>
  <KnobRoutes routes={shownRoutes.map(r=>({i:r.i,short:sourceShortNames[r.i],label:String(r.label),color:sourceColors[r.i],depth:r.depth,range:r.range,bypassed:!fxRouteDepth(rack,destination,r.i)}))} target={fullLabel} prefer={source}
    disabled={busy} onDepth={(i,d)=>{if(bypass.depth(destination,i))bypass.set(destination,i,d);else setRouteDepth(i,d);}} onMenu={(source,x,y)=>setMenu({source,x,y})}/>
  {!busy&&sourceMenu&&<SourceMenu title={fullLabel} x={sourceMenu.x} y={sourceMenu.y} onClose={()=>setSourceMenu(undefined)}
    choices={fxSourceIds.map(i=>{const d=fxRouteDepth(rack,destination,i)||bypass.depth(destination,i);return {id:i,label:String(physicalSources[i]),color:sourceColors[i],depth:d,blocked:d?undefined:!canApply(fxRoutePatch(rack,destination,i,dropDepth))?'DSP budget full':undefined};})}
    onClearAll={()=>{let next=rack;for(const i of fxSourceIds){if(fxRouteDepth(next,destination,i))next=fxRoutePatch(next,destination,i,0);if(bypass.depth(destination,i))bypass.set(destination,i,0);}if(next!==rack)onChange(next);}}
    onPick={i=>{const {x,y}=sourceMenu;setSourceMenu(undefined);if(!fxRouteDepth(rack,destination,i)&&!bypass.depth(destination,i))setRouteDepth(i,dropDepth);setMenu({source:i,x,y});}}/>}
  {!busy&&menu&&menuRoute&&<RouteMenu key={menuRoute.i} title={`${menuRoute.label} → ${fullLabel}`} color={sourceColors[menuRoute.i]}
    depth={menuRoute.depth} x={menu.x} y={menu.y}
    bypassed={!!bypass.depth(destination,menuRoute.i)}
    onBypass={!bypassEdit?undefined:()=>{if(bypass.depth(destination,menuRoute.i)){if(setRouteDepth(menuRoute.i,menuRoute.depth,menuRoute.range))bypass.set(destination,menuRoute.i,0);}else if(setRouteDepth(menuRoute.i,0))bypass.set(destination,menuRoute.i,menuRoute.depth,menuRoute.range);}}
    range={{source:fromPhysical(menuRoute.i),value:menuRoute.range,onChange:range=>{if(bypass.depth(destination,menuRoute.i))bypass.set(destination,menuRoute.i,menuRoute.depth,range);else setRouteDepth(menuRoute.i,menuRoute.depth,range);}}}
    replacements={fxSourceIds.filter(i=>!shownRoutes.some(r=>r.i===i)).map(i=>({id:i,label:String(physicalSources[i])}))}
    onReplace={i=>{
      if(bypass.depth(destination,menuRoute.i))bypass.move(destination,menuRoute.i,i);
      else{const next=fxRoutePatch(fxRoutePatch(rack,destination,menuRoute.i,0),destination,i,menuRoute.depth,keptRange(fromPhysical(i),menuRoute.range));if(!canApply(next))return;onChange(next);}
      setMenu({...menu,source:i});
    }}
    onDepth={depth=>{if(bypass.depth(destination,menuRoute.i))bypass.set(destination,menuRoute.i,depth);else setRouteDepth(menuRoute.i,depth);}} onClose={()=>setMenu(undefined)}/>}
 </div>;
}
