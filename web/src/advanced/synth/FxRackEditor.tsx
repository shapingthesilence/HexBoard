import {FilterResponse} from './FilterResponse.tsx';
import {moveFx,removeFx} from './fxRouting.ts';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {fxBypassed,fxBypassPatch} from './schema.ts';
import {effectTypes,ensembleVoices,fxEq,fxDelay,fxDelayRow2,delaySync,delayMode,delayModes,delaySynced,delayOffset,delayRight,delayRatios,delayRatioMask,delayBuilds,delayRatioOf,delayBuilding,delayOffsetText,fxOutputCell,fxShared,gainText,sharedFx,fxInputUnity,type FxRack} from './schema.ts';
import {EqEditor} from './EqEditor.tsx';
import {Knob,KnobValue} from './SynthControls.tsx';
import {readoutParser} from './valueEntry.ts';
import type {BypassEdit} from './modulationGestures.tsx';
import {FxModControl,type FxTargeting} from './FxModControl.tsx';
import {VolumeStepEditor} from './VolumeStepEditor.tsx';
import {SynthPopover} from './SynthPopover.tsx';

/** A drag in progress: the effect being moved and the slot it would land in among the others. */
interface FxDrag {id:number;slot?:number}

/** The rack card between its two gains: input gain (a modulation target) into
 * the first effect, and output gain after the last one, ahead of the limiter.
 * `outputId` names the output gain's element for the editor's signal flow. */
export function EffectPower({name, on, disabled, onToggle}: {name:string; on:boolean; disabled?:boolean; onToggle:()=>void}) {
  return <button type="button" className="fx-power" role="switch" aria-checked={on}
    aria-label={`${name} on`} title={on?`Bypass ${name}`:`Switch on ${name}`} disabled={disabled} onClick={onToggle}/>;
}

