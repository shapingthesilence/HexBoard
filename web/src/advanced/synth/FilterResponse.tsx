import {fxReading,fxRouteDepth} from './fxRouting.ts';import {fxSourceIds,type FxRack} from './schema.ts';
import {useMemo,useRef,type KeyboardEvent,type PointerEvent} from 'react';
import {PreviewSelect} from './SynthVisualPreview.tsx';
import {CanvasPlot,plotDot,plotPoint} from './CanvasPlot.tsx';
// UI-only frequency response of the same two-pole TPT design as the audio
// filter. Resonance is Q 0.3 to 8 on an exponential scale; a bell that cuts is
// widened by its gain so it mirrors the same boost (rack_filter.h). Includes complex dry/wet summation; never feeds DSP or the transport.
// Low, normalized band and high weights per mode. The bell (4) and the high
// and low shelves (6, 7) put their gain on one of the three.
const weights = [[1,0,0], [0,1,0], [0,0,1], [1,0,1], [1,1,1], [1,0,.25], [1,1,1], [1,1,1]];
export function filterResponse(cutoff:number,resonance:number,mix:number,mode:number,hz:number,gain=1){
 const f=20*2**(9.813781*cutoff),k=(mode===4&&gain<1&&gain>0?1/gain:1)/(.3*2**(4.736966*Math.max(0,Math.min(1,resonance)))),w=Math.tan(Math.PI*Math.min(20000,hz)/44100)/Math.tan(Math.PI*f/44100);
 const a=1-w*w,b=k*w,d=a*a+b*b;
 const fixed=weights[mode] ?? weights[0],low=mode===7?gain:fixed[0],band=mode===4?gain:fixed[1],high=mode===6?gain:fixed[2];
 const numerator=low-high*w*w;
 const real=(numerator*a+band*b*b)/d,imag=(band*a-numerator)*b/d;
 return Math.hypot(1-mix+mix*real,mix*imag);
}
/** The rack filter's response. With `onChange` it can be dragged: across for
 * cutoff (the point follows the pointer), up and down for resonance by how far
 * the pointer travels. `onExpand` adds a button that opens a larger view. */
