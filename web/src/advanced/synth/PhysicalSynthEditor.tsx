import {DragField} from "../../components/DragField.tsx";
import {ModulationSources} from "./ModulationSources.tsx";
import {extensionWord,pairAM,pairRing,pairFeed,pairPoint,regeneration,sweepTarget,pairPitch,pairPan,pairWidth} from './modSpring.ts';
import {partnerAlone,panCentre,contourTarget} from "./modSpring.ts";
import {PartnerRatios} from "./PartnerRatios.tsx";
import {contourWord,contourRoutes,customBodyWord,bodyStart} from "./schema.ts";
import {ResonantBody} from './Resonance.tsx';
import {StringBlocks,type Part,type StringUi} from './StringBlocks.tsx';
import {cellOf,moveCell,routeCurve} from './physicalMatrixData.ts';
import {fxSourceIds,prunePhysicalMatrix} from './schema.ts';
import {PhysicalMatrix} from "./PhysicalMatrix.tsx";
import {MatrixButton,type ConnectionControlsData} from "./ModulationMatrix.tsx";
import {rackDragOffset,rackDrop,rackRouteCount} from './fxRouting.ts';
import type {SoundPreset} from './presetLibrary.ts';
import {AssetStorageSelector} from "./AssetStorageSelector.tsx";
import {physicalIndex} from "./physicalMatrixData.ts";
import {physicalOrder} from "./modulation.ts";
import {keySource} from "./modSpring.ts";
import {isTwelveEqual,pitchOffsetText} from "./pitchUnits.ts";
import {ratioWord,coarseTarget,coarseSpan,pitchCents,pitchTarget,pitchWords,routeInSettings,springPatch,springSettings,springSigned,springSource} from './modSpring.ts';
import {isPhysicalPreset,presetDraftKey} from './presetLibrary.ts';
import {PresetLibrary} from './PresetLibrary.tsx';
import {useAutosave} from '../../editor/useAutosave.ts';
import {writeStoredText} from '../../editor/autosave.ts';
import {storedPreset} from './presetLibrary.ts';
import {synthErrorMessage} from "./requestError.ts";
import {MonoControls} from './MonoControls.tsx';
import {useBoardGlide} from './useBoardGlide.ts';
import {type MonoConfig} from './mono.ts';
import {ModulationBudget,useBudgetNoticeExpiry} from './ModulationBudget.tsx';
import {physicalCost,dspAllows,dspRouteAllows,dspSourceContribution,dspLimitUs} from "./dspBudget.ts";
import {useEditHistory} from "./useEditHistory.ts";
import {samePhysicalSound} from "./physicalHistory.ts";
import {overBudget,silentText,useSilentSound} from "./overBudget.ts";
import {usePerformance,usePerformanceTempo,S as PerformanceSetting} from './performanceSchema.ts';
import {ControllerControls} from "./ControllerControls.tsx";
import {fractionPosition,detailBase,detailValue,physicalTargetCount,exciterEdits,exciterPatch,sendRoute,idleControl,parameterPatch,playingDepth,routeDepth,routePatch,routeRange} from "./physicalRoutes.ts";
import {depthWord,fromPhysical,keptRange,swings} from "./modulation.ts";
import {PerformanceRow} from './PerformanceRow.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { MidiTransport } from "../../midi/types.ts";
import { PhysicalSynthClient, type PhysicalState } from "./client.ts";
import {PhysicalPreview} from "./enginePreview.ts";
import {PreviewContext, PreviewValues, PreviewSource, PreviewExpression} from "./SynthVisualPreview.tsx";
import {startVisibleAnimation} from "../../animation.ts";
import {driveGlyphs,driveLocation,driveModel,driveShape,driveWords,locations,shapes} from "./stringDrive.ts";
import { SampleEditor } from "./SampleEditor.tsx";
import { ModSourceEditor } from "./ModSourceEditor.tsx";
import { modulationSeconds, modulationRate, fxPressureCell, pressureSmoothingPatch, fxSharedRow, fxShared, type FxRack, type SampleExciter, bowKind, exciterValues, exciterKind, exciterNames, type ExciterKind, materialChoices, strikerChoices, initialPreset, physicalParameters, physicalSources, physicalPresetFromUnknown, type PhysicalPreset } from "./schema.ts";
import "./PhysicalSynthEditor.css";
import "./WavetableSynthEditor.css"; // The Matrix and its curves, which both editors share.
import "./SynthIdentity.css";
import {targetingEscape} from "./modulationTargeting.ts";
import {KnobRoutes,RouteMenu,SourceMenu,dropDepth,useSourceDrag,bypassStore,withBypassed,type BypassEdit} from "./modulationGestures.tsx";
import {Knob,KnobValue,sourceColors,sourceShortNames,modulationCursor} from "./SynthControls.tsx";
import {depthParser,depthPercent,readoutParser,eitherParser,signedCents} from "./valueEntry.ts";
import {FxRackEditor} from "./FxRackEditor.tsx";
import {SynthHeader, ModulationToolbar, ExpressionPanel, SoundHistory, SoundSyncButtons, boardState, engineNames, historyKey, tiltDegrees} from "./SynthShell.tsx";

const previewParameterIds = Array.from({length:physicalTargetCount},(_,id)=>id);
const draftKey = "hexboard.physical.draft.v1";
type ExciterMode=ExciterKind|"sample";
const exciterModes=Object.keys(exciterValues) as ExciterKind[];
const strikerMaterials=strikerChoices.map(({name,hardness,resonance})=>({name,x:hardness,y:resonance}));
const stringMaterials=materialChoices.map(({name,stiffness,loss})=>({name,x:stiffness,y:loss}));
// Pitch is bipolar. A full route moves from centre to one end of the dial.
const pitchDepthText=(depth:number)=>signedCents(depth*pitchCents/65536);
const parsePitchDepth=eitherParser(readoutParser(pitchDepthText,-65536,65536),depthParser);

function PartnerNumber({label,value,change,disabled}:{label:string;value:number;change:(n:number)=>void;disabled:boolean}){
  const [draft,setDraft]=useState<string>();
  return <DragField value={value} min={1} max={16} disabled={disabled} onDrag={n=>change(Math.round(n))}><input type="number" min={1} max={16} step={1} aria-label={label} disabled={disabled}
    value={draft??value} onFocus={e=>e.currentTarget.select()} onChange={e=>{
      const {value,valueAsNumber,validity}=e.currentTarget;
      setDraft(value);
      if(value!==""&&validity.valid)change(valueAsNumber);
    }} onBlur={()=>setDraft(undefined)} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/></DragField>;
}

