import {DragField} from "../../components/DragField.tsx";
import {SectionToggle, usePanelFold} from './SynthShell.tsx';
import {synthErrorMessage} from "./requestError.ts";
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {MidiTransport} from '../../midi/types.ts';
import {PhysicalSynthClient} from './client.ts';
import {afterAnswer,afterFailure,errorSeconds,expires,noMessages} from './rowMessages.ts';
import {VelocityPicker} from './VelocityPicker.tsx';
import {ArpeggiatorEditor} from './ArpeggiatorEditor.tsx';
import {S,arpModes,arpRates,publishPerformance,publishPerformanceState,publishPerformanceVelocity,setPerformanceEditor,usePerformance,usePerformanceVelocity,type PerformanceConfig,type PerformanceState} from './performanceSchema.ts';
import {DynamicJiControl} from './DynamicJiControl.tsx';
import {applyJiEdit,publishJi,publishJiSound,setPlayingEditor,useJi,type JiEdit,type PlayingSettings} from './dynamicJi.ts';
import './PerformanceRow.css';
/** The playing controls every synth engine shares. `onEdit` hears what the player changes here, for an editor that
 * keeps these settings in a file of its own (the sampler); what the board changes by itself is not an edit. */
export function PerformanceRow({transport,disabled=false,voiceControls,lfo=true,browserAudition=false,onEdit,onClear}:{voiceControls?:ReactNode;transport?:MidiTransport;disabled?:boolean;lfo?:boolean;browserAudition?:boolean;onEdit?:(change:Partial<PlayingSettings>)=>void;onClear?:()=>void}){
 const config=usePerformance(),v=config.values,velocity=usePerformanceVelocity(),ji=useJi();
 const jiState=useRef(ji),jiQueue=useRef<JiEdit[]>([]),jiSending=useRef(false),[sharesJi,setSharesJi]=useState(true);
 const [folded,toggle]=usePanelFold('performance');
 const [open,setOpen]=useState(false),[state,setState]=useState<PerformanceState>(),[ready,setReady]=useState(!transport),[pending,setPending]=useState(false),[saved,setSaved]=useState(false);
 const client=useRef<PhysicalSynthClient|undefined>(undefined),latest=useRef(config),queued=useRef<PerformanceConfig|undefined>(undefined),sending=useRef(false),mounted=useRef(true),epoch=useRef(0),taps=useRef<number[]>([]);
 const blocked=disabled||!!transport&&!ready;
 const [tempoText,setTempoText]=useState(String(v[S.bpm10]/10)),tempoEditing=useRef(false),busyRef=useRef(disabled);busyRef.current=disabled;
 useEffect(()=>{if(!tempoEditing.current)setTempoText(String((state?.external?state.bpm10:v[S.bpm10])/10));},[v[S.bpm10],state?.external,state?.bpm10]);
 // What the row says clears itself: see rowMessages.ts.
 const [messages,setMessages]=useState(noMessages),error=messages.error,waiting=messages.waiting;
 const setError=(text:string)=>setMessages(text?{error:text,fromRead:false,waiting:false}:m=>m.error?{...m,error:'',fromRead:false}:m);
 const fail=(e:unknown,reading=false)=>{const message=synthErrorMessage(e);if(mounted.current&&message!==undefined)setMessages(m=>afterFailure(m,message,reading));};
 const answered=()=>setMessages(afterAnswer);
 useEffect(()=>{if(!expires(messages))return;const timer=setTimeout(()=>setMessages(m=>m===messages?{...m,error:''}:m),errorSeconds*1000);return()=>clearTimeout(timer);},[messages]);
 useEffect(()=>{let disposed=false,polling=false;++epoch.current;mounted.current=true;setReady(!transport);const c=transport?new PhysicalSynthClient(transport):undefined;client.current=c;
  setMessages(noMessages);
  if(c)void c.performance().then(r=>{if(!disposed){answered();latest.current=r.config;publishPerformanceState(r);setState(r);setReady(true);}}).catch(e=>{if(!disposed)fail(e,true);});
  const readJi=async()=>{const next=await c?.dynamicJi();if(disposed)return;setSharesJi(!c||!!next);if(next&&!jiSending.current){jiState.current=next;publishJi(next);}};
  if(c)void readJi().catch(()=>undefined);
  let polls=0;
  const poll=setInterval(()=>{if(!c||disposed||polling||document.hidden||sending.current||busyRef.current)return;polling=true;void Promise.all([c.performance(),c.status()]).then(([r,s])=>{if(!disposed){answered();setState(r);publishPerformanceVelocity(s.preset.velocityEngine);if(!queued.current&&!sending.current){latest.current=r.config;publishPerformanceState(r);}setReady(true);}return ++polls%4?undefined:readJi();}).catch(e=>{if(!disposed)fail(e,true);}).finally(()=>polling=false);},250);
  return()=>{disposed=true;mounted.current=false;clearInterval(poll);c?.close();client.current=undefined;queued.current=undefined;sending.current=false;jiQueue.current=[];jiSending.current=false;};
 },[transport]);
 const change=(next:PerformanceConfig)=>{latest.current=next;publishPerformance(next);setSaved(false);setError('');if(!client.current)return;queued.current=next;
  if(sending.current)return;const current=client.current,generation=epoch.current;sending.current=true;setPending(true);
  void(async()=>{try{while(queued.current&&epoch.current===generation){const p=queued.current;queued.current=undefined;const r=await current.performance(p);if(mounted.current&&epoch.current===generation){setState(r);if(!queued.current){latest.current=r.config;publishPerformanceState(r);}}}}catch(e){if(epoch.current!==generation)return;queued.current=undefined;fail(e);try{const r=await current.performance();if(r&&mounted.current&&epoch.current===generation){latest.current=r.config;publishPerformanceState(r);}}catch{/* Connection error already visible. */}}finally{if(epoch.current===generation){sending.current=false;if(mounted.current)setPending(false);}}})();
 };
 // Dynamic JI's edits go out one at a time; a later edit of the same thing (a slider being dragged) replaces a waiting one.
 const changeJi=(edit:JiEdit)=>{setError('');const next=applyJiEdit(client.current?jiState.current:ji,edit);jiState.current=next;
  if(!client.current){publishJiSound(next.sound);return;}
  publishJi(next);const kind=Object.keys(edit)[0];jiQueue.current=[...jiQueue.current.filter(waiting=>!(kind in waiting)),edit];
  if(jiSending.current)return;const current=client.current,generation=epoch.current;jiSending.current=true;
  void(async()=>{try{while(jiQueue.current.length&&epoch.current===generation){const r=await current.dynamicJi(jiQueue.current.shift()!);if(r&&epoch.current===generation&&!jiQueue.current.length){jiState.current=r;publishJi(r);}}}
   catch(e){if(epoch.current!==generation)return;jiQueue.current=[];fail(e);try{const r=await current.dynamicJi();if(r&&epoch.current===generation){jiState.current=r;publishJi(r);}}catch{/* Connection error already visible. */}}
   finally{if(epoch.current===generation)jiSending.current=false;}})();
 };
 const changeVelocity=(kind:typeof velocity)=>{if(client.current)void client.current.velocityEngine(kind).then(()=>publishPerformanceVelocity(kind)).catch(fail);else publishPerformanceVelocity(kind);};
 const edited=(next:PerformanceConfig)=>{change(next);onEdit?.({performance:next});};
 const editedJi=(edit:JiEdit)=>{changeJi(edit);if('sound' in edit)onEdit?.({dynamicJi:edit.sound});else if('undo' in edit&&onEdit)void client.current?.dynamicJi().then(r=>{if(r)onEdit({dynamicJi:r.sound});}).catch(fail);};
 const changeRef=useRef(edited);changeRef.current=edited;
 const recallRef=useRef((_next:PlayingSettings)=>{});recallRef.current=next=>{change(next.performance);publishPerformanceVelocity(next.velocityEngine);changeVelocity(next.velocityEngine);changeJi({arrive:next.dynamicJi});};
 useEffect(()=>{setPerformanceEditor(next=>changeRef.current(next));setPlayingEditor(next=>recallRef.current(next));return()=>{setPerformanceEditor(undefined);setPlayingEditor(undefined);};},[]);
 const set=(index:number,value:number)=>{const p=latest.current;edited({...p,values:p.values.map((v,i)=>i===index?value:v)});};
 const tap=()=>{const now=performance.now();taps.current=taps.current.filter(t=>now-t<3000).slice(-4);taps.current.push(now);if(taps.current.length>=2)set(S.bpm10,Math.max(400,Math.min(2400,Math.round(600000*(taps.current.length-1)/(now-taps.current[0])))));};
 const clear=()=>{onClear?.();if(client.current)void client.current.clearArpeggio().then(setState).catch(fail);};
 return <div className="performance-area">
  <div className="performance-row" data-folded={folded||undefined} role="group" aria-label="Performance">
   <SectionToggle label="Performance" folded={folded} onToggle={toggle}/>
   {folded ? <span className="performance-summary">
    {v[S.enabled] ? 'Arp on · ' : ''}{v[S.latch] ? 'Hold · ' : ''}{tempoText} BPM
   </span> : <>
   <VelocityPicker value={velocity} disabled={blocked||pending} onChange={kind=>{changeVelocity(kind);onEdit?.({velocityEngine:kind});}}/>
   <div className={`arp-access${v[S.enabled]?' enabled':''}`}><button type="button" className="arp-power" aria-label="Enable arpeggiator" aria-pressed={!!v[S.enabled]} disabled={blocked||pending} onClick={()=>set(S.enabled,1-v[S.enabled])}><span className="arp-led"/><svg className="arp-icon" viewBox="0 0 16 14" aria-hidden="true"><path d="M4.3 3.4 15.6.8v1.7L4.3 5.1Z"/><path d="M4.6 4.6v6.2M9.6 3.5v4.9M14.6 2.3v3.6" fill="none" stroke="currentColor" strokeWidth="1.1"/><ellipse cx="3" cy="11" rx="2.1" ry="1.5" transform="rotate(-20 3 11)"/><ellipse cx="8" cy="8.6" rx="2.1" ry="1.5" transform="rotate(-20 8 8.6)"/><ellipse cx="13" cy="6.2" rx="2.1" ry="1.5" transform="rotate(-20 13 6.2)"/></svg>Arp</button><button type="button" className="arp-open" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(true)}><span>{arpModes[v[S.mode]]}</span><small>{arpRates[v[S.division]]}{v[S.timing]===1?' · dotted':v[S.timing]===2?' · triplet':''}</small><span aria-hidden="true">⌄</span></button></div>
   <button className="arp-hold" type="button" aria-pressed={!!v[S.latch]} disabled={blocked} onClick={()=>set(S.latch,1-v[S.latch])} title="Keep the chord playing after you release the keys">Hold</button>
   {sharesJi&&<DynamicJiControl state={ji} connected={!!transport} disabled={blocked} onEdit={editedJi}/>}
   {voiceControls}
   <div className="performance-clock"><span className={`clock-pulse${state?.running?' active':''}`} aria-hidden="true"/><label><span>BPM</span><DragField value={v[S.bpm10]/10} min={40} max={240} disabled={blocked||!!state?.external} onDrag={n=>{const value=Math.round(n*10);setTempoText(String(value/10));if(value!==v[S.bpm10])set(S.bpm10,value);}}><input aria-label="Performance BPM" type="number" min="40" max="240" step=".1" disabled={blocked||!!state?.external} value={tempoText} onFocus={()=>tempoEditing.current=true} onChange={e=>setTempoText(e.target.value)} onBlur={()=>{tempoEditing.current=false;const bpm=Number(tempoText);if(Number.isFinite(bpm)&&tempoText.trim()){const value=Math.max(400,Math.min(2400,Math.round(bpm*10)));setTempoText(String(value/10));if(value!==v[S.bpm10])set(S.bpm10,value);}else setTempoText(String(v[S.bpm10]/10));}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></DragField></label><button type="button" disabled={blocked||!!state?.external} onClick={tap}>Tap</button>{state?.external&&<small title="Choose the clock on the board, on its Arpeggiator or Metronome page">MIDI clock</small>}</div>
   <span className="arp-live" aria-live="off">{pending?'Updating…':waiting?'Loading a sound…':state?.notes?`${state.notes} notes${state.running?' · playing':''}`:v[S.enabled]?'Play a chord':'Ready'}</span>
   </>}
  </div>
  {error&&<div className="performance-error" role="alert">{error}</div>}
  {open&&<ArpeggiatorEditor config={config} state={state} disabled={blocked} lfo={lfo} browserAudition={browserAudition&&!transport} onChange={edited} onClose={()=>setOpen(false)} onClear={clear} onSave={()=>{if(!client.current){setSaved(true);return;}void client.current.savePerformance().then(()=>setSaved(true)).catch(fail);}} saved={saved} connected={!!transport} error={error}/>}
 </div>;
}
