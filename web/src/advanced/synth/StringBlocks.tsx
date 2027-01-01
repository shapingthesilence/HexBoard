// SkyBow's editor: one large string, then a box for each part that acts on it,
// titled on its edge like LunaWave's. The editor owns the sound and its controls.
import {useRef,useState,type KeyboardEvent,type PointerEvent,type ReactNode,type SVGAttributes} from 'react';
import {PreviewExpression,PreviewValues} from './SynthVisualPreview.tsx';
import {StringAnimation} from './StringAnimation.tsx';
import type {Tool} from './stringMotion.ts';
import {response,driveModel,driveLocation} from './stringDrive.ts';
import {ringSeconds,releaseSeconds} from './schema.ts';
import {pairPitch,coarseTarget,coarseSpan,pitchTarget,sweepTarget,pitchCents,pairAM,pairRing,pairFeed,pairPoint,regeneration,partnerRatio} from './modSpring.ts';
import {EffectPower} from './FxRackEditor.tsx';
import './StringBlocks.css';

export type Part='exciter'|'string'|'partner'|'touch'|'contact'|'pickups'|'drive'|'body';
/** `offer` says what a part that is off could add. Its stored settings are out of sight. */
export interface PartState {title:string;on:boolean;toggle?:()=>void;offer?:string;
  /** The part works but is not heard; `unmute` brings it back. */ unmute?:()=>void}
export interface StringUi {
  parts:Record<Part,PartState>;busy:boolean;
  control:(id:number)=>ReactNode;
  exciterSelect:ReactNode;exciterPad:ReactNode;sample:ReactNode;exciterKnobs:number[];
  materials:{name:string;pressed:boolean;pick:()=>void}[];stringPad:ReactNode;stringKnobs:number[];ringKnobs:number[];
  partnerModes:ReactNode;partnerKnobs:number[];
  nodeSelect:ReactNode;touchKnobs:number[];touchNote:ReactNode;
  contactModes:ReactNode;contactKnobs:number[];contactMaterial:ReactNode;
  pickupSelect:ReactNode;pickupKnobs:number[];
  driveControls:ReactNode;driveKnobs:number[];
  body:ReactNode;
  stage:{ids:number[];interval:number;follows:boolean;exciter:Tool;exciterName:string;signature:string;playing:boolean;replay:number;enabled:boolean;
    pluck:()=>void;pause:()=>void;handle:(id:number,label:string)=>SVGAttributes<SVGGElement>;
    reach:(id:number)=>{color:string;from:number;to:number}[];
    /** The harmonic Position is set to, and what moving a dot does. */
    harmonic:number;touch:(harmonic:number)=>void;
    /** Puts the finger on the string if Touch is off. */ press:()=>void};
}
const order:Part[]=['exciter','string','partner','touch','contact','pickups','drive','body'];
const at=(v:number)=>30+540*(.05+.9*v);
const fineOctaves=(pitch:number)=>(pitch*65535-32768)/32767*pitchCents/1200;
// Against the main string as it sounds now. A Partner that keeps its own pitch
// does not go along with String's Offset and Fine.
const tunedPartner=({interval,follows}:{interval:number;follows:boolean},tune:number,pitch:number,offset:number,fine:number)=>
  partnerRatio(interval)*2**((tune*2-1)*2+fineOctaves(pitch)-(follows?0:(offset*2-1)*coarseSpan/12+fineOctaves(fine)));
// A hair of slack keeps an exact fraction from gaining a node.
const harmonicOf=(position:number)=>2+6*position, nodesIn=(harmonic:number)=>Math.ceil(harmonic-.01)-1;
const nodeAt=(harmonic:number,node:number)=>30+540*(node+1)/harmonic;
/** The harmonic that puts one dot under the pointer. Whole harmonics catch it, and it stays on the string. */
export function touchHarmonic(x:number,node:number){
  const h=Math.max(2,node+1.02,Math.min(8,540*(node+1)/Math.max(1,x-30))),whole=Math.round(h);
  return whole>node+1&&Math.abs(nodeAt(whole,node)-x)<2.5?whole:h;
}

