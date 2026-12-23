import {useEffect,useId,useRef,useState} from 'react';
import {velocityEngines,type PhysicalVelocityEngine} from './schema.ts';
import './VelocityPicker.css';

/** The velocity engine, chosen from a list that says what each one does: a
 * plain select cannot show a description per option on every browser. With
 * `eachSound` it is the player's choice: first "From sound" (value 255), which
 * plays the engine each sound names, then an engine for every sound. */
export function VelocityPicker({value,disabled,onChange,eachSound}:{value:number;disabled?:boolean;onChange:(kind:PhysicalVelocityEngine)=>void;
 eachSound?:{engine:number;onPick:()=>void}}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null),id=useId();
 const engineOf=(kind:number)=>velocityEngines.find(e=>e.id===kind)??velocityEngines[0];
 const fromSound=!!eachSound&&value===255,current=engineOf(fromSound?eachSound.engine:value);
 const label=fromSound?'From sound':current.name,title=fromSound?`Each sound plays the engine saved with it. This one plays ${current.name}.`:current.about;
 useEffect(()=>{
  if(!open)return;
  root.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setOpen(false);button.current?.focus();}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape,true);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true);};
 },[open]);
 const pick=(kind:PhysicalVelocityEngine)=>{setOpen(false);button.current?.focus();if(kind!==value)onChange(kind);};
 return <div className="performance-velocity velocity-picker" ref={root}>
  <span>Velocity</span>
  <button type="button" ref={button} aria-label="Velocity engine" aria-haspopup="listbox" aria-expanded={open} aria-controls={id} disabled={disabled} title={title} onClick={()=>setOpen(v=>!v)}>{label}<span aria-hidden="true">⌄</span></button>
  {open&&<div className="velocity-menu" id={id} role="listbox" aria-label="Velocity engine"
   onKeyDown={e=>{if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;e.preventDefault();const items=[...root.current!.querySelectorAll<HTMLElement>('[role="option"]')],at=items.indexOf(document.activeElement as HTMLElement);items[(at+(e.key==='ArrowDown'?1:items.length-1))%items.length]?.focus();}}>
   {eachSound&&<button type="button" role="option" aria-selected={fromSound} onClick={()=>{setOpen(false);button.current?.focus();if(!fromSound)eachSound.onPick();}}>
    <strong>From sound<em>Default</em></strong><small>Each sound plays the engine saved with it. This one plays {engineOf(eachSound.engine).name}.</small>
   </button>}
   {velocityEngines.map(e=><button type="button" role="option" key={e.id} aria-selected={e.id===value} onClick={()=>pick(e.id)}>
    <strong>{e.name}{!eachSound&&'standard' in e&&<em>Default</em>}</strong><small>{e.about}{eachSound&&' Every sound plays it.'}</small>
   </button>)}
  </div>}
 </div>;
}
