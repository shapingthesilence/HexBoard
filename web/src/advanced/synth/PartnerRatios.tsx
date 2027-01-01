import {useEffect,useRef,useState} from 'react';

/** Useful Partner ratios, lowest first, by the interval each one makes. */
export const partnerRatios:{n:number;d:number;name:string}[]=[
  {n:1,d:4,name:'2 octaves down'},{n:1,d:3,name:'Octave and fifth down'},{n:1,d:2,name:'Octave down'},{n:2,d:3,name:'Fifth down'},{n:3,d:4,name:'Fourth down'},
  {n:1,d:1,name:'Unison'},{n:9,d:8,name:'Major second'},{n:6,d:5,name:'Minor third'},{n:5,d:4,name:'Major third'},{n:4,d:3,name:'Fourth'},{n:7,d:5,name:'Tritone'},
  {n:3,d:2,name:'Fifth'},{n:5,d:3,name:'Major sixth'},{n:7,d:4,name:'Harmonic seventh'},{n:2,d:1,name:'Octave up'},{n:3,d:1,name:'Octave and fifth up'},
  {n:4,d:1,name:'2 octaves up'},{n:5,d:1,name:'2 octaves and third up'},{n:6,d:1,name:'2 octaves and fifth up'},{n:8,d:1,name:'3 octaves up'}
];

/** The button beside Ratio. Its list stays open, so ratios can be tried one after another. */
export function PartnerRatios({numerator,denominator,disabled,choose}:{numerator:number;denominator:number;disabled:boolean;choose:(n:number,d:number)=>void}){
  const [open,setOpen]=useState(false),root=useRef<HTMLSpanElement>(null),button=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!open)return;
    root.current?.querySelector<HTMLElement>('[role=group] [aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};
    document.addEventListener('pointerdown',outside,true);
    return ()=>document.removeEventListener('pointerdown',outside,true);
  },[open]);
  return <span ref={root} className="partner-ratios" onKeyDown={e=>{if(open&&e.key==='Escape'){e.stopPropagation();setOpen(false);button.current?.focus();}}}>
    <button ref={button} type="button" aria-label="Common ratios" title="Common ratios" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(v=>!v)}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h2M2 8h2M2 12h2M7 4h7M7 8h7M7 12h7"/></svg></button>
    {open&&<div role="group" aria-label="Common ratios">{partnerRatios.map(({n,d,name})=>
      <button key={name} type="button" aria-pressed={n*denominator===d*numerator} disabled={disabled} onClick={()=>choose(n,d)}><b>{n}/{d}</b>{name}</button>)}</div>}
  </span>;
}
