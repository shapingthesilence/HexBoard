import {EngineMark} from './EngineMark.tsx';
import {lazy, Suspense, useCallback, useEffect, useRef, useState} from 'react';
import type {MidiTransport} from '../../midi/types.ts';
import {SynthProgress} from './SynthProgress.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import {editorDraft, engineDraftKey, wavetableDraft} from './editorDraft.ts';
import {PhysicalSynthClient} from './client.ts';
import {engineNames} from './SynthShell.tsx';
import {offeredVelocityEngine} from './schema.ts';
import {publishPerformanceState,validatePerformance} from './performanceSchema.ts';
import {publishJi} from './dynamicJi.ts';
import {storedJi} from './jiSettings.mjs';
import {isPhysicalPreset,isWavetablePreset,presetEngine,type SoundPreset} from './presetLibrary.ts';
import {overBudget} from './overBudget.ts';
import {openSampler,samplerProblemText,type SamplerProblem} from './samplerOpen.ts';
import {samePhysicalSound} from './physicalHistory.ts';
import {sameWavetable} from './wavetableSchema.ts';
import './AdvancedSynthEditor.css';
import './SynthIdentity.css';

const SamplerEditor = lazy(() => import('./SamplerEditor.tsx').then(module => ({default: module.SamplerEditor})));
const PhysicalSynthEditor = lazy(() => import('./PhysicalSynthEditor.tsx').then(module => ({default: module.PhysicalSynthEditor})));
const WavetableSynthEditor = lazy(() => import('./WavetableSynthEditor.tsx').then(module => ({default: module.WavetableSynthEditor})));
type Engine = 2 | 6 | 7;
const tabs = [[2, 'strings'], [7, 'wavetable'], [6, 'sampler']] as const;
const editorEngine = (id:number, sampler:boolean):Engine => id===7||(id===6&&sampler) ? id : 2;
const draft = (engine:Exclude<Engine,6>) => engine===7 ? wavetableDraft() : editorDraft(engine);

async function rememberPerformance(client:PhysicalSynthClient, engine:Engine) {
  if(engine===6)return;
  const state=await client.status(),performance=await client.performance(),ji=await client.dynamicJi();
  try{localStorage.setItem(`${engineDraftKey(engine)}.performance`,JSON.stringify({
    config:performance.config,velocityEngine:state.preset.velocityEngine,dynamicJi:storedJi(ji?.sound)
  }));}catch{/* Browser storage can be disabled. */}
}

/** A sound stored on the board plays whatever its price, so an over-budget draft may be the one it plays now. */
async function boardPlays(client:PhysicalSynthClient, sound:SoundPreset) {
  const state=await client.status();
  if(state.state!=='playing'||state.instrument!==presetEngine(sound))return false;
  const held=await client.readSound(sound.name);
  if(isWavetablePreset(sound)&&isWavetablePreset(held))return sameWavetable({...sound,bypassed:undefined},{...held,table:sound.table,attack:sound.attack});
  return isPhysicalPreset(sound)&&isPhysicalPreset(held)&&samePhysicalSound({...sound,bypassed:undefined,velocityEngine:held.velocityEngine},held);
}

async function playDraft(client:PhysicalSynthClient, engine:Exclude<Engine,6>) {
  const sound=draft(engine),heavy=overBudget(sound);
  if(heavy&&await boardPlays(client,sound))return;
  await client.stopAndWait();
  // Past the DSP budget the draft opens with the synth silent, and the editor loads it once it fits.
  if(heavy){/* Only its performance settings below. */}
  else if(isWavetablePreset(sound)) await client.loadWavetableSound(sound);
  else if(isPhysicalPreset(sound)) await client.load(sound,false);
  let saved:Pick<SoundPreset,'performance'|'velocityEngine'|'dynamicJi'>|undefined;
  try{
    const text=localStorage.getItem(`${engineDraftKey(engine)}.performance`);
    if(text){const {config,velocityEngine,dynamicJi}=JSON.parse(text);saved={performance:validatePerformance(config),velocityEngine:velocityEngine===undefined?undefined:offeredVelocityEngine(velocityEngine),dynamicJi:storedJi(dynamicJi)};}
  }catch{/* An old or inaccessible draft falls back to the preset settings. */}
  await client.recallPerformance({...sound,...saved});
  if(!heavy)await client.start(engine);
}

