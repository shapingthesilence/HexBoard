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
const floor=250,depthX=115,depthY=75,left=28,span=570;
const ink=['#007fa0','#7057ca','#bb5b1c','#168363','#b74472','#4274d1','#977019','#00888c'];
type Ridge={x:number,height:number,seconds:number};
const timeLabel=(s:number)=>s<1?Math.round(s*1000)+' ms':s.toFixed(2)+' s';
export function ridgeHeight(height:number,seconds:number,time:number){
  // Square-root amplitude scale so the tail remains legible down to -60 dB.
  return height*Math.exp(-3.45387764*time/seconds);
}
function ridge(x:number,h:number,w:number){
  return `M${x-w},0Q${x-3},0 ${x-2},${-h*.7}Q${x},${-h*1.3} ${x+2},${-h*.7}Q${x+3},0 ${x+w},0Z`;
}
function Waterfall({modes,active,ticks,seconds,body=false}:{modes:Ridge[],active:number,ticks:{x:number,label:string}[],seconds:number,body?:boolean}){
  const dense=modes.length>40;
  const layers=14;
  return <g pointerEvents="none">
    <path d="M18 250H610L725 175H133Z" fill="var(--brand)" opacity=".065"/>
    {ticks.map(({x,label},i)=><g key={i}>
      <path d={`M${x} 250l115 -75`} stroke="currentColor" opacity=".27" strokeDasharray="3 3"/>
      <text x={x} y="270">{label}</text></g>)}
    {Array.from({length:layers+1},(_,i)=>{
      const t=1-i/layers;
      const shape=(m:Ridge)=>ridge(m.x,ridgeHeight(m.height,m.seconds,t*seconds),body?15:9);
      return <g key={i} transform={`translate(${depthX*t} ${floor-depthY*t})`}>
        <path d="M18 0H610" stroke="currentColor" opacity=".12"/>
        {dense&&<path d={modes.slice(16).map(m=>{
          const h=ridgeHeight(m.height,m.seconds,t*seconds);
          return h<1?'':`M${m.x.toFixed(1)} 0v-${h.toFixed(1)}`;
        }).join('')} stroke="var(--synth-1)" opacity={.6-.45*t}/>}
        {modes.slice(0,dense?16:modes.length).map((m,j)=>
          <path key={j} d={shape(m)} stroke={ink[j%8]} fill={ink[j%8]} fillOpacity=".15" opacity={.95-.55*t}/>)}
        {modes[active]&&<path d={shape(modes[active])} stroke={ink[active%8]} strokeWidth="2" fill={ink[active%8]} fillOpacity=".35"/>}
      </g>;
    })}
    <path d="M617 250l115 -75m-9 0h9l-3 8" fill="none" stroke="currentColor" opacity=".6"/>
    <text x="641" y="265">Start</text><text x="716" y="161">{timeLabel(seconds)}</text>
  </g>;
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
  const x=(hz:number)=>left+span*Math.log(hz/20)/Math.log(8191.875/20);
  const time=.1*2**(values[3]/11500);
  const tune=2**(1-values[1]/32768);
  const modes=current.map(({hz,level,decay})=>({x:x(hz),height:81*level,seconds:time*decay/(1+hz*tune/3100)}));
  const dragDecay=useRef(false);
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
    const px=(e.clientX-box.left)*760/box.width;
    if(dragDecay.current)change(m.hz,m.level,2*(px-x(m.hz)-20)/(depthX-20));
    else change(20*(8191.875/20)**clamp((px-left)/span),
      (floor-(e.clientY-box.top)*282/box.height)/81);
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
    <p>Drag a number for frequency and level. Drag the diamond along its line for decay. Dotted peaks show the other bank.</p>
    <svg viewBox="0 0 760 282" onPointerMove={move} aria-label="Mode frequency, level and decay over time">
      <Waterfall modes={modes} active={active} seconds={time*.8} body
        ticks={[25,50,100,200,400,800,1600,3200,6400].map(f=>({x:x(f),label:f+' Hz'}))}/>
      {bodyModes(words,1-side).map(({hz,level},i)=>
        <path key={i} d={ridge(x(hz),81*level,14)} transform="translate(0 250)" stroke="currentColor" strokeDasharray="3 3" opacity=".45" fill="none"/>)}
      <g transform={`translate(${x(m.hz)} ${floor-81*m.level})`} stroke={ink[active]}>
        <path d="M0 0l115 -75" strokeWidth="2" strokeDasharray="4 3"/>
        <path transform={`translate(${20+(depthX-20)*m.decay/2} ${-depthY*(20+(depthX-20)*m.decay/2)/depthX})`} d="M0 -9L9 0 0 9 -9 0Z"
          fill="var(--surface)" strokeWidth="3" style={{cursor:'nesw-resize'}}
          onPointerDown={e=>{dragDecay.current=true;e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);}}/>
      </g>
      {modes.map((_,i)=>i).sort((i,j)=>Number(i===active)-Number(j===active)).map(i=>{
        const {x,height}=modes[i];
        return <g key={i} transform={`translate(${x} ${floor-height})`} style={{cursor:'move'}}
          onPointerDown={e=>{dragDecay.current=false;select(i);e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);}}>
        <circle r="11" fill={ink[i]} stroke={i===active?'var(--text)':'var(--surface)'} strokeWidth={i===active?2:1}/>
        <text y="4" style={{fill:'white'}}>{i+1}</text></g>;})}
    </svg>
    <PreviewValues ids={[39,40,41,42]}>{([mix,tuning,morph,ring])=>{
      const live=custom?bodyModes(words,morph):factory(morph*65535).map(hz=>({hz,level:1,decay:1}));
      return <svg viewBox="0 0 760 49" aria-label="Modulation preview of the tuned resonance mix">
        <text x="74" y="20">Mix {Math.round(mix*100)}%</text>
        <text x="74" y="37">{custom?'Morph':'Bank'} {Math.round(morph*100)}%</text>
        <path d="M150 38H740" stroke="currentColor" opacity=".35"/>
        {live.map((mode,i)=>{
          const hz=mode.hz*2**(1-(1-tuning)*65535/32768);
          const width=3+12/(1+mode.decay*.5*2**(ring*65535/11500)/(1+hz/3100));
          return <path key={i} d={ridge(150+590*Math.log(hz/10)/Math.log(16384/10),30*Math.sqrt(mode.level*mix/2),width)}
            transform="translate(0 38)" stroke={ink[i]} strokeWidth={active===i?2:1} fill={ink[i]} fillOpacity=".4">
            <title>Mode {i+1} · {hz.toFixed(1)} Hz</title></path>;
        })}
      </svg>;
    }}</PreviewValues>
    <output>Mode {active+1} · {(m.hz*tune).toFixed(1)} Hz after Tune · {timeLabel(modes[active].seconds)} to −60 dB</output>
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