/* ---- The string ---- */
function Stage({ui,hot,setHot,pick}:{ui:StringUi;hot?:Part;setHot:(p?:Part)=>void;pick:(p:Part)=>void}){
  const s=ui.stage,stage=useRef<HTMLDivElement>(null);
  // The dot being dragged keeps its place in the row while others come and go.
  const [grabbed,setGrabbed]=useState<number>(),press=useRef<{node:number;x:number;moved:boolean}|undefined>(undefined);
  const drag=(node:number)=>({
    onPointerDown:(e:PointerEvent<Element>)=>{if(ui.busy||e.button)return;e.currentTarget.setPointerCapture(e.pointerId);press.current={node,x:e.clientX,moved:false};setGrabbed(node);},
    onPointerMove:(e:PointerEvent<Element>)=>{
      const p=press.current;if(!p||ui.busy||!p.moved&&Math.abs(e.clientX-p.x)<3)return;
      const matrix=stage.current?.querySelector<SVGSVGElement>('.sky-string')?.getScreenCTM();if(!matrix)return;
      if(!p.moved)s.press();
      p.moved=true;s.touch(touchHarmonic(new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()).x,p.node));
    },
    onPointerUp:()=>setGrabbed(undefined),onPointerCancel:()=>{press.current=undefined;setGrabbed(undefined);},
    // A drag ends in a click; only a plain click goes to the box.
    onClick:()=>{const moved=press.current?.moved;press.current=undefined;if(!moved)pick('touch');}
  });
  const touchKeys=(e:KeyboardEvent)=>{
    if(ui.busy||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();s.press();const step=e.shiftKey?1:.1;
    s.touch(e.key==='Home'?8:e.key==='End'?2:Math.max(2,Math.min(8,s.harmonic+(e.key==='ArrowLeft'?step:-step))));
  };
  const hover=(part:Part)=>({'data-part':part,onPointerEnter:()=>setHot(part),onPointerLeave:()=>setHot(undefined),onClick:()=>pick(part)});
  return <div ref={stage} className="sky-stage" data-lit={hot}>
    <PreviewValues ids={s.ids}>{v=>{
      const ratio=tunedPartner(s,v[35],v[pairPitch],v[coarseTarget],v[pitchTarget]),partner=ui.parts.partner.on?ratio:0;
      const balance=v[36]*100,harmonic=harmonicOf(v[sweepTarget]),surface=v[38]*2-1;
      const model=driveModel(v[27]*65535),bridge=driveLocation(model)===0,contact=Math.round(v[8]*4);
      const left=at(v[5]),right=at(v[14]),tool=at(v[4]);
      const nodes=Array.from({length:nodesIn(harmonic)},(_,i)=>nodeAt(harmonic,i));
      const middle=Math.min(grabbed??Math.floor((nodes.length-1)/2),nodes.length-1);
      return <>
      <PreviewExpression>{live=><svg className="sky-string" viewBox="0 -10 600 170" role="group" aria-label="String">
        <g {...hover('body')} className="sky-body" data-off={!ui.parts.body.on||undefined}>
          <path className="sky-body-shell" style={{fillOpacity:.05+.3*v[39]}} d="M44 118Q170 110 300 118T556 118Q572 120 572 132T556 147H44Q28 145 28 132T44 118Z"/>
          {ui.parts.body.on&&[70,118,176,226,292,352,428,500].map((x,i)=><path key={x} className="sky-body-mode" d={`M${x-13} 144Q${x-2} 144 ${x} ${143-(6+18*v[39])*(1-.06*i)}Q${x+2} 144 ${x+13} 144`}/>)}
        </g>
        <g className="sky-frame" aria-hidden="true"><path d="M30 66V100M24 100H36"/><path d="M570 70L578 100H562Z" data-drive={bridge&&ui.parts.drive.on||undefined} style={{fillOpacity:.15+.85*(bridge?v[26]:0)}}/></g>
        <g {...hover('string')}><path className="sky-hit" d="M30 82H570"/>
          <path className="string-glow" d="M30 82H570" stroke="var(--synth-1)" fill="none"/></g>
        <StringAnimation harmonic={harmonic} direct={partner?Math.max(.2,Math.min(1,2-balance/50)):1} muted={!!ui.parts.string.unmute} partner={partner} exciter={s.exciter} values={v} balance={balance} tone={v[37]*100}
          signature={s.signature} live={live} playing={s.playing} replay={s.replay} enabled={s.enabled}/>
        {nodes.map((x,i)=><g key={i} {...hover('touch')} className="string-handle sky-touch" transform={`translate(${x} 82)`} {...drag(i)}
          {...(i?{}:{role:'slider',tabIndex:ui.busy?-1:0,'aria-label':'Touch position','aria-valuemin':12,'aria-valuemax':50,'aria-valuenow':Math.round(100/s.harmonic),'aria-valuetext':`Harmonic ${s.harmonic.toFixed(2)}`,'aria-disabled':ui.busy,onKeyDown:touchKeys})}>
          <title>Drag to move Position</title><rect x={-11} y={-14} width={22} height={28} fill="transparent"/>
          <path className="sky-node" d="M0 -7L5 0 0 7 -5 0Z" fillOpacity={v[29]} opacity={.35+.65*v[29]}/></g>)}
        {partner>0&&<path {...hover('partner')} className="sky-hit" d="M130 18H570"/>}
        {Math.abs(surface)>.01&&<path data-part="touch" className="sky-surface" d={surface>0?'M526 88l4 -6 4 6 4 -6 4 6 4 -6 4 6':'M526 85h26'} strokeWidth={1.5+3*Math.abs(surface)} data-felt={surface<0||undefined}/>}
        {contact===4&&<g {...hover('contact')}><path className="sky-drop" d={`M${Math.max(57,at(v[18])-243*v[19])} 0H${Math.min(543,at(v[18])+243*v[19])}`}/>
          <g className="string-handle" {...s.handle(18,'Drop center')}><rect x={at(v[18])-14} y={-10} width={28} height={22} fill="transparent"/><circle cx={at(v[18])} cy={0} r={4.5} fill="#b9d6f0"/></g></g>}
        {([[5,left,'var(--synth-1)','Left pickup'],[14,right,'var(--synth-2)','Right pickup']] as const).map(([id,x,color,label])=>
          <g key={id} data-part="pickups" onPointerEnter={()=>setHot('pickups')} onPointerLeave={()=>setHot(undefined)}>
            {s.reach(id).map((r,i)=><path key={i} d={`M${r.from} ${(id===5?112:116)+2.5*i}H${r.to}`} stroke={r.color} strokeWidth="1.6" strokeLinecap="round" opacity=".85"/>)}
            <g className="string-handle" {...s.handle(id,label)} onPointerUp={()=>pick('pickups')}><rect x={x-14} y={86} width={28} height={28} fill="transparent"/>
              <path d={`M${x} 82V94`} stroke={color} strokeWidth="1.2" strokeDasharray="2 2"/><rect x={x-9} y={94} width={18} height={14} rx={3} fill="var(--synth-scope)" stroke={color} strokeWidth="1.8"/>
              <path d={`M${x-4} 98v6M${x} 98v6M${x+4} 98v6`} stroke={color} strokeWidth="1.4" strokeLinecap="round"/></g>
          </g>)}
        <g data-part="exciter" onPointerEnter={()=>setHot('exciter')} onPointerLeave={()=>setHot(undefined)}>
          {s.reach(4).map((r,i)=><path key={i} d={`M${r.from} ${46-3*i}H${r.to}`} stroke={r.color} strokeWidth="2" strokeLinecap="round"/>)}
          <g className="string-handle" {...s.handle(4,s.exciterName+' position')} onPointerUp={()=>pick('exciter')}><rect x={tool-17} y={46} width={34} height={36} rx={5} fill="transparent" className="sky-grab"/></g>
        </g>
      </svg>}</PreviewExpression>
      <div className="sky-tags">{([
        ['exciter',tool,38],['string',62,99],['partner',72,18],['touch',nodes[middle]??300,102],
        ['contact',contact===4?Math.min(500,at(v[18])+56):contact===3?520:510,54],['pickups',(left+right)/2,122],['drive',556,109],['body',300,150]
      ] as [Part,number,number][]).map(([part,x,y])=>part==='pickups'
        ?[['L',left],['R',right]].map(([side,px])=><button type="button" key={side} className="sky-tag" data-part="pickups" style={{left:Number(px)/6+'%',top:(122+10)/1.7+'%'}} onPointerEnter={()=>setHot(part)} onPointerLeave={()=>setHot(undefined)} onClick={()=>pick(part)}>Pickup {side}</button>)
        :<button type="button" key={part} className="sky-tag" data-part={part} data-off={!ui.parts[part].on||undefined} style={{left:x/6+'%',top:(y+10)/1.7+'%'}}
          onPointerEnter={()=>setHot(part)} onPointerLeave={()=>setHot(undefined)} data-muted={!!ui.parts[part].unmute||undefined} {...(part==='touch'?{title:'Drag to move Position',...drag(middle)}:{onClick:()=>pick(part)})}>{part==='exciter'?s.exciterName:part==='partner'&&partner?`Partner ×${partner.toFixed(2)}`:ui.parts[part].title}{ui.parts[part].unmute&&' · muted'}</button>)}</div>
      </>;
    }}</PreviewValues>
    <div className="sky-stage-tools"><button type="button" disabled={!s.enabled} onClick={s.pluck}>Show motion</button>
      <button type="button" aria-pressed={!s.enabled} onClick={s.pause}>{s.enabled?'Pause':'Resume'}</button></div>
  </div>;
}

