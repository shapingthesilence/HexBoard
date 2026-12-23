import {useContext,useEffect,useRef,useMemo} from 'react';
import {PreviewContext} from './SynthVisualPreview.tsx';
import {startVisibleAnimation} from '../../animation.ts';
import type {PhysicalExpression} from './client.ts';
import {StringMotion,partnerSpan,toolFor,type Tool,type MotionInput} from './stringMotion.ts';
import {driveModel} from './stringDrive.ts';

// Coordinates use the contact point as the origin, even when motion is paused.
const symbols:Record<Tool,string>={
  strike:'M4 -10L14 -21 M0 0a6 6 0 1 1 .01 0',
  felt:'M0 -10V-20 M-10 -5Q-10 -11 0 -11T10 -5Q10 0 0 0T-10 -5Z M-6 -5H6',
  double:'M-6 -10L-3 -20 M6 -10L9 -20 M-6 0a5 5 0 1 1 .01 0 M6 0a5 5 0 1 1 .01 0',
  scrape:'M-14 -12H14V-8L10 0L5 -8L0 0L-5 -8L-10 0L-14 -8Z',
  pluck:'M0 0Q-12 -3 -6 -12L2 -19Q8 -22 8 -16L2 -9Q-2 -5 0 0Z',
  plectrum:'M0 0Q-10 -9 -10 -15Q0 -21 10 -15Q10 -9 0 0Z M-4 -12H4',
  tremolo:'M0 0L-7 -14H7Z M-10 -5L-14 -10L-10 -15 M10 -5L14 -10L10 -15',
  brush:'M-3 -21H3V-12H-3Z M-3 -12L-12 -1 M-2 -12L-6 0 M0 -12V0 M2 -12L6 0 M3 -12L12 -1',
  reed:'M-12 -17Q3 -17 12 -9L-12 -12Z M-12 -8L12 -6Q4 -1 -12 -3Z',
  jet:'M-16 -20L-3 -14L-6 -9L-19 -12Z M-2 -9Q4 -4 3 0 M2 -12Q15 -7 12 -3 M-5 -6L-3 -2',
  ebow:'M-11 -7V-13A11 9 0 0 1 11 -13V-7H5V-13A5 4 0 0 0 -5 -13V-7Z M-9 -4Q0 3 9 -4 M-5 -5Q0 -1 5 -5',
  natural:'M-22 -9Q-5 -14 22 9Z M-20 -9L-18 -14',
  clean:'M-22 -9L22 9L24 5L-20 -13Z M-15 -6L-13 -10',
  sample:'M-15 -6V-10 M-10 -2V-14 M-5 -7V-9 M0 0V-18 M5 -4V-12 M10 -2V-14 M15 -6V-10'
};
export function StringAnimation({muted=false,direct=1,balance=50,tone=50,harmonic,partner,values,exciter=toolFor(values),signature,live,playing,replay,enabled}:{muted?:boolean;direct?:number;balance?:number;tone?:number;harmonic?:number;partner?:number;exciter?:Tool;values:number[];signature:string;live?:PhysicalExpression;playing:boolean;replay:number;enabled:boolean}){
  const preview=useContext(PreviewContext);
  const root=useRef<SVGGElement>(null),engine=useMemo(()=>new StringMotion(),[]);
  const inputs=useRef<MotionInput>({values,held:false,key:null,velocity:.8,playing});
  inputs.current={tone,harmonic,partner,exciter,values,held:!!live?.held,key:live?.key??null,velocity:(live?.velocity??100)/127,playing};
  const wake=useRef(()=>{}),demo=useRef(()=>{});
  const state=useRef({signature,replay,playing,enabled});
  useEffect(()=>{
    const node=root.current!;const wave=node.querySelector<SVGPathElement>('[data-motion="wave"]')!;
    const companion=node.querySelector<SVGPathElement>('[data-motion="companion"]')!;
    const pickup=Array.from(node.querySelectorAll<SVGCircleElement>('[data-motion="pickup"]'));
    const balls=Array.from(node.querySelectorAll<SVGCircleElement>('[data-motion="ball"]'));
    const tool=node.querySelector<SVGGElement>('[data-motion="exciter"]')!;
    const bead=node.querySelector<SVGCircleElement>('[data-motion="bead"]')!;
    const mute=node.querySelector<SVGPathElement>('[data-motion="mute"]')!;
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)');
    let last=-Infinity,visible=true,active=true,dirty=true;
    const paint=(now:number)=>{
      const v=inputs.current.values,f=engine.frame(now/1000,inputs.current);
      const model=driveModel(v[27]*65535),drive=model<3?v[26]:0;
      wave.setAttribute('d',f.path);companion.setAttribute('d',f.companion);
      wave.style.strokeWidth=String(3+1.5*drive);
      wave.style.stroke=model<3?`color-mix(in srgb, var(--synth-1) ${100-70*drive}%, ${['#efb86b','#ef9479','#b29aff'][model]})`:'var(--synth-1)';
      pickup.forEach((c,i)=>{c.setAttribute('cx',String(30+540*(.05+.9*v[i?14:5])));c.setAttribute('cy',String(f.pickups[i]));c.style.opacity=f.amplitude>.1?'.85':'0';});
      balls.forEach((c,i)=>{const b=f.balls[i];c.style.opacity=b?String(b.opacity):'0';if(b){c.setAttribute('cx',String(b.x));c.setAttribute('cy',String(b.y));c.setAttribute('r',String(b.r));}});
      tool.setAttribute('transform',`translate(${f.tip.x} ${f.tip.y}) rotate(${f.tip.angle})`);
      bead.style.opacity=f.bead?'1':'0';
      if(f.bead){
        const {x,y,r,glow}=f.bead;
        bead.setAttribute('cx',String(x));bead.setAttribute('cy',String(y));bead.setAttribute('r',String(r));
        bead.style.strokeWidth=String(1+4*glow);
      }
      mute.style.opacity=f.contact&&Math.round(v[8]*4)===3?String(v[16]):'0';
      return f.active;
    };
    const schedule=()=>{active=true;dirty=true;};
    const tick=(now:number)=>{
      if(!visible||now-last<1000/30-.001)return;last=now;
      if(!state.current.enabled||preference.matches){
        if(dirty){companion.setAttribute('d',companion.dataset.rest!);wave.setAttribute('d','M30 82H570');tool.setAttribute('transform',`translate(${57+486*inputs.current.values[4]} 76)`);[...pickup,...balls,bead,mute].forEach(e=>e.style.opacity='0');dirty=false;}
      }else if(active)active=paint(now);
    };
    wake.current=schedule;demo.current=()=>{if(!inputs.current.playing||!inputs.current.held){engine.replay(performance.now()/1000,inputs.current.values,inputs.current.exciter);schedule();}};
    preference.addEventListener('change',schedule);
    const observer=preview&&typeof IntersectionObserver!=='undefined'?new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)schedule();}):undefined;
    observer?.observe(node.ownerSVGElement!);
    const stop=preview?preview.subscribeFrame(tick):startVisibleAnimation(node.ownerSVGElement!,tick);
    return()=>{stop();observer?.disconnect();preference.removeEventListener('change',schedule);wake.current=()=>{};demo.current=()=>{};};
  },[preview]);
  const effective=values.join(',');
  useEffect(()=>{
    const old=state.current;if(old.playing&&!playing)engine.reset();
    state.current={signature,replay,playing,enabled};
    if(old.replay!==replay||old.signature!==signature&&(!playing||!live?.held))demo.current();else wake.current();
  },[signature,replay,playing,enabled,effective,live?.held,live?.key,live?.velocity]);
  const end=130+partnerSpan(partner||1);
  const rest=partner?'M130 0H'+end:'';
  const pairColor=`color-mix(in srgb, #ad8ced ${100-tone}%, #efb04d)`;
  return <g ref={root} className="string-animation" aria-hidden="true">
    <g data-part="partner" transform="translate(0 18)" visibility={partner?"visible":"hidden"}>
      <path d="M130 0H570" stroke="currentColor" strokeDasharray="3 4" opacity=".18"/>
      <path data-motion="companion" data-rest={rest} d={rest} fill="none" stroke={pairColor}
        strokeWidth={2+values[30]} opacity={.3+.7*Math.min(1,5*values[30])*Math.min(1,balance/50)}/>
      {[130,end].map(x=><circle key={x} cx={x} cy="0" r="4" fill={pairColor}/>)}
    </g>
    <g data-part="string"><path data-motion="wave" opacity={direct} strokeDasharray={muted?"2 7":undefined} d="M30 82H570" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></g>
    <g data-part="pickups"><circle data-motion="pickup" r="5" fill="var(--synth-1)" opacity="0"/><circle data-motion="pickup" r="5" fill="var(--synth-2)" opacity="0"/></g>
    <g data-part="contact">{Array.from({length:6},(_,i)=><circle data-motion="ball" key={i} r="4" fill="#b9d6f0" stroke="var(--surface)" strokeWidth="1" opacity="0"/>)}
    <circle data-motion="bead" opacity="0" fill="var(--synth-scope)" stroke="#b9d6f0"/></g>
    <g data-part="exciter"><g data-motion="exciter" data-exciter={exciter} transform={`translate(${57+486*values[4]} 76)`}>
      <path d={symbols[exciter]} stroke="#efb86b" strokeWidth="2.4" fill="var(--synth-scope)" strokeLinecap="round" strokeLinejoin="round"/>
    </g></g>
    <g data-part="contact"><path data-motion="mute" d="M540 69H560V80H540Z" fill="#b29aff" opacity="0"/></g>
  </g>;
}
