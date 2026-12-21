import { useEffect, useRef, useState, type ReactNode } from "react";
import { modulationSeconds, modulationRate, physicalSources, pressureSmoothingMs, tiltPolarities } from "./schema.ts";
import { CurvedEnvelope } from "./CurvedEnvelope.tsx";
import { curveBend, curveWord, linearCurveWord } from "./envelopeCurve.ts";
import { Knob, KnobValue } from "./SynthControls.tsx";
import { readoutParser } from "./valueEntry.ts";
import { S as PS, arpRates, editPerformance, syncedLfoHz, usePerformance, usePerformanceTempo } from "./performanceSchema.ts";
import { ModSpringView, directionGlyphs, springInputGlyphs, springInputHelp } from "./ModSpringView.tsx";
import { springDirectionNames, springHolds, springInputNames, springReturn, springRise, springRowDefaults, type SpringSettings } from "./modSpring.ts";
/** Mod Spring's settings (stored with the sound's rack) and the preview source that shows its live value. */
export interface SpringEditing {settings:SpringSettings;onChange:(setting:keyof SpringSettings,value:number)=>void;live?:number}
const springKnobs:{setting:"return"|"weight"|"bounce";name:string;title:string;neutral:number;describe:(v:number)=>string}[]=[
  {setting:"return",name:"Return",title:"How long the spring takes to come home. At maximum it holds: Pressure while the key is held, Rock and Shake until the board moves the other way",neutral:springRowDefaults()[1],describe:v=>springHolds(v)?"Hold":`${Math.round(springReturn(v)*1000)} ms`},
  {setting:"weight",name:"Weight",title:"Heavier springs ease in and wobble more slowly",neutral:springRowDefaults()[2],describe:v=>`${Math.round(springRise(v)*1000)} ms`},
  {setting:"bounce",name:"Bounce",title:"Overshoot and wobble as the spring settles. With a short Return it rings about rest",neutral:springRowDefaults()[3],describe:v=>`${Math.round(v/65535*100)}%`}];
/** Curve words in the 18-word Modulators layout (Advanced src/synth/modulators.h). */
export const curveSettings={attack:6,decay:16,release:17} as const;

/** Plain-language behavior of the touch and tilt sources, shown as a source-button tooltip. */
export const modSourceHelp=(source:number)=>source===0?"Note-on velocity follows your selected velocity engine. Positive modulation adds more as you strike harder.":source===1?"Continuous key pressure follows the velocity engine’s pressure mode. Route it to a continuous sound control.":source===2?"Note-off velocity acts on release. Useful for damping and release time.":"Signed tilt around your captured neutral position. Tilting either way moves the destination in that direction; negative depth reverses it.";
/** The time a change in pressure takes to arrive, mostly (its time constant). */
export const pressureSmoothingText=(word:number)=>{const ms=pressureSmoothingMs(word);return word===0?"Quick":ms<10?`${ms.toFixed(1)} ms`:`${Math.round(ms)} ms`;};
/** What a tilt source sends in each polarity (the board applies it to every destination of that tilt). */
export const tiltPolarityHelp=(mode:number)=>mode===1?"Rises from zero as the board tilts either way from your neutral position.":mode===2?"Rises from zero as the board tilts the positive way; the other way does nothing.":mode===3?"Rises from zero as the board tilts the negative way; the other way does nothing.":"Swings both ways around your captured neutral position. Tilting either way moves the destination in that direction; negative depth reverses it.";
/** What the app can't show: the board runs its own LFOs and envelopes, and sends only the last key. */
export const movingPreviewNote="Moving previews show the shape and speed. They won’t line up exactly with the sound.";
export const randomPreviewNote="Just an example: HexBoard picks its own random values, so these won’t match what you hear.";
const shapes=["Sine","Triangle","Rise","Fall","Square","Random"];
export const timeValue=(seconds:number)=>seconds<=.001?0:Math.round(Math.max(0,Math.min(1,Math.log(seconds/.001)/9.903488))*65535);
export function envelopePoints(s:number[]) {
  const times=[modulationSeconds(s[4]),modulationSeconds(s[0]),modulationSeconds(s[5]),modulationSeconds(s[1]),.3,modulationSeconds(s[3])];
  const total=Math.max(.02,times.reduce((a,b)=>a+b,0));let x=10;
  return [[x,86],...times.map((t,i)=>{x+=280*t/total;return [x,i===0?86:i<=2?14:i<=4?86-72*s[2]/65535:86];})];
}
/** The LFO picture shows exactly one cycle, starting at the Phase setting; Random draws eight values, one per cycle. */
export const lfoPictureCycles=(shape:number)=>shape===5?8:1;
/** Mirrors Modulators::kLfoStart: where each shape starts with Phase at zero,
 * so a note begins at the knob's own setting. Bipolar shapes start at their
 * centre, rising where they can; unipolar ones at their lowest point. Square
 * has no centre and starts high when bipolar; a falling ramp starts at its top. */