/* ---- One quiet picture per part ---- */
const W=220,H=64,line=(f:(x:number)=>number,n=110)=>Array.from({length:n+1},(_,i)=>`${i?'L':'M'}${(W*i/n).toFixed(1)} ${(H/2-f(i/n)).toFixed(1)}`).join('');
const Picture=({label,children}:{label:string;children:ReactNode})=><svg className="sky-picture" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>{children}</svg>;
const RingPicture=()=><PreviewValues ids={[0,1,3,regeneration]}>{([ring,loss,release,regen])=>{
  const seconds=ringSeconds(ring*65535,loss),tail=releaseSeconds(release*65535),hold=Math.min(seconds*.35,3),total=hold+Math.min(tail,4);
  const level=(x:number)=>{const t=x*total;return 27*Math.max(Math.exp(-4*Math.min(t,hold)/seconds),.72*regen)*Math.exp(-4*Math.max(0,t-hold)/tail);};
  const up=W*hold/total;
  return <Picture label={`Rings for ${seconds.toFixed(1)} seconds, releases in ${tail.toFixed(2)} seconds`}>
    <path className="fill" d={line(level)+line(x=>-level(1-x)).replace('M','L').replace(/([ML])([\d.]+)/g,(_,c,x)=>c+(W-Number(x)).toFixed(1))+'Z'}/><path d={line(level)}/><path d={line(x=>-level(x))}/>
    <path className="guide" d={`M${up} 4V60`}/><text x={up>150?up-4:up+4} y="12" textAnchor={up>150?'end':'start'}>Key up</text></Picture>;
}}</PreviewValues>;
const PartnerPicture=(tuning:{interval:number;follows:boolean})=><PreviewValues ids={[30,35,36,37,pairAM,pairRing,pairFeed,pairPoint,pairPitch,coarseTarget,pitchTarget]}>{([coupling,tune,balance,tone,am,ring,feed,point,pitch,offset,fine])=>{
  const ratio=tunedPartner(tuning,tune,pitch,offset,fine)||1;
  const pair=(x:number)=>{
    const phase=x*6*Math.PI*ratio;
    return (Math.sin(phase)+.22*tone*Math.sin(3*phase))*Math.min(1,5*coupling+feed)*Math.exp(-4*x*(1-ring)**2);
  };
  const n=Math.min(900,Math.max(110,Math.ceil(24*ratio)));
  return <Picture label="Main and Partner waves with amplitude modulation and direct feed">
    <path d={line(x=>15*Math.min(1,2-2*balance)*Math.sin(x*6*Math.PI)*(1+am*pair(x)),n)}/>
    <path className="second" d={line(x=>20*Math.min(1,2*balance)*pair(x),n)}/>
    {feed>0&&<circle className="bar second" cx={W*(.05+.91*point)} cy="32" r={2+4*feed}/>}
  </Picture>;
}}</PreviewValues>;
const TouchPicture=()=><PreviewValues ids={[29,sweepTarget]}>{([touch,position])=>{
  const n=harmonicOf(position),h=(x:number)=>22*Math.sin(n*Math.PI*x);
  return <Picture label="Where the string is touched and how it divides"><path className="ghost" d={line(x=>22*Math.sin(Math.PI*x))}/><path className="ghost" d={line(x=>-22*Math.sin(Math.PI*x))}/>
    <g opacity={.2+.8*touch}><path d={line(h)}/><path d={line(x=>-h(x))}/></g>{Array.from({length:nodesIn(n)},(_,i)=><circle key={i} cx={W*(i+1)/n} cy={H/2} r={2+2*touch} opacity={.35+.65*touch}/>)}</Picture>;
}}</PreviewValues>;
const ContactPicture=()=><PreviewValues ids={[8,9,10,16,18,19]}>{([mode,gap,mass,strength,center,spread])=>{
  const kind=Math.round(mode*4),r=4+7*mass,y=42;
  return <Picture label="What touches the string"><path d={`M0 ${y}H${W}`}/>
    {kind===4?Array.from({length:7},(_,i)=><circle key={i} className="object" cx={W*Math.max(.04,Math.min(.96,.05+.9*center+(i-3)/3*.45*spread))} cy={12+((i*5)%4)*5} r="3.5" opacity={.35+.65*strength}/>)
     :kind===3?<rect className="object" x="150" y={y-16-16*gap} width="42" height="14" rx="4" opacity={.35+.65*strength}/>
     :<><circle className="object" cx="160" cy={y-2-r-(20-r)*gap} r={r} opacity={.35+.65*strength}/><path className="guide" d={`M160 ${y}V${y-2-(20-r)*gap}`}/></>}</Picture>;
}}</PreviewValues>;
const PickupPicture=()=><PreviewValues ids={[5,14]}>{([l,r])=><Picture label="Harmonics each pickup hears, one to twelve">
  {Array.from({length:12},(_,i)=>[l,r].map((v,side)=>{const h=2+40*Math.abs(Math.sin(Math.PI*(i+1)*(.05+.9*v)));return <rect key={side+'-'+i} className={side?'bar second':'bar'} x={6+18*i+side*7} y={48-h} width="6" height={h} rx="1"/>;}))}
  {[1,4,8,12].map(n=><text key={n} x={12+18*(n-1)} y="60" textAnchor="middle">{n}</text>)}</Picture>}</PreviewValues>;
