import {useState,useEffect,useRef,type PointerEvent} from 'react';
import type {PhysicalSynthClient} from './client.ts';
import {defaultTuning,gridPosition} from './wavetableIntervals.ts';

import type {ReactNode} from "react";
import {PreviewValues} from "./SynthVisualPreview.tsx";
import {ringSeconds,customBodyWord,bodyStart} from './schema.ts';

const banks=[
  ['Wood',[105,196,284,399,538,688,1043,2100]],
  ['Ceramic',[176,269,408,588,870,1242,1598,2364]],
  ['Glass',[294,445,673,934,1309,1747,2392,3187]],
  ['Sympathetic · D + A',[146.83,220,293.66,440,587.33,880,1174.66,1320]],
  ['Sympathetic · Scale',[146.83,174.61,196,220,261.63,293.66,349.23,440]],
  ['Sympathetic · Choir',[294,367,440,514,587,661,734,881]]
] as const;
const clamp=(n:number,min=0,max=1)=>Math.min(max,Math.max(min,n));
const unit=(n:number)=>Math.round(clamp(n)*65535);
const position=(v:number)=>clamp(v*6/65536-.5,0,5);
const factory=(v:number)=>{
  const p=position(v),i=Math.floor(p);
  return banks[i][1].map((f,j)=>f+(banks[Math.min(i+1,5)][1][j]-f)*(p-i));
};
const encode=(hz:readonly number[])=>hz.flatMap(f=>[Math.round(f*8),0x8080]);
export function bodyModes(words:number[],blend:number){
  return Array.from({length:8},(_,i)=>{
    const a=2*i,b=a+16;
    const mix=(x:number,y:number)=>x+(y-x)*blend;
    return {hz:Math.max(20,mix(words[a],words[b])/8),level:mix(words[a+1]&255,words[b+1]&255)/128,
      decay:Math.max(.0625,mix(words[a+1]>>8,words[b+1]>>8)/128)};
  });
}
function Popup({title,close,children}:{title:string,close:()=>void,children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close();},[]);
  return <dialog className="sky-shape" aria-label={title} ref={ref}
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current)close();}}>
    <div><header><h3>{title}</h3><button type="button" onClick={close}>Done</button></header>{children}</div>
  </dialog>;
}
function Slider({name,value,min=0,max=65535,change,text}:{name:string,value:number,min?:number,max?:number,change:(v:number)=>void,text:string}){
  return <label>{name}<input type="range" min={min} max={max} value={value} aria-valuetext={text}
    onChange={e=>change(+e.target.value)}/><output>{text}</output></label>;
}
type BodyProps={controls:ReactNode,values:number[],edit:(id:number,v:number)=>void,busy:boolean,
  settings:number[],available:boolean,client?:PhysicalSynthClient,write:(words:number[],enabled:boolean)=>void};