export function FxRackEditor({rack,busy=false,waiting=false,onChange,before,outputId,available=[1,2,3,4,5,6,7,8,9],delaySides=true,canApply=()=>true,onPreview,targeting,bypass}:{rack:FxRack;delaySides?:boolean;busy?:boolean;waiting?:boolean;onChange:(rack:FxRack,reorder?:boolean)=>void;before?:ReactNode;outputId?:string;available?:number[];canApply?:(rack:FxRack)=>boolean;onPreview?:(rack?:FxRack)=>void;targeting?:FxTargeting;bypass?:BypassEdit}){
 const [localSource,setLocalSource]=useState(-1);
 const editTarget=targeting??{tool:localSource<0?'value' as const:'modulate' as const,source:localSource,values:[],finish:()=>setLocalSource(-1)};
 const choices=effectTypes.filter(f=>available.includes(f.id)),unused=choices.filter(f=>!rack.order.includes(f.id));
 const [addingFx,setAddingFx]=useState(false),[filterOpen,setFilterOpen]=useState(false),[delayOpen,setDelayOpen]=useState(false),[drag,setDrag]=useState<FxDrag>(),[stepEditor,setStepEditor]=useState(false);
 const chain=useRef<HTMLOListElement>(null);
 const setEffects=(rack:FxRack)=>onChange(rack,true),setRackControls=(rack:FxRack)=>onChange(rack);
 const moveTo=(id:number,slot:number)=>{const order=moveFx(rack.order,id,slot);if(order.some((v,i)=>v!==rack.order[i]))setEffects({...rack,order});};
 // The slot counts the other cards whose middle sits above the pointer.
 const slotAt=(id:number,y:number)=>Array.from(chain.current?.querySelectorAll<HTMLElement>('[data-effect]')??[]).filter(card=>Number(card.dataset.effect)!==id).filter(card=>{const r=card.getBoundingClientRect();return r.top+r.height/2<y;}).length;
 // Show the line only where a drop would change the order.
 const target=drag?.slot===undefined?undefined:moveFx(rack.order,drag.id,drag.slot);
 const changes=target?.some((v,i)=>v!==rack.order[i]);
 const others=drag?rack.order.filter(v=>v!==drag.id):[];
 const dropMark=(id:number)=>!changes||drag?.slot===undefined?undefined:others[drag.slot]===id?'before':drag.slot===others.length&&others[others.length-1]===id?'after':undefined;
 // While dragging, follow the pointer anywhere on the page; Escape cancels.
 const latest=useRef({drag,moveTo,slotAt});latest.current={drag,moveTo,slotAt};
 const dragging=drag?.id;
 useEffect(()=>{
  if(dragging===undefined)return;
  const move=(e:PointerEvent)=>{const slot=latest.current.slotAt(dragging,e.clientY);if(slot!==latest.current.drag?.slot)setDrag({id:dragging,slot});};
  const drop=()=>{const d=latest.current.drag;if(d?.slot!==undefined)latest.current.moveTo(d.id,d.slot);setDrag(undefined);};
  const cancel=(e:Event)=>{if(!(e instanceof KeyboardEvent)||e.key==='Escape')setDrag(undefined);};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',drop);window.addEventListener('pointercancel',cancel);window.addEventListener('keydown',cancel);
  return()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',drop);window.removeEventListener('pointercancel',cancel);window.removeEventListener('keydown',cancel);};
 },[dragging]);
 const add=(id:number)=>({...rack,order:[...rack.order,id]});
 const filterMode=<label className="physical-control fx-filter-mode"><strong>Mode</strong><select aria-label="Filter mode" value={rack.values[5][3]} disabled={busy} onChange={e=>{const values=rack.values.map(row=>[...row]);values[5][3]=Number(e.target.value);setRackControls({...rack,values});}}>{['Low-pass','Band-pass','High-pass'].map((label,i)=><option key={label} value={i}>{label}</option>)}</select></label>;
 // The delay's Sync and Mode. With Sync on, Time picks a note length and the tempo gives its time.
 const setDelay=(column:number,value:number)=>{const values=rack.values.map(row=>[...row]);values[fxDelayRow2][column]=value;setRackControls({...rack,values});};
 const delaySync_=<div className="physical-control fx-delay-sync" title="Keep the repeats in time with the tempo: Time then picks a note length"><strong>Sync</strong><div className="fx-switch-wrap"><button type="button" className="fx-power" role="switch" aria-checked={delaySynced(rack)} aria-label="Delay sync" disabled={busy} onClick={()=>setDelay(delaySync,delaySynced(rack)?0:1)}/></div></div>;
 // Ping-pong R and the right side's settings need firmware after 1.0.8.
 const sidesNote=delaySides?undefined:"Update Advanced firmware for Ping-pong R, Offset and Right side";
 const delaySide=rack.values[fxDelayRow2],delayOffsetWord=delaySide[delayOffset],delaySidesUsed=delayOffsetWord>0||delayRatioOf(rack)>0;
 const delayMode_=<div className="fx-delay-mode"><label className="fx-character">Mode<select aria-label="Delay mode" value={delaySide[delayMode]} disabled={busy} onChange={e=>setDelay(delayMode,Number(e.target.value))}>{delayModes.map((name,i)=><option key={name} value={i} disabled={i>1&&!delaySides}>{name}</option>)}</select></label>
   <button type="button" className="fx-delay-more" data-active={delaySidesUsed||undefined} disabled={busy||!delaySides} title={sidesNote??"The right side: a small Offset for width, and its own time"} onClick={()=>setDelayOpen(true)}>More</button></div>;
 const delayMore=<SynthPopover title="Delay" className="fx-delay-popover" onClose={()=>setDelayOpen(false)}>
   <div className="fx-controls fx-delay-sides">
     <div className="physical-control" title="How late the right side's repeats are, for width: up to 30 ms"><strong>Offset</strong><div className="knob-wrap">
       <Knob label="Delay offset" value={delayOffsetWord} neutral={0} disabled={busy} valueText={delayOffsetText(delayOffsetWord)} onChange={v=>setDelay(delayOffset,Math.round(v))}/></div>
       <KnobValue label="Delay offset" text={delayOffsetText(delayOffsetWord)} disabled={busy} parse={readoutParser(delayOffsetText)} onCommit={v=>setDelay(delayOffset,v)}/>
     </div>
     <div className="physical-control fx-delay-sync" title="Off: every repeat is equally late. On: each repeat is later than the last"><strong>Offset builds</strong><div className="fx-switch-wrap"><button type="button" className="fx-power" role="switch" aria-checked={delayBuilding(rack)} aria-label="Delay offset builds" disabled={busy} onClick={()=>setDelay(delayRight,delaySide[delayRight]^delayBuilds)}/></div></div>
     <div className="physical-control fx-delay-ratio" title="The right side's time as a ratio of Time"><strong>Right side</strong><div className="fx-switch-wrap"><select aria-label="Delay right side" value={delayRatioOf(rack)} disabled={busy} onChange={e=>setDelay(delayRight,(delaySide[delayRight]&~delayRatioMask)|Number(e.target.value))}>{delayRatios.map((name,i)=><option key={name} value={i}>{name}</option>)}</select></div></div>
   </div>
   <p className="panel-note">Offset makes the right side late, so the repeats spread wide. Right side gives it its own time: with Sync on, 3/2 of an eighth is a dotted eighth and 2/3 a triplet. A right side longer than three seconds plays at half its time.</p>
 </SynthPopover>;
 const outputGain=rack.values[fxOutputCell[0]][fxOutputCell[1]],assigning=editTarget.tool==='modulate';
 const setOutputGain=(value:number)=>{const values=rack.values.map(row=>[...row]);values[fxOutputCell[0]][fxOutputCell[1]]=value;setRackControls({...rack,values});};
 return <><div className="fx-column">
    <section className="fx-gain" aria-label="Input gain" title="Level into the first effect: how hard the rack is driven">
      <FxModControl label="Input gain" rack={rack} id={sharedFx} param={fxShared.inputGain} busy={busy} onChange={setRackControls} targeting={editTarget} bypass={bypass} canApply={canApply} onPreview={onPreview}/>
    </section>
    <aside className="fx-rack" aria-label="Effect rack" data-dragging={drag?true:undefined}>
      <header className="fx-rack-head"><h3>FX rack</h3><span className="fx-count">{rack.order.length}/{choices.length}</span><button className="fx-add" aria-label="Add effect" aria-expanded={addingFx} disabled={busy||!unused.length} onClick={()=>setAddingFx(!addingFx)}>{addingFx?'Close':'＋ Add'}</button></header>
      {waiting&&<p className="fx-status">Applying after adjustments settle…</p>}
      {!targeting&&<label className="fx-character">Modulate<select aria-label="FX modulation source" value={localSource} onChange={e=>setLocalSource(Number(e.target.value))}><option value={-1}>None</option>{[[3,'X tilt'],[4,'Y tilt'],[7,'Joystick'],[8,'Expression'],[9,'Mod Spring']].map(([i,label])=><option key={i} value={i}>{label}</option>)}</select></label>}
      {before}
      {addingFx && <div className="fx-add-menu">{unused.map(f=><button key={f.id} disabled={!canApply(add(f.id))} title={!canApply(add(f.id))?"DSP budget full · remove another feature first":undefined} onPointerEnter={()=>onPreview?.(add(f.id))} onPointerLeave={()=>onPreview?.()} onFocus={()=>onPreview?.(add(f.id))} onBlur={()=>onPreview?.()} onClick={()=>{setEffects(add(f.id));setAddingFx(false);onPreview?.();}}>{f.name}</button>)}</div>}
      <ol className="fx-chain" ref={chain}>
      {!rack.order.length && <li className="fx-empty panel-note">Add an effect to shape your sound.</li>}
      {rack.order.map((id,index)=>{const f=effectTypes[id-1],off=fxBypassed(rack,id);return <li className={`fx-card${drag?.id===id?" dragging":""}`} key={id} data-effect={id} data-bypassed={off||undefined} data-drop={dropMark(id)}>
        <header onPointerDown={e=>{if(busy||e.button!==0||(e.target as HTMLElement).closest("button"))return;e.preventDefault();setDrag({id});}} title="Drag to reorder">
          <span className="fx-grip" aria-hidden="true">⠿</span><EffectPower name={f.name} on={!off} disabled={busy} onToggle={()=>setRackControls(fxBypassPatch(rack,id,!off))}/><span className="fx-index" aria-hidden="true">{index+1}</span><strong>{f.name}</strong>
          <button aria-label={`Move ${f.name} up`} disabled={busy||index===0} onClick={()=>moveTo(id,index-1)}>↑</button>
          <button aria-label={`Move ${f.name} down`} disabled={busy||index===rack.order.length-1} onClick={()=>moveTo(id,index+1)}>↓</button>
          <button className="fx-remove" aria-label={`Remove ${f.name}`} disabled={busy} onClick={()=>setEffects(removeFx(rack,id))}>×</button>
        </header>{id===5&&<FilterResponse rack={rack} sources={targeting?.values} previewSource={targeting?.previewSource} lfoUnipolar={targeting?.lfoUnipolar} disabled={busy||assigning} onChange={setRackControls} onExpand={()=>setFilterOpen(true)}/>}{id===fxEq&&<EqEditor rack={rack} busy={busy} onChange={setRackControls}/>}{id===fxDelay&&<div className="fx-controls fx-delay-time"><FxModControl label={f.controls[0]} rack={rack} id={id} param={0} busy={busy} onChange={setRackControls} targeting={editTarget} bypass={bypass} canApply={canApply} onPreview={onPreview}/>{delaySync_}</div>}<div className={`fx-controls${id===5?" fx-filter-controls":""}`} hidden={!f.controls.length&&id!==5}>{f.controls.map((label,i)=>id===fxDelay&&i===0?null:<FxModControl key={label} label={label} rack={rack} id={id} param={f.params?.[i]??i} shared={f.shared?.includes(i)} busy={busy} onChange={setRackControls} targeting={editTarget} bypass={bypass} canApply={canApply} onPreview={onPreview}/>)}{id===5&&filterMode}</div>{id===fxDelay&&delayMode_}{id===1&&<label className="fx-character">Character<select aria-label="Distortion character" value={rack.values[0][2]} disabled={busy} onChange={e=>{const values=rack.values.map(row=>[...row]);values[0][2]=Number(e.target.value);setRackControls({...rack,values});}}>{["Warm","Clip","Fold","Diode","Crush"].map((name,i)=><option key={name} value={i}>{name}</option>)}</select></label>}{id===6&&<label className="fx-character">Voices<select aria-label="Ensemble voices" value={rack.values[6][2]} disabled={busy} onChange={e=>{const values=rack.values.map(row=>[...row]);values[6][2]=Number(e.target.value);setRackControls({...rack,values});}}>{ensembleVoices.map((name,i)=><option key={name} value={i}>{name}</option>)}</select></label>}{id===3&&<button type="button" className="step-open" disabled={busy} onClick={()=>setStepEditor(true)} aria-label="Edit volume sequence"><span className="step-mini" aria-hidden="true">{rack.steps.slice(0,1+(rack.values[2][3]&15)).map((v,i)=><i key={i} style={{height:`${Math.max(5,v/65535*100)}%`}}/>)}</span><span>Edit sequence…</span></button>}
      </li>;})}
      </ol>
    </aside>
    <section className="fx-gain fx-gain-out" id={outputId} aria-label="Output gain" title="After the last effect, before the limiter">
      <div className="physical-control" data-unavailable={assigning||undefined} title={assigning?'Output gain is not a modulation target':undefined}><strong>Output gain</strong><div className="knob-wrap">
        <Knob label="Output gain" value={outputGain} neutral={fxInputUnity} disabled={busy||assigning} valueText={gainText(outputGain)} onChange={v=>setOutputGain(Math.round(v))}/></div>
        <KnobValue label="Output gain" text={gainText(outputGain)} disabled={busy||assigning} parse={readoutParser(gainText)} onCommit={setOutputGain}/>
      </div>
    </section>
   </div>{stepEditor&&<VolumeStepEditor rack={rack} onChange={setRackControls} onClose={()=>setStepEditor(false)}/>}
    {delayOpen&&rack.order.includes(fxDelay)&&delayMore}
    {filterOpen&&rack.order.includes(5)&&<SynthPopover title="Filter" className="fx-filter-popover" onClose={()=>setFilterOpen(false)}>
      <FilterResponse rack={rack} sources={targeting?.values} previewSource={targeting?.previewSource} lfoUnipolar={targeting?.lfoUnipolar} width={640} height={240} disabled={busy||assigning} onChange={setRackControls}/>
      <div className="fx-controls fx-filter-controls">{effectTypes[4].controls.map((label,i)=><FxModControl key={label} label={label} rack={rack} id={5} param={i}  busy={busy} onChange={setRackControls} targeting={editTarget} bypass={bypass} canApply={canApply} onPreview={onPreview}/>)}{filterMode}</div>
      <p className="panel-note">Drag across for cutoff and up or down for resonance. Arrow keys move it in steps; Shift for finer steps.</p>
    </SynthPopover>}</>;
}
