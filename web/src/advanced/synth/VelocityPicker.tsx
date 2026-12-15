import {useEffect,useId,useRef,useState} from 'react';
import {velocityEngines,type PhysicalVelocityEngine} from './schema.ts';
import './VelocityPicker.css';

/** The velocity engine, chosen from a list that says what each one does: a
 * plain select cannot show a description per option on every browser. */
export function VelocityPicker({value,disabled,onChange}:{value:number;disabled?:boolean;onChange:(kind:PhysicalVelocityEngine)=>void}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null),id=useId();
 const current=velocityEngines.find(e=>e.id===value)??velocityEngines[0];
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
  <button type="button" ref={button} aria-label="Velocity engine" aria-haspopup="listbox" aria-expanded={open} aria-controls={id} disabled={disabled} title={current.about} onClick={()=>setOpen(v=>!v)}>{current.name}<span aria-hidden="true">⌄</span></button>
  {open&&<div className="velocity-menu" id={id} role="listbox" aria-label="Velocity engine"
   onKeyDown={e=>{if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;e.preventDefault();const items=[...root.current!.querySelectorAll<HTMLElement>('[role="option"]')],at=items.indexOf(document.activeElement as HTMLElement);items[(at+(e.key==='ArrowDown'?1:items.length-1))%items.length]?.focus();}}>
   {velocityEngines.map(e=><button type="button" role="option" key={e.id} aria-selected={e.id===value} onClick={()=>pick(e.id)}>
    <strong>{e.name}{'standard' in e&&<em>Default</em>}</strong><small>{e.about}</small>
   </button>)}
  </div>}
 </div>;
}