export function FilterResponse({rack,sources=[],previewSource,lfoUnipolar,width=240,height=68,disabled,onChange,onExpand}:{rack:FxRack;sources?:number[];previewSource?:(source:number)=>number;lfoUnipolar?:readonly boolean[];width?:number;height?:number;disabled?:boolean;onChange?:(rack:FxRack)=>void;onExpand?:()=>void}){
 const value=(i:number,sources:number[],levels?:readonly number[])=>Math.max(0,Math.min(1,rack.values[5][i]/65535+fxSourceIds.reduce((sum,s)=>sum+fxRouteDepth(rack,20+i,s)*fxReading(rack,20+i,s,sources[previewSource?.(s)??s]??0,lfoUnipolar,levels)/65536,0)));
 const edit=onChange&&((cutoff:number,resonance:number)=>{if(cutoff===rack.values[5][0]&&resonance===rack.values[5][1])return;const values=rack.values.map(row=>[...row]);values[5][0]=cutoff;values[5][1]=resonance;onChange({...rack,values});});
 const curve=<PreviewSelect fallback={value(0,sources)} select={(s,levels)=>value(0,s,levels)}>{cutoff => <PreviewSelect fallback={value(1,sources)} select={(s,levels)=>value(1,s,levels)}>{resonance => <PreviewSelect fallback={value(2,sources)} select={(s,levels)=>value(2,s,levels)}>{mix => <FilterCurve cutoff={cutoff} resonance={resonance} mix={mix} mode={rack.values[5][3]} width={width} height={height}
   point={edit&&{cutoff:rack.values[5][0]/65535,resonance:rack.values[5][1]/65535,mix:rack.values[5][2]/65535}} disabled={disabled} onEdit={edit}/>}</PreviewSelect>}</PreviewSelect>}</PreviewSelect>;
 return onExpand?<div className="fx-filter-plot">{curve}<button type="button" className="fx-filter-expand" disabled={disabled} aria-label="Open a larger filter view" title="Open a larger filter view" onClick={onExpand}>
   <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.5"/><path d="M10 10l4.5 4.5M4.5 6.5h4M6.5 4.5v4"/></svg></button></div>:curve;
}
const modeNames=['Low-pass','Band-pass','High-pass'],cutoffHz=(c:number)=>20*2**(9.813781*c);
function FilterCurve({cutoff,resonance,mix,mode,width,height,point,disabled,onEdit}:{cutoff:number;resonance:number;mix:number;mode:number;width:number;height:number;point?:{cutoff:number;resonance:number;mix:number};disabled?:boolean;onEdit?:(cutoff:number,resonance:number)=>void}){
 const pad=8,plotW=width-2*pad,top=8,plotH=height-20,big=height>120;
 const dbY=(amplitude:number)=>top+(18-Math.max(-42,Math.min(18,20*Math.log10(Math.max(1e-5,amplitude)))))/60*plotH;
 const steps=Math.round(plotW/3);
 const values=useMemo(()=>Array.from({length:steps+1},(_,i)=>Math.round(dbY(filterResponse(cutoff,resonance,mix,mode,20*1000**(i/steps)))*100)/100),[cutoff,resonance,mix,mode,width,height]);
 const span=9.813781*Math.LN2/Math.log(1000)*plotW,xOf=(c:number)=>pad+c*span,clamp=(v:number)=>Math.max(0,Math.min(1,v));
 const drag=useRef<{y:number;resonance:number}|undefined>(undefined);
 const move=(e:PointerEvent<HTMLCanvasElement>)=>{const d=drag.current;if(!d||!onEdit||!point)return;const p=plotPoint(e,width,height);
  onEdit(Math.round(clamp((p.x-pad)/span)*65535),Math.round(clamp(d.resonance+(d.y-p.y)/plotH)*65535));};
 const end=()=>{drag.current=undefined;};
 const step=(e:KeyboardEvent<HTMLCanvasElement>)=>{
  if(!onEdit||!point||disabled||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();const d=(e.shiftKey?655:2048)*(e.key==='ArrowUp'||e.key==='ArrowRight'?1:-1),word=(v:number)=>Math.round(Math.max(0,Math.min(65535,v*65535+d)));
  if(e.key==='ArrowUp'||e.key==='ArrowDown')onEdit(Math.round(point.cutoff*65535),word(point.resonance));else onEdit(word(point.cutoff),Math.round(point.resonance*65535));
 };
 const label=`${modeNames[mode]??'Filter'} filter response`;
 return <CanvasPlot className={`fx-filter-response${big?' fx-filter-response-large':''}`} width={width} height={height}
  {...(point&&onEdit?{role:'slider',tabIndex:disabled?-1:0,'aria-label':`${label} · drag across for cutoff, up or down for resonance`,'aria-valuemin':0,'aria-valuemax':65535,'aria-valuenow':Math.round(point.cutoff*65535),'aria-disabled':disabled,
   'data-draggable':!disabled||undefined,
   onPointerDown:(e:PointerEvent<HTMLCanvasElement>)=>{if(disabled||e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);drag.current={y:plotPoint(e,width,height).y,resonance:point.resonance};move(e);},
   onPointerMove:move,onPointerUp:end,onPointerCancel:end,onLostPointerCapture:end,onKeyDown:step}:{role:'img','aria-label':`${label} preview`})}
  paint={(ctx,c)=>{
   ctx.strokeStyle=c.foreground;ctx.globalAlpha=.1;ctx.lineWidth=.7;ctx.beginPath();
   for(const db of [6,-18]){const y=dbY(10**(db/20));ctx.moveTo(pad,y);ctx.lineTo(width-pad,y);}
   for(const hz of [100,1000,10000]){const x=pad+Math.log(hz/20)/Math.log(1000)*plotW;ctx.moveTo(x,top);ctx.lineTo(x,top+plotH);}ctx.stroke();
   const cutoffX=xOf(cutoff);
   ctx.strokeStyle=c.brand;ctx.globalAlpha=.25;ctx.lineWidth=1;ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(cutoffX,top);ctx.lineTo(cutoffX,top+plotH);ctx.stroke();ctx.setLineDash([]);
   ctx.globalAlpha=1;ctx.lineWidth=2;ctx.lineCap=ctx.lineJoin='round';ctx.beginPath();values.forEach((y,i)=>{const x=Math.round((pad+i*plotW/steps)*100)/100;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});ctx.stroke();
   if(point){ctx.fillStyle=c.brand;plotDot(ctx,xOf(point.cutoff),dbY(filterResponse(point.cutoff,point.resonance,point.mix,mode,cutoffHz(point.cutoff))),big?7:5);ctx.strokeStyle=c.scope;ctx.stroke();}
   ctx.fillStyle=c.foreground;ctx.globalAlpha=.6;ctx.font=`${big?10:8}px ${c.font}`;ctx.fillText('20 Hz',pad,height-2);ctx.textAlign='right';ctx.fillText('20 kHz',width-pad,height-2);
   if(big){ctx.textAlign='center';ctx.fillText('1 kHz',pad+Math.log(50)/Math.log(1000)*plotW,height-2);}
 }}/>;
}