export function ResonantBody(props:BodyProps){
  const {values,edit,busy,controls,settings,write,available}=props;
  const [open,setOpen]=useState(false);
  const custom=!!settings[customBodyWord];
  return <fieldset className="body-panel resonance" disabled={busy}><legend>Resonance</legend>
    <select aria-label="Resonance bank" value={custom?6:Math.round(position(values[2]))}
      onChange={e=>{
        const index=+e.target.value;
        if(index===6){setOpen(true);return;}
        if(custom)write([],false);
        edit(2,Math.floor((index+.5)*65536/6));
      }}>
      {banks.map(([name],i)=><option key={name} value={i}>{name}</option>)}
      {available&&<option value={6}>Custom A ↔ B</option>}
    </select>
    <button type="button" className="sky-preview" aria-label="Edit resonance" onClick={()=>setOpen(true)}
      disabled={!available} title={available?'Edit eight resonances':'Update Advanced firmware for custom resonance'}>
    <PreviewValues ids={[39,40,41,42]}>{([amount,tune,model,decay])=>{
      const p=position(model*65535),i=Math.floor(p),mix=p-i;
      const modes=custom?bodyModes(settings.slice(bodyStart),model):factory(model*65535).map(hz=>({hz,level:1,decay:1}));
      return <>
        <span>{custom?'A ↔ B '+Math.round(model*100)+'%':mix<.001?banks[i][0]:mix>.999?banks[i+1][0]:
          banks[i][0].split(' · ').pop()+' → '+banks[i+1][0].split(' · ').pop()+' '+Math.round(mix*100)+'%'}</span>
        <svg viewBox="0 0 260 48">
          <path d="M4 35H256" stroke="currentColor" opacity=".3"/>
          {modes.map((m,j)=>{
            const hz=m.hz*2**(1-(1-tune)*65535/32768);
            const x=7+23*Math.log2(hz/10),width=2+8/(1+m.decay*.5*2**(decay*65535/11500)),h=Math.min(34,m.level*(6+26*amount/(1+hz/3100)));
            return <path key={j} d={`M${x-width} 35 Q${x} 35 ${x} ${35-h} Q${x} 35 ${x+width} 35`}
              fill="var(--synth-2)" stroke="var(--synth-2)" opacity={.3+.7*amount}><title>{Math.round(hz)} Hz</title></path>;
          })}
          {[25,100,400,1600,6400].map(hz=><text key={hz} x={7+23*Math.log2(hz/10)} y="46" textAnchor="middle" fontSize="10">{hz}</text>)}
        </svg>
      </>;
    }}</PreviewValues></button>
    <div className="physical-grid mini-controls">{controls}</div>
    {open&&<BodyEditor {...props} close={()=>setOpen(false)}/>}
  </fieldset>;
}
function BodyEditor({values,settings,write,edit,client,close}:BodyProps&{close:()=>void}){
  const [side,setSide]=useState(values[2]>32767?1:0),[active,select]=useState(0);
  const [grid,setGrid]=useState(defaultTuning),[snap,setSnap]=useState('Free');
  const [connected,setConnected]=useState(false);
  useEffect(()=>{if(client)void client.readTuning().then(g=>{setGrid(g);setConnected(true);}).catch(()=>{});},[client]);
  const custom=settings[customBodyWord],saved=settings.slice(bodyStart);
  const seed=encode(factory(values[2]));
  const words=custom?saved:[...seed,...seed];
  const a=side*16,idx=a+2*active;
  const current=bodyModes(words,side),m=current[active];
  const x=(hz:number)=>30+700*Math.log(hz/20)/Math.log(8191.875/20);
  const y=(level:number)=>214-96*level;
  function change(hz:number,level=m.level,decay=m.decay){
    if(snap!=='Free'&&hz!==m.hz){
      const g=gridPosition(snap==='Semitones'?defaultTuning:grid,Math.log2(hz));
      // A one-step keyboard edit must escape the current snap point.
      const step=Math.abs(hz-m.hz)===.125;
      hz=2**((step?hz<m.hz:g.fraction<.5)?g.low:g.high);
    }
    const next=[...words];
    next[idx]=Math.round(clamp(hz*8,160,65535));
    next[idx+1]=Math.round(clamp(level*128,0,255))+(Math.round(clamp(decay*128,8,255))<<8);
    write(next,true);
  }
  function move(e:PointerEvent<SVGSVGElement>){
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
    const box=e.currentTarget.getBoundingClientRect();
    change(20*(8191.875/20)**clamp(((e.clientX-box.left)*760/box.width-30)/700),
      (214-(e.clientY-box.top)*240/box.height)/96);
  }
  const morph=(v:number)=>{if(!custom)write(words,true);edit(2,v);};
  const replace=(bank:number[])=>{const next=[...words];next.splice(a,16,...bank);write(next,true);};
  return <Popup title="Resonance · eight modes" close={close}>
    <section>{['A','B'].map((v,i)=><button key={v} aria-pressed={side===i} onClick={()=>setSide(i)}>Edit {v}</button>)}
      <select aria-label="Load body into endpoint" value="" onChange={e=>replace(encode(banks[+e.target.value][1]))}>
        <option disabled value="">Load into {side?'B':'A'}…</option>{banks.map(([name],i)=><option key={name} value={i}>{name}</option>)}
      </select>
      <button onClick={()=>replace(words.slice(16-a,32-a))}>Copy {side?'A to B':'B to A'}</button>
      <button onClick={()=>morph(side*65535)}>Hear {side?'B':'A'}</button>
      <button onClick={()=>replace(seed)}>Reset {side?'B':'A'}</button>
      {!custom&&saved.some(Boolean)&&<button onClick={()=>write(saved,true)}>Recall A/B</button>}
    </section>
    <p>Drag a numbered peak to set frequency and level before Tune. The dotted peaks show the other endpoint.</p>
    <svg viewBox="0 0 760 240" onPointerMove={move}>
      {[25,50,100,200,400,800,1600,3200,6400].map(f=><g key={f}><path d={`M${x(f)} 12V214`} stroke="currentColor" opacity=".15"/><text x={x(f)} y="233">{f}</text></g>)}
      {[...bodyModes(words,1-side),...current].map(({hz,level,decay},i)=>{
        const w=24/(decay+.5);
        return <g key={i} transform={`translate(${x(hz)} ${y(level)})`} opacity={i<8?.34:1}
          style={{color:i===8+active?'var(--synth-2)':'var(--synth-1)'}}>
          <path d={`M-${w} ${96*level} Q0 ${96*level} 0 0 Q0 ${96*level} ${w} ${96*level}`} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={i<8?'4 4':undefined}/>
          {i>=8&&<g style={{cursor:'move'}} onPointerDown={e=>{select(i-8);e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);}}>
            <circle r="12" fill="currentColor"/><text y="4" style={{fill:'white'}}>{i-7}</text></g>}
        </g>;
      })}
    </svg>
    <section>{current.map((_,i)=><button key={i} aria-pressed={active===i} onClick={()=>select(i)}>{i+1}</button>)}
      <select aria-label="Snap frequency" value={snap} onChange={e=>setSnap(e.target.value)}>
        <option>Free</option><option>Semitones</option>{connected&&<option>Board scale</option>}
      </select>
    </section>
    <Slider name="Frequency" min={160} value={words[idx]} change={v=>change(v/8)} text={m.hz+' Hz'}/>
    <Slider name="Level" max={255} value={words[idx+1]&255} change={v=>change(m.hz,v/128)} text={Math.round(m.level*100)+'%'}/>
    <Slider name="Decay" min={8} max={255} value={words[idx+1]>>8} change={v=>change(m.hz,m.level,v/128)} text={m.decay.toFixed(2)+'×'}/>
    <Slider name="Morph A → B" value={values[2]} change={morph} text={Math.round(values[2]/655.35)+'% B'}/>
    <Slider name="Mix" value={values[0]} change={v=>edit(0,v)} text={Math.round(values[0]/655.35)+'%'}/>
  </Popup>;
}

