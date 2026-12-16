import {useEffect,useId,useRef,useState} from 'react';
import {defaultMono,glideOf,withGlide,withVoices,type Glide,type MonoConfig} from './mono.ts';
/** Glide slider position (0-1000) to milliseconds: cubic, so the short glides
 * of legato playing get fine steps (about 5 ms at 10%, 40 ms at 20%) and the
 * top still reaches 5 s. */
export const glideTime=(position:number)=>Math.round(5000*(position/1000)**3);
export const glidePosition=(ms:number)=>Math.round(Math.cbrt(ms/5000)*1000);
type Props={polyAvailable?:boolean;value?:MonoConfig;disabled:boolean;onChange:(value:MonoConfig)=>void};
type GlideProps={value:Glide;disabled:boolean;onChange:(value:Glide)=>void;onRelease?:()=>void};
/** On or off, keeping the time; setting a time switches it on. */
function GlideTime({value,disabled,onChange,onRelease,name='Glide'}:GlideProps&{name?:string}){
 return <><label className="glide-on"><input type="checkbox" checked={value.on} disabled={disabled} onChange={e=>onChange({...value,on:e.target.checked})} aria-label="Glide on"/>{name}</label>
 <label className="mono-glide" data-off={!value.on||undefined}>Time<output>{value.ms<1000?`${value.ms} ms`:`${(value.ms/1000).toFixed(2)} s`}{value.perOctave?'/oct':''}</output><input aria-label="Glide time" type="range" min={0} max={1000} value={glidePosition(value.ms)} disabled={disabled} onChange={e=>onChange({...value,on:true,ms:Math.max(1,glideTime(Number(e.target.value)))})} onPointerUp={onRelease} onBlur={onRelease}/></label></>;
}
function GlideTiming({value,disabled,onChange}:GlideProps){
 return <>
  <label>When<select aria-label="Glide trigger" value={Number(value.always)} disabled={disabled} onChange={e=>onChange({...value,always:!!Number(e.target.value)})}><option value={0}>Overlapping keys</option><option value={1}>Every note</option></select></label>
  <label>Timing<select aria-label="Glide timing" value={Number(value.perOctave)} disabled={disabled} onChange={e=>onChange({...value,perOctave:!!Number(e.target.value)})}><option value={0}>Fixed time</option><option value={1}>Time / octave</option></select></label>
 </>;
}
/** Glide when several notes sound: each new one slides from the last note
 * played, or from the nearest note of the chord before. */
export function PolyGlideOptions(props:GlideProps){
 const {value,disabled,onChange}=props;
 return <div className="mono-options">
  <GlideTime {...props} name="On"/>
  <div className="glide-from"><span>Slide from</span><div role="group" aria-label="Slide from">{['Last note','Nearest note'].map((label,i)=><button key={label} type="button" disabled={disabled} aria-pressed={value.nearest===!!i} title={i?'Each note of a chord slides from the nearest note of the chord before it':'Every new note slides from the last note you played'} onClick={()=>onChange({...value,nearest:!!i})}>{label}</button>)}</div></div>
  <GlideTiming {...props}/>
 </div>;
}
export function MonoOptions({value=defaultMono(),disabled,onChange}:Props){
 const mode=value.flags&3,priority=(value.flags>>2)&3;
 if(!mode)return <PolyGlideOptions value={glideOf(value)} disabled={disabled} onChange={glide=>onChange(withGlide(value,glide))}/>;
 const glide=glideOf(value),setGlide=(g:Glide)=>onChange(withGlide(value,g));
 return <div className="mono-options">
  <label>Note priority<select aria-label="Mono note priority" value={priority} disabled={disabled} onChange={e=>onChange({...value,flags:(value.flags&~12)|(Number(e.target.value)<<2)})}><option value={0}>Last played</option><option value={1}>Lowest pitch</option><option value={2}>Highest pitch</option></select></label>
  {mode!==1&&<label>Legato velocity<select aria-label="Legato velocity" value={Number(!!(value.flags&64))} disabled={disabled} onChange={e=>onChange({...value,flags:Number(e.target.value)?value.flags|64:value.flags&~64})}><option value={0}>Keep first</option><option value={1}>Follow keys</option></select></label>}
  <GlideTime value={glide} disabled={disabled} onChange={setGlide}/>
  <GlideTiming value={glide} disabled={disabled} onChange={setGlide}/>
 </div>;
}
export function MonoControls({value=defaultMono(),disabled,onChange,polyAvailable=true}:Props){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),id=useId();
 const mode=value.flags&3;
 useEffect(()=>{if(!open)return;panel.current?.querySelector<HTMLElement>('select,input')?.focus();const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setOpen(false);toggle.current?.focus();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape,true);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true);};},[open]);
 return <div className="mono-access" ref={root} aria-label="Onboard synth voice mode" onBlurCapture={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))setOpen(false);}}>
  <div className="mono-selector" role="group" aria-label="Voice mode">{['Poly','Mono','Legato'].map((label,i)=><button key={i} type="button" disabled={disabled||(i===0&&!polyAvailable)} aria-pressed={mode===i} title={i===0&&!polyAvailable?'Reduce DSP processing to return to eight voices':i===0?'Eight held voices plus two release tails':i===1?'One voice; retrigger attacks and envelopes':'One voice; keep the attack and envelopes while keys overlap'} onClick={()=>onChange(withVoices(value,i))}>{label}</button>)}</div>
  <button className="mono-open" type="button" ref={toggle} aria-label={mode?'Mono settings':'Glide settings'} aria-haspopup="dialog" aria-controls={id} aria-expanded={open} disabled={disabled} title={mode?'Note priority, glide and legato velocity':'How notes slide into each other'} onClick={()=>setOpen(v=>!v)}>⌄</button>
  {open&&<div className="mono-popover" ref={panel} id={id} role="dialog" aria-label={mode?'Mono settings':'Glide settings'}><header><strong>{mode?'Mono playing':'Glide'}</strong><button type="button" aria-label="Close settings" onClick={()=>{setOpen(false);toggle.current?.focus();}}>×</button></header><MonoOptions value={value} disabled={disabled} onChange={onChange}/></div>}
 </div>;
}