const lfoStarts=[[0,.75],[.25,0],[.5,0],[.5,0],[0,.5],[0,0]];
export const lfoStart=(shape:number,unipolar:boolean)=>lfoStarts[shape]?.[unipolar?1:0]??0;
/** The picture's values, left to right: the wave from its start phase, in the
 * range the board sends (0 to 1 when unipolar), run through the Smoothing
 * setting's one-pole glide from rest as a note would hear it. `smoothing` is
 * the glide's time constant and `seconds` the time the picture spans. */
export function lfoPictureValues(shape:number,phase:number,unipolar:boolean,smoothing=0,seconds=1,glide=0){
  const cycles=lfoPictureCycles(shape),start=phase+lfoStart(shape,unipolar),dt=seconds/160,alpha=smoothing>0&&shape!==5?dt/(dt+smoothing):1;
  let held=0;
  return Array.from({length:161},(_,i)=>{const at=i/160*cycles+start,w=shape===5?lfoRandomGlide(at,glide,Math.floor(start),unipolar?-1:0):lfoWave(shape,at),target=unipolar?.5+.5*w:w;held=i?held+(target-held)*alpha:alpha<1?0:target;return held;});
}
/** Random's Smoothing is glide (Modulators::RandomSteps::curve): it eases each
 * step in from the last value over the first part of the step and blends
 * toward a Catmull-Rom spline through the values, so at full Smoothing the
 * curve keeps moving through each new value instead of pausing there like a
 * wobbly sine. The first step starts from `rest`. The picture's values are a
 * fixed illustration; the board draws new pseudo-random values for every note. */
export function lfoRandomGlide(phase:number,glide:number,first=-Infinity,rest=0){
  const n=Math.floor(phase),x=phase-n,c=lfoWave(5,n),d=lfoWave(5,n+1);
  const b=n<=first?rest:lfoWave(5,n-1),a=n-1<=first?rest:lfoWave(5,n-2);
  if(glide<=0)return c;
  const t=Math.min(1,x/glide),stepped=b+(c-b)*t*t*(3-2*t);
  const spline=Math.max(-1,Math.min(1,b+.5*x*((c-a)+x*((2*a-5*b+4*c-d)+x*(3*(b-c)+d-a)))));
  return stepped+(spline-stepped)*glide;
}
/** Random's glide as a fraction of each step. */
export const lfoGlide=(word:number)=>word/65535;
export function lfoPicturePath(shape:number,phase:number,unipolar:boolean,smoothing=0,seconds=1,glide=0){
  return lfoPictureValues(shape,phase,unipolar,smoothing,seconds,glide).map((v,i)=>`${i?"L":"M"}${10+i*1.75},${(unipolar?86-v*72:50-v*36).toFixed(2)}`).join(" ");
}
/** Smoothing's time constant in seconds (Modulators::Config::resolve). */
export const lfoSmoothingSeconds=(word:number)=>.5*word/65535;
/** How long the picture's width lasts, in words. */
export function lfoPictureCaption(shape:number,rateHz:number){
  const seconds=1/rateHz,time=seconds<1?`${Math.round(seconds*1000)} ms`:`${seconds.toFixed(seconds<10?2:1)} s`;
  return shape===5?`8 random values · a new one every ${time}`:`One cycle · ${time}`;
}
/** An even spread of values from -1 to 1 with no pattern from step to step: the
 * example the board's own screen draws (randomStep in sound_editor.cpp). */