// Off, it shows an example of what drive does, not the stored setting.
const DrivePicture=({on}:{on:boolean})=><PreviewValues ids={[26,27]}>{([drive,word])=>{
  const shape=on?response(driveModel(word*65535),drive):response(1,.8);
  return <Picture label="The wave before and after drive"><path className="ghost" d={line(x=>25*Math.sin(x*4*Math.PI))}/><path d={line(x=>25*shape(Math.sin(x*4*Math.PI)))}/></Picture>;
}}</PreviewValues>;

const BodyPicture=()=><Picture label="A body's resonances">{[18,47,74,98,124,150,176,202].map((x,i)=><path key={x} d={`M${x-15} 56Q${x-2} 56 ${x} ${10+[0,16,6,22,14,28,24,32][i]}Q${x+2} 56 ${x+15} 56`}/>)}</Picture>;

/* ---- Boxes ---- */
const picture=(ui:StringUi,part:Part):ReactNode=>part==='partner'?<PartnerPicture interval={ui.stage.interval||2} follows={ui.stage.follows}/>:part==='touch'?<TouchPicture/>:
  part==='contact'?<ContactPicture/>:part==='pickups'?<PickupPicture/>:part==='drive'?<DrivePicture on={ui.parts.drive.on}/>:part==='body'?<BodyPicture/>:undefined;