// Solve the loop phase in cycles for the first sixteen modes. Each
// all-pass has a separate phase. Remove both at the reference pitch.
export function partialSeries(stiffness:number,contour:number,hz:number,loss:number,ring:number){
  const pi=Math.PI,w=2*pi*hz/44100,t=Math.tan(w/2),u=clamp(5*stiffness-4);
  const stretch=clamp(5*ring-4),seconds=Math.max(.03,ringSeconds(ring*65535,loss));
  const share=Math.max((.02+.88*loss)*(1-.87*stretch),.16*stretch*clamp((320-hz)/80));
  const h=Math.exp(-13.81551056*share/(hz*seconds)),r=1+h*(1-Math.cos(w))/(1-h);
  const pole=1/(r+Math.sqrt(r*r-1));
  const damping=(n:number)=>Math.atan2(pole*Math.sin(n*w),1-pole*Math.cos(n*w))/(2*pi);
  const budget=Math.max(w,pi*(1-damping(1))-2*w);
  const a=-.85*stiffness-.11*clamp((stiffness-.65)/.35)**2;
  const d=Math.min(Math.tan(Math.min(budget,pi-.01)/2)/t,
    Math.max((1-a)/(1+a),Math.tan((.37*u+.16*u**4)*pi/2)/t));
  const b=(1-d)/(1+d)*(1-contour);
  const phase=(n:number)=>{
    const x=Math.tan(n*w/2);
    return (Math.atan(d*x)+Math.atan((1-b)/(1+b)*x))/pi+damping(n);
  };
  const length=1-phase(1);
  const series:number[]=[];
  for(let i=1;i<=16&&i<length*22050/hz+1;i++){
    let lo=i,hi=Math.min(i/length,22050/hz);
    for(let j=0;j<16;j++){
      const n=(lo+hi)/2;
      if(length*n+phase(n)<i)lo=n;else hi=n;
    }
    series.push(lo);
  }
  return series;
}
type DispersionProps={ids:number[],parameters:number[],contour:number,available:boolean,
  materials:{name:string,x:number,y:number}[],setContour:(n:number)=>void,material:(x:number,y:number)=>void};