export function lfoRandomStep(step:number){
  let v=(Math.imul(step,2654435761)+12345)>>>0;v=(v^v>>>13)>>>0;v=Math.imul(v,0x5bd1e995)>>>0;v=(v^v>>>15)>>>0;
  return (v>>>8)*(2/16777215)-1;
}
export function lfoWave(shape:number,phase:number){const p=phase-Math.floor(phase);return shape===0?Math.sin(p*2*Math.PI):shape===1?1-4*Math.abs(p-.5):shape===2?2*p-1:shape===3?1-2*p:shape===4?p<.5?1:-1:lfoRandomStep(Math.floor(phase));}
/** `pressure` gives Pressure its smoothing, `tilt` gives a tilt source its polarity choice and `spring` makes this the Mod Spring editor (all stored with the sound's rack). */
export function ModSourceEditor({source,title:givenTitle,settings:s,onChange,onClose,onAssign,disabled,renderControl,tilt,spring,pressure}:{source:number;title?:string;settings:number[];onChange:(id:number,value:number)=>void;onClose:()=>void;onAssign:()=>void;disabled:boolean;renderControl:(id:number,label:string)=>ReactNode;tilt?:{mode:number;onChange:(mode:number)=>void};spring?:SpringEditing;pressure?:{smoothing:number;onChange:(word:number)=>void}}){
  const title=givenTitle??(spring?"Mod Spring":source===5?"Envelope":source===6?"LFO":physicalSources[source]);
  const root=useRef<HTMLDivElement>(null);const close=useRef(onClose);close.current=onClose;
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape")close.current();};const outside=(e:PointerEvent)=>{if(e.target instanceof Element&&!root.current?.contains(e.target)&&!e.target.closest(".modulation-toolbar"))close.current();};document.addEventListener("keydown",key);document.addEventListener("pointerdown",outside);root.current?.focus();return()=>{document.removeEventListener("keydown",key);document.removeEventListener("pointerdown",outside);};},[source]);
  const points=envelopePoints(s),shape=Math.round(s[9]/13107);
  // Tempo sync is one Performance setting for every LFO in the sound, saved with it.
  const performance=usePerformance(),tempo10=usePerformanceTempo(),synced=!!performance.values[PS.lfoSync],division=performance.values[PS.lfoDivision];
  const setPerformance=(index:number,value:number)=>editPerformance({...performance,values:performance.values.map((v,i)=>i===index?value:v)});
  const syncedHz=syncedLfoHz(tempo10,division);
  // While synced the Rate knob steps through note divisions; rateTurn holds the turn between steps.
  const [rateTurn,setRateTurn]=useState<number>();
  const divisionText=`${arpRates[division]??arpRates[0]} note`;
  const divisionKnob=<div className="physical-control" title="One LFO cycle per this note at the Performance tempo. Applies to every LFO in the sound."><strong>Rate</strong><div className="knob-wrap"><Knob label="LFO rate, tempo division" value={rateTurn!==undefined&&Math.round(rateTurn)===division?rateTurn:division} min={0} max={arpRates.length-1} keyStep={1} valueText={divisionText} disabled={disabled}
    onChange={v=>{setRateTurn(v);const next=Math.max(0,Math.min(arpRates.length-1,Math.round(v)));if(next!==division)setPerformance(PS.lfoDivision,next);}} onRelease={()=>setRateTurn(undefined)}/></div><KnobValue label="LFO rate, tempo division" text={divisionText} disabled={disabled}/></div>;
  const envelope=!spring&&source===5,lfo=!spring&&source===6,curved=s.length>=18;
  const straight={6:linearCurveWord,16:linearCurveWord,17:linearCurveWord};
  const quick=(values:Record<number,number|undefined>)=>Object.entries(values).forEach(([id,v])=>{if(v!==undefined)onChange(Number(id),v);});
  const curve=2*s[6]/65535-1;
  const envPath=`M${points[0].join(',')} `+points.slice(1).map(([x,y],i)=>{
    const [px,py]=points[i];return Array.from({length:12},(_,j)=>{const t=(j+1)/12;const f=curve>=0?t+curve*(t*t-t):t-curve*((1-(1-t)*(1-t))-t);return `L${(px+(x-px)*t).toFixed(1)},${(py+(y-py)*f).toFixed(1)}`;}).join(' ');
  }).join(' ');
  const rateHz=synced?syncedHz:modulationRate(s[8]),lfoSeconds=lfoPictureCycles(shape)/rateHz;
  const lfoPath=lfoPicturePath(shape,s[11]/65535,!!s[14],lfoSmoothingSeconds(s[15]??0),lfoSeconds,shape===5?lfoGlide(s[15]??0):0);
  const move=(e:React.PointerEvent<SVGCircleElement>,id:number)=>{
    if(disabled||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    const r=e.currentTarget.ownerSVGElement!.getBoundingClientRect();const x=(e.clientX-r.left)/r.width*300,y=(e.clientY-r.top)/r.height*100;
    if(id===2)onChange(2,Math.round(Math.max(0,Math.min(1,(86-y)/72))*65535));
    else {const total=Math.max(.02,[0,1,3,4,5].reduce((a,i)=>a+modulationSeconds(s[i]),.3));const previous=id===0?points[1][0]:id===1?points[3][0]:points[5][0];onChange(id,timeValue(Math.max(0,x-previous)/280*total));}
  };
  return <div ref={root} tabIndex={-1} className="mod-source-editor" role="dialog" aria-label={`${title} editor`}>
    <header><strong>{title}</strong><button type="button" aria-label="Close source editor" onClick={onClose}>×</button></header>
    {spring ? <>
      <div className="mod-source-options">
        <div className="source-tabs spring-sources" role="group" aria-label="Mod Spring input">{springInputNames.map((name,i)=><button type="button" key={name} disabled={disabled} aria-pressed={spring.settings.input===i} title={springInputHelp[i]} onClick={()=>spring.onChange("input",i)}><svg className="drive-glyph" viewBox="0 0 24 14" aria-hidden="true"><path d={springInputGlyphs[i]}/></svg>{name}</button>)}</div>
        <div className="source-tabs spring-direction" role="group" aria-label="Mod Spring direction">{springDirectionNames.map((name,i)=><button type="button" key={name} disabled={disabled} aria-label={name} aria-pressed={spring.settings.direction===i} title={name} onClick={()=>spring.onChange("direction",i)}><svg className="drive-glyph" viewBox="0 0 24 14" aria-hidden="true"><path d={directionGlyphs[i]}/></svg></button>)}</div>
      </div>
      <ModSpringView settings={spring.settings} live={spring.live}/>
      <div className="mod-source-knobs">{springKnobs.map(k=>{const value=spring.settings[k.setting];return <div className="physical-control" key={k.setting} title={k.title}><strong>{k.name}</strong><div className="knob-wrap"><Knob label={`Mod Spring ${k.name.toLowerCase()}`} value={value} neutral={k.neutral} valueText={k.describe(value)} disabled={disabled} onChange={v=>spring.onChange(k.setting,Math.round(v))}/></div><KnobValue label={`Mod Spring ${k.name.toLowerCase()}`} text={k.describe(value)} disabled={disabled} parse={readoutParser(k.describe)} onCommit={v=>spring.onChange(k.setting,v)}/></div>;})}</div>
      <small>{spring.settings.input===0?"One spring per note, driven by that key's pressure. It does not reach the FX rack.":"One spring for every note and the FX rack, driven by the board's movement."} −1 to +1 · these settings belong to this sound.</small>
    </>:envelope||lfo ? <>
      {envelope&&curved?<CurvedEnvelope label="Envelope" disabled={disabled}
        values={{delay:modulationSeconds(s[4]),attack:modulationSeconds(s[0]),hold:modulationSeconds(s[5]),decay:modulationSeconds(s[1]),sustain:s[2]/65535,release:modulationSeconds(s[3])}}
        bends={{attack:curveBend(s[6]),decay:curveBend(s[16]),release:curveBend(s[17])}}
        onTime={(segment,seconds)=>onChange(segment==="attack"?0:segment==="decay"?1:3,timeValue(seconds))} onSustain={v=>onChange(2,Math.round(v*65535))}
        onBend={(segment,bend)=>onChange(curveSettings[segment],curveWord(bend))}/>:
      <svg className="mod-source-graph" viewBox="0 0 300 100" aria-label={envelope?"Envelope shape · drag the handles":`LFO waveform: ${lfoPictureCaption(shape,rateHz)}`}>
        <path className="mod-graph-grid" d="M10 14H290M10 50H290M10 86H290"/>{lfo&&<><text className="mod-graph-label" x="13" y="11">+1</text><text className="mod-graph-label" x="13" y="97">{s[14]?"0":"−1"}</text><text className="mod-graph-label" x="287" y="97" textAnchor="end">{lfoPictureCaption(shape,rateHz)}</text></>}<path className="mod-graph-wave" d={envelope?envPath:lfoPath}/>
        {envelope&&[[0,2],[1,4],[2,5],[3,6]].map(([id,index])=><circle key={id} cx={points[index][0]} cy={points[index][1]} r="5" className="mod-graph-handle" role="slider" tabIndex={disabled?-1:0} aria-label={`Envelope ${["attack","decay","sustain","release"][id]} handle`} aria-valuemin={0} aria-valuemax={65535} aria-valuenow={s[id]} onKeyDown={e=>{if(!disabled&&["ArrowUp","ArrowRight","ArrowDown","ArrowLeft"].includes(e.key)){e.preventDefault();onChange(id,Math.max(0,Math.min(65535,s[id]+(["ArrowUp","ArrowRight"].includes(e.key)?1:-1)*(e.shiftKey?65:655))));}}} onPointerDown={e=>{if(!disabled)e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>move(e,id)} />)}
      </svg>}
      {envelope?<>
        <div className="mod-source-knobs">{[[0,"Attack"],[1,"Decay"],[2,"Sustain"],[3,"Release"]].map(([id,label])=><div key={id}>{renderControl(Number(id),String(label))}</div>)}</div>
        <div className="source-tabs" aria-label="Envelope quick settings"><button disabled={disabled} onClick={()=>quick({0:0,1:30000,2:0,3:26000,4:0,5:0,7:0,...(curved?{...straight,16:curveWord(-.6),17:curveWord(-.6)}:{})})}>Pluck</button><button disabled={disabled} onClick={()=>quick({0:42000,1:32000,2:50000,3:45000,4:0,5:0,7:0,...(curved?{...straight,6:curveWord(.4)}:{})})}>Swell</button><button disabled={disabled} onClick={()=>quick({0:0,1:0,2:65535,3:0,4:0,5:0,7:0,...(curved?straight:{})})}>Gate</button></div>
        <div className="mod-source-knobs">{renderControl(4,"Delay")}{renderControl(5,"Hold")}{!curved&&renderControl(6,"Curve")}</div>
        <div className="mod-source-options">{curved&&<button type="button" disabled={disabled} onClick={()=>quick(straight)}>Make curves linear</button>}<label className="mod-switch"><input type="checkbox" checked={!!s[7]} disabled={disabled} onChange={e=>onChange(7,e.target.checked?65535:0)}/>Loop attack / decay while held</label></div>
        <small>Per note · releases from its current value. Voice level +100% applies the envelope; other controls add its value.</small>
      </>:<>
        <div className="source-tabs mod-shapes" aria-label="LFO waveform">{shapes.map((name,i)=><button disabled={disabled} key={name} aria-pressed={shape===i} onClick={()=>onChange(9,i*13107)}>{name}</button>)}</div>
        <div className="mod-source-knobs">{synced?divisionKnob:renderControl(8,"Rate")}{renderControl(11,"Phase")}{renderControl(12,"Delay")}{renderControl(13,"Fade in")}{renderControl(15,"Smoothing")}</div>
        <div className="mod-sync" data-on={synced||undefined}>
          <div className="source-tabs" role="group" aria-label="LFO rate source"><button disabled={disabled} aria-pressed={!synced} title="The Rate knob sets the speed." onClick={()=>setPerformance(PS.lfoSync,0)}>Free</button><button disabled={disabled} aria-pressed={synced} title="The Performance tempo sets the speed of every LFO in this sound. Saved with the sound." onClick={()=>setPerformance(PS.lfoSync,1)}>Sync to tempo</button></div>
          {synced&&<small>{(tempo10/10).toFixed(tempo10%10?1:0)} BPM · Rate steps through note divisions · applies to every LFO</small>}
        </div>
        <div className="mod-source-options">
          <div className="source-tabs" role="group" aria-label="LFO timing"><button disabled={disabled} aria-pressed={!!s[10]} title="Every note starts the LFO from its Phase setting." onClick={()=>onChange(10,65535)}>Restart each note</button><button disabled={disabled} aria-pressed={!s[10]} title="One LFO keeps running; every note joins it where it is." onClick={()=>onChange(10,0)}>Free running</button></div>
          <div className="source-tabs" role="group" aria-label="LFO polarity"><button disabled={disabled} aria-pressed={!s[14]} title="Swings both ways around the knob’s setting, −1 to +1." onClick={()=>onChange(14,0)}>Bipolar</button><button disabled={disabled} aria-pressed={!!s[14]} title="Only rises above the knob’s setting, 0 to +1." onClick={()=>onChange(14,65535)}>Unipolar</button></div>
        </div>
        <small>{rateHz.toFixed(2)} Hz{synced?" from the tempo":""} · {s[14]?"0 to +1":"−1 to +1"}</small>
        <small className="preview-caution">{shape===5?randomPreviewNote:movingPreviewNote}</small>
      </>}
    </>:tilt&&(source===3||source===4)?<>
      <div className="mod-source-options">
        <div className="source-tabs" role="group" aria-label="Tilt polarity"><button disabled={disabled} aria-pressed={tilt.mode===0} title="Swings both ways around your neutral position, −1 to +1." onClick={()=>tilt.onChange(0)}>Bipolar</button><button disabled={disabled} aria-pressed={tilt.mode!==0} title="Only rises above the knob’s setting, 0 to +1." onClick={()=>{if(!tilt.mode)tilt.onChange(1);}}>Unipolar</button></div>
        {tilt.mode!==0&&<label className="mod-switch">Rises when tilting<select aria-label="Unipolar tilt direction" value={tilt.mode} disabled={disabled} onChange={e=>tilt.onChange(Number(e.target.value))}>{tiltPolarities.slice(1).map((name,i)=><option key={name} value={i+1}>{name}</option>)}</select></label>}
      </div>
      <p className="mod-source-help">{tiltPolarityHelp(tilt.mode)}</p>
      <small>{tilt.mode?"0 to +1":"−1 to +1"} · applies to everything this tilt is routed to in this sound. The Expression meters show which way is positive.</small>
    </>:pressure?<>
      <label className="pressure-smoothing"><span>Smoothing <output>{pressureSmoothingText(pressure.smoothing)}</output></span>
        <input type="range" min={0} max={65535} step={655} value={pressure.smoothing} disabled={disabled} aria-valuetext={pressureSmoothingText(pressure.smoothing)} onChange={e=>pressure.onChange(Number(e.target.value))} onDoubleClick={()=>pressure.onChange(0)}/>
        <span className="pressure-smoothing-ends" aria-hidden="true"><small>Quick</small><small>Smooth</small></span></label>
      <p className="mod-source-help">Higher settings make this sound follow changes in pressure more slowly. How hard a note lands still reaches the sound at once.</p>
    </>:<p className="mod-source-help">{modSourceHelp(source)}{source<3&&<a href="#/calibration">Edit keyboard response →</a>}</p>}
    <footer><button type="button" className="primary" onClick={onAssign}>Assign to controls</button><small>Drag a destination knob to set depth</small></footer>
  </div>;
}
