import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {applyBrowserConversion,decodeOriginal,planBrowserConversion} from './assets/attackConvertBrowser.ts';
import {applyBoardConversion,planBoardConversion} from './assets/attackConvertBoard.ts';
import type {PhysicalSynthClient} from './client.ts';
import type {ClipPlan,ConversionPlan,Source} from './assets/attackConvert.ts';
import {attackSample} from './assets/assets.ts';
import {auditionAttack,pcmChannels,shapedAttack} from './attackAudition.ts';
import {attackChannels,attackSampleRate} from './wavetableAttack.ts';
import {P,attackGainText} from './wavetableSchema.ts';

const sourceNames={factory:'factory recording',original:'original',clip:'longer clip'} as const;
const soundList=(c:ClipPlan)=>{const names=c.sounds.map(s=>s.name);return names.length>3?`${names.slice(0,3).join(', ')} and ${names.length-3} more`:names.join(', ');};
function describe(c:ClipPlan){
 const o=c.outcome;
 if(o.kind==='kept')return o.best?`${o.reason}: closest is “${o.best.sourceName}”, ${Math.round(-o.best.residualDb)} dB apart`:o.reason;
 const m=o.match,ms=(f:number)=>`${(f/32).toFixed(f<320?1:0)} ms`;
 return `Plays ${sourceNames[o.source]} “${o.sourceName}” from ${ms(m.start)}, ${ms(m.frames)} long${m.fadeIn?`, fade in ${ms(m.fadeIn)}`:''}${m.fadeOut?`, fade out ${ms(m.fadeOut)}`:''}, gain ${attackGainText(Math.round(20*Math.log10(m.gain)*1024)&0xffff)} · within ${Math.round(-m.residualDb)} dB`;
}

/** Review, then move sounds (in this browser, or on the HexBoard when `client`
 * is given) from their own attack clips to the whole recordings those clips
 * were cut from. */