export function Dispersion({ids,parameters,materials,contour,setContour,material,available}:DispersionProps){
  const [open,setOpen]=useState(false),[hz,note]=useState(220),[overlay,ticks]=useState(true);
  const drag=useRef(0);
  const series=(stiffness:number)=>partialSeries(stiffness,contour/65535,hz,parameters[1]/65535,parameters[0]/65535);
  const modes=series(parameters[6]/65535);
  const scale=Math.min(33,685/Math.min(32,22050/hz));
  function move(e:PointerEvent<SVGSVGElement>){
    if(!drag.current||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    const box=e.currentTarget.getBoundingClientRect();
    const target=((e.clientX-box.left)*760/box.width-26)/scale;
    let lo=0,hi=1;
    for(let k=0;k<15;k++){
      const mid=(lo+hi)/2;
      if((series(mid)[drag.current]??Infinity)<target)lo=mid;else hi=mid;
    }
    material(unit(lo),parameters[1]);
  }
  return <>
    <button className="sky-preview" aria-label="Edit dispersion" onClick={()=>setOpen(true)}>
      <PreviewValues ids={ids}>{v=><span className="partial-view">Dispersion
        <svg viewBox="0 0 200 28">{partialSeries(v[6],contour/65535,220,v[1],v[0]).map((n,i)=>
          <g key={i}><path d={`M${n*6} 22v-${18/(1+i*(.06+v[1]))}`} stroke="var(--synth-1)" strokeWidth="3"/>
          <path d={`M${(i+1)*6} 25v4`} stroke="currentColor"/></g>)}</svg>
        <span>{ringSeconds(v[0]*65535,v[1]).toFixed(2)} s</span></span>}</PreviewValues>
    </button>
    {open&&<Popup title="Dispersion" close={()=>setOpen(false)}>
      <section>{materials.map(({name,x,y})=><button key={name}
        aria-pressed={parameters[6]===x&&parameters[1]===y} onClick={()=>material(x,y)}>{name}</button>)}
        <button onClick={()=>{material(0,0);if(available)setContour(0);}}>Reset</button>
      </section>
      <p>Drag an upper partial sideways to change stiffness. Contour shifts from two matched stages to one dispersive stage.</p>
      <svg viewBox="0 0 760 240" onPointerMove={move}>
        {overlay&&Array.from({length:Math.floor(710/scale)},(_,i)=>
          <path key={i} d={`M${26+(i+1)*scale} 20V210`} stroke="currentColor" strokeDasharray="4 4" opacity=".3"/>)}
        {modes.map((n,i)=>{
          const height=160/(1+i*(.06+parameters[1]/65535));
          return <g key={i} transform={`translate(${26+n*scale} 208)`} style={{cursor:i?'ew-resize':'default'}}
            onPointerDown={e=>{drag.current=i;e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);}}>
            <title>{Math.round(n*hz)} Hz · +{Math.round(1200*Math.log2(n/(i+1)))} cents</title>
            <path stroke="var(--synth-1)" strokeWidth="5" d={`M0 0V-${height}`}/>
            <circle cy={-height} r="8" fill={i?'var(--synth-1)':'var(--synth-2)'}/><text y="22">{i+1}</text>
          </g>;
        })}
      </svg>
      <section><select aria-label="Reference note" value={hz} onChange={e=>note(+e.target.value)}>
        {[55,110,220,440,880,1760].map((f,i)=><option key={f} value={f}>A{i+1} · {f} Hz</option>)}
      </select><button aria-pressed={overlay} onClick={()=>ticks(!overlay)}>Harmonic grid</button>
      <span>Preview only · heights estimate loss</span></section>
      <Slider name="Stretch" value={parameters[6]} change={x=>material(x,parameters[1])} text={Math.round(parameters[6]/655.35)+'% stiffness'}/>
      {available?<Slider name="Contour" value={contour} change={setContour} text={Math.round(contour/655.35)+'%'}/>:<p>Update Advanced firmware for Contour.</p>}
      <Slider name="Loss" value={parameters[1]} change={y=>material(parameters[6],y)} text={Math.round(parameters[1]/655.35)+'%'}/>
    </Popup>}
  </>;
}
