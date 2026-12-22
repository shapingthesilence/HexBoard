import {useState} from "react";
import {CurveEditor} from "./CurveEditor.tsx";
import {CurveSelect, CurveThumb, ModifierList, newModifier} from "./ConnectionEditor.tsx";
import {matrixCurvePresets,curveWordsOf,modifierCount,sourceCount} from "./wavetableSchema.ts";
import {cellOf,coarseStart,rackStart,curvesAt,assignmentCount,matrixModifiers,moveCell,routeCurve,writeModifier} from "./physicalMatrixData.ts";
import {ConnectionControls,fxNames,type ConnectionControlsData} from "./ModulationMatrix.tsx";
import {SynthPopover} from "./SynthPopover.tsx";
import {fxSourceIds,fxTargetIds,physicalParameters,physicalSources,type PhysicalPreset} from "./schema.ts";
import {fxRouteDepth,fxRouteRange,fxRoutePatch} from "./fxRouting.ts";
import {fromPhysical,keptRange} from "./modulation.ts";
import {idleControl} from "./physicalRoutes.ts";
import {bypassStore,type BypassEdit} from "./modulationGestures.tsx";
import {coarseTarget,pitchTarget,contourTarget,bodyTarget} from "./modSpring.ts";
import {depthPercent} from "./valueEntry.ts";

interface Props {
  preset:PhysicalPreset;
  bypass:BypassEdit;
  disabled:boolean;
  voice:(target:number,source:number)=>ConnectionControlsData|undefined;
  onMatrix?:(words:number[])=>boolean;
  setRack:(rack:PhysicalPreset["effects"])=>boolean;
  onClose:()=>void;
}

export function PhysicalMatrix({preset,bypass,disabled,voice,setRack,onMatrix,onClose}:Props){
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
        else return setRack(fxRoutePatch(fxRoutePatch(rack,target,source,0),target,to,depth,keptRange(fromPhysical(to),range)));
      },
    };
  };
  const [editing,setEditing]=useState<number>();
  const curves=matrixCurvePresets.map(({nodes},i)=>preset.matrix?.slice(curvesAt+25*i,curvesAt+25*(i+1))??curveWordsOf(nodes));
  const words=preset.matrix??[...Array(curvesAt).fill(0),...curves.flat()];
  const modifiers=matrixModifiers(words),waiting=(route:number)=>route>=coarseStart?!idleControl(preset,34+Math.floor((route-coarseStart)/12)):route<rackStart&&idleControl(preset,Math.floor(route/12));
  const stored=modifiers.filter(m=>m.source!==sourceCount),shownModifiers=stored.filter(m=>!waiting(m.route)).length;
  const modifierTotal=modifierCount-stored.length+shownModifiers;  // Those a waiting connection keeps are not on offer.
  const free=modifiers.findIndex(m=>m.source===sourceCount);
  const choices=physicalSources.map((label,id)=>({label,id:fromPhysical(id)}));
  const edit=(next:number[])=>onMatrix?.(next)??false;
  const address=(rack:boolean,id:number,source:number)=>rack?
    rackStart+fxTargetIds.indexOf(id)*fxSourceIds.length+fxSourceIds.indexOf(source):cellOf(id,source);
  const rows=(rackRow:boolean,targets:number[],sources:readonly number[],read:Props["voice"])=>targets.flatMap(target=>sources.flatMap(source=>{
    const c=read(target,source);
    if(!c)return [];
    const cell=address(rackRow,target,source),name=physicalSources[source]+" → "+(rackRow?"FX · ":"")+c.destination;
    const setCurve=(curve:number)=>{
      const next=[...words];
      const slot=shape?next.findIndex((v,i)=>i<assignmentCount&&v!==0&&(v&1023)===cell):next.indexOf(0);
      if(slot<0||slot>=assignmentCount)return;
      next[slot]=curve?cell|(curve<<10):0;
      edit(next);
    };
    const attached=modifiers.flatMap((m,i)=>m.route===cell?[{m,i}]:[]);
    const shape=routeCurve(words,cell),full=!shape&&!words.slice(0,assignmentCount).includes(0);
    const wrapped={...c,
      remove:()=>{c.remove();if(shape||attached.length)edit(moveCell(words,cell));},
      setSource:(to:number)=>{
        if(c.setSource(to)===false)return;
        if(rackRow&&attached.length)edit(moveCell(words,cell,address(rackRow,target,to)));
      }};
    return [<li key={cell} className="matrix-route" data-bypassed={c.bypassed||undefined}>
      <ConnectionControls c={wrapped} menuSource={source} rackRow={rackRow} disabled={disabled} name={name}>
        {!rackRow&&<CurveSelect label={name+": curve"} curve={shape} curves={curves} disabled={disabled||full} onChange={setCurve} onEdit={k=>setEditing(k-1)}/>}
      </ConnectionControls>
      <ModifierList name={name} modifiers={attached} choices={((rackRow&&target!==32)||(target>=bodyTarget&&target<contourTarget))?fxSourceIds.map(id=>choices[id]):choices}
        disabled={disabled} free={free} total={modifierTotal} onModifier={(i,m)=>edit(writeModifier(words,i,m))}
        onAdd={i=>edit(writeModifier(words,i,newModifier(cell,c.source,rackRow||(target>=bodyTarget&&target<contourTarget))))}/>
    </li>];
  }));
  const voices=rows(false,[...physicalParameters.map(p=>p.id),pitchTarget,coarseTarget,35,36,37,38,contourTarget],physicalSources.map((_,i)=>i),voice);
  const effects=[...rows(false,[39,40,41,42],fxSourceIds,voice),...rows(true,fxTargetIds,fxSourceIds,fx)];
  return <>
    <SynthPopover title="Modulation matrix" className="matrix-popover" onClose={onClose}
      actions={<small className="matrix-count">{shownModifiers}/{modifierTotal} modifiers</small>}>
      <p className="panel-note">Drag a source onto a knob to add a connection. Choose a curve to shape the response. A positive modifier opens the connection as its source rises. A negative one closes it.</p>
      {!voices.length&&!effects.length&&<p className="matrix-empty">No connections yet.</p>}
      {!!voices.length&&<ol className="matrix-routes" aria-label="Voice connections">{voices}</ol>}
      {!!effects.length&&<><h3 className="matrix-heading">FX rack</h3><ol className="matrix-routes" aria-label="FX connections">{effects}</ol></>}
      <section className="matrix-curves" aria-label="Modifier curves">
        <strong>Curves</strong>
        {curves.map((wordsForCurve,k)=><button key={k} type="button" disabled={disabled} onClick={()=>setEditing(k)} aria-label={`Edit curve ${k+1}`}>
          <CurveThumb words={wordsForCurve}/><span>Curve {k+1}</span>
          <small>{(modifiers.filter(m=>m.curve===k+1&&!waiting(m.route)).length+words.slice(0,assignmentCount).filter(v=>(v>>10)===k+1&&!waiting(v&1023)).length)||''}</small>
        </button>)}
      </section>
    </SynthPopover>
    {editing!==undefined&&<CurveEditor title={`Curve ${editing+1}`} words={curves[editing]} presets={matrixCurvePresets} disabled={disabled}
      across="Source" up="Share of the effect" note="All connections and modifiers using this curve change together. Bipolar sources use it on both sides."
      onChange={values=>{const next=[...words];next.splice(curvesAt+editing*25,25,...values);edit(next);}} onClose={()=>setEditing(undefined)}/>}
  </>;
}