function readDraft(): PhysicalPreset | undefined {
  try { const raw = window.localStorage.getItem(draftKey); return raw ? physicalPresetFromUnknown(JSON.parse(raw)) : undefined; } catch { return undefined; }
}
const padSourceNames=["Vel","Press","Rel","X","Y","E1","L1","Stick","Exp","Spr","E2","L2","Key"];
const stringCorners=["Nylon","Glass","Wood","Ceramic"];
const wireMaterials=stringMaterials.filter(m=>!stringCorners.includes(m.name));
const padPositions=["top-left","top-right","bottom-left","bottom-right","upper-center"];
export function PhysicalSynthEditor({ transport,advanced=false,onDeviceEngineLoaded,away,incoming }: { transport?: MidiTransport;advanced?:boolean;onDeviceEngineLoaded?:(engine:2|7)=>void;away?:string;incoming?:SoundPreset }) {
  const performance=usePerformance(),performanceTempo=usePerformanceTempo();
  const [client, setClient] = useState<PhysicalSynthClient>();
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const retainedDraft = useRef(false);
  const {value:preset,set:setPreset,reset:resetPreset,replace:replacePreset,undo,redo,canUndo,canRedo,begin:beginEdit,end:endEdit} = useEditHistory<PhysicalPreset>(() => {const draft=incoming&&isPhysicalPreset(incoming)?incoming:readDraft();retainedDraft.current=!!draft;return draft??physicalPresetFromUnknown(initialPreset);},samePhysicalSound);
  const bypassEdit:BypassEdit={routes:preset.bypassed,update:change=>setPreset(x=>withBypassed(x,change))};
  const [matrixOpen,setMatrixOpen]=useState(false);
  const routeBypass=bypassStore(bypassEdit);
  const root = useRef<HTMLElement>(null);
  const [visual] = useState(() => new PhysicalPreview(preset));
  const name=preset.name;
  const namedPreset=useMemo(()=>({...preset,name}),[preset,name]);
  const [progress,setProgress]=useState<Progress>(),[operationLabel,setOperationLabel]=useState("Updating synth…");
  const progressRef=useRef<Progress|undefined>(undefined);
  const [device, setDevice] = useState<PhysicalState>(), [ready, setReady] = useState(false), [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(""), [failed, setFailed] = useState(false);
  const [semitones,setSemitones]=useState(true);
  const coarseDepthText=(depth:number)=>pitchOffsetText(depth*100*coarseSpan/65536,semitones);
  const pairDepthText=(depth:number)=>pitchOffsetText(depth*2400/65536,semitones);
  const parsePairDepth=eitherParser(readoutParser(pairDepthText,-65536,65536),depthParser);
  const parseCoarseDepth=eitherParser(readoutParser(coarseDepthText,-65536,65536),depthParser);
  const pitchDepthFormat=(id:number)=>id===35?pairDepthText:id===coarseTarget?coarseDepthText:(id===pitchTarget||id===pairPitch)?pitchDepthText:undefined;
  const [source, setSource] = useState(1);
  const [fxPreview,setFxPreview]=useState<FxRack>();
  const [budgetTarget,setBudgetTarget]=useState<number>();
  const [budgetFocus,setBudgetFocus]=useState<number>();
  const [budgetSource,setBudgetSource]=useState<number>();
  const [blockedTip,setBlockedTip]=useState<{x:number;y:number}>();
  const [unsaved,setUnsaved]=useState(false);
  const [sourceEditor,setSourceEditor]=useState<number>();

  const [motionReplay,setMotionReplay]=useState(0),[motionEnabled,setMotionEnabled]=useState(true);
  const [tool, setTool] = useState<"value" | "modulate">("value"), [locked, setLocked] = useState(false);
  const [routeMenu, setRouteMenu] = useState<{target:number;source:number;x:number;y:number}>(),[sourceMenu,setSourceMenu]=useState<{target:number;x:number;y:number}>();
  const edits = useRef(new Map<string, () => Promise<PhysicalState>>()), flushing = useRef(false), alive = useRef(true);
  const [sampleEditor,setSampleEditor]=useState(false);
  const [fxWaiting,setFxWaiting]=useState(false);
  const fxTimer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(()=>{clearTimeout(fxTimer.current);setFxWaiting(false);return ()=>clearTimeout(fxTimer.current);},[client]);
  useEffect(()=>{
    if(tool==="value"||sampleEditor)return;
    return targetingEscape(document,()=>{setTool("value");setLocked(false);setSourceEditor(undefined);setBlockedTip(undefined);});
  },[tool,sampleEditor]);
  useEffect(() => visual.configure(preset, !!client && ready, 0), [visual, preset, client, ready]);
  useEffect(() => startVisibleAnimation(root.current!, visual.advance), [visual]);
  // Each refusal or error flashes the status line (and the meter for the DSP budget).
  const [alerts, setAlerts] = useState(0), [budgetAlerts, setBudgetAlerts] = useState(0);
  const fail = (error: unknown) => {
    const message = synthErrorMessage(error);
    if (alive.current && message !== undefined) { setFailed(true); setMessage(message); setAlerts(n => n + 1); if (message.startsWith('DSP budget full')) setBudgetAlerts(n => n + 1); }
  };
  useAutosave(() => { try { writeStoredText(window.localStorage, draftKey, JSON.stringify({ ...preset, name: name.trim() || "Untitled" })); } catch { /* Save reports storage errors. */ } }, [preset, name]);
  useEffect(() => {
    let disposed = false, polling = false, statusPolling = true;
    let lastState: PhysicalState["state"] | undefined;
    // Each effect setup owns a fresh client: StrictMode cleans up and starts
    // effects again, and a closed client must never be reused after reconnect.
    const client = transport ? new PhysicalSynthClient(transport,value=>{if(!disposed){progressRef.current=value;setProgress(value);if(value)setFailed(false);}},advanced) : undefined;
    setClient(client);progressRef.current=undefined;setProgress(undefined);
    alive.current = true; setReady(false); silent.set(false); visual.setExpression(); visual.setController(); edits.current.clear(); flushing.current = false;
    if (!client) return () => { alive.current = false; };
    setSemitones(true);
    const readTuning=async()=>{
      if(!advanced||disposed)return;
      const grid=await client.readTuning();
      if(!disposed)setSemitones(isTwelveEqual(grid));
    };
    void client.read().then(state => {
      if (disposed) return;
      lastState = state.state; setDevice(state); if(retainedDraft.current&&state.state==="stopped"&&overBudget(preset))silent.set(true); if (!retainedDraft.current)resetPreset({...state.preset,name});
      setReady(true); setFailed(false);
      setMessage(retainedDraft.current ? "Draft retained. Preview draft to hear it, or load Pressure Sweep for the new pressure mapping." : "Connected. Play a key to see pressure move the pickup.");
    }).then(readTuning).catch(error => { if (!disposed) fail(error); }).finally(() => { statusPolling = false; });
    const poll = setInterval(() => { if(disposed||statusPolling||document.hidden||progressRef.current||flushing.current)return;statusPolling=true;void client.read().then(state => {
      if (disposed) return;
      setDevice(state); setReady(true);
      if (lastState !== state.state) {
        setFailed(false);
        setMessage(state.state === "playing" ? "Synth running. Play the keys." : state.state === "loading" ? "Preparing the instrument…" : "Synth stopped. Choose Start synth to play.");
      }
      lastState = state.state;
    }).then(readTuning).catch(error => { if (!disposed) fail(error); }).finally(() => { statusPolling = false; }); }, 2000);
    const expression = setInterval(() => {
      if (polling || disposed || document.hidden || progressRef.current) return; polling = true;
      void client.expression().then(value => { if (!disposed) visual.setExpression(value); }).catch(error => { if (!disposed) fail(error); }).finally(() => { polling = false; });
    }, 50);
    const flush = setInterval(() => {
      if (flushing.current || !edits.current.size) return; flushing.current = true;
      void (async () => {
        try {
          while (edits.current.size && !disposed) {
            const [key, update] = edits.current.entries().next().value!; edits.current.delete(key);
            const state = await update();
            if (!disposed) { setDevice(state); setFailed(false); setMessage("Sound updated in instrument RAM."); }
          }
        } catch (error) { if (!disposed) { edits.current.clear(); fail(error); } }
        finally { if (!disposed) flushing.current = false; }
      })();
    }, 100);
    return () => { disposed = true; alive.current = false; clearInterval(poll); clearInterval(expression); clearInterval(flush); edits.current.clear(); client.close(); };
  }, [transport, connectionAttempt]);
  const queue = (key: string, update: () => Promise<PhysicalState>) => { if (client && ready && !silent.now.current) edits.current.set(key, update); };
  const operation = async (run: () => Promise<PhysicalState>,label="Updating synth…") => {
    setOperationLabel(label);setFailed(false);setLoading(true);
    try { const state = await run(); if (alive.current) { setDevice(state); setFailed(false); setMessage(state.state === "loading" ? "Preparing the instrument…" : "Sound updated in instrument RAM."); } return true; }
    catch (error) { fail(error); return false; } finally { if (alive.current) setLoading(false); }
  };
  // Silent: the board cannot play this sound yet, so nothing is sent to it.
  const silence=()=>operation(async()=>{await client!.stopAndWait();return client!.status();},"Opening the sound…");
  const open=async(value:PhysicalPreset)=>{
    retainedDraft.current=true;edits.current.clear();clearTimeout(fxTimer.current);setFxWaiting(false);setRouteMenu(undefined);
    while(flushing.current&&alive.current)await new Promise(r=>setTimeout(r,10));
    if(!await silence())throw Error('The HexBoard could not stop its synth.');
    silent.set(true);resetPreset(storedPreset(value) as PhysicalPreset);
  };
  const apply = async (value: PhysicalPreset) => {
    retainedDraft.current = true; edits.current.clear(); clearTimeout(fxTimer.current);setFxWaiting(false); setRouteMenu(undefined);
    while(flushing.current&&alive.current)await new Promise(r=>setTimeout(r,10));
    if(client&&ready&&!silent.now.current&&!(await operation(()=>client.load(value,false))))throw Error('The HexBoard could not load this sound.');
    resetPreset(storedPreset(value) as PhysicalPreset);
  };
  const restoreHistory=(direction:"undo"|"redo")=>{
    if(busy||sampleEditor)return;
    const next=direction==="undo"?undo():redo();if(!next)return;
    retainedDraft.current=true;edits.current.clear();clearTimeout(fxTimer.current);setFxWaiting(false);
    setTool("value");setLocked(false);setRouteMenu(undefined);setSourceEditor(undefined);setBlockedTip(undefined);
    if(silent.now.current)return;
    if(client&&ready&&overBudget(next)){void silence().then(ok=>{if(ok)silent.set(true);});return;}
    if(client&&ready)void operation(async()=>{
      // Let an already-issued edit finish before restoring the entire RAM draft.
      while(flushing.current&&alive.current)await new Promise(resolve=>setTimeout(resolve,20));
      if(!alive.current)throw Error("Synth editor closed.");
      await client.apply({...next,name:next.name.trim()||"Untitled"});
      return client.read();
    },direction==="undo"?"Undoing sound edit…":"Redoing sound edit…");
  };
  useEffect(()=>{
    const finish=()=>endEdit();
    window.addEventListener("pointerup",finish);window.addEventListener("pointercancel",finish);
    window.addEventListener("keyup",finish);window.addEventListener("blur",finish);
    return()=>{window.removeEventListener("pointerup",finish);window.removeEventListener("pointercancel",finish);window.removeEventListener("keyup",finish);window.removeEventListener("blur",finish);};
  },[endEdit]);
  const admit=(next:PhysicalPreset)=>{if(dspAllows(preset,next))return true;setMessage("DSP budget full · reduce an effect, Drive, Pin or modulation first.");setFailed(true);setAlerts(n=>n+1);setBudgetAlerts(n=>n+1);return false;};
  useBoardGlide(client,!!advanced&&ready&&device?.instrument===2,mono=>{if(!edits.current.size&&!flushing.current)setPreset(p=>JSON.stringify(p.mono??{flags:0,glideMs:0})===JSON.stringify(mono)?p:{...p,mono});});
  const setMono=(mono:MonoConfig)=>{
    const next={...preset,mono};if(!admit(next))return;
    if((mono.flags&3)!==((preset.mono?.flags??0)&3)&&!silent.now.current){void apply(next).catch(fail);return;}
    retainedDraft.current=true;setPreset(p=>({...p,mono}));queue('mono',()=>client!.monoSettings(mono).then(()=>client!.status()));
  };
  const setEffects=(effects:FxRack)=>{
    if(!admit({...preset,effects}))return;
    retainedDraft.current=true;setPreset(p=>({...p,effects}));
    clearTimeout(fxTimer.current);edits.current.delete("fx");
    setFxWaiting(Boolean(client&&ready));
    fxTimer.current=setTimeout(()=>{setFxWaiting(false);queue("fx",()=>client!.effects(effects));},1000);
  };
  const setRackControls=(effects:FxRack)=>{
    if(!admit({...preset,effects}))return;
    retainedDraft.current=true;setPreset(p=>({...p,effects}));
    if(fxWaiting)setEffects(effects);else queue("fx",()=>client!.effects(effects));
  };
  const applySample=async(sample:SampleExciter,preview=false)=>{
    sample={...sample,direct:preset.parameters[32]};
    const next=exciterPatch(preset,0,sample);
    if(!admit(next))throw Error("DSP budget full. Reduce the rack or string processing before loading this sample.");
    retainedDraft.current=true;edits.current.delete("p21");setOperationLabel("Loading sample…");setFailed(false);setLoading(true);
    setPreset(p=>exciterPatch(p,0,{...sample,direct:p.parameters[32]}));
    try{if(client&&ready&&!silent.now.current){if(preview){for(const [key,send] of exciterEdits(preset,next))if(key!=="sample")await send(client);await client.setSample(sample);await client.previewSample();}else{edits.current.clear();clearTimeout(fxTimer.current);setFxWaiting(false);await client.load(next);}setDevice(await client.read());setFailed(false);}else if(preview)throw Error(silent.now.current?"Bring the sound within the DSP budget to preview through the string.":"Connect Advanced to preview through the string.");}
    catch(error){fail(error);throw error;}finally{setLoading(false);}
  };
  const chooseExciter=(mode:ExciterMode)=>{
    if(mode==="sample"&&!preset.sample.frames.length){setSampleEditor(true);return;}
    const value=mode==="sample"?0:exciterValues[mode],sample={...preset.sample,enabled:mode==="sample"};
    const next=exciterPatch(preset,value,sample);
    if(!admit(next))return;
    retainedDraft.current=true;setPreset(()=>next);setRouteMenu(undefined);
    // An edit still waiting under the same key would keep its earlier place.
    for(const [key,send] of exciterEdits(preset,next)){edits.current.delete(key);queue(key,()=>send(client!));}
  };
  // A material is one undoable edit of the two pad coordinates. The
  // current connections and any unrelated edits stay in the sound.
  const setMaterial=(xId:number,yId:number,x:number,y:number)=>{
    const next=parameterPatch(parameterPatch(preset,xId,x),yId,y);
    if(!admit(next))return;
    retainedDraft.current=true;
    setPreset(p=>parameterPatch(parameterPatch(p,xId,x),yId,y));
    queue(`p${xId}`,()=>client!.parameter(xId,x));
    queue(`p${yId}`,()=>client!.parameter(yId,y));
  };
  const materialMenu=(label:string,xId:number,yId:number,choices:typeof stringMaterials)=>{
    const selected=choices.find(c=>c.x===preset.parameters[xId]&&c.y===preset.parameters[yId]);
    return <label className="material-choice">{label}
      <select aria-label={label+" material preset"} value={selected?.name??""} onChange={e=>{
        const choice=choices.find(c=>c.name===e.target.value);
        if(choice)setMaterial(xId,yId,choice.x,choice.y);
      }}>
        <option value="" disabled>Custom</option>
        {choices.map(c=><option key={c.name} value={c.name}>{c.name}</option>)}
      </select>
    </label>;
  };
  const setBody=(index:number,value:number)=>{
    const values=preset.effects.values.map(row=>[...row]);values[4][index]=Math.round(value);
    const effects={...preset.effects,values};if(!admit({...preset,effects}))return;retainedDraft.current=true;setPreset(p=>({...p,effects}));
    // Share the rack transaction, keeping a pending order change and its cooldown.
    if(fxWaiting)setEffects(effects);else queue("fx",()=>client!.effects(effects));
  };
  const setParameter = (id: number, value: number) => {
    if(id>=pairAM){setModSetting(extensionWord(id),detailValue(id,value));if(id===sweepTarget&&node<7)setModSetting(pitchWords.touchNode,7);return;}
    if(id===contourTarget){setModSetting(contourWord,value);return;}
    if(id>=39){setBody(id-39,detailValue(id,value));return;}
    if(id>=35){setModSetting(pitchWords.partnerTune+id-35,detailValue(id,value));return;}
    if(id===coarseTarget){setModSetting(pitchWords.coarse,value);return;}
    if(id===pitchTarget){setModSetting(pitchWords.pitch,value);return;}
    if(!admit(parameterPatch(preset,id,value)))return;
    retainedDraft.current = true;
    setPreset(p => ({ ...p, sample:id===32?{...p.sample,direct:value}:p.sample, parameters: p.parameters.map((v, i) => i === id ? value : v) }));
    queue(`p${id}`, () => client!.parameter(id, value));
  };
  const changeMatrix=(matrix:number[])=>{
    if(!admit({...preset,matrix}))return false;
    retainedDraft.current=true;
    setPreset(p=>({...p,matrix}));
    queue("matrix",()=>client!.setMatrix(matrix));
    return true;
  };
  useEffect(()=>{
    const next=prunePhysicalMatrix(preset);
    if(next&&next!==preset.matrix)changeMatrix(next);
  },[preset]);
  // A connection's depth; its range stays unless one is given (modulation.ts).
  const setRoute = (id: number, which: number, value: number, preflighted=false, range=routeRange(preset,id,which), base=preset) => {
    const next=routePatch(base,id,which,value,range);
    if(!preflighted&&value!==0&&!dspAllows(base,next))return base;
    retainedDraft.current = true;
    // Pitch's routes, every Mod Spring route and the second envelope's and LFO's are words in the settings block, their ranges in others.
    if(routeInSettings(id,which)){
      const before=base.modulation.settings,after=next.modulation.settings,changed=after.flatMap((v,i)=>v===before[i]?[]:[i]);
      setPreset(p=>({...p,modulation:routePatch(p,id,which,value,range).modulation}));
      for(const word of changed)queue(`ms${word}`,()=>client!.modSetting(word,after[word]));
      return next;
    }
    setPreset(p=>routePatch(p,id,which,value,range));
    const word=depthWord(value,range);
    queue(`r${id}:${which}`,()=>sendRoute(client!,id,which,word));
    return next;
  };

  const setModSetting=(id:number,value:number,preflighted=false)=>{
    const next={...preset,modulation:{...preset.modulation,settings:preset.modulation.settings.map((v,i)=>i===id?value:v)}};if(!preflighted&&!admit(next))return;
    retainedDraft.current=true;setPreset(p=>({...p,modulation:{...p.modulation,settings:p.modulation.settings.map((v,i)=>i===id?value:v)}}));
    queue(`ms${id}`,()=>client!.modSetting(id,value));
  };
  const activity=failed?undefined:progress??(loading?{label:operationLabel}:device?.state==="loading"?{label:"Starting synth…"}:undefined);
  const busy = loading || (!failed&&device?.state === "loading") || Boolean(progress);
  const modes=preset.modulation.settings;
  const node=modes[pitchWords.touchNode], interval=modes[pitchWords.partner], sensor=modes[pitchWords.pickup];
  const details=client?.supportsStringDetails!==false, extended=client?.supportsDetailRoutes!==false;
  const expanded=client?.supportsPartnerControls!==false, positioned=client?.supportsIndependentTuning!==false;
  const follows=!modes[partnerAlone];
  const numerator=interval>=256?(interval>>4&15)+1:interval===2?3:interval===3?2:1;
  const denominator=interval>=256?(interval&15)+1:interval===2?2:1;
  const setRatio=(n:number,d:number)=>setModSetting(pitchWords.partner,ratioWord(n,d));
  const bow=bowKind(preset.parameters[21]),bowMode=bow!=="strike";
  const exciter:ExciterMode=!bowMode&&preset.sample.enabled?"sample":exciterKind(preset.parameters[21]);
  const exciterLabel=exciter==="sample"?"Sample":exciterNames[exciter];
  const showBowPad=bowMode;
  const pick=exciter==="plectrum",brush=exciter==="brush";
  const sustained=exciter==="reed"||exciter==="jet"||exciter==="ebow";
  const gesture=exciter==="reed"?["Breath","Embouchure"]:exciter==="jet"?["Breath","Overblow"]:
    exciter==="ebow"?["Level","Upper partials"]:exciter==="tremolo"?["Depth","Rate"]:undefined;
  const exciterHint=sustained?`Feedback starts at 40% and increases toward the right. Route Env 1 to ${gesture?.[1]} for a rough attack that settles.`:
    !bowMode&&exciter!=="sample"?"Choose a named corner or drag to change striker hardness and resonance.":exciter==="tremolo"?"Rate sets the spacing between strokes. Add Rate drift to loosen the rhythm.":pick?"The pick pushes until it slips free. Travel speed applies to the next note. Try 60% stiffness and 50% speed.":brush?"Bristles keep flicking the string while you hold a note. Try 60% stiffness and sweep Density.":bow==="natural"?"Pressure moves from airy to raucous; speed sets loudness, and a slow bow bites harder.":bowMode?"Pressure controls force; speed moves from creaking drag through singing to scrape.":"Direct blends the recording with the string.";
  const exciterCorners=exciter==="reed"?["Open","Growl","Air","Pinched"]:exciter==="jet"?["Flute","Overblow","Air","Whistle"]:exciter==="ebow"?["Full","Rasp","Soft","Glass"]:exciter==="tremolo"?["Deep","Rush","Light","Quick"]:pick?["Firm","Snap","Soft","Quick"]:brush?["Ticks","Rush","Sparse","Soft"]:showBowPad?["Grip","Scrape","Slip","Glide"]:["Wood","Steel","Rubber","Plastic","Glass"];
  const contactName=(id:number)=>{
    if(id===4)return exciterLabel+" position";
    if(gesture && (id===22||id===23))return gesture[id-22];
    if(gesture && id===28)return exciter==="tremolo"?"Rate drift":"Color drift";
    if(id===22)return pick?"Pick stiffness":brush?"Bristle stiffness":undefined;
    if(id===23)return pick?"Travel speed":brush?"Density":undefined;
    if(id===28&&bowMode)return pick?"Travel drift":brush?"Density drift":"Bow texture";
  };
  const contact=Math.round(preset.parameters[8]*4/65535),marbleMode=contact===4;
  const model=driveModel(preset.parameters[27]),stage=driveLocation(model),shape=driveShape(model);
  const position = (id: number) => 30 + (0.05 + 0.9 * preset.parameters[id] / 65535) * 540;
  const dragPosition = (event: React.PointerEvent<SVGGElement>, id: number) => {
    if (busy) return;
    const svg = event.currentTarget.ownerSVGElement!;
    const transform = svg.getScreenCTM(); if (!transform) return;
    const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const x = point.matrixTransform(transform.inverse()).x;
    setParameter(id, Math.round(Math.max(0, Math.min(1, ((x - 30) / 540 - .05) / .9)) * 65535));
  };
  const handleProps=(id:number,label:string)=>({role:"slider",tabIndex:busy?-1:0,"aria-label":label,"aria-valuemin":5,"aria-valuemax":95,"aria-valuenow":Math.round(5+90*preset.parameters[id]/65535),"aria-disabled":busy,
    onPointerDown:(event:React.PointerEvent<SVGGElement>)=>{if(!busy){event.currentTarget.setPointerCapture(event.pointerId);dragPosition(event,id);}},
    onPointerMove:(event:React.PointerEvent<SVGGElement>)=>{if(event.currentTarget.hasPointerCapture(event.pointerId))dragPosition(event,id);},
    onKeyDown:(event:React.KeyboardEvent<SVGGElement>)=>{if(!busy&&["ArrowLeft","ArrowRight","Home","End"].includes(event.key)){event.preventDefault();const step=event.shiftKey?6554:1311;setParameter(id,event.key==="Home"?0:event.key==="End"?65535:Math.max(0,Math.min(65535,preset.parameters[id]+(event.key==="ArrowRight"?step:-step))));}}});
  const characterPad=(label:string,xId:number,yId:number,xLabel:string,yLabel:string,
    corners:string[],materials:typeof stringMaterials,invert:boolean)=>{
    const x=preset.parameters[xId],y=preset.parameters[yId];
    const top=(v:number)=>100*(invert?1-v:v);
    const move=(e:React.PointerEvent<HTMLDivElement>)=>{
      const box=e.currentTarget.getBoundingClientRect();
      const word=(v:number)=>Math.round(Math.max(0,Math.min(1,v))*65535);
      const vertical=(e.clientY-box.top)/box.height;
      setMaterial(xId,yId,word((e.clientX-box.left)/box.width),word(invert?1-vertical:vertical));
    };
    return <div className="material-body">
      <div className="material-pad character-pad">
        <div className="pad-drag" title={xId===6?"Choose a corner or drag to change stiffness and loss.":exciterHint} role="slider" tabIndex={busy?-1:0} aria-label={label}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x/65535*100)}
          aria-valuetext={`${Math.round(x/65535*100)} percent ${xLabel}, ${Math.round(y/65535*100)} percent ${yLabel}`}
          onPointerDown={e=>{if(!busy){e.currentTarget.setPointerCapture(e.pointerId);move(e);}}}
          onPointerMove={e=>{if(!busy&&e.currentTarget.hasPointerCapture(e.pointerId))move(e);}}
          onKeyDown={e=>{
            if(busy||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
            e.preventDefault();
            const horizontal=e.key==="ArrowLeft"||e.key==="ArrowRight";
            const positive=horizontal?e.key==="ArrowRight":(e.key==="ArrowUp")===invert;
            setParameter(horizontal?xId:yId,Math.max(0,Math.min(65535,(horizontal?x:y)+(positive?1:-1)*(e.shiftKey?6554:1311))));
          }}/>
        {sustained&&xId===23&&<span aria-hidden="true" className="feedback-zone"/>}
        {corners.map((name,i)=>{
          const choice=materials.find(m=>m.name===name);
          const cx=choice?.x??(i%2?65535:0),cy=choice?.y??((i<2)===invert?65535:0);
          return <button key={name} type="button" className={"pad-corner "+padPositions[i]}
            aria-label={label+" · "+name} aria-pressed={x===cx&&y===cy}
            onClick={()=>setMaterial(xId,yId,cx,cy)}>{name}</button>;
        })}
        <span className="pad-axis-x">{xLabel}</span><span className="pad-axis-y">{yLabel}</span>
        <span className="material-dot" style={{left:x/65535*100+"%",top:top(y/65535)+"%"}}/>
        <PreviewValues ids={[xId,yId]}>{([a,b])=><span className="material-live-dot" aria-hidden="true"
          style={{left:a*100+"%",top:top(b)+"%"}}/>}</PreviewValues>
      </div>
    </div>;
  };
  const budget=physicalCost(preset);
  const silent=useSilentSound(preset,budget.fits,busy||!client||!ready,()=>operation(async()=>{await client!.load({...preset,name},false);return client!.start();},"Starting synth…"));
  useBudgetNoticeExpiry(message,budget.us,budgetAlerts,()=>{setMessage('');setFailed(false);});
  const previewTarget=budgetTarget??budgetFocus;
  const budgetProjection=fxPreview?physicalCost({...preset,effects:fxPreview}):budgetSource===undefined&&previewTarget!==undefined?physicalCost(tool==="modulate"?routePatch(preset,previewTarget,source,2):parameterPatch(preset,previewTarget,preset.parameters[previewTarget]||65535)):undefined;
  const performanceGated=(id:number)=>[26,28,29].includes(id)&&preset.parameters[id]===0&&!Array.from({length:physicalSources.length},(_,source)=>routeDepth(preset,id,source)).some(Boolean)&&!dspAllows(preset,parameterPatch(preset,id,65535));
  /** Whether a source can reach a knob, and why not when it cannot. */
  const keyTracking=client?.supportsKeyTracking!==false;
  const shapeEnabled=client?.supportsShapes!==false;
  const targetState=(id:number,src:number)=>{
    const sampleGate=performanceGated(id), unavailable = ((id===sweepTarget||id===pairPitch)&&client?.supportsIndependentTuning===false)||(id===pairPan&&client?.supportsPartnerPan===false)||(id===pairWidth&&client?.supportsPartnerWidth===false)||(id>=pairAM&&!expanded)||(id===contourTarget&&!shapeEnabled)||(id===coarseTarget&&client?.supportsCoarse===false)||sampleGate || ([30,35,36,37,pairAM,pairRing,pairFeed,pairPoint,pairPitch,pairPan].includes(id)&&!interval) || (id===32&&(bowMode||!preset.sample.enabled));
    const modulatable = (src!==keySource||keyTracking) && (id<35||extended) && (id===contourTarget?client?.supportsContourRoutes!==false:id<39||id>=pairAM||fxSourceIds.includes(src)) && (id!==pairPan||client?.supportsPanRoutes!==false) && !unavailable && ![8,21,27,31].includes(id) && (id!==7 || (src>=5&&src!==springSource) || client?.supportsVolumeRoutes!==false);
    const full=modulatable&&!dspRouteAllows(preset,id,src);
    return {sampleGate,unavailable,modulatable,full};
  };
  // The knob menu and matrix edit the same connections, including routes
  // held in the sound while bypassed and depth words kept with Pitch. One
  // whose knob is out of use waits with it, unlisted.
  const voiceConnection=(target:number,source:number):ConnectionControlsData|undefined=>{
    if(idleControl(preset,target))return;
    const active=routeDepth(preset,target,source),depth=active||routeBypass.depth(target,source);
    if(!depth)return;
    const range=active?routeRange(preset,target,source):routeBypass.range(target,source);
    const edit=(next:number,reading=range)=>{
      if(active)setRoute(target,source,next,false,reading);
      else routeBypass.set(target,source,next,reading);
    };
    return {
      destination:(target>=39&&target<contourTarget?"Body · ":"")+(contactName(target)??parameterFor(target).name),
      source:fromPhysical(source),depth,range,text:(pitchDepthFormat(target)??depthPercent)(depth),bypassed:!active,
      remove:()=>edit(0),setDepth:edit,setRange:r=>edit(depth,r),
      toggle:()=>{
        if(active){setRoute(target,source,0);routeBypass.set(target,source,depth,range);}
        else if(admit(routePatch(preset,target,source,depth,range))){
          setRoute(target,source,depth,true,range);routeBypass.set(target,source,0);
        }
      },
      swaps:physicalOrder.flatMap(id=>id!==source&&targetState(target,id).modulatable&&!routeDepth(preset,target,id)&&!routeBypass.depth(target,id)?[{id,label:physicalSources[id]}]:[]),
      setSource:next=>{
        if(!active)routeBypass.move(target,source,next);
        else{
          const kept=keptRange(fromPhysical(next),range);
          const cleared=routePatch(preset,target,source,0);
          if(!admit(routePatch(cleared,target,next,depth,kept)))return false;
          // Both ranges can share a settings word. Send the combined edit.
          setRoute(target,source,0,true);
          setRoute(target,next,depth,true,kept,cleared);
        }
        if(preset.matrix)changeMatrix(moveCell(preset.matrix,cellOf(target,source),cellOf(target,next)));
        if(routeMenu)setRouteMenu({...routeMenu,source:next});
      }
    };
  };
  const dropRoute=(id:number,src:number)=>{if(id>=rackDragOffset){const rack=rackDrop(preset.effects,id,src,dropDepth);if(rack!==preset.effects&&dspAllows(preset,{...preset,effects:rack}))setRackControls(rack);return;}const t=targetState(id,src);if(!t.modulatable||t.full)return;if(!routeDepth(preset,id,src))setRoute(id,src,dropDepth);};
  const {drag,bind:dragBind,dragged}=useSourceDrag(dropRoute);
  const highlight=drag?.source??budgetSource;
  const movesBoth=interval&&follows?"Moves both strings while Partner follows String":"Moves the main string";
  const pitchControl={id:pitchTarget,name:"String Fine",label:"Fine",describe:(v:number)=>signedCents(pitchCents*springSigned(v)),behavior:movesBoth};
  const coarseControl={id:coarseTarget,name:"String Offset",label:"Offset",describe:(v:number)=>pitchOffsetText((v-coarseSpan)*100,semitones),behavior:movesBoth};
  const detailControls=["Partner Offset","Balance","Pair tone","Surface","Mix","Tune","Morph","Decay","Contour","AM","Pair ring","Feed","Feed point","Hold","Position","Partner Fine","Pan","Partner Width"].map((name,index)=>{
    const id=35+index;
    const tip=({
      [pairAM]:"Partner modulates the output at audio rate",
      [pairRing]:"How long the Partner rings",
      [pairFeed]:"Send the exciter directly to the Partner",
      [pairPoint]:"Where Feed excites the Partner, from the end toward the middle",
      [regeneration]:"Return energy while a key or sustain pedal is held. Full freezes the vibration.",
      35:"Moves the Partner only, up to two octaves either way",
      [pairPitch]:"Moves the Partner only, up to 200 cents either way",
      [pairPan]:"Right puts Partner on the right and String on the left. Left swaps them.",
      [pairWidth]:"Spreads the Partner across left and right. String's own width is Stereo width in Pickups.",
      [sweepTarget]:"Where the finger rests, from the 2nd to the 8th harmonic. The fractions jump to exact spots."
    } as Record<number,string>)[id];
    return {id,name,...(name.startsWith("Partner ")?{label:name.slice(8)}:{}),behavior:tip??(id===contourTarget?"Bends upper partials while holding the fundamental":id>=39&&id<contourTarget?"Shared body":"Per string"),describe:(word:number)=>{
      const value=detailValue(id,word);
      switch(id){
        case pairPitch:return pitchControl.describe(word);
        case pairPan:return value===panCentre?"Center":`Pair ${value>panCentre?"R":"L"} ${Math.abs(value-panCentre)}%`;
        case sweepTarget:return (2+6*word/65535).toFixed(2)+"×";
        case regeneration:if(word===65535)return "Freeze";return Math.round(word*100/65535)+"%";
        case 35:return pitchOffsetText(value-2400,semitones);
        case 36:return value===50?"Equal":value<50?"Main "+(100-2*value)+"%":"Pair "+(2*value-100)+"%";
        case 37:return value+"%";
        case 38:return value>100?"Felt "+(value-100)+"%":value?"Buzz "+value+"%":"Clean";
        case 39:return word?Math.round(word*100/65535)+"%":"Off";
        case 40:return ((1-value/32768)*12).toFixed(1)+" st";
        case 42:return (.1*2**(word/11500)).toFixed(2)+" s";
        default:return Math.round(word*100/65535)+"%";
      }
    }};
  });
  const parameterFor=(id:number)=>id>=35?detailControls[id-35]:id===coarseTarget?coarseControl:id===pitchTarget?pitchControl:physicalParameters[id];
  const control = (id: number) => {
    const shortNames=[1,2,6,12,22,23,contourTarget].includes(id)?padSourceNames:sourceShortNames;
    const coarse=id===coarseTarget,format=pitchDepthFormat(id);
    const base=id>=35?detailBase(preset,id):coarse?preset.modulation.settings[pitchWords.coarse]:id===pitchTarget?preset.modulation.settings[pitchWords.pitch]:preset.parameters[id];
    const original = parameterFor(id),name=contactName(id);
    const p=name?{...original,name,...(pick&&id===23?{strike:true}:{}),
      ...(exciter==="tremolo"&&id===23?{describe:(v:number)=>(4+16*v/65535).toFixed(1)+" strokes/s"}:{}),
      ...(brush&&id===23?{describe:(v:number)=>Math.round(15*40**(v/65535))+" bristles/s"}:{})}:original;
    const {sampleGate,unavailable,modulatable,full}=targetState(id,source);
    const routes = physicalSources.map((label, i) => ({ label:String(label), i, range:routeRange(preset,id,i), bipolar:swings(routeRange(preset,id,i),i===3||i===4||i===7||i===springSource||(i===6&&!preset.modulation.settings[14])||(i===11&&!preset.modulation.settings[pitchWords.secondMod+14])), depth:routeDepth(preset,id,i) })).filter(r => r.depth !== 0);
    const blocked=tool==="modulate"&&id>=35&&!modulatable;
    const routeFull=tool==="modulate"&&full;
    const modulating = tool === "modulate" && modulatable;
    const value = modulating ? routeDepth(preset,id,source) : base;
    const dropState=drag?(()=>{const t=targetState(id,drag.source);return t.modulatable&&!t.full?"ok":"blocked";})():undefined;
    const alternate=tool==="value"&&modulatable&&!full?{value:routeDepth(preset,id,source),onChange:(d:number)=>setRoute(id,source,d)}:undefined;
    const menu=(i:number,x:number,y:number)=>setRouteMenu({target:id,source:i,x,y});
    return <div className="physical-control" key={id} data-mod-target={id} data-drop={dropState} data-drop-hover={drag?.target===id||undefined} data-source-route={highlight===undefined?undefined:routes.some(r=>r.i===highlight)?"yes":targetState(id,highlight).modulatable?"no":"unavailable"} data-unavailable={unavailable||undefined} data-modulatable={modulatable} data-route-full={routeFull||undefined} title={id===contourTarget&&client?.supportsContourRoutes===false?"Update firmware to modulate Contour":id===pairPan&&client?.supportsPartnerPan===false?"Update firmware to pan the strings apart":id===pairWidth&&client?.supportsPartnerWidth===false?"Update firmware to widen the Partner":id===pairPan&&client?.supportsPanRoutes===false?"Update firmware to modulate Pan":blocked&&id>=39&&id<contourTarget?"Choose a shared FX source":routeFull?"DSP budget full · reduce another feature":unavailable?[30,35,36,37,pairAM,pairRing,pairFeed,pairPoint,pairPitch,pairPan,pairWidth].includes(id)?"Choose a Partner interval":coarse?"Update Advanced firmware for Coarse tuning":sampleGate?"DSP budget full · reduce another feature":"Available with Strike":id===7?"Each note's volume, before the effects. Any source can move it.":undefined} onPointerEnter={()=>{if(modulatable){setBudgetTarget(id);setBudgetSource(undefined);}}} onFocusCapture={()=>{if(modulatable){setBudgetFocus(id);setBudgetSource(undefined);}}} onBlurCapture={()=>setBudgetFocus(undefined)} onPointerMove={e=>{if(routeFull)setBlockedTip({x:e.clientX+16,y:e.clientY+18});}} onPointerLeave={()=>{setBlockedTip(undefined);setBudgetTarget(undefined);}}>
      <strong>{"label" in p?p.label:p.name}</strong>
      <PreviewValues ids={[id]}>{([effective]) => <><div className="knob-wrap">
        {id===32?<input key={modulating?`route-${source}`:"value"} className="sample-direct-slider" type="range" aria-label={modulating?`${physicalSources[source]} to ${p.name}`:p.name} min={modulating?-65536:0} max={modulating?65536:65535} step="1" value={value} disabled={busy||unavailable||blocked||routeFull} onChange={e=>modulating?setRoute(id,source,Number(e.target.value)):setParameter(id,Number(e.target.value))} onPointerUp={()=>{if(modulating&&!locked)setTool("value");}} onKeyUp={()=>{if(modulating&&!locked)setTool("value");}}/>:<Knob key={modulating?`route-${source}`:"value"} label={modulating ? `${physicalSources[source]} to ${p.name}` : p.name} value={value} min={modulating ? -65536 : 0} max={modulating ? 65536 : coarse ? 2*coarseSpan : 65535} keyStep={coarse&&!modulating?1:undefined} neutral={!modulating&&coarse?coarseSpan:!modulating && id === 7 ? 21845 : !modulating && [pitchTarget,pairPitch,pairPan,35,36,37,38,40,pairRing].includes(id) ? 32768 : undefined} disabled={busy || unavailable || blocked || routeFull} baseValue={coarse?base*65535/(2*coarseSpan):base} effectiveValue={effective} routeScale={format||id===38||id===pairPan ? .5 : 1} routeText={format} routes={routes} onRouteDepth={(i,d)=>setRoute(id,i,d)} onRouteMenu={menu} alternate={alternate} onSourceMenu={tool==="value"?(x,y)=>{setRouteMenu(undefined);setSourceMenu({target:id,x,y});}:undefined}
          onChange={v => modulating ? setRoute(id, source, Math.round(v)) : setParameter(id, Math.round(v))} onRelease={() => { if (modulating&&!locked) setTool("value"); }} />}
      </div>
      <KnobValue label={modulating?`${physicalSources[source]} to ${p.name}`:p.name} title={`${"strike" in p ? "Next strike" : "Live"}: ${p.describe(Math.round(effective*(coarse?2*coarseSpan:65535)))}`}
        text={modulating ? (format??depthPercent)(value) : [4,5,14,18,19].includes(id)?p.describe(value).split(" ")[0]:p.describe(value)}
        parse={modulating ? (id===35?parsePairDepth:coarse?parseCoarseDepth:(id===pitchTarget||id===pairPitch)?parsePitchDepth:depthParser) : readoutParser(p.describe,0,coarse?2*coarseSpan:65535)} disabled={busy||unavailable||blocked||routeFull}
        onCommit={v => { if (!modulating) { setParameter(id, v); return; } setRoute(id, source, v); if (!locked) setTool("value"); }}/></>}</PreviewValues>
      <KnobRoutes format={format} routes={[...routes.map(r=>({i:r.i,curve:preset.matrix?routeCurve(preset.matrix,cellOf(id,r.i)):0,short:shortNames[r.i],label:r.label,color:sourceColors[r.i],depth:r.depth,range:r.range})),...physicalSources.flatMap((label,i)=>!routeDepth(preset,id,i)&&routeBypass.depth(id,i)?[{i,short:shortNames[i],label:String(label),color:sourceColors[i],depth:routeBypass.depth(id,i),range:routeBypass.range(id,i),bypassed:true}]:[])]} target={p.name} prefer={source} disabled={busy} onDepth={(i,d)=>{if(routeBypass.depth(id,i))routeBypass.set(id,i,d);else setRoute(id,i,d);}} onMenu={menu}/>

    </div>;
  };

  const writeShape=(words:number[],enabled:boolean)=>{
    const settings=[...modes];
    if(words.length)settings.splice(bodyStart,32,...words);
    settings[customBodyWord]=+enabled;
    retainedDraft.current=true;
    setPreset(p=>({...p,modulation:{...p.modulation,settings}}));
    // Populate the modes before switching from factory to custom.
    for(let i=bodyStart;i<contourRoutes;i++)if(settings[i]!==modes[i])
      queue('ms'+i,()=>client!.modSetting(i,settings[i]));
    if(settings[customBodyWord]!==modes[customBodyWord]){
      edits.current.delete('ms'+customBodyWord);
      queue('ms'+customBodyWord,()=>client!.modSetting(customBodyWord,+enabled));
    }
  };
  const bodyPanel=<ResonantBody settings={modes} write={writeShape} available={shapeEnabled} client={client} values={preset.effects.values[4]} edit={setBody} busy={busy} controls={[39,40,41,42].map(control)}/>;
  const driveControls=<div className="drive-controls">
        <div className="source-tabs drive-characters" role="group" aria-label="Drive location">
          {locations.map((name,i)=><button key={name} type="button" aria-pressed={stage===i} disabled={busy}
            onClick={()=>setParameter(27,driveWords[i*3+(shape>2&&i!==1?0:shape)])}>{name}</button>)}
        </div>
        <div className="source-tabs drive-shapes" role="group" aria-label="Saturation character">
          {shapes.slice(0,stage===1?6:3).map((name,i)=><button type="button" key={name} disabled={busy}
            aria-pressed={i===shape} onClick={()=>setParameter(27,driveWords[stage*3+i])}>
            <svg viewBox="0 0 48 28" aria-hidden="true"><path d="M0 14H48 M24 0V28" opacity=".2"/><path d={driveGlyphs[stage*3+i]}/></svg>{name}
          </button>)}
        </div>
      </div>;
  const exciterSelect=<select className="exciter-mode" aria-label="Exciter" title={exciterHint} value={exciter} onChange={e=>chooseExciter(e.target.value as ExciterMode)}>{exciterModes.map(mode=><option key={mode} value={mode}>{exciterNames[mode]}</option>)}<option value="sample">Sample</option></select>;
  // Each part of the string has a box. A knob at zero leaves its box open, so it
  // never folds under the pointer; the box's own switch, or another sound, closes it.
  const routed=(id:number)=>physicalSources.some((_,i)=>routeDepth(preset,id,i));
  const remembered=useRef<Record<string,number>>({}),openParts=useRef({sound:"",parts:new Set<Part>()});
  if(openParts.current.sound!==preset.name)openParts.current={sound:preset.name,parts:new Set()};
  const amountSwitch=(part:Part,id:number,fallback:number,also?:{on:boolean;off:()=>void})=>{
    const amount=id>=35?detailBase(preset,id):preset.parameters[id],open=openParts.current.parts;
    if(amount>0||routed(id)||also?.on)open.add(part);
    const on=open.has(part);
    return {on,toggle:()=>{
      // Its connections are bypassed with it, so switching on brings back both.
      physicalSources.forEach((_,i)=>{if(on?routeDepth(preset,id,i):routeBypass.depth(id,i))voiceConnection(id,i)?.toggle();});
      if(on){open.delete(part);if(amount)remembered.current[id]=amount;if(also?.on)also.off();}
      setParameter(id,on?0:remembered.current[id]??fallback);
    }};
  };
  const modeSwitch=(part:Part,value:number,fallback:number,write:(v:number)=>void)=>({on:value!==0,toggle:()=>{
    if(value)remembered.current[part]=value;
    write(value?0:remembered.current[part]??fallback);
  }});
  // Balance all the way to Partner mutes String. Its connections rest meanwhile, or they would bring String back.
  const soloed=interval!==0&&details&&modes[pitchWords.partnerMix]===100&&!routed(36),soloKey="solo:"+preset.name;
  const toggleSolo=()=>{
    physicalSources.forEach((_,i)=>{if(soloed?routeBypass.depth(36,i):routeDepth(preset,36,i))voiceConnection(36,i)?.toggle();});
    if(!soloed)remembered.current[soloKey]=modes[pitchWords.partnerMix];
    const back=remembered.current[soloKey];
    setModSetting(pitchWords.partnerMix,soloed?(back===undefined||back===100?50:back):100);
  };
  const partnerModes=<div className="partner-tuning">
    <div role="group" aria-label="Partner ratio" title="Frequency ratio · 1/1 unison, 3/2 fifth, 2/1 octave">
      Ratio
      <PartnerNumber label="Numerator" value={numerator} disabled={busy||!extended} change={n=>setRatio(n,denominator)}/>
      /
      <PartnerNumber label="Denominator" value={denominator} disabled={busy||!extended} change={d=>setRatio(numerator,d)}/>
      <PartnerRatios numerator={numerator} denominator={denominator} disabled={busy||!extended} choose={setRatio}/>
      {interval===1?"+7¢":interval===3?"+1¢":undefined}
    </div>
    <button type="button" className="partner-solo" aria-pressed={soloed} disabled={busy||!details} title={soloed?"Hear both strings again":"Hear only Partner. String stays muted, and the sound saves that way."} onClick={toggleSolo}>Solo</button>
    <button type="button" aria-pressed={follows} disabled={busy||client?.supportsFollowString===false}
      title={client?.supportsFollowString===false?"Update firmware to let Partner keep its own pitch":follows?"String's Offset and Fine move both strings":"String's Offset and Fine move only the main string"}
      onClick={()=>setModSetting(partnerAlone,+follows)}>Follow String</button>
  </div>;
  const setContact=(index:number)=>setParameter(8,Math.round(index*65535/4));
  const materialName=stringMaterials.find(m=>m.x===preset.parameters[6]&&m.y===preset.parameters[1])?.name??"Custom";
  const exciterKnobs=exciter==="sample"?[4]:showBowPad?[23,22,28,4]:[2,12,4];
  const ringKnobs=[0,3,...(expanded?[regeneration]:[]),coarseTarget,pitchTarget,...(showBowPad?[]:[28])];
  const contactKnobs=marbleMode?[16,17,18,19,20,24,25]:contact===3?[16,9,10]:[16,9,10,11,13];
  const partnerKnobs=expanded?[35,...(client?.supportsIndependentTuning!==false?[pairPitch]:[]),36,pairPan,pairWidth,pairAM,37,pairRing,30,pairFeed,pairPoint]:[30,...(details&&(extended||interval===4)?[35]:[]),...(details?[36,37]:[])];
  const surfaceOn=details&&(modes[pitchWords.partnerTune+3]!==detailValue(38,32768)||routed(38));
  const parts:StringUi["parts"]={
    exciter:{title:"Exciter",on:true},
    string:{title:"String",on:true,...(soloed?{unmute:toggleSolo}:{})},
    partner:{title:"Partner",...modeSwitch("partner",interval,extended?ratioWord(3,2):2,v=>setModSetting(pitchWords.partner,v)),
      offer:"Adds a second string with its own pitch. Couple it to the first or feed it directly."},
    touch:{title:"Touch",...amountSwitch("touch",29,32768,{on:surfaceOn,off:()=>setParameter(38,32768)}),
      offer:"Rests a finger on the string to bring out a clear harmonic, or adds felt or buzz."},
    contact:{title:"Contact",...modeSwitch("contact",contact,2,setContact),
      offer:"Adds a rattle, a mute or falling marbles against the string."},
    pickups:{title:"Pickups",on:true},
    drive:{title:"Drive",...amountSwitch("drive",26,22000),
      offer:"Adds warmth, grit or folded overtones. Drive the bridge to change how the string rings, or the pickups to distort what you hear."},
    body:{title:"Body",...amountSwitch("body",39,26000),
      offer:"Adds a wood, ceramic or glass body, or loose strings that ring in sympathy."}
  };
  const stringUi:StringUi={
    parts,busy,control,exciterSelect,exciterKnobs,
    exciterPad:characterPad(gesture?gesture.join(" and "):pick?"Plectrum character":brush?"Brush character":showBowPad?"Bow character":"Striker material",showBowPad?23:2,showBowPad?22:12,gesture?gesture[1]:brush?"Density":showBowPad?"Speed":"Hardness",
      gesture?gesture[0]:pick||brush?"Stiffness":showBowPad?"Force":"Resonance",exciterCorners,showBowPad?[]:strikerMaterials,true),
    sample:exciter==="sample"?<><div className="sample-panel-controls">{control(32)}</div><button type="button" disabled={busy} onClick={()=>setSampleEditor(true)}>{preset.sample.frames.length?"Edit sample…":"Import sample…"}</button>
      {preset.sample.frames.length>0&&<small>{preset.sample.name} · {Math.round(preset.sample.frames.length/16)} ms</small>}</>:undefined,
    materials:wireMaterials.map(m=>({name:m.name,pressed:m.name===materialName,pick:()=>setMaterial(6,1,m.x,m.y)})),
    stringPad:characterPad("String material",6,1,"Stiffness","Loss",stringCorners,stringMaterials,false),
    stringKnobs:[6,1,contourTarget],ringKnobs,
    partnerModes,partnerKnobs,
    nodeSelect:<div className="sky-chips" role="group" aria-label="Harmonic node">{["½","⅓","¼",...(details?["⅕","⅙","⅐","⅛"]:[])].map((name,i)=>
      <button key={name} type="button" aria-pressed={positioned?Math.abs(detailBase(preset,sweepTarget)-fractionPosition(i))<55:node===i} disabled={busy}
        onClick={()=>positioned?setParameter(sweepTarget,fractionPosition(i)):setModSetting(pitchWords.touchNode,i)}>{name}</button>)}</div>,
    touchNote:soloed?<p className="panel-note">Touch and Surface work on String, which is muted. Raise Coupling to hear them through Partner.</p>:undefined,
    touchKnobs:[29,...(positioned?[sweepTarget]:[]),...(details?[38]:[])],
    contactModes:<><div className="sky-chips" role="group" aria-label="Contact mode">{([["Rattle",2],["Mute",3],["Marbles",4]] as const).map(([name,i])=>
      <button key={name} type="button" aria-pressed={contact===i} disabled={busy} onClick={()=>setContact(i)}>{name}</button>)}</div>
      <div className="sky-chips sky-starts" role="group" aria-label="Contact starts"><span>Starts</span>{["Note on","Note off"].map((name,i)=>
        <button key={name} type="button" aria-pressed={(preset.parameters[31]>32767)===!!i} disabled={busy} onClick={()=>setParameter(31,i*65535)}>{name}</button>)}</div>
      {contact===1&&<p className="panel-note">Legacy Bounce · choose another contact to replace it.</p>}</>,
    contactKnobs,contactMaterial:marbleMode?materialMenu("Marble",24,25,strikerMaterials):undefined,
    pickupSelect:<div className="sky-chips" role="group" aria-label="Pickup type">{["Standard","Bright","Twin coil","Magnetic"].map((name,i)=>
      <button key={name} type="button" aria-pressed={sensor===i} disabled={busy} onClick={()=>setModSetting(pitchWords.pickup,i)}>{name}</button>)}</div>,
    pickupKnobs:[5,14,15,7],driveControls,driveKnobs:[26],body:bodyPanel,
    stage:{ids:previewParameterIds,interval,follows,exciter,exciterName:exciterLabel,
      signature:exciter+modes.slice(173,180).join(",")+preset.parameters.join(",")+preset.routes.join(",")+preset.modulation.routes.join(","),
      playing:device?.state==="playing",replay:motionReplay,enabled:motionEnabled,
      pluck:()=>setMotionReplay(v=>v+1),pause:()=>setMotionEnabled(v=>!v),handle:handleProps as StringUi["stage"]["handle"],
      reach:id=>physicalSources.flatMap((_,i)=>{
        const depth=routeDepth(preset,id,i);if(!depth)return [];
        const base=preset.parameters[id]/65535;
        return [{color:sourceColors[i],from:position(id),to:30+(.05+.9*Math.max(0,Math.min(1,base+depth/65536)))*540}];
      }),
      press:()=>{if(!parts.touch.on)parts.touch.toggle?.();},
      harmonic:2+6*detailBase(preset,sweepTarget)/65535,
      touch:harmonic=>{
        if(positioned)setParameter(sweepTarget,Math.round((harmonic-2)*65535/6));
        else setModSetting(pitchWords.touchNode,Math.max(0,Math.min(details?6:2,Math.round(harmonic)-2)));
      }}
  };
  const secondEditor=sourceEditor!==undefined&&sourceEditor>=10;
  const sourceOffset=secondEditor?pitchWords.secondMod:0;
  const sourceSettings=preset.modulation.settings.slice(sourceOffset,sourceOffset+18);
  const editSourceSetting=(id:number,value:number)=>setModSetting(sourceOffset+id,value);
  return <PreviewContext.Provider value={visual}><section ref={root} className="card physical-editor strings-editor" data-modulating={tool === "modulate" || undefined} data-source-dragging={drag?true:undefined} data-source-preview={drag===undefined&&budgetSource!==undefined||undefined} style={{ "--modulation-cursor": modulationCursor(source), "--modulation-color": sourceColors[source], "--highlight-color": sourceColors[highlight??source] } as CSSProperties} aria-label="SkyBow synth editor"
    onPointerDownCapture={()=>beginEdit()} onClickCapture={()=>beginEdit()} onClick={()=>endEdit()}
    onKeyDownCapture={e=>{
      const direction=historyKey(e);
      if(direction){e.preventDefault();e.stopPropagation();restoreHistory(direction);return;}
      if(!e.metaKey&&!e.ctrlKey&&!e.altKey)beginEdit();
    }}>

    <PresetLibrary preset={namedPreset} onUnsaved={setUnsaved} onSaved={()=>{if(preset.bypassed)setPreset(x=>withBypassed(x,()=>({})));}} client={ready?client:undefined} disabled={busy} onRename={value=>replacePreset(p=>({...p,name:value}))} onBusy={v=>{if(v){edits.current.clear();clearTimeout(fxTimer.current);setFxWaiting(false);}setLoading(v);}} onLoad={async(p,quiet)=>{if(!isPhysicalPreset(p))throw Error('Select the matching engine.');await (quiet?open:apply)(p);}} onDeviceLoad={async(engine,name)=>{edits.current.clear();clearTimeout(fxTimer.current);retainedDraft.current=true;silent.set(false);const value=await client!.readSound(name);if(engine!==2&&engine!==3){writeStoredText(localStorage, presetDraftKey(engine),JSON.stringify(value));onDeviceEngineLoaded?.(engine as 7);return;}if(!isPhysicalPreset(value))return;setDevice(await client!.status());resetPreset(value);}}/>
    <PerformanceRow transport={transport} disabled={busy} voiceControls={advanced?<MonoControls polyAvailable={dspAllows(preset,{...preset,mono:{...(preset.mono??{glideMs:0}),flags:(preset.mono?.flags??0)&~3}})} value={preset.mono} disabled={busy} onChange={setMono}/>:undefined}/><ControllerControls transport={transport} disabled={busy} onState={visual.setController}/>

    <ModulationToolbar tools={<MatrixButton open={matrixOpen} disabled={busy} onOpen={()=>{setRouteMenu(undefined);setSourceMenu(undefined);setMatrixOpen(true);}}/>} onFold={() => {
      setTool("value"); setLocked(false); setSourceEditor(undefined); setBudgetSource(undefined);
    }} history={<SoundHistory canUndo={canUndo} canRedo={canRedo} disabled={busy||sampleEditor} onUndo={()=>restoreHistory("undo")} onRedo={()=>restoreHistory("redo")}/>}
      sources={<ModulationSources localId={physicalIndex} keyTracking={keyTracking}
        selected={tool==="modulate"?source:undefined} locked={locked} editor={sourceEditor}
        dragged={dragged} edit={setSourceEditor} count={i=>Array.from({length:physicalTargetCount},(_,id)=>id).reduce((n,id)=>n+(playingDepth(preset,id,i)?1:0),0)+rackRouteCount(preset.effects,i)}
        events={i=>({...dragBind(i),onPointerEnter:()=>{setBudgetTarget(undefined);setBudgetSource(i);},onPointerLeave:()=>setBudgetSource(undefined),onFocus:()=>{setBudgetSource(i);setBudgetFocus(undefined);},onBlur:()=>setBudgetSource(undefined)})}
        select={(id,lock)=>{setLocked(lock);if(id===undefined){setTool("value");setBlockedTip(undefined);return;}setSource(id);setTool("modulate");}}/>}      hint={tool === "modulate" ? `${physicalSources[source]}${locked?" locked":""} → drag knobs${source >= 3 && source<5 ? " · neutral uses the base value; negative depth reverses":""} · ${locked?"click it again or Esc to finish":"Shift-click to lock"}` : `Drag knobs · drag a source onto a knob · ⌥/Alt-drag adds ${sourceShortNames[source]} · drag a route ring or chip for depth`}
      budget={<ModulationBudget silent={silent.on} flash={budgetAlerts} mono={!!((preset.mono?.flags??0)&3)} label="DSP budget" capacity={dspLimitUs} used={budget.us} connections={budget.connections} projected={budgetProjection?.us} contribution={budgetSource!==undefined?dspSourceContribution(preset,budgetSource):undefined}/>}>
    {sourceEditor!==undefined && (sourceEditor<7||sourceEditor===springSource||secondEditor) && <ModSourceEditor
      source={secondEditor?sourceEditor-5:sourceEditor} title={sourceEditor===5||sourceEditor===10?`Envelope ${secondEditor?2:1}`:sourceEditor===6||sourceEditor===11?`LFO ${secondEditor?2:1}`:undefined}
      settings={sourceSettings} onChange={editSourceSetting}
      spring={sourceEditor===springSource?{settings:springSettings(preset.effects),live:springSource,onChange:(setting,value)=>setRackControls(springPatch(preset.effects,setting,value))}:undefined}
      pressure={sourceEditor===1?{smoothing:preset.effects.values[fxPressureCell[0]][fxPressureCell[1]],onChange:word=>setRackControls(pressureSmoothingPatch(preset.effects,word))}:undefined}
      tilt={sourceEditor===3||sourceEditor===4?{mode:preset.effects.values[fxSharedRow][sourceEditor===3?fxShared.tiltX:fxShared.tiltY],onChange:(mode:number)=>{const values=preset.effects.values.map(row=>[...row]);values[fxSharedRow][sourceEditor===3?fxShared.tiltX:fxShared.tiltY]=mode;setRackControls({...preset.effects,values});}}:undefined} onClose={()=>setSourceEditor(undefined)} onAssign={()=>{setSource(sourceEditor);setTool("modulate");setSourceEditor(undefined);}} disabled={busy} renderControl={(id,label)=>{const sourceText=(v:number)=>id===2?`${Math.round(v/65535*100)}%`:id===8?performance.values[PerformanceSetting.lfoSync]?`${Math.min(50,performanceTempo/600*(1<<performance.values[PerformanceSetting.lfoDivision])).toFixed(2)} Hz · synced`:`${modulationRate(v).toFixed(2)} Hz`:id===11?`${Math.round(v/65535*360)}°`:id===15?(Math.round(sourceSettings[9]/13107)===5?`${Math.round(v/65535*100)}% glide`:`${Math.round(v/65535*500)} ms`):id===6?v<24000?"Fast rise":v>41000?"Slow rise":"Linear":modulationSeconds(v)<1?`${Math.round(modulationSeconds(v)*1000)} ms`:`${modulationSeconds(v).toFixed(1)} s`;return <div className="mod-source-control"><span>{label}</span><Knob label={label} value={sourceSettings[id]} disabled={busy||(id===8&&!!performance.values[PerformanceSetting.lfoSync])} onChange={v=>editSourceSetting(id,Math.round(v))}/><KnobValue label={label} text={sourceText(sourceSettings[id])} disabled={busy||(id===8&&!!performance.values[PerformanceSetting.lfoSync])} parse={readoutParser(sourceText)} onCommit={v=>editSourceSetting(id,v)}/></div>;}} />}
    </ModulationToolbar>


    {drag&&<div className="mod-drag-ghost" data-blocked={drag.target!==undefined&&(()=>{if(drag.target>=rackDragOffset)return false;const t=targetState(drag.target,drag.source);return !t.modulatable||t.full;})()||undefined} style={{left:drag.x+14,top:drag.y+14,borderColor:sourceColors[drag.source]}}><span className="source-dot" style={{background:sourceColors[drag.source]}}/>{sourceShortNames[drag.source]}</div>}
    {sourceMenu&&<SourceMenu title={parameterFor(sourceMenu.target).name} x={sourceMenu.x} y={sourceMenu.y} onClose={()=>setSourceMenu(undefined)}
      choices={physicalOrder.flatMap(i=>{const label=physicalSources[i],t=targetState(sourceMenu.target,i),depth=routeDepth(preset,sourceMenu.target,i);return t.modulatable||depth?[{id:i,label:String(label),color:sourceColors[i],depth,blocked:!depth&&t.full?("DSP budget full"):undefined}]:[];})}
      onClearAll={()=>{const target=sourceMenu.target;let base=preset;physicalSources.forEach((_,i)=>{if(routeDepth(base,target,i))base=setRoute(target,i,0,true,0,base);if(routeBypass.depth(target,i))routeBypass.set(target,i,0);});}}
      onPick={i=>{const {target,x,y}=sourceMenu;setSourceMenu(undefined);if(!routeDepth(preset,target,i))setRoute(target,i,dropDepth);setSource(i);setRouteMenu({target,source:i,x,y});}}/>}
    {matrixOpen&&<PhysicalMatrix keyTracking={keyTracking} preset={preset} disabled={busy} bypass={bypassEdit} voice={voiceConnection}
      onMatrix={changeMatrix}
      setRack={effects=>{if(!admit({...preset,effects}))return false;setRackControls(effects);return true;}}
      onClose={()=>setMatrixOpen(false)}/>}
    {routeMenu&&(()=>{
      const {target,source,x,y}=routeMenu,c=voiceConnection(target,source);
      if(!c)return null;
      return <RouteMenu title={`${physicalSources[source]} → ${c.destination}`}
        color={sourceColors[source]} depth={c.depth} x={x} y={y} bypassed={c.bypassed}
        onBypass={c.toggle} range={{source:c.source,value:c.range,onChange:c.setRange}}
        replacements={c.swaps} onReplace={c.setSource} onDepth={c.setDepth} onClose={()=>setRouteMenu(undefined)}/>;
    })()}

    {blockedTip && tool==="modulate"&&<div className="mod-limit-tooltip" role="tooltip" style={{left:Math.min(blockedTip.x,window.innerWidth-220),top:blockedTip.y}}>DSP budget full · reduce another feature</div>}
    <SynthHeader flash={alerts} name={engineNames[2]} detail="Stereo" activity={activity} message={silent.on&&!failed?silentText(name,budget.us):message} failed={failed}
      away={away} busy={busy||!client} silent={silent.on} storage={advanced?<AssetStorageSelector client={client??undefined} disabled={busy}/>:undefined}
      state={boardState({connected:!!transport,away,ready,deviceState:device?.state})}
      onStart={() => { edits.current.clear(); void operation(async () => { await client!.load({ ...preset, name },false); return client!.start(); },"Starting synth…"); }} onStop={() => void operation(() => client!.stop())}>
      {client && !silent.on && <SoundSyncButtons unsaved={unsaved} disabled={!ready || busy} onSend={() => void apply({ ...preset, name }).catch(fail)}
        onLoad={() => void operation(async () => { edits.current.clear(); const state = await client.read(); retainedDraft.current = true; setPreset({ ...state.preset, name }); return state; }, "Reading the HexBoard’s sound…")}/>}
      {transport && failed && <button onClick={() => setConnectionAttempt(value => value + 1)}>Retry synth connection</button>}
    </SynthHeader>

    <div className="physical-workspace"><div className="instrument-workspace"><StringBlocks ui={stringUi}/></div>
    <div className="engine-side">
      <FxRackEditor available={client?.supportsDelay===false?[1,2,3,4,5,6,7,8]:undefined} delaySides={client?.supportsDelaySides!==false} pingPongAmount={client?.supportsPingPongAmount!==false} bypass={bypassEdit} rack={preset.effects} canApply={rack=>dspAllows(preset,{...preset,effects:rack})} onPreview={rack=>{setFxPreview(rack);setBudgetSource(undefined);}} targeting={{tool,source,values:[],lfoUnipolar:[!!preset.modulation.settings[14],!!preset.modulation.settings[pitchWords.secondMod+14]],drag,highlight,finish:()=>{if(!locked)setTool("value");},focus:()=>setSourceEditor(undefined)}} busy={busy} waiting={fxWaiting} onChange={(rack,reorder)=>reorder?setEffects(rack):setRackControls(rack)}/>
    <ExpressionPanel className="expression-panel" disabled={busy}>
      <PreviewExpression>{live => <>{client&&ready&&<p className="panel-note">Tilt X ± {((live?.tiltX??0)*45).toFixed(1)}° · Y {((live?.tiltY??0)*45).toFixed(1)}° · {live?.motionValid?"Live":live?.motionDetected?"Waiting for valid gravity":"Connect for tilt"} {client&&ready&&<button disabled={busy||!live?.motionValid} onClick={()=>void operation(async()=>{await client.zeroMotion();return client.read();})}>Set tilt neutral</button>}</p>}
      <p className="panel-note">{client && ready ? live?.key === null || live?.key === undefined ? "Play a key to see its pressure." : `Key ${live.key} · ${live.held ? "held" : "released"}` : "Connect to see live key expression."}</p></>}</PreviewExpression>
      {physicalOrder.map(i => !keyTracking&&i===keySource?null:<div className="source-meter" key={i} style={{"--meter-color":sourceColors[i]} as CSSProperties}><span>{sourceShortNames[i]}</span><PreviewSource id={i}>{value => <><meter aria-label={`${physicalSources[i]}${i===5||i===6||i===10||i===11?" preview":""} meter`} min={i===keySource||i<3||i===5||(i===6&&preset.modulation.settings[14])||i===8||i===10||(i===11&&preset.modulation.settings[pitchWords.secondMod+14])?0:-1} max={1} value={value} /><output aria-live="off">{i<3||i>=5?`${Math.round(value*100)}%`:tiltDegrees(value)}</output></>}</PreviewSource></div>)}
          <p className="panel-note preview-caution">LFO and envelope meters, and the controls they move, are previews. They won’t line up exactly with the sound.</p>
    </ExpressionPanel>
    </div>
    </div>
    {sampleEditor&&<SampleEditor progress={progress} sample={preset.sample} onApply={sample=>applySample(sample)} onPreview={sample=>applySample(sample,true)} onClose={()=>setSampleEditor(false)}/>}
      </section></PreviewContext.Provider>;
}