// Solve the loop phase in cycles up to Nyquist. Each
// all-pass has a separate phase. Remove both at the reference pitch.
function spectrum(stiffness:number,contour:number,hz:number,loss:number,ring:number,count:number){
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
  for(let i=1;i<=count&&i<length*22050/hz+1;i++){
    let lo=i,hi=Math.min(i/length,22050/hz);
    for(let j=0;j<16;j++){
      const n=(lo+hi)/2;
      if(length*n+phase(n)<i)lo=n;else hi=n;
    }
    series.push(lo);
  }
  // The frequency-dependent bridge pole removes energy each round trip.
  const decay=(n:number)=>{
    const lossPerCycle=.5*Math.log1p(2*pole*(1-Math.cos(w*n))/(1-pole)**2);
    return 6.90775528/(6.90775528*(1-share)/seconds+hz*lossPerCycle);
  };
  return {series,decay,seconds};
}
export function partialSeries(stiffness:number,contour:number,hz:number,loss:number,ring:number,count=16){
  return spectrum(stiffness,contour,hz,loss,ring,count).series;
}
type DispersionProps={ids:number[],parameters:number[],contour:number,available:boolean,
  materials:{name:string,x:number,y:number}[],setContour:(n:number)=>void,material:(x:number,y:number)=>void};
