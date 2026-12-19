import {ConnectionControls,fxNames,type ConnectionControlsData} from "./ModulationMatrix.tsx";
import {SynthPopover} from "./SynthPopover.tsx";
import {fxSourceIds,fxTargetIds,physicalParameters,physicalSources,type PhysicalPreset} from "./schema.ts";
import {fxRouteDepth,fxRouteRange,fxRoutePatch} from "./fxRouting.ts";
import {fromPhysical,keptRange} from "./modulation.ts";
import {bypassStore,type BypassEdit} from "./modulationGestures.tsx";
import {pitchTarget} from "./modSpring.ts";
import {depthPercent} from "./valueEntry.ts";

interface Props {
  preset:PhysicalPreset;
  bypass:BypassEdit;
  disabled:boolean;
  voice:(target:number,source:number)=>ConnectionControlsData|undefined;
  setRack:(rack:PhysicalPreset["effects"])=>boolean;
  onClose:()=>void;
}

export function PhysicalMatrix({preset,bypass,disabled,voice,setRack,onClose}:Props){
  const held=bypassStore(bypass,"fx:"), rack=preset.effects;
  const fx=(target:number,source:number):ConnectionControlsData|undefined=>{
    const active=fxRouteDepth(rack,target,source), depth=active||held.depth(target,source);
    if(!depth)return;
    const range=active?fxRouteRange(rack,target,source):held.range(target,source);
    const edit=(next:number,reading=range)=>{
      if(active)setRack(fxRoutePatch(rack,target,source,next,reading));
      else held.set(target,source,next,reading);
    };
    return {
      source:fromPhysical(source),destination:fxNames.get(target)??`Parameter ${target}`,
      depth,range,text:depthPercent(depth),bypassed:!active,
      setDepth:edit,remove:()=>edit(0),setRange:r=>edit(depth,r),
      toggle:()=>{
        if(setRack(fxRoutePatch(rack,target,source,active?0:depth,range)))held.set(target,source,active?depth:0,range);
      },
      swaps:fxSourceIds.flatMap(id=>id!==source&&!fxRouteDepth(rack,target,id)&&!held.depth(target,id)?[{id,label:physicalSources[id]}]:[]),
      setSource:to=>{
        if(!active)held.move(target,source,to);
        else setRack(fxRoutePatch(fxRoutePatch(rack,target,source,0),target,to,depth,keptRange(fromPhysical(to),range)));
      },
    };
  };
  const rows=(rackRow:boolean,targets:number[],sources:number[],read:Props["voice"])=>targets.flatMap(target=>sources.flatMap(source=>{
    const c=read(target,source);
    return c?[<li key={`${target}:${source}`} className="matrix-route" data-bypassed={c.bypassed||undefined}>
      <ConnectionControls c={c} menuSource={source} rackRow={rackRow} disabled={disabled}
        name={`${physicalSources[source]} → ${rackRow?"FX · ":""}${c.destination}`}/>
    </li>]:[];
  }));
  const voices=rows(false,[...physicalParameters.map(p=>p.id),pitchTarget],physicalSources.map((_,i)=>i),voice);
  const effects=rows(true,fxTargetIds,fxSourceIds,fx);
  return <SynthPopover title="Modulation matrix" className="matrix-popover" onClose={onClose}>
    <p className="panel-note">Choose a source, adjust its depth or switch it off to compare. Drag a source onto a knob to add a connection.</p>
    {!voices.length&&!effects.length&&<p className="matrix-empty">No connections yet.</p>}
    {!!voices.length&&<ol className="matrix-routes" aria-label="Voice connections">{voices}</ol>}
    {!!effects.length&&<><h3 className="matrix-heading">FX rack</h3><ol className="matrix-routes" aria-label="FX connections">{effects}</ol></>}
  </SynthPopover>;
}
