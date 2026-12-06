import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import type {MidiTransport} from '../../midi/types.ts';
import {SynthProgress} from './SynthProgress.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import {editorDraft, engineDraftKey, wavetableDraft} from './editorDraft.ts';
import {PhysicalSynthClient} from './client.ts';
import {engineNames} from './SynthShell.tsx';
import {publishPerformanceState,validatePerformance} from './performanceSchema.ts';
import {isPhysicalPreset,isWavetablePreset,type SoundPreset} from './presetLibrary.ts';
import './ClassicSynthEditor.css';
import './SynthIdentity.css';

const SamplerEditor = lazy(() => import('./SamplerEditor.tsx').then(module => ({default: module.SamplerEditor})));
const PhysicalSynthEditor = lazy(() => import('./PhysicalSynthEditor.tsx').then(module => ({default: module.PhysicalSynthEditor})));
const ClassicSynthEditor = lazy(() => import('./ClassicSynthEditor.tsx').then(module => ({default: module.ClassicSynthEditor})));
const WavetableSynthEditor = lazy(() => import('./WavetableSynthEditor.tsx').then(module => ({default: module.WavetableSynthEditor})));
type Engine = 2 | 4 | 5 | 6 | 7;
const tabs = [[2, 'strings'], [7, 'wavetable'], [4, 'juno'], [5, 'dx7'], [6, 'sampler']] as const;
const editorEngine = (id:number, sampler:boolean):Engine => id===7||id===4||id===5||(id===6&&sampler) ? id : 2;
const draft = (engine:Exclude<Engine,6>) => engine===7 ? wavetableDraft() : editorDraft(engine);

async function rememberPerformance(client:PhysicalSynthClient, engine:Engine) {
  if(engine===6)return;
  const state=await client.status(),performance=await client.performance();
  try{localStorage.setItem(`${engineDraftKey(engine)}.performance`,JSON.stringify({
    config:performance.config,velocityEngine:state.preset.velocityEngine
  }));}catch{/* Browser storage can be disabled. */}
}

async function playDraft(client:PhysicalSynthClient, engine:Engine) {
  await client.stopAndWait();
  if (engine!==6) {
    const sound=draft(engine);
    if(isWavetablePreset(sound)) await client.loadWavetableSound(sound);
    else if(isPhysicalPreset(sound)) await client.load(sound,false);
    else await client.loadClassic(sound,false);
    let saved:Pick<SoundPreset,'performance'|'velocityEngine'>|undefined;
    try{
      const text=localStorage.getItem(`${engineDraftKey(engine)}.performance`);
      if(text){const {config,velocityEngine}=JSON.parse(text);saved={performance:validatePerformance(config),velocityEngine};}
    }catch{/* An old or inaccessible draft falls back to the board settings. */}
    if(saved)await client.recallPerformance({...sound,...saved});
  }
  await client.start(engine);
}

