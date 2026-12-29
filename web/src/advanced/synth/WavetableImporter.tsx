import {DragField} from "../../components/DragField.tsx";
import {useEffect,useRef,useState} from 'react';
import {levelCount,pitchLevel,renderScan,tableWave,type PreparedTable,type TableOptions} from './wavetable/prepare.mjs';
import {auditionAttack,stopAudition} from './attackAudition.ts';
import {putTable,type TableAsset} from './wavetable/library.ts';
import {CanvasPlot,strokeWave} from './CanvasPlot.tsx';
import {SynthProgress} from './SynthProgress.tsx';
import type {SynthProgress as Progress} from './progress.ts';
/** Notes to hear a sweep on: low ones play every kept harmonic, so the
 * rebuild and the top-end fade are most audible there. */
const previewNotes:[number,string][]=[[24,'C1'],[36,'C2'],[48,'C3'],[60,'C4'],[72,'C5'],[84,'C6']];
const noteHz=(note:number)=>440*2**((note-69)/12);
const sweepSeconds=2;
type Sweep='frames'|'brightness';
/** `onUse` resolves once the table is ready to play, so the dialog stays open
 * with `progress` while it is sent to the HexBoard and closes when it is done. */
export function WavetableImporter({initial,progress,onUse,onClose}:{initial?:TableAsset;progress?:Progress;onUse:(asset:TableAsset)=>void|Promise<void>;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),generation=useRef(0);
 const [source,setSource]=useState<{name:string;bytes:Uint8Array}|undefined>(()=>initial?.source?{name:initial.name,bytes:initial.source}:undefined);
 const [name,setName]=useState(initial?`${initial.name.slice(0,74)} copy`:''),[options,setOptions]=useState<TableOptions>(initial?.options??{}),[result,setResult]=useState<PreparedTable>(),[error,setError]=useState(''),[working,setWorking]=useState(false),[saving,setSaving]=useState(false),[frame,setFrame]=useState(0),[dropping,setDropping]=useState(false),[note,setNote]=useState(36);
 // What is playing, and how far through its two seconds (0–1).
 const [listening,setListening]=useState<Sweep>(),[elapsed,setElapsed]=useState(0);
 const listen=useRef<{source?:AudioBufferSourceNode;raf:number}>({raf:0});
 useEffect(()=>{dialog.current?.showModal();},[]);
 useEffect(()=>{const id=++generation.current;if(!source)return;setWorking(true);setError('');const worker=new Worker(new URL('./wavetable/prepare.worker.ts',import.meta.url),{type:'module'});
  const timer=setTimeout(()=>{worker.postMessage({id,bytes:source.bytes,options});},100);
  worker.onmessage=({data})=>{if(id!==generation.current)return;setWorking(false);if(data.error)setError(data.error);else setResult(data.result);};
  worker.onerror=()=>{if(id===generation.current){setWorking(false);setError('Could not prepare the table. Try a smaller WAV file.');}};
  return()=>{clearTimeout(timer);worker.terminate();};
 },[source,options]);
 const stopListening=()=>{const l=listen.current;cancelAnimationFrame(l.raf);if(l.source){l.source.onended=null;stopAudition();}listen.current={raf:0};setListening(undefined);};
 useEffect(()=>stopListening,[]);
 // Two seconds on the chosen note, read as the board reads the table; the
 // picture follows so the sound can be matched to what changes.
 const play=async(sweep:Sweep)=>{if(listening===sweep){stopListening();return;}if(!result)return;stopListening();
  try {const source=await auditionAttack([renderScan(result.bytes,{seconds:sweepSeconds,hz:noteHz(note),sweep,frame})],44100,1),clock=source.context,start=clock.currentTime;listen.current.source=source;setListening(sweep);setElapsed(0);
   const tick=()=>{const t=Math.min(1,(clock.currentTime-start)/sweepSeconds);if(sweep==='frames')setFrame(Math.min(15,Math.floor(16*t)));setElapsed(Math.round(t*50)/50);listen.current.raf=requestAnimationFrame(tick);};tick();
   source.onended=()=>{if(listen.current.source===source){stopListening();if(sweep==='frames')setFrame(15);}};
  }catch(e){setError(e instanceof Error?e.message:String(e));}
 };
 const update=(patch:Partial<TableOptions>)=>{stopListening();setWorking(true);setError('');setOptions(o=>({...o,...patch}));};
 const load=async(file?:File)=>{if(!file)return;stopListening();try {if(!/\.wav$/i.test(file.name)&&!/wav/i.test(file.type))throw Error('Choose a WAV file. Serum and Vital export their tables as WAV.');if(file.size>32*1024*1024)throw Error('Choose a WAV smaller than 32 MB.');setError('');const bytes=new Uint8Array(await file.arrayBuffer());setWorking(true);setResult(undefined);setSource({name:file.name,bytes});setName(file.name.replace(/\.wav$/i,''));setOptions({});setFrame(0);}catch(e){setError(e instanceof Error?e.message:String(e));}};
 const use=async()=>{if(!source||!result||working||error||!name.trim())return;stopListening();setSaving(true);try {await onUse(await putTable({name:name.trim(),source:source.bytes,options,prepared:result.bytes}));}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setSaving(false);}};
 const frames=result?.source.frames??1,first=options.firstFrame??0,last=options.lastFrame??frames-1;
 const sourceFrame=Math.round(first+(last-first)*frame/15);
 const original=result?Array.from({length:256},(_,i)=>result.source.samples[sourceFrame*result.source.frameSize+Math.floor(i*result.source.frameSize/256)]??0):[];
 // During a Brightness sweep the solid line is the copy being heard; otherwise the brightest.
 const hz=noteHz(note),brightness=listening==='brightness'?elapsed:1,level=Math.max(pitchLevel(hz),(levelCount-1)*(1-brightness));
 const prepared=result?Array.from(listening==='brightness'?tableWave(result.bytes,{level,frame,points:1024}):result.preview.subarray(frame*1024,(frame+1)*1024)):[];
 const scale=Math.max(1e-6,...original.map(Math.abs),...prepared.map(Math.abs));
 const noteName=`${previewNotes.find(([n])=>n===note)?.[1]} (${hz<100?hz.toFixed(1):Math.round(hz)} Hz)`;
 const status=listening==='frames'?`Playing ${noteName}: frame ${frame+1} of 16`:listening==='brightness'?`Playing ${noteName} on frame ${frame+1}: Brightness ${Math.round(100*brightness)}%`:`Each sweep plays ${noteName} for 2 seconds in this browser.`;
 const ready=!!result&&!working&&!error&&!saving,assumed=!!result&&!options.frameSize&&!result.source.detectedFrameSize&&result.source.frameSize===2048;
 return <dialog ref={dialog} className="wt-import-dialog" aria-labelledby="wt-import-title" data-dropping={dropping||undefined} onCancel={e=>{e.preventDefault();if(!saving){stopListening();onClose();}}}
  onDragOver={e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';setDropping(true);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDropping(false);}}
  onDrop={e=>{e.preventDefault();setDropping(false);if(!saving)void load(e.dataTransfer.files[0]);}}>
  <header><h3 id="wt-import-title">Import wavetable</h3><button type="button" aria-label="Close table importer" disabled={saving} onClick={onClose}>×</button></header>
  <div className="wt-source-row">
   <label className="wt-source-file">{source?'Replace WAV':'Choose WAV'}<input type="file" accept=".wav,audio/wav,audio/x-wav" disabled={saving} onChange={e=>{void load(e.target.files?.[0]);e.target.value='';}}/></label>
   <span className="wt-drop-hint">or drop one here. Serum and Vital tables work as they are.</span>
  </div>
  {source&&<><label className="wt-table-name">Name<input maxLength={80} value={name} disabled={saving} onChange={e=>setName(e.target.value)}/></label>
   <section className="wt-import-preview" aria-busy={working} aria-label="Preview">
    <CanvasPlot className="wt-import-scope" width={640} height={210} role="img" aria-label={`Source and prepared waveform, frame ${frame+1} of 16`} paint={(ctx,c)=>{ctx.lineWidth=1.4;ctx.strokeStyle=c.frame;ctx.setLineDash([5,4]);strokeWave(ctx,original,12,105,616,88,scale);ctx.stroke();ctx.setLineDash([]);ctx.strokeStyle=c.trace;ctx.lineWidth=2;strokeWave(ctx,prepared,12,105,616,88,scale);ctx.stroke();}}/>
    <div className="wt-preview-legend"><span><i className="wt-key-dashed"/>Source frame {sourceFrame+1}</span><span><i className="wt-key-solid"/>{listening==='brightness'?`As heard at Brightness ${Math.round(100*brightness)}%`:'As the HexBoard plays it'}</span><output aria-live="polite">{working?'Preparing…':result?`${frames} source frame${frames===1?'':'s'} → 16`:''}</output></div>
    <label className="wt-frame-slider">Frame<input type="range" min={0} max={15} step={1} value={frame} disabled={!!listening} onChange={e=>setFrame(+e.target.value)}/><output>{frame+1} / 16</output></label>
    <div className="wt-preview-controls" role="group" aria-label="Listen">
     <label>Note<select className="wt-hear-note-pick" value={note} onChange={e=>{stopListening();setNote(+e.target.value);}}>{previewNotes.map(([n,label])=>(<option key={n} value={n}>{label}{n===60?' (middle C)':''}</option>))}</select></label>
     <button type="button" className="wt-hear-scan" aria-pressed={listening==='frames'} disabled={!listening&&!ready} title="Frames 1 to 16 at full Brightness" onClick={()=>void play('frames')}>{listening==='frames'?'■ Stop':'▶ Frame sweep'}</button>
     <button type="button" className="wt-hear-scan" aria-pressed={listening==='brightness'} disabled={!listening&&!ready} title="Brightness from 0 to 100% on the current frame" onClick={()=>void play('brightness')}>{listening==='brightness'?'■ Stop':'▶ Brightness sweep'}</button>
    </div>
    <small className="wt-hear-note" aria-live="polite">{status}</small>
   </section>
   <p className="wt-import-hint">The HexBoard rebuilds each frame from up to 362 harmonics so high notes stay clean, which rounds sharp corners slightly. If the source frame looks cut off or shifted, change <em>Samples per frame</em>.</p>
   <div className="wt-import-options">
    <label className="wt-option">Frame reduction<select value={options.reduction??'blend'} disabled={saving} onChange={e=>update({reduction:e.target.value as TableOptions['reduction']})}><option value="blend">Blend neighboring frames</option><option value="nearest">Keep nearest frames</option><option value="spectral">Morph harmonics</option></select><small>How the source becomes 16 frames.</small></label>
    <label className="wt-option">Top-end fade<select value={options.taper??'half'} disabled={saving} onChange={e=>update({taper:e.target.value==='octave'?'octave':undefined})}><option value="half">Half octave (brighter)</option><option value="octave">Full octave (smoother)</option></select><small>A full octave is a little darker, with less ringing and smoother changes up the keyboard and Brightness range.</small></label>
    <label className="wt-option">Samples per frame<select value={options.frameSize??0} disabled={saving} onChange={e=>update({frameSize:+e.target.value||undefined,firstFrame:undefined,lastFrame:undefined})}><option value={0}>Auto{result&&!options.frameSize?` (${result.source.frameSize})`:''}</option>{[32,64,128,256,512,1024,2048,4096,8192].map(n=><option key={n} value={n}>{n}</option>)}</select><small>{assumed?'The file does not say, so Auto assumes 2048, the usual size.':'Auto reads the size Serum and Vital save in the file.'}</small></label>
    <div className="wt-option wt-frame-range" role="group" aria-label="Source frames"><span>Use source frames</span><div><DragField value={first+1} min={1} max={last+1} disabled={saving} onDrag={n=>update({firstFrame:Math.max(0,Math.min(last,Math.round(n)-1))})}><input type="number" aria-label="First source frame" min={1} max={last+1} value={first+1} disabled={saving} onChange={e=>update({firstFrame:Math.max(0,Math.min(last,+e.target.value-1))})}/></DragField><span>to</span><DragField value={last+1} min={first+1} max={frames} disabled={saving} onDrag={n=>update({lastFrame:Math.max(first,Math.min(frames-1,Math.round(n)-1))})}><input type="number" aria-label="Last source frame" min={first+1} max={frames} value={last+1} disabled={saving} onChange={e=>update({lastFrame:Math.max(first,Math.min(frames-1,+e.target.value-1))})}/></DragField></div><small>of {frames}. Trim to use part of a long table.</small></div>
   </div>
   <details><summary>More options</summary><div className="wt-import-options">
    {result?.source.channels===2&&<label className="wt-option">Stereo source<select value={options.channel??'left'} disabled={saving} onChange={e=>update({channel:e.target.value as TableOptions['channel']})}><option value="left">Left channel</option><option value="right">Right channel</option><option value="mix">Mix to mono</option></select></label>}
    <label className="wt-option">Level<select value={options.normalization??'table'} disabled={saving} onChange={e=>update({normalization:e.target.value as TableOptions['normalization']})}><option value="table">Normalize whole table</option><option value="preserve">Keep source level</option></select></label>
    <label className="wt-check"><input type="checkbox" checked={options.removeDc!==false} disabled={saving} onChange={e=>update({removeDc:e.target.checked})}/><span>Remove DC offset</span></label>
    <label className="wt-check"><input type="checkbox" checked={!!options.smoothFrames} disabled={saving} onChange={e=>update({smoothFrames:e.target.checked})}/><span>Smooth between frames<small>Softens sudden jumps from one frame to the next.</small></span></label>
    <label className="wt-check"><input type="checkbox" checked={!!options.alignPhase} disabled={saving} onChange={e=>update({alignPhase:e.target.checked})}/><span>Align fundamental phase<small>Can stop blended frames cancelling out. Leave off for tables already aligned.</small></span></label>
   </div></details>
   {!working&&!error&&result?.warnings.filter(w=>!assumed||!w.startsWith('Using 2048')).map(w=><p className="panel-note" key={w}>{w}</p>)}
  </>}
  {!source&&<p className="panel-note">Your WAV stays in this browser, so you can come back and change these settings later.</p>}
  {error&&<p className="error" role="alert">{error}</p>}
  {saving&&<div className="wt-import-sending"><SynthProgress progress={progress??{label:'Preparing the table…'}}/><small>This window closes when the table is ready to play.</small></div>}
  <footer><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button type="button" disabled={!result||!source||working||saving||!!error||!name.trim()} onClick={()=>void use()}>{saving?'Loading…':'Use table'}</button></footer>
 </dialog>;
}
