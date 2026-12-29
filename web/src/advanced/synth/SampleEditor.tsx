import {DragField} from "../../components/DragField.tsx";
import {SynthProgress} from './SynthProgress.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import {useEffect,useRef,useState,useMemo} from 'react';
import type {SampleExciter} from './schema.ts';
import {preparePcmChannels,sampleRate,waveformPath,fadeEnvelopePath,sampleLoopFromSelection} from './sampleEditing.ts';
/** `fadeIn`: fade-in a newly opened editor starts with (ms). `gain: false` hides
 * the level slider where the instrument has its own level knob. */
interface Options{maxWords?:number;rate?:number;stereo?:boolean;looping?:boolean;title?:string;previewLabel?:string;gainLabel?:string;gainText?:(v:number)=>string;fadeIn?:number;gain?:boolean;hint?:string}
type EditableSample=SampleExciter & {channels?:1|2;rate?:number};
export function SampleEditor({sample,onApply,onPreview,onClose,progress,options={}}:{options?:Options;progress?:Progress;sample:EditableSample;onApply:(sample:EditableSample)=>Promise<void>;onPreview:(sample:EditableSample)=>Promise<void>;onClose:()=>void}){
 const rate=options.rate??sampleRate,maxWords=options.maxWords??64000,allowLoop=options.looping!==false,title=options.title??'Sample exciter';
 const original=useRef({frames:sample.frames,channels:sample.channels??1,rate:sample.rate??sampleRate}).current;
 const [audio,setAudio]=useState<AudioBuffer>(),[fileName,setFileName]=useState(sample.name),[start,setStart]=useState(0),[end,setEnd]=useState(original.frames.length/original.channels/original.rate),[normalize,setNormalize]=useState(true),[gain,setGain]=useState(sample.gain),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [phase,setPhase]=useState("Preparing sample…");
 const [fadeIn,setFadeIn]=useState(options.fadeIn??2),[fadeOut,setFadeOut]=useState(2);
 // A stereo source can be folded to mono, which fits twice as long in the same memory.
 const [keepStereo,setKeepStereo]=useState(true),[dropping,setDropping]=useState(false);
 const [loopMode,setLoopMode]=useState<0|1|2>(allowLoop?(sample.loop?.mode??0):0),[loopStart,setLoopStart]=useState((sample.loop?.start??0)/sampleRate),[loopEnd,setLoopEnd]=useState((sample.loop?.end||sample.frames.length)/sampleRate),[crossfade,setCrossfade]=useState(sample.loop?.mode?(sample.loop.crossfade/sampleRate*1000):20);
 const processingChanged=useRef(false);
 const dialog=useRef<HTMLDivElement>(null),drag=useRef<'start'|'end'|'loopStart'|'loopEnd'>(undefined),input=useRef<HTMLInputElement>(null);
 const sourceChannels=audio?.numberOfChannels===2?2:audio?1:original.channels;
 const channels:1|2=sourceChannels===2&&keepStereo?2:1;
 const maximum=maxWords/channels,maxSeconds=maximum/rate;
 const duration=audio?.duration??original.frames.length/original.channels/original.rate;
 const originalPcm=useMemo(()=>Array.from({length:original.channels},(_,ch)=>Float32Array.from({length:original.frames.length/original.channels},(_,i)=>original.frames[i*original.channels+ch]/32768)),[original]);
 const paths=useMemo(()=>Array.from({length:sourceChannels},(_,ch)=>waveformPath(audio?.getChannelData(ch)??originalPcm[ch])),[audio,sourceChannels,originalPcm]);
 const selectionMs=Math.max(0,(end-start)*1000),fi=Math.min(fadeIn,selectionMs),fo=Math.min(fadeOut,selectionMs);
 const fades=fadeEnvelopePath(start,end,duration,fi,fo);
 useEffect(()=>{const old=document.activeElement as HTMLElement|null;dialog.current?.focus();return()=>old?.focus();},[]);
 const choose=async(file:File)=>{
  setPhase("Decoding audio…");setBusy(true);setError('');let context:AudioContext|undefined;
  try{
   if(file.size>8*1024*1024)throw Error('Choose an audio file under 8 MB.');
   context=new AudioContext();const decoded=await context.decodeAudioData(await file.arrayBuffer());
   if(options.stereo&&decoded.numberOfChannels>2)throw Error('Choose a mono or stereo audio file.');
   let buffer=decoded;
   if(!options.stereo&&decoded.numberOfChannels>1){
    buffer=context.createBuffer(1,decoded.length,decoded.sampleRate);const target=buffer.getChannelData(0);
    for(let ch=0;ch<decoded.numberOfChannels;ch++){const source=decoded.getChannelData(ch);for(let i=0;i<target.length;i++)target[i]+=source[i]/decoded.numberOfChannels;}
   }
   const limit=Math.min(maxWords/(buffer.numberOfChannels*rate),buffer.duration);
   processingChanged.current=true;setKeepStereo(true);setAudio(buffer);setFileName(file.name);setStart(0);setEnd(limit);setLoopStart(0);setLoopEnd(limit);setLoopMode(0);
  }catch(e){setError(e instanceof Error?e.message:'Could not decode this audio file.');}finally{await context?.close();setBusy(false);}
 };
 const prepare=async()=>{
  if(!duration||end<=start||end-start>maxSeconds+.00001||end-start<.005)throw Error(`Select between 5 ms and ${Math.round(maxSeconds*1000)} ms.`);
  let frames:number[],outputRate=rate;
  if(!audio&&!processingChanged.current){frames=[...original.frames];outputRate=original.rate;}
  else{
   const length=Math.min(maximum,Math.round((end-start)*rate));
   let floats:Float32Array[];
   if(!audio&&original.rate===rate&&channels===original.channels)floats=originalPcm.map(ch=>ch.slice(Math.round(start*rate),Math.round(end*rate)));
   else{
    const context=new OfflineAudioContext(channels,length,rate),source=context.createBufferSource();
    // A stereo source rendered into a mono context is mixed down by the browser.
    const buffer=audio??context.createBuffer(original.channels,originalPcm[0].length,original.rate);
    if(!audio)originalPcm.forEach((ch,i)=>buffer.getChannelData(i).set(ch));
    source.buffer=buffer;source.connect(context.destination);source.start(0,start,end-start);
    const rendered=await context.startRendering();floats=Array.from({length:channels},(_,ch)=>rendered.getChannelData(ch));
   }
   frames=preparePcmChannels(floats,rate,normalize,fi,fo);
  }
  return {...sample,name:fileName,gain,direct:sample.direct,enabled:true,loop:sampleLoopFromSelection(loopMode,start,loopStart,loopEnd,crossfade,frames.length/channels),frames,...(options.stereo?{channels,rate:outputRate}:{})};
 };
 const run=async(preview:boolean)=>{setPhase("Preparing sample…");setBusy(true);setError('');try{await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));const next=await prepare();setPhase("Loading sample…");await (preview?onPreview:onApply)(next);if(!preview)onClose();}catch(e){setError(e instanceof Error?e.message:'Sample transfer failed.');}finally{setBusy(false);}};
 const edge=(which:'start'|'end'|'loopStart'|'loopEnd',value:number)=>{
  if(which==='loopStart'){setLoopStart(Math.max(start,Math.min(Math.min(end,loopEnd)-.01,value)));return;}
  if(which==='loopEnd'){setLoopEnd(Math.min(end,Math.max(Math.max(start,loopStart)+.01,value)));return;}
  processingChanged.current=true;value=Math.max(0,Math.min(duration,value));let lo=start,hi=end;
  if(which==='start'){lo=Math.max(0,Math.min(value,end-.005));hi=Math.min(end,lo+maxSeconds);}else{hi=Math.min(duration,Math.max(value,start+.005));lo=Math.max(start,hi-maxSeconds);}
  setStart(lo);setEnd(hi);
  if(hi-lo<.01)setLoopMode(0);
  const l=Math.max(lo,Math.min(loopStart,hi-.01));setLoopStart(l);setLoopEnd(Math.min(hi,Math.max(loopEnd,l+.01)));
 };

 const stereoChoice=(on:boolean)=>{
  processingChanged.current=true;setKeepStereo(on);
  // Stereo holds half as long: keep the start and shorten the selection to fit.
  if(on){const most=maxWords/2/rate;if(end-start>most){setEnd(start+most);setLoopEnd(v=>Math.min(v,start+most));}}
 };
 const dropFile=(e:React.DragEvent)=>{e.preventDefault();setDropping(false);const file=[...e.dataTransfer.files].find(f=>f.type.startsWith('audio/')||/\.(wav|aiff?|mp3|ogg|flac|m4a)$/i.test(f.name))??e.dataTransfer.files[0];if(file&&!busy)void choose(file);};
 return <div className="synth-popover-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><div ref={dialog} tabIndex={-1} className="synth-popover sample-editor" data-dropping={dropping||undefined} role="dialog" aria-modal="true" aria-label={`${title} editor`}
  onDragOver={e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';setDropping(true);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDropping(false);}} onDrop={dropFile} onKeyDown={e=>{if(e.key==='Escape'&&!busy)onClose();if(e.key==='Tab'){const nodes=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),[role=slider][tabindex="0"]');if(nodes?.length){const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}}>
  <header><strong>{title}</strong><button type="button" aria-label="Close sample editor" disabled={busy} onClick={onClose}>×</button></header>
  <div className="sample-file-row"><button type="button" disabled={busy} onClick={()=>input.current?.click()}>Import audio…</button><span>{fileName||options.hint||'Choose an impact, grain or short texture'} · or drop an audio file here</span><input ref={input} type="file" accept="audio/*,.wav,.aif,.aiff,.mp3,.ogg,.flac" hidden onChange={e=>{const file=e.target.files?.[0];if(file)void choose(file);e.target.value='';}}/></div>
  <svg viewBox="0 0 560 100" className="sample-wave" aria-label="Sample waveform and trim region" onPointerDown={e=>{if(busy||!duration)return;const r=e.currentTarget.getBoundingClientRect(),t=(e.clientX-r.left)/r.width*duration;drag.current=Math.abs(t-start)<Math.abs(t-end)?'start':'end';e.currentTarget.setPointerCapture(e.pointerId);edge(drag.current,t);}} onPointerMove={e=>{if(drag.current&&e.currentTarget.hasPointerCapture(e.pointerId)){const r=e.currentTarget.getBoundingClientRect();edge(drag.current,(e.clientX-r.left)/r.width*duration);}}} onPointerUp={e=>{drag.current=undefined;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}} onPointerCancel={()=>drag.current=undefined}>
   {paths.map((path,ch)=><path key={ch} d={path} stroke="currentColor" opacity={ch ? .55 : 1} fill="none"/>)}<rect x={duration?start/duration*560:0} width={duration?(end-start)/duration*560:0} height="100" className="sample-selection"/><path d={`M${duration?start/duration*560:0} 0V100M${duration?end/duration*560:0} 0V100`} className="sample-trim-edges"/><path d={fades} className="sample-fade-envelope"/>
   {!!loopMode&&duration>0&&<g className="sample-loop-region"><rect x={Math.max(start,loopStart)/duration*560} width={Math.max(0,Math.min(end,loopEnd)-Math.max(start,loopStart))/duration*560} y="10" height="80"/><rect className="sample-loop-crossfade" x={Math.max(loopStart,loopEnd-Math.min(.2,crossfade/1000,(loopEnd-loopStart)/2))/duration*560} width={Math.min(.2,crossfade/1000,(loopEnd-loopStart)/2)/duration*560} y="10" height="80"/>{(['loopStart','loopEnd'] as const).map(which=>{const t=which==='loopStart'?Math.max(start,loopStart):Math.min(end,loopEnd),x=t/duration*560;return <g key={which} role="slider" tabIndex={busy?-1:0} aria-label={which==='loopStart'?'Loop start marker':'Loop end marker'} aria-valuemin={start} aria-valuemax={end} aria-valuenow={t} onPointerDown={e=>{if(busy)return;e.stopPropagation();drag.current=which;e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);}} onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();edge(which,t+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?.001:.01));}}}><path d={`M${x} 10V90`} strokeWidth="3"/><path d={`M${x-7} 1H${x+7}L${x} 12Z`}/></g>})}</g>}
  </svg>
  <div className="sample-trim-row"><label>Start<DragField value={start} min={0} max={duration} step={0.001} disabled={busy||!duration} onDrag={n=>edge('start',n)}><input aria-label="Sample trim start" type="number" min="0" max={duration} step="0.001" value={start.toFixed(3)} disabled={busy||!duration} onChange={e=>edge('start',Number(e.target.value))}/></DragField></label><label>End<DragField value={end} min={0} max={duration} step={0.001} disabled={busy||!duration} onDrag={n=>edge('end',n)}><input aria-label="Sample trim end" type="number" min="0" max={duration} step="0.001" value={end.toFixed(3)} disabled={busy||!duration} onChange={e=>edge('end',Number(e.target.value))}/></DragField></label><output>{Math.round((end-start)*1000)} ms</output><label className="sample-normalize"><input type="checkbox" checked={normalize} disabled={busy} onChange={e=>{processingChanged.current=true;setNormalize(e.target.checked);}}/>Normalize</label>{options.stereo&&sourceChannels===2&&<label className="sample-normalize" title={`Stereo keeps both channels and holds up to ${Math.round(maxWords/2/rate*1000)} ms. Untick to mix them to mono, which holds up to ${Math.round(maxWords/rate*1000)} ms.`}><input type="checkbox" aria-label="Keep the sample in stereo" checked={keepStereo} disabled={busy} onChange={e=>stereoChoice(e.target.checked)}/>Stereo</label>}</div>
  {allowLoop&&<div className="sample-loop-controls"><label className="sample-normalize"><input type="checkbox" aria-label="Sustain sample loop" checked={!!loopMode} disabled={busy||(!loopMode&&end-start<.01)} onChange={e=>{setLoopMode(e.target.checked?1:0);setLoopStart(Math.max(start,Math.min(loopStart,end-.01)));setLoopEnd(Math.min(end,Math.max(loopEnd,start+.01)));}}/>Sustain loop</label>{!!loopMode&&<><label>Loop start<DragField value={Math.max(start,loopStart)} min={start} max={Math.min(end,loopEnd)-.01} step={0.001} disabled={busy} onDrag={n=>edge('loopStart',n)}><input type="number" aria-label="Sample loop start" value={Math.max(start,loopStart).toFixed(3)} min={start} max={Math.min(end,loopEnd)-.01} step=".001" disabled={busy} onChange={e=>edge('loopStart',Number(e.target.value))}/></DragField></label><label>Loop end<DragField value={Math.min(end,loopEnd)} min={Math.max(start,loopStart)+.01} max={end} step={0.001} disabled={busy} onDrag={n=>edge('loopEnd',n)}><input type="number" aria-label="Sample loop end" value={Math.min(end,loopEnd).toFixed(3)} min={Math.max(start,loopStart)+.01} max={end} step=".001" disabled={busy} onChange={e=>edge('loopEnd',Number(e.target.value))}/></DragField></label><label>Crossfade<input type="range" aria-label="Loop crossfade" min="0" max={Math.max(0,Math.min(200,(Math.min(end,loopEnd)-Math.max(start,loopStart))*500))} value={Math.min(crossfade,Math.max(0,(Math.min(end,loopEnd)-Math.max(start,loopStart))*500))} disabled={busy} onChange={e=>setCrossfade(Number(e.target.value))}/><output>{Math.round(Math.min(200,crossfade,(Math.min(end,loopEnd)-Math.max(start,loopStart))*500))} ms</output></label><label>On release<select aria-label="Sample loop release" value={loopMode} disabled={busy} onChange={e=>setLoopMode(Number(e.target.value) as 1|2)}><option value="1">Play tail</option><option value="2">Keep looping</option></select></label></>}</div>}
  <div className="sample-fades">{([['Fade in',fi,setFadeIn],['Fade out',fo,setFadeOut]] as const).map(([label,value,set])=><label key={label}>{label}<input type="range" aria-label={`Sample ${label.toLowerCase()}`} min="0" max={Math.round(selectionMs)} step="1" value={value} disabled={busy||!duration} onChange={e=>{processingChanged.current=true;set(Number(e.target.value));}}/><input type="number" aria-label={`Sample ${label.toLowerCase()} milliseconds`} min="0" max={Math.round(selectionMs)} step="1" value={Math.round(value)} disabled={busy||!duration} onChange={e=>{processingChanged.current=true;set(Math.max(0,Math.min(selectionMs,Number(e.target.value))));}}/><span>ms</span></label>)}</div>
  {options.gain!==false&&<label className="step-softness">{options.gainLabel??'Excitation strength'}<input aria-label="Sample excitation strength" type="range" min="0" max="65535" value={gain} disabled={busy} onChange={e=>setGain(Number(e.target.value))}/><output>{options.gainText?.(gain)??`${(2*gain/65535).toFixed(2)}×`}</output></label>}
  <div className="sample-actions"><small>{channels===2?'Stereo':sourceChannels===2?'Mixed to mono':'Mono'} · {rate/1000} kHz · up to {maxSeconds>=1?`${maxSeconds} seconds`:`${Math.round(maxSeconds*1000)} ms`} · saved with preset</small><button type="button" disabled={busy||!duration} onClick={()=>void run(true)}>{options.previewLabel??'Preview in string'}</button><button type="button" disabled={busy||!duration} onClick={()=>void run(false)}>Use sample</button></div>
  {busy&&<SynthProgress progress={progress??{label:phase}}/>}{error&&<p className="sample-error" role="alert">{error}</p>}
 </div></div>;
}