export function AdvancedSynthEditor({transport, engines=false, sampler=false}: {transport?:MidiTransport;engines?:boolean;sampler?:boolean}) {
  const [engine,setEngine]=useState<Engine>(2),[board,setBoard]=useState<Engine>();
  const [connection,setConnection]=useState<{transport:MidiTransport;ready:boolean}>();
  const [changing,setChanging]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState<Progress>();
  const [incoming,setIncoming]=useState<{sound:SoundPreset;revision:number}>();
  const active=useRef(false),selectedTab=useRef<Engine|undefined>(undefined);
  const checking=!!transport&&engines&&connection?.transport!==transport;
  const away=transport&&engines&&board!==undefined&&board!==engine?engineNames[board]:undefined;
  const editorTransport=changing||away||(engines&&!connection?.ready)?undefined:transport;
  const loaded=(next:Engine)=>{setIncoming(undefined);setEngine(next);setBoard(next);};

  useEffect(()=>{
    if(!transport||!engines){setConnection(undefined);setBoard(undefined);return;}
    let disposed=false,polling=false,revision:number|undefined;
    const client=new PhysicalSynthClient(transport,value=>{if(!disposed)setProgress(value);},true);
    const keepInSync=async()=>{
      if(disposed||polling)return;
      polling=true;
      try{
        const load=await client.deviceSoundLoad();
        if(disposed||active.current)return;
        if(revision===undefined){revision=load.revision;return;}
        if(load.revision===revision)return;
        const next=editorEngine(load.engine,sampler);
        if(next!==6){
          const sound=await client.readSound(load.name||'HexBoard sound');
          if(disposed||active.current)return;
          setIncoming({sound,revision:load.revision});
        }else setIncoming(undefined);
        selectedTab.current=next;setEngine(next);setBoard(next);
        revision=load.revision;
        publishPerformanceState(await client.performance());
      }catch{/* Retry the notification or readback on the next poll. */}
      finally{polling=false;}
    };
    void (async()=>{
      try{
        setError('');setIncoming(undefined);
        const state=await client.status();
        const current=selectedTab.current!==undefined?editorEngine(selectedTab.current,sampler):editorEngine(state.instrument,sampler);
        if(current!==state.instrument&&state.instrument!==3)await playDraft(client,current);
        else if(current!==6&&localStorage.getItem(engineDraftKey(current)))await playDraft(client,current);
        else if(state.state==='stopped')await client.start(state.instrument);
        if(disposed)return;
        setEngine(current);setBoard(current);setConnection({transport,ready:true});
        await keepInSync();
      }catch(e){if(!disposed){setError(e instanceof Error?e.message:String(e));setConnection({transport,ready:false});}}
    })();
    const poll=setInterval(()=>void keepInSync(),750);
    return()=>{disposed=true;client.close();clearInterval(poll);};
  },[transport,engines,sampler]);

  const choose=async(next:Engine)=>{
    if(changing||(next===engine&&next===board))return;
    selectedTab.current=next;setError('');setIncoming(undefined);setEngine(next);
    if(!transport||!engines||!connection?.ready||next===board)return;
    active.current=true;setChanging(true);
    const client=new PhysicalSynthClient(transport,setProgress,true);
    try{
      setProgress({label:`Loading ${engineNames[next]}…`});
      if(board!==undefined)await rememberPerformance(client,board);
      await playDraft(client,next);setBoard(next);
    }catch(e){
      setError(e instanceof Error?e.message:String(e));
      try{setBoard(editorEngine((await client.status()).instrument,sampler));}catch{setBoard(undefined);}
    }finally{client.close();active.current=false;setChanging(false);setProgress(undefined);}
  };
  const retry=()=>{if(board!==undefined&&board!==engine)void choose(engine);};
  return <><nav className="engine-selector" aria-label="Synth engine">{tabs.map(([id,identity])=><button key={id} data-engine={identity} data-board={(!!transport&&board===id)||undefined}
    aria-pressed={engine===id} disabled={checking||changing||(id!==2&&!engines&&!!transport)||(id===6&&!!transport&&!sampler)} onClick={()=>void choose(id)}>{engineNames[id]}</button>)}</nav>
    {progress&&<SynthProgress progress={progress}/>}
    {error&&<p role="alert">{error}{away&&<button type="button" onClick={retry}>Retry loading {engineNames[engine]}</button>}</p>}
    <Suspense fallback={<p role="status">Opening instrument…</p>}>{checking||changing?<p role="status">Connecting instrument…</p>
      : engine===7?<WavetableSynthEditor onDeviceEngineLoaded={loaded} key={`wavetable:${transport?.label}:${incoming?.revision??0}`} incoming={incoming?.sound} transport={editorTransport} away={away}/>
      : engine===6?<SamplerEditor transport={editorTransport}/>
      : engine===2?<PhysicalSynthEditor onDeviceEngineLoaded={loaded} advanced={engines} key={`physical:${transport?.label}:${incoming?.revision??0}`} incoming={incoming?.sound} transport={editorTransport} away={away}/>
      : <ClassicSynthEditor onDeviceEngineLoaded={loaded} key={`${engine}:${transport?.label}:${incoming?.revision??0}`} incoming={incoming?.sound} engine={engine} transport={editorTransport} away={away}/>}</Suspense></>;
}