function contents(ui:StringUi,part:Part):ReactNode{
  const knobs=(ids:number[])=><div className="sky-knobs" data-pair-pitch={ids.includes(pairPitch)||undefined}>{ids.map(ui.control)}</div>;
  switch(part){
    // One row of choices, then the pad: Exciter and String line up side by side.
    case 'exciter':return <>{ui.exciterSelect}{ui.sample??ui.exciterPad}{knobs(ui.exciterKnobs)}</>;
    case 'string':return <><div className="sky-chips" role="group" aria-label="String material">{ui.materials.map(m=>
        <button type="button" key={m.name} aria-pressed={m.pressed} onClick={m.pick}>{m.name}</button>)}</div>
      <div className="sky-halves"><div>{ui.stringPad}{knobs(ui.stringKnobs)}</div><div><RingPicture/>{knobs(ui.ringKnobs)}</div></div></>;
    case 'partner':return <>{picture(ui,part)}{ui.partnerModes}{knobs(ui.partnerKnobs)}</>;
    case 'touch':return <>{picture(ui,part)}{ui.nodeSelect}{knobs(ui.touchKnobs)}{ui.touchNote}</>;
    case 'contact':return <>{picture(ui,part)}{ui.contactModes}{knobs(ui.contactKnobs)}{ui.contactMaterial}</>;
    case 'pickups':return <>{picture(ui,part)}{ui.pickupSelect}{knobs(ui.pickupKnobs)}</>;
    case 'drive':return <>{picture(ui,part)}{ui.driveControls}{knobs(ui.driveKnobs)}</>;
    case 'body':return ui.body;
  }
}