export function Dispersion({ids,parameters,materials,contour,setContour,material,available}:DispersionProps){
  const [open,setOpen]=useState(false),[hz,note]=useState(220),[overlay,ticks]=useState(true);
  const [full,setFull]=useState(false),[selected,select]=useState(4);
  const drag=useRef(0);
  const series=(stiffness:number,count:number)=>spectrum(stiffness,contour/65535,hz,parameters[1]/65535,parameters[0]/65535,count);
  const {series:modes,seconds,decay}=series(parameters[6]/65535,open&&full?Infinity:16);
  const active=Math.min(selected,modes.length-1);
  const limit=Math.min(full?Infinity:34,22050/hz);
  const axis=(n:number)=>left+span*Math.log(n)/Math.log(limit);
  const peaks=modes.map((n,i)=>({x:axis(n),height:150/Math.pow(i+1,.26),seconds:decay(n)}));
  function move(e:PointerEvent<SVGSVGElement>){
    if(!drag.current||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    const box=e.currentTarget.getBoundingClientRect();
    const target=limit**clamp(((e.clientX-box.left)*760/box.width-left)/span);
    let lo=0,hi=1;
    for(let k=0;k<15;k++){
      const mid=(lo+hi)/2;
      if((series(mid,drag.current+1).series[drag.current]??Infinity)<target)lo=mid;else hi=mid;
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
      <p>Drag an upper partial sideways to stretch the series. The trails estimate how quickly each partial fades with Loss.</p>
      <svg viewBox="0 0 760 282" style={{cursor:"ew-resize"}} onPointerMove={move} aria-label="String partials and estimated decay"
        onPointerDown={e=>{
          const box=e.currentTarget.getBoundingClientRect(),px=(e.clientX-box.left)*760/box.width;
          const index=peaks.reduce((best,p,i)=>Math.abs(px-p.x)<Math.abs(px-peaks[best].x)?i:best,0);
          select(index);drag.current=index;e.currentTarget.setPointerCapture(e.pointerId);
        }}>
        <Waterfall modes={peaks} active={active} seconds={seconds*.3}
          ticks={overlay?Array.from({length:Math.floor(limit)},(_,i)=>i+1).filter(n=>n<=16||(n&(n-1))===0)
            .map(n=>({x:axis(n),label:n<=(limit>56?4:8)||(n&(n-1))===0?'×'+n:''})):[]}/>
        {peaks.map(({x,height},i)=><g key={i} transform={`translate(${x} ${floor-height})`} style={{cursor:i?'ew-resize':'default'}}>
          <title>Partial {i+1} · {Math.round(modes[i]*hz)} Hz</title>
          {(i===active||i<16)&&<circle r={i===active?7:4} fill={ink[i%8]} stroke={i===active?'var(--text)':'var(--surface)'}/>}
        </g>)}
      </svg>
      <PreviewValues ids={[0,1,6]}>{([ring,loss,stiffness])=>{
        const live=partialSeries(stiffness,contour/65535,hz,loss,ring,full?Infinity:16);
        return <svg viewBox="0 0 760 34" aria-label="Modulated partial positions">
          <path d={live.map(n=>'M'+axis(n).toFixed(1)+' 27v-19').join('')} stroke="var(--synth-1)" strokeWidth={full?1:2}/>
          <text x="682" y="22">Modulation preview</text>
        </svg>;
      }}</PreviewValues>
      <section>
        <button aria-label="Previous partial" disabled={active===0} onClick={()=>select(active-1)}>‹</button>
        <button aria-label="Next partial" disabled={active===modes.length-1} onClick={()=>select(active+1)}>›</button>
        <output>Partial {active+1} of {modes.length} · {Math.round(modes[active]*hz)} Hz · +{Math.round(1200*Math.log2(modes[active]/(active+1)))} cents · {timeLabel(peaks[active].seconds)} to −60 dB</output>
      </section>
      <section><select aria-label="Reference note" value={hz} onChange={e=>note(+e.target.value)}>
        {[55,110,220,440,880,1760].map((f,i)=><option key={f} value={f}>A{i+1} · {f} Hz</option>)}
      </select><button aria-pressed={overlay} onClick={()=>ticks(!overlay)}>Harmonic grid</button>
      <button aria-pressed={full} onClick={()=>setFull(!full)}>Full spectrum</button><span>Reference note affects preview only</span></section>
      <Slider name="Stretch" value={parameters[6]} change={x=>material(x,parameters[1])} text={Math.round(parameters[6]/655.35)+'% stiffness'}/>
      {available?<Slider name="Contour" value={contour} change={setContour} text={Math.round(contour/655.35)+'%'}/>:<p>Update Advanced firmware for Contour.</p>}
      <Slider name="Loss" value={parameters[1]} change={y=>material(parameters[6],y)} text={Math.round(parameters[1]/655.35)+'%'}/>
    </Popup>}
  </>;
}