export function AdvancedSynthEditor({transport, engines=false, sampler=false}: {transport?:MidiTransport;engines?:boolean;sampler?:boolean}) {
  const [engine,setEngine]=useState<Engine>(2),[board,setBoard]=useState<Engine>();
  const [connection,setConnection]=useState<{transport:MidiTransport;ready:boolean}>();
  const [changing,setChanging]=useState(false),[error,setError]=useState(''),[problem,setProblem]=useState<SamplerProblem>(),[progress,setProgress]=useState<Progress>();
  const [incoming,setIncoming]=useState<{sound:SoundPreset;revision:number}>();
  const [attempt,setAttempt]=useState(0);
  const active=useRef(false),selectedTab=useRef<Engine|undefined>(undefined);
  const checking=!!transport&&engines&&connection?.transport!==transport;
  const away=transport&&engines&&board!==undefined&&board!==engine?engineNames[board]:undefined;
  // EmberTape's editor sends whole sounds, so it stays connected while the board plays another synth.
  const editorTransport=changing||(away&&engine!==6)||(engines&&!connection?.ready)?undefined:transport;
  const loaded=(next:2|7)=>{
    if(next!==2&&next!==7)return;
    setIncoming(undefined);setEngine(next);setBoard(next);
  };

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
        if(next!==load.engine){revision=load.revision;return;}
        if(next!==6){
          const sound=await client.readSound(load.name||'HexBoard sound');
          if(disposed||active.current)return;
          setIncoming({sound,revision:load.revision});
        }else setIncoming(undefined);
        selectedTab.current=next;setEngine(next);setBoard(next);setProblem(undefined);
        revision=load.revision;
        publishPerformanceState(await client.performance());
        const ji=await client.dynamicJi();if(ji)publishJi(ji);
      }catch{/* Retry the notification or readback on the next poll. */}
      finally{polling=false;}
    };
    void (async()=>{
      try{
        setError('');setProblem(undefined);setIncoming(undefined);
        const state=await client.status();
        const current=selectedTab.current!==undefined?editorEngine(selectedTab.current,sampler):editorEngine(state.instrument,sampler);
        let playing:Engine=current;
        if(current===6){
          if(state.instrument!==6||state.state==='stopped'){
            const found=await openSampler(client,state);
            if(disposed)return;
            if(found){setProblem(found);playing=editorEngine(state.instrument,sampler);}
          }
        }
        else if(current!==state.instrument&&state.instrument!==3)await playDraft(client,current);
        else if(localStorage.getItem(engineDraftKey(current)))await playDraft(client,current);
        else if(state.state==='stopped')await client.start(state.instrument);
        if(disposed)return;
        setEngine(current);setBoard(playing);setConnection({transport,ready:true});
        await keepInSync();
      }catch(e){if(!disposed){setError(e instanceof Error?e.message:String(e));setConnection({transport,ready:false});}}
    })();
    const poll=setInterval(()=>void keepInSync(),750);
    return()=>{disposed=true;client.close();clearInterval(poll);};
  },[transport,engines,sampler,attempt]);

  /** Connects again after a connection that failed, on the tab the player has chosen. */
  const reconnect=()=>{setConnection(undefined);setBoard(undefined);setAttempt(value=>value+1);};
  const choose=async(next:Engine,again=false)=>{
    if(changing||(next===engine&&next===board&&!again))return;
    selectedTab.current=next;setError('');setProblem(undefined);setIncoming(undefined);setEngine(next);
    if(transport&&engines&&connection&&!connection.ready){reconnect();return;}
    if(!transport||!engines||!connection?.ready||(next===board&&!again))return;
    active.current=true;setChanging(true);
    const client=new PhysicalSynthClient(transport,setProgress,true);
    try{
      setProgress({label:`Loading ${engineNames[next]}…`});
      if(board!==undefined)await rememberPerformance(client,board);
      if(next===6){
        const before=await client.status(),found=await openSampler(client,before);
        setProblem(found);setBoard(found?editorEngine(before.instrument,sampler):6);
      }else{await playDraft(client,next);setBoard(next);}
    }catch(e){
      setError(e instanceof Error?e.message:String(e));
      try{setBoard(editorEngine((await client.status()).instrument,sampler));}catch{setBoard(undefined);}
    }finally{client.close();active.current=false;setChanging(false);setProgress(undefined);}
  };
  const retry=()=>{if(board!==undefined&&board!==engine)void choose(engine);};
  const samplerPlays=useCallback(()=>{selectedTab.current=6;setBoard(6);setProblem(undefined);setError('');},[]);
  return <><nav className="engine-selector" aria-label="Synth engine">{tabs.map(([id,identity])=><button key={id} data-engine={identity} data-board={(!!transport&&board===id)||undefined}
    aria-pressed={engine===id} disabled={checking||changing||(id!==2&&!engines&&!!transport)||(id===6&&!!transport&&!sampler)} onClick={()=>void choose(id)}><span>{engineNames[id]}</span><EngineMark engine={identity}/></button>)}</nav>
    {progress&&<SynthProgress progress={progress}/>}
    {error&&<p role="alert">{error}{away&&<button type="button" onClick={retry}>Retry loading {engineNames[engine]}</button>}{!away&&transport&&engines&&connection&&!connection.ready&&<button type="button" onClick={()=>{setError('');reconnect();}}>Try again</button>}</p>}
    {problem&&engine===6&&!changing&&<p role="status" className="sampler-problem">{samplerProblemText(problem,away)} {(problem==='card'||problem==='start')&&<button type="button" onClick={()=>void choose(6,true)}>Try again</button>}</p>}
    <Suspense fallback={<p role="status">Opening instrument…</p>}>{checking||changing?<p role="status">Connecting instrument…</p>
      : engine===7?<WavetableSynthEditor onDeviceEngineLoaded={loaded} key={`wavetable:${transport?.label}:${incoming?.revision??0}`} incoming={incoming?.sound} transport={editorTransport} away={away}/>
      : engine===6?<SamplerEditor transport={editorTransport} away={!!away} onPlaying={samplerPlays}/>
      : <PhysicalSynthEditor onDeviceEngineLoaded={loaded} advanced={engines} key={`physical:${transport?.label}:${incoming?.revision??0}`} incoming={incoming?.sound} transport={editorTransport} away={away}/>}</Suspense></>;
}