export function StringBlocks({ui}:{ui:StringUi}){
  const [hot,setHot]=useState<Part>(),[flash,setFlash]=useState<Part>();
  const jump=(part:Part)=>{
    if(part==='string')ui.stage.pluck();
    setFlash(part);window.setTimeout(()=>setFlash(f=>f===part?undefined:f),900);
    document.getElementById('sky-'+part)?.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  return <div className="sky-layout"><Stage ui={ui} hot={hot} setHot={setHot} pick={jump}/>
    <div className="sky-grid">{order.map(part=>{
      const p=ui.parts[part];
      return <fieldset key={part} className="sky-block" id={'sky-'+part} data-block={part} data-hot={hot===part||undefined} data-focused={flash===part||undefined} data-off={!p.on||undefined} data-muted={!!p.unmute||undefined}
        disabled={ui.busy} onPointerEnter={()=>setHot(part)} onPointerLeave={()=>setHot(undefined)}>
        <legend>{p.toggle&&<EffectPower name={p.title} on={p.on} disabled={ui.busy} onToggle={p.toggle}/>}{p.title}{p.unmute&&<button type="button" className="sky-muted" disabled={ui.busy} title="Only Partner is heard. Click to hear String again." onClick={p.unmute}>Muted · Unmute</button>}</legend>
        {p.on?contents(ui,part):<>{picture(ui,part)}<p className="sky-offer">{p.offer}</p></>}
      </fieldset>;
    })}</div></div>;
}