export function AttackConversion({client,onClose,onDone}:{client?:PhysicalSynthClient;onClose:()=>void;onDone:(text:string)=>void}){
 type Result={plan:ConversionPlan;apply:()=>Promise<{saved:number;skipped:string[]}>};
 const [originals,setOriginals]=useState<{name:string;sources:Source[]}[]>([]),[result,setResult]=useState<Result>();
 const where=client?'on the HexBoard':'in this browser';
 const [busy,setBusy]=useState('Reading sounds…'),[error,setError]=useState('');
 const input=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDivElement>(null);
 useEffect(()=>{dialog.current?.focus();},[]);
 useEffect(()=>{let live=true;setBusy(client?'Reading HexBoard sounds…':'Comparing clips with the recordings…');
  // Let the notice paint before the comparison takes the main thread.
  const sources=originals.flatMap(o=>o.sources);
  const plan=async():Promise<Result>=>{
   // The board shows the same work on its display (it cannot be played meanwhile).
   if(client){const r=await planBoardConversion(client,sources,t=>{if(live)setBusy(t);client.boardProgress({label:'Reading sounds',completed:0,total:0});});client.boardProgress(undefined);
    return {plan:r.plan,apply:async()=>{try{return await applyBoardConversion(client,r,(t,done,total)=>{setBusy(t);client.boardProgress({label:'Converting sounds',completed:done,total});});}finally{client.boardProgress(undefined);}}};}
   const r=await planBrowserConversion(sources);return {plan:r.plan,apply:async()=>({saved:await applyBrowserConversion(r),skipped:[]})};
  };
  void new Promise(r=>setTimeout(r,30)).then(plan).then(r=>{if(live)setResult(r);},e=>{if(live)setError(e instanceof Error?e.message:String(e));}).finally(()=>{if(live)setBusy('');});
  return()=>{live=false;};},[originals]);
 const add=async(chosen:FileList|null)=>{
  // Copied now: clearing the input for the next choice empties its list.
  const files=[...(chosen??[])];if(!files.length)return;setError('');setBusy('Reading originals…');
  try{const added:{name:string;sources:Source[]}[]=[];for(const f of files)added.push({name:f.name,sources:await decodeOriginal(f)});setOriginals(v=>[...v.filter(o=>!added.some(a=>a.name===o.name)),...added]);}
  catch(e){setError(e instanceof Error?e.message:String(e));setBusy('');}
 };
 const play=(c:ClipPlan,converted:boolean)=>{
  const o=c.outcome,s=attackSample(converted&&o.kind==='converted'?o.asset:c.clip),encoding=s.encoding??0,ch=attackChannels(encoding) as 1|2;
  let channels=pcmChannels(s.frames,ch);
  if(converted&&o.kind==='converted'){const p=result!.plan.sounds.find(x=>x.use.sound.attack?.id===c.clip.id)!.converted.parameters;
   channels=shapedAttack(channels,{start:p[P.AttackStart],length:p[P.AttackLength],fadeIn:p[P.AttackFadeIn],fadeOut:p[P.AttackFadeOut],reverse:false,gain:p[P.AttackGain]});}
  void auditionAttack(channels,attackSampleRate(encoding),1).catch(()=>setError('This browser could not play the preview.'));
 };
 const apply=async()=>{
  if(!result)return;setBusy('Saving sounds…');
  try{const {saved,skipped}=await result.apply(),kept=result.plan.clips.filter(c=>c.outcome.kind==='kept').length;
   onDone(`${saved} sound${saved===1?'':'s'} ${where} now play${saved===1?'s':''} whole recordings${kept?`; ${kept} clip${kept===1?'':'s'} kept as ${kept===1?'it is':'they are'}`:''}${skipped.length?`; left as they were (attack settings already changed): ${skipped.join(', ')}`:''}. The clips stay in the Assets column.`);onClose();}
  catch(e){setError(e instanceof Error?e.message:String(e));setBusy('');}
 };
 const clips=result?.plan.clips??[],moving=result?.plan.sounds.length??0;
 const sorted=[...clips].sort((a,b)=>(a.outcome.kind==='kept'?0:1)-(b.outcome.kind==='kept'?0:1)||a.clip.name.localeCompare(b.clip.name));
 // Over everything: inside the open library dialog (the top layer) when there is one.
 return createPortal(<div className="attack-conversion-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}>
  <div ref={dialog} tabIndex={-1} className="attack-conversion" role="dialog" aria-modal="true" aria-label="Use whole recordings" onKeyDown={e=>{if(e.key==='Escape'&&!busy)onClose();}}>
   <header><strong>Use whole recordings</strong><button type="button" aria-label="Close" disabled={!!busy} onClick={onClose}>×</button></header>
   <p>Sounds {where} that play their own trimmed attack clip can play the whole recording it was cut from instead, with Start, Length, Fade and Gain set to sound the same. Then any part of it can be chosen later, on the board too. Add the original files for clips no factory recording contains. Nothing is deleted.</p>
   <div className="sample-file-row"><button type="button" disabled={!!busy} onClick={()=>input.current?.click()}>Add originals…</button>
    <span>{originals.length?originals.map(o=>o.name).join(', '):'WAV or other audio files the clips were imported from'}</span>
    <input ref={input} type="file" multiple accept="audio/*,.wav,.aif,.aiff,.mp3,.ogg,.flac" hidden onChange={e=>{void add(e.target.files);e.target.value='';}}/></div>
   {busy&&<p role="status">{busy}</p>}
   {error&&<p className="error" role="alert">{error}</p>}
   {!busy&&result&&!clips.length&&<p>Every sound {where} already plays a whole recording or has its own attack settings.</p>}
   {!busy&&clips.length>0&&<ul className="attack-conversion-list">{sorted.map(c=><li key={c.clip.id} data-kept={c.outcome.kind==='kept'||undefined}>
    <div><strong>{c.clip.name}</strong> <small>{soundList(c)}</small></div>
    <small>{describe(c)}</small>
    <div className="attack-conversion-play"><button type="button" onClick={()=>play(c,false)} title="Hear the clip these sounds play now">▶ Clip</button>
     {c.outcome.kind==='converted'&&<button type="button" onClick={()=>play(c,true)} title="Hear the recording with the settings that replace the clip">▶ Recording</button>}</div>
   </li>)}</ul>}
   <footer className="sample-actions"><button type="button" disabled={!!busy} onClick={onClose}>Cancel</button>
    <button type="button" className="primary" disabled={!!busy||!moving} onClick={()=>void apply()}>{moving?`Convert ${moving} sound${moving===1?'':'s'}`:'Nothing to convert'}</button></footer>
  </div></div>,document.querySelector('dialog[open]')??document.body);
}
