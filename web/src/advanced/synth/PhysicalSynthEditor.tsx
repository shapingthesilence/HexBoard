import {ModulationSources} from "./ModulationSources.tsx";
import {ratioChoices} from './WavetableIntervalControls.tsx';
import {contourTarget} from "./modSpring.ts";
import {contourWord,contourRoutes,customBodyWord,bodyStart} from "./schema.ts";
import {Dispersion, ResonantBody} from './Resonance.tsx';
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
import {ratioWord,partnerRatio,coarseTarget,coarseSpan,pitchCents,pitchTarget,pitchWords,routeInSettings,settingsRouteWord,springPatch,springSettings,springSigned,springSource,springWord} from './modSpring.ts';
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
import {usePerformance,usePerformanceTempo,S as PerformanceSetting} from './performanceSchema.ts';
import {ControllerControls} from "./ControllerControls.tsx";
import {detailBase,detailValue,physicalTargetCount,exciterEdits,exciterPatch,sendRoute,idleControl,parameterPatch,playingDepth,routeDepth,routePatch,routeRange} from "./physicalRoutes.ts";
import {depthWord,fromPhysical,keptRange,swings} from "./modulation.ts";
import {PerformanceRow} from './PerformanceRow.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { MidiTransport } from "../../midi/types.ts";
import { PhysicalSynthClient, type PhysicalState } from "./client.ts";
import {PhysicalPreview} from "./enginePreview.ts";
import {PreviewContext, PreviewValues, PreviewSource, PreviewExpression} from "./SynthVisualPreview.tsx";
import {startVisibleAnimation} from "../../animation.ts";
import { StringAnimation } from "./StringAnimation.tsx";
import {driveLocation,driveModel,driveShape,driveWords,locations,shapes} from "./stringDrive.ts";
import { StringResponseView, driveGlyphs } from "./StringResponseView.tsx";
import { SampleEditor } from "./SampleEditor.tsx";
import { ModSourceEditor } from "./ModSourceEditor.tsx";
import { modulationSeconds, modulationRate, fxSharedRow, fxShared, type FxRack, type SampleExciter, bowKind, exciterValues, exciterKind, exciterNames, type ExciterKind, materialChoices, strikerChoices, initialPreset, physicalParameters, physicalSources, physicalPresetFromUnknown, type PhysicalPreset } from "./schema.ts";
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
const pairDepthText=(depth:number)=>signedCents(depth*2400/65536);
const parsePairDepth=eitherParser(readoutParser(pairDepthText,-65536,65536),depthParser);
const parsePitchDepth=eitherParser(readoutParser(pitchDepthText,-65536,65536),depthParser);

function PartnerCents({value,change,disabled}:{value:number;change:(cents:number)=>void;disabled:boolean}){
  const [draft,setDraft]=useState<string>();
  return <label className="partner-cents" title="Pair tune adds this many cents to the selected interval in every tuning.">
    Offset (¢)
    <input type="number" min={-2400} max={2400} step={1} aria-label="Partner offset in cents" disabled={disabled}
      value={draft??value} onChange={e=>{
        const {value,valueAsNumber,validity}=e.currentTarget;
        setDraft(value);
        if(value!==""&&validity.valid)change(valueAsNumber);
      }} onBlur={()=>setDraft(undefined)} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>
  </label>;
}

function readDraft(): PhysicalPreset | undefined {
  try { const raw = window.localStorage.getItem(draftKey); return raw ? physicalPresetFromUnknown(JSON.parse(raw)) : undefined; } catch { return undefined; }
}
const padSourceNames=["Vel","Press","Rel","X","Y","E1","L1","Stick","Exp","Spr","E2","L2","Key"];
const stringCorners=["Nylon","Glass","Wood","Ceramic"];
const wireMaterials=stringMaterials.filter(m=>!stringCorners.includes(m.name));
const padPositions=["top-left","top-right","bottom-left","bottom-right","upper-center"];
function PadLabels({corners,x,y}:{corners:[string,string,string,string];x:string;y:string}){
 return <><span className="pad-corner top-left">{corners[0]}</span><span className="pad-corner top-right">{corners[1]}</span><span className="pad-corner bottom-left">{corners[2]}</span><span className="pad-corner bottom-right">{corners[3]}</span><span className="pad-axis-x">{x}</span><span className="pad-axis-y">{y}</span></>;
}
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
  const parseCoarseDepth=eitherParser(readoutParser(coarseDepthText,-65536,65536),depthParser);
  const pitchDepthFormat=(id:number)=>id===35?pairDepthText:id===coarseTarget?coarseDepthText:id===pitchTarget?pitchDepthText:undefined;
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
    alive.current = true; setReady(false); visual.setExpression(); visual.setController(); edits.current.clear(); flushing.current = false;
    if (!client) return () => { alive.current = false; };
    setSemitones(true);
    const readTuning=async()=>{
      if(!advanced||disposed)return;
      const grid=await client.readTuning();
      if(!disposed)setSemitones(isTwelveEqual(grid));
    };
    void client.read().then(state => {
      if (disposed) return;
      lastState = state.state; setDevice(state); if (!retainedDraft.current)resetPreset({...state.preset,name});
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
  const queue = (key: string, update: () => Promise<PhysicalState>) => { if (client && ready) edits.current.set(key, update); };
  const operation = async (run: () => Promise<PhysicalState>,label="Updating synth…") => {
    setOperationLabel(label);setFailed(false);setLoading(true);
    try { const state = await run(); if (alive.current) { setDevice(state); setFailed(false); setMessage(state.state === "loading" ? "Preparing the instrument…" : "Sound updated in instrument RAM."); } return true; }
    catch (error) { fail(error); return false; } finally { if (alive.current) setLoading(false); }
  };
  const apply = async (value: PhysicalPreset) => {
    retainedDraft.current = true; edits.current.clear(); clearTimeout(fxTimer.current);setFxWaiting(false); setRouteMenu(undefined);
    while(flushing.current&&alive.current)await new Promise(r=>setTimeout(r,10));
    if(client&&ready&&!(await operation(()=>client.load(value,false))))throw Error('The HexBoard could not load this sound.');
    resetPreset(storedPreset(value) as PhysicalPreset);
  };
  const restoreHistory=(direction:"undo"|"redo")=>{
    if(busy||sampleEditor)return;
    const next=direction==="undo"?undo():redo();if(!next)return;
    retainedDraft.current=true;edits.current.clear();clearTimeout(fxTimer.current);setFxWaiting(false);
    setTool("value");setLocked(false);setRouteMenu(undefined);setSourceEditor(undefined);setBlockedTip(undefined);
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
    if((mono.flags&3)!==((preset.mono?.flags??0)&3)){void apply(next).catch(fail);return;}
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
    try{if(client&&ready){if(preview){for(const [key,send] of exciterEdits(preset,next))if(key!=="sample")await send(client);await client.setSample(sample);await client.previewSample();}else{edits.current.clear();clearTimeout(fxTimer.current);setFxWaiting(false);await client.load(next);}setDevice(await client.read());setFailed(false);}else if(preview)throw Error("Connect Advanced to preview through the string.");}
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
  const stringGradient = `string-gradient-${useId().replace(/:/g, "")}`;
  const modes=preset.modulation.settings;
  const node=modes[pitchWords.touchNode], interval=modes[pitchWords.partner], sensor=modes[pitchWords.pickup];
  const details=client?.supportsStringDetails!==false, extended=client?.supportsDetailRoutes!==false;
  const numerator=(interval>>4&15)+1, denominator=(interval&15)+1;
  const fraction=numerator+"/"+denominator;
  const setRatio=(n:number,d:number)=>setModSetting(pitchWords.partner,ratioWord(n,d));
  const setPartnerCents=(cents:number)=>setModSetting(pitchWords.partnerTune,2400+cents);
  const modeSelect=(id:number,label:string,options:string[])=><label>{label}
    <select value={modes[id]} disabled={busy||client?.supportsStringModes===false}
      onChange={e=>setModSetting(id,Number(e.target.value))}>
      {options.map((name,i)=><option key={i} value={i}>{name}</option>)}
    </select>
  </label>;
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
    if(id===7)return "Voice level";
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
  const handle = (id: number, label: string, y: number, color: string) => <g key={id} className="string-handle" role="slider" tabIndex={busy ? -1 : 0} aria-label={label} aria-valuemin={5} aria-valuemax={95} aria-valuenow={Math.round(5 + 90 * preset.parameters[id] / 65535)} aria-disabled={busy}
    onPointerDown={event => { if (!busy) { event.currentTarget.setPointerCapture(event.pointerId); dragPosition(event, id); } }}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) dragPosition(event, id); }}
    onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
    onKeyDown={event => { if (!busy && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) { event.preventDefault(); const step = event.shiftKey ? 6554 : 1311; setParameter(id, event.key === "Home" ? 0 : event.key === "End" ? 65535 : Math.max(0, Math.min(65535, preset.parameters[id] + (event.key === "ArrowRight" ? step : -step)))); } }}>
    <rect x={position(id)-20} y={y-20} width={40} height={40} rx={12} fill="transparent" />
    <circle cx={position(id)} cy={y} r={id === 4 ? 8 : 7} fill={color} stroke="var(--synth-scope)" strokeWidth={2} />
    <text x={position(id)} y={y + (id === 4 || id === 18 ? -15 : 25)} textAnchor="middle" fill="currentColor" fontSize={12}>{label}</text>
  </g>;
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
      <div className="physical-grid mini-controls">{(xId===6?[xId,yId,contourTarget]:[xId,yId]).map(control)}</div>
    </div>;
  };
  const marbleMaterialMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect=e.currentTarget.getBoundingClientRect();
    setParameter(24,Math.round(Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*65535));
    setParameter(25,Math.round((1-Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height)))*65535));
  };
  const budget=physicalCost(preset);
  useBudgetNoticeExpiry(message,budget.us,budgetAlerts,()=>{setMessage('');setFailed(false);});
  const previewTarget=budgetTarget??budgetFocus;
  const budgetProjection=fxPreview?physicalCost({...preset,effects:fxPreview}):budgetSource===undefined&&previewTarget!==undefined?physicalCost(tool==="modulate"?routePatch(preset,previewTarget,source,2):parameterPatch(preset,previewTarget,preset.parameters[previewTarget]||65535)):undefined;
  const performanceGated=(id:number)=>[26,28,29].includes(id)&&preset.parameters[id]===0&&!Array.from({length:physicalSources.length},(_,source)=>routeDepth(preset,id,source)).some(Boolean)&&!dspAllows(preset,parameterPatch(preset,id,65535));
  const driveUnavailable=performanceGated(26);
  /** Whether a source can reach a knob, and why not when it cannot. */
  const keyTracking=client?.supportsKeyTracking!==false;
  const shapeEnabled=client?.supportsShapes!==false;
  const targetState=(id:number,src:number)=>{
    const sampleGate=performanceGated(id), unavailable = (id===contourTarget&&!shapeEnabled)||(id===coarseTarget&&client?.supportsCoarse===false)||sampleGate || ([30,35,36,37].includes(id)&&!interval) || (id===32&&(bowMode||!preset.sample.enabled));
    // Level accepts generators, performance controls and tuned note pitch.
    const modulatable = (src!==keySource||keyTracking) && (id<35||extended) && (id===contourTarget?client?.supportsContourRoutes!==false:id<39||fxSourceIds.includes(src)) && !unavailable && ![8,21,27,31].includes(id) && (id!==7 || (src>=5&&src!==springSource));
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
      destination:(target>=39&&target!==contourTarget?"Resonance · ":"")+(contactName(target)??parameterFor(target).name),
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
  const pitchControl={id:pitchTarget,name:"Pitch",describe:(v:number)=>signedCents(pitchCents*springSigned(v)),behavior:"Higher pitch"};
  const coarseControl={id:coarseTarget,name:"Coarse",describe:(v:number)=>pitchOffsetText((v-coarseSpan)*100,semitones),behavior:"Semitone offset"};
  const detailControls=["Pair tune","Balance","Pair tone","Surface","Mix","Tune","Morph","Decay","Contour"].map((name,index)=>{
    const id=35+index;
    return {id,name,behavior:id===contourTarget?"Bends upper partials while holding the fundamental":id>=39?"Shared resonance":"Per string",describe:(word:number)=>{
      const value=detailValue(id,word);
      switch(id){
        case 35:return signedCents(value-2400);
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
    return <div className="physical-control" key={id} data-mod-target={id} data-drop={dropState} data-drop-hover={drag?.target===id||undefined} data-source-route={highlight===undefined?undefined:routes.some(r=>r.i===highlight)?"yes":targetState(id,highlight).modulatable?"no":"unavailable"} data-unavailable={unavailable||undefined} data-modulatable={modulatable} data-route-full={routeFull||undefined} title={id===contourTarget&&client?.supportsContourRoutes===false?"Update firmware to modulate Contour":blocked&&id>=39?"Choose a shared FX source":routeFull?"DSP budget full · reduce another feature":unavailable?[30,35,36,37].includes(id)?"Choose a Partner interval":coarse?"Update Advanced firmware for Coarse tuning":sampleGate?"DSP budget full · reduce another feature":"Available with Strike":undefined} onPointerEnter={()=>{if(modulatable){setBudgetTarget(id);setBudgetSource(undefined);}}} onFocusCapture={()=>{if(modulatable){setBudgetFocus(id);setBudgetSource(undefined);}}} onBlurCapture={()=>setBudgetFocus(undefined)} onPointerMove={e=>{if(routeFull)setBlockedTip({x:e.clientX+16,y:e.clientY+18});}} onPointerLeave={()=>{setBlockedTip(undefined);setBudgetTarget(undefined);}}>
      <strong>{p.name}</strong>
      <PreviewValues ids={[id]}>{([effective]) => <><div className="knob-wrap">
        {id===32?<input key={modulating?`route-${source}`:"value"} className="sample-direct-slider" type="range" aria-label={modulating?`${physicalSources[source]} to ${p.name}`:p.name} min={modulating?-65536:0} max={modulating?65536:65535} step="1" value={value} disabled={busy||unavailable||blocked||routeFull} onChange={e=>modulating?setRoute(id,source,Number(e.target.value)):setParameter(id,Number(e.target.value))} onPointerUp={()=>{if(modulating&&!locked)setTool("value");}} onKeyUp={()=>{if(modulating&&!locked)setTool("value");}}/>:<Knob key={modulating?`route-${source}`:"value"} label={modulating ? `${physicalSources[source]} to ${p.name}` : p.name} value={value} min={modulating ? -65536 : 0} max={modulating ? 65536 : coarse ? 2*coarseSpan : 65535} keyStep={coarse&&!modulating?1:undefined} neutral={!modulating&&coarse?coarseSpan:!modulating && id === 7 ? 21845 : !modulating && [pitchTarget,35,36,37,38,40].includes(id) ? 32768 : undefined} disabled={busy || unavailable || blocked || routeFull} baseValue={coarse?base*65535/(2*coarseSpan):base} effectiveValue={effective} routeScale={format||id===38 ? .5 : 1} routeText={format} routes={routes} onRouteDepth={(i,d)=>setRoute(id,i,d)} onRouteMenu={menu} alternate={alternate} onSourceMenu={tool==="value"?(x,y)=>{setRouteMenu(undefined);setSourceMenu({target:id,x,y});}:undefined}
          onChange={v => modulating ? setRoute(id, source, Math.round(v)) : setParameter(id, Math.round(v))} onRelease={() => { if (modulating&&!locked) setTool("value"); }} />}
      </div>
      <KnobValue label={modulating?`${physicalSources[source]} to ${p.name}`:p.name} title={`${"strike" in p ? "Next strike" : "Live"}: ${p.describe(Math.round(effective*(coarse?2*coarseSpan:65535)))}`}
        text={modulating ? (format??depthPercent)(value) : [4,5,14,18,19].includes(id)?p.describe(value).split(" ")[0]:p.describe(value)}
        parse={modulating ? (id===35?parsePairDepth:coarse?parseCoarseDepth:id===pitchTarget?parsePitchDepth:depthParser) : readoutParser(p.describe,0,coarse?2*coarseSpan:65535)} disabled={busy||unavailable||blocked||routeFull}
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

    <PresetLibrary preset={namedPreset} onUnsaved={setUnsaved} onSaved={()=>{if(preset.bypassed)setPreset(x=>withBypassed(x,()=>({})));}} client={ready?client:undefined} disabled={busy} onRename={value=>replacePreset(p=>({...p,name:value}))} onBusy={v=>{if(v){edits.current.clear();clearTimeout(fxTimer.current);setFxWaiting(false);}setLoading(v);}} onLoad={async p=>{if(!isPhysicalPreset(p))throw Error('Select the matching engine.');await apply(p);}} onDeviceLoad={async(engine,name)=>{edits.current.clear();clearTimeout(fxTimer.current);retainedDraft.current=true;const value=await client!.readSound(name);if(engine!==2&&engine!==3){writeStoredText(localStorage, presetDraftKey(engine),JSON.stringify(value));onDeviceEngineLoaded?.(engine as 7);return;}if(!isPhysicalPreset(value))return;setDevice(await client!.status());resetPreset(value);}}/>
    <PerformanceRow transport={transport} disabled={busy} voiceControls={advanced?<MonoControls polyAvailable={dspAllows(preset,{...preset,mono:{...(preset.mono??{glideMs:0}),flags:(preset.mono?.flags??0)&~3}})} value={preset.mono} disabled={busy} onChange={setMono}/>:undefined}/><ControllerControls transport={transport} disabled={busy} onState={visual.setController}/>

    <ModulationToolbar tools={<MatrixButton open={matrixOpen} disabled={busy} onOpen={()=>{setRouteMenu(undefined);setSourceMenu(undefined);setMatrixOpen(true);}}/>} onFold={() => {
      setTool("value"); setLocked(false); setSourceEditor(undefined); setBudgetSource(undefined);
    }} history={<SoundHistory canUndo={canUndo} canRedo={canRedo} disabled={busy||sampleEditor} onUndo={()=>restoreHistory("undo")} onRedo={()=>restoreHistory("redo")}/>}
      sources={<ModulationSources localId={physicalIndex} keyTracking={keyTracking}
        selected={tool==="modulate"?source:undefined} locked={locked} editor={sourceEditor}
        dragged={dragged} edit={setSourceEditor} count={i=>Array.from({length:physicalTargetCount},(_,id)=>id).reduce((n,id)=>n+(playingDepth(preset,id,i)?1:0),0)+rackRouteCount(preset.effects,i)}
        events={i=>({...dragBind(i),onPointerEnter:()=>{setBudgetTarget(undefined);setBudgetSource(i);},onPointerLeave:()=>setBudgetSource(undefined),onFocus:()=>{setBudgetSource(i);setBudgetFocus(undefined);},onBlur:()=>setBudgetSource(undefined)})}
        select={(id,lock)=>{setLocked(lock);if(id===undefined){setTool("value");setBlockedTip(undefined);return;}setSource(id);setTool("modulate");}}/>}      hint={tool === "modulate" ? `${physicalSources[source]}${locked?" locked":""} → drag knobs${source >= 3 && source<5 ? " · neutral uses the base value; negative depth reverses":""} · ${locked?"click it again or Esc to finish":"Shift-click to lock"}` : `Drag knobs · drag a source onto a knob · ⌥/Alt-drag adds ${sourceShortNames[source]} · drag a route ring or chip for depth`}
      budget={<ModulationBudget flash={budgetAlerts} mono={!!((preset.mono?.flags??0)&3)} label="DSP budget" capacity={dspLimitUs} used={budget.us} connections={budget.connections} projected={budgetProjection?.us} contribution={budgetSource!==undefined?dspSourceContribution(preset,budgetSource):undefined}/>}>
    {sourceEditor!==undefined && (sourceEditor<7||sourceEditor===springSource||secondEditor) && <ModSourceEditor
      source={secondEditor?sourceEditor-5:sourceEditor} title={sourceEditor===5||sourceEditor===10?`Envelope ${secondEditor?2:1}`:sourceEditor===6||sourceEditor===11?`LFO ${secondEditor?2:1}`:undefined}
      settings={sourceSettings} onChange={editSourceSetting}
      spring={sourceEditor===springSource?{settings:springSettings(preset.effects),live:springSource,onChange:(setting,value)=>setRackControls(springPatch(preset.effects,setting,value))}:undefined}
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
    <SynthHeader flash={alerts} name={engineNames[2]} detail="Stereo" activity={activity} message={message} failed={failed}
      away={away} busy={busy||!client} storage={advanced?<AssetStorageSelector client={client??undefined} disabled={busy}/>:undefined}
      state={boardState({connected:!!transport,away,ready,deviceState:device?.state})}
      onStart={() => { edits.current.clear(); void operation(async () => { await client!.load({ ...preset, name },false); return client!.start(); },"Starting synth…"); }} onStop={() => void operation(() => client!.stop())}>
      {client && <SoundSyncButtons unsaved={unsaved} disabled={!ready || busy} onSend={() => void apply({ ...preset, name }).catch(fail)}
        onLoad={() => void operation(async () => { edits.current.clear(); const state = await client.read(); retainedDraft.current = true; setPreset({ ...state.preset, name }); return state; }, "Reading the HexBoard’s sound…")}/>}
      {transport && failed && <button onClick={() => setConnectionAttempt(value => value + 1)}>Retry synth connection</button>}
    </SynthHeader>

    <div className="physical-workspace"><div className="instrument-workspace">
    <div className="physical-grid compact-shaping"><fieldset className={`material-panel exciter-panel${preset.sample.enabled&&!bowMode?" sample-exciter":""}`} disabled={busy}><legend>Exciter <select className="exciter-mode" aria-label="Exciter" title={exciterHint} value={exciter} onChange={e=>chooseExciter(e.target.value as ExciterMode)}>{exciterModes.map(mode=><option key={mode} value={mode}>{exciterNames[mode]}</option>)}<option value="sample">Sample</option></select></legend>
      {exciter!=="sample"&&characterPad(gesture?gesture.join(" and "):pick?"Plectrum character":brush?"Brush character":showBowPad?"Bow character":"Striker material",
        showBowPad?23:2,showBowPad?22:12,gesture?gesture[1]:brush?"Density":showBowPad?"Speed":"Hardness",
        gesture?gesture[0]:pick||brush?"Stiffness":showBowPad?"Force":"Resonance",exciterCorners,showBowPad?[]:strikerMaterials,true)}
      {exciter==="sample"&&<>
        <div className="sample-panel-controls">{control(32)}</div>
        <div className="sample-access">
          <button type="button" disabled={busy} onClick={()=>setSampleEditor(true)}>{preset.sample.frames.length?"Edit sample…":"Import sample…"}</button>
          {preset.sample.frames.length>0&&<span>{preset.sample.name} · {Math.round(preset.sample.frames.length/16)} ms</span>}
        </div>
      </>}
    </fieldset>
    <fieldset className="material-panel resonator-panel" disabled={busy}>
      <legend title="Drag the pad or choose a corner. The ring follows modulation.">Resonator</legend>
      {characterPad("String material",6,1,"Stiffness","Loss",stringCorners,stringMaterials,false)}
    </fieldset>
    <fieldset className="tuning-panel" disabled={busy}>
      <legend>Tuning</legend>
      <div className="tuning-row">
        {control(coarseTarget)}{control(pitchTarget)}
        <div className="dispersion-bank">
          <Dispersion/>
          <div className="wire-choices">{wireMaterials.map(({name,x,y})=>
            <button key={name} aria-pressed={preset.parameters[6]===x&&preset.parameters[1]===y}
              onClick={()=>setMaterial(6,1,x,y)}>{name}</button>)}</div>
        </div>
      </div>
    </fieldset>
    <fieldset className="response-panel" disabled={busy}><legend>String response</legend><StringResponseView disabled={driveUnavailable}/><div className="knob-bank">{control(0)}{control(3)}{control(26)}{control(28)}{control(7)}</div>
      <div className="drive-controls">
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
      </div>
      <p className="panel-note">{stage===1?"After each string · keeps the vibration intact":"At the bridge · changes the way the string rings"}</p>
    </fieldset>

      <fieldset className="spatial-panel" disabled={busy}><legend>String workspace</legend>
      <div className="string-group string-partner" role="group" aria-label="Partner string">
        <div className="string-modes">
          <label title="Ratios and cents stay fixed when you change keyboard tuning.">Partner
            <select value={interval>=256?"ratio":interval} disabled={busy||client?.supportsStringModes===false}
              onChange={e=>e.target.value==="ratio"?setRatio(3,2):setModSetting(pitchWords.partner,Number(e.target.value))}>
              <option value={0}>Off</option>
              {(!details||interval===1)&&<option value={1}>Detune +7¢</option>}
              {details&&<option value={4}>Custom detune</option>}
              <option value={2}>Fifth</option>
              <option value={3}>Octave</option>
              {extended&&<option value="ratio">Ratio</option>}
            </select>
          </label>
          {interval>=256&&<>
            <label>Ratio<select value={fraction} onChange={e=>{const [n,d]=e.target.value.split("/").map(Number);setRatio(n,d);}}>
              {!ratioChoices.some(([v])=>v===fraction)&&<option>{fraction}</option>}
              {ratioChoices.map(([v,label])=><option key={v} value={v}>{v} · {label}</option>)}
            </select></label>
            <div className="pair-ratio">{["Numerator","Denominator"].map((name,i)=><select key={name} aria-label={name} title={name} value={i?denominator:numerator}
              onChange={e=>i?setRatio(numerator,Number(e.target.value)):setRatio(Number(e.target.value),denominator)}>
              {Array.from({length:16},(_,j)=><option key={j}>{j+1}</option>)}
            </select>)}</div>
          </>}
          {details&&(interval===4||(extended&&interval!==0))&&
            <PartnerCents key={interval} value={modes[pitchWords.partnerTune]-2400} change={setPartnerCents} disabled={busy}/>}
          {interval===4&&<div className="pair-shortcuts">
            {[-7,0,7].map(cents=><button key={cents} type="button" disabled={busy}
              onClick={()=>setPartnerCents(cents)}>{cents?signedCents(cents):"Unison"}</button>)}
          </div>}
        </div>
        <div className="knob-bank">
          {control(30)}{details&&(extended||interval===4)&&control(35)}{details&&control(36)}{details&&control(37)}
        </div>
      </div>
      <div className="string-workspace-heading"><span>Drag the exciter and pickups</span><span className="string-motion-actions"><span title="Approximation of the last reported key, not an audio waveform">Motion preview</span><button type="button" disabled={!motionEnabled} aria-label="Replay string motion preview" title="Replay motion · visual only" onClick={()=>setMotionReplay(v=>v+1)}>▷</button><button type="button" aria-label={motionEnabled?"Pause string animation":"Enable string animation"} aria-pressed={motionEnabled} title={motionEnabled?"Pause animation":"Enable animation"} onClick={()=>setMotionEnabled(v=>!v)}>{motionEnabled?"Ⅱ":"↻"}</button></span></div>
      <PreviewValues ids={previewParameterIds}>{effective => {
        const balance=effective[36]*100,tone=effective[37]*100,surface=Math.round((effective[38]*2-1)*100);
        const partner=partnerRatio(interval)*2**((effective[35]*2-1)*2);
        const direct=partner?Math.max(.2,Math.min(1,2-balance/50)):1;
        const harmonic=node===7?2+Math.max(0,effective[29]-.1)*6/.9:node+2;
        const pickup=.05+.9*effective[5], rightPickup=.05+.9*effective[14], dropCenter=.05+.9*effective[18], dropRadius=.45*effective[19];
        return <PreviewExpression>{live => <svg className="string-view" data-pair={!!partner} viewBox={`0 ${-(marbleMode?32:0)-(partner?40:0)} 600 ${145+(marbleMode?32:0)+(partner?40:0)}`} role="group" aria-label="String positions">

        <defs><linearGradient id={stringGradient} gradientUnits="userSpaceOnUse" x1="30" x2="570" y1="0" y2="0"><stop offset="0" stopColor="var(--synth-1)"/><stop offset="1" stopColor="var(--synth-2)"/></linearGradient></defs>
        <line className="string-glow" style={{opacity:.18*direct}} x1="30" x2="570" y1="82" y2="82" stroke={`url(#${stringGradient})`} />
        <line className="string-rest" opacity={direct} x1="30" x2="570" y1="82" y2="82" stroke={`url(#${stringGradient})`} />
        <StringAnimation harmonic={harmonic} direct={direct} partner={partner} exciter={exciter} values={effective} balance={balance} tone={tone} signature={exciter+modes.slice(173,180).join(",")+preset.parameters.join(",")+preset.routes.join(",")+preset.modulation.routes.join(",")} live={live} playing={device?.state==="playing"} replay={motionReplay} enabled={motionEnabled}/>
        {[5,14].map(id=><circle key={id} cx={position(id)} cy="82" r="6" fill="var(--synth-scope)" stroke={id === 5 ? "var(--synth-1)" : "var(--synth-2)"} strokeWidth="2" />)}
        <line x1={30 + pickup * 540} x2={30 + pickup * 540} y1="64" y2="104" stroke="var(--synth-1)" strokeWidth="2" strokeDasharray="4 3" opacity=".8" />
        <line x1={30 + rightPickup * 540} x2={30 + rightPickup * 540} y1="70" y2="115" stroke="var(--synth-2)" strokeWidth="2" strokeDasharray="4 3" opacity=".8" />
        {marbleMode && <><line x1={30+540*Math.max(.05,dropCenter-dropRadius)} x2={30+540*Math.min(.95,dropCenter+dropRadius)} y1="0" y2="0" stroke="#b9d6f0" strokeWidth="8" opacity=".4" />{handle(18,"Drop center",0,"#b9d6f0")}</>}{handle(4, exciterLabel, 40, "#d7ac68")}{handle(5, "Pickup L", 75, "var(--synth-1)")}{handle(14, "Pickup R", 106, "var(--synth-2)")}
        <text x="30" y="99" fill="currentColor" fontSize="11">Nut</text><text x="570" y="99" textAnchor="end" fill="currentColor" fontSize="11">Bridge</text>
      <g pointerEvents="none">
        {Array.from({length:Math.ceil(harmonic)-1},(_,i)=><path key={i} transform={`translate(${30+540*(i+1)/harmonic} 82)`}
          d="M0 -9L6 0 0 9 -6 0Z" stroke="#efb86b" strokeWidth="2" fill="#efb86b" fillOpacity={effective[29]} opacity={.35+.65*effective[29]}/>)}
        {!!surface&&<path d={surface>0?'M505 89l5 -7 5 7 5 -7 5 7 5 -7 5 7':'M505 82h30'}
          stroke={surface>0?'#efb86b':'#b29aff'} fill="none" strokeLinecap="round" strokeWidth={2+Math.abs(surface)*.07}/>}
        {!!sensor&&[pickup,rightPickup].map((x,i)=><path key={i} stroke={i?'var(--synth-2)':'var(--synth-1)'} strokeWidth="2" fill="none"
          transform={`translate(${30+540*(sensor===2?.2+.8*x:x)} 82)`}
          d={sensor===1?'M-6 -10L0 -16L6 -10':sensor===2?'M-4 -7H4V7H-4Z':'M-10 -6Q-17 0 -10 6M10 -6Q17 0 10 6'}/>)}
      </g></svg>}</PreviewExpression>; }}</PreviewValues>
      <div className="string-group string-position" role="group" aria-label="Position">
        <div className="string-modes">{modeSelect(pitchWords.pickup,"Pickup",["Standard","Bright","Twin coil","Magnetic"])}</div>
        <div className="knob-bank">{[4,5,14,15].map(control)}</div>
      </div>
      <fieldset className="string-preparation">
        <legend>String preparation</legend>
        <div className="string-group string-harmonics" role="group" aria-label="Harmonics and surface">
          <div className="string-modes">{modeSelect(pitchWords.touchNode,"Harmonic node",["½ · Octave","⅓ · Twelfth","¼ · Two octaves",...(details?["⅕ · Fifth partial","⅙ · Sixth partial","⅐ · Seventh partial","⅛ · Eighth partial","Sweep 2–8"]:[])])}</div>
          <div className="knob-bank">{control(29)}{details&&control(38)}</div>
        </div>
        <div className="contact-panel" role="group" aria-label="String contact">
          <div className="contact-header">
            <strong>Contact</strong>
            <div className="source-tabs" role="group" aria-label="Contact mode">
              {([["Off",0],["Rattle",2],["Mute",3],["Marbles",4]] as const).map(([mode,index])=><button key={mode} aria-pressed={contact===index} onClick={()=>setParameter(8,Math.round(index*65535/4))}>{mode}</button>)}
            </div>
            {contact!==0&&<div className="source-tabs" role="group" aria-label="Contact starts"><span>Starts</span><button type="button" aria-pressed={preset.parameters[31]<=32767} onClick={()=>setParameter(31,0)}>Note on</button><button type="button" aria-pressed={preset.parameters[31]>32767} onClick={()=>setParameter(31,65535)}>Note off</button></div>}
          </div>
          {contact===2&&<p className="panel-note">Lower Clearance to catch quieter notes. Raise Mass for a lower ring.</p>}
          {contact===3&&<p className="panel-note">Lower Clearance to damp the string sooner.</p>}
          {contact===1&&<p className="panel-note">Legacy Bounce · choose another contact to replace it.</p>}
          {contact!==0&&<>
            {preset.parameters[31]>32767&&<p className="panel-note">Contact begins on key release · raise Release time for longer gestures</p>}
            <div className="knob-bank">{(marbleMode ? [16,17,18,19,20] : contact===3 ? [16,9,10] : [16,9,10,11,13]).map(control)}</div>
            {marbleMode && materialMenu("Marble",24,25,strikerMaterials)}
            {marbleMode && <div className="contact-material"><div className="material-surface"><div className="material-pad" role="slider" tabIndex={busy?-1:0} aria-label="Marble material" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(preset.parameters[24]/65535*100)} aria-valuetext={`${Math.round(preset.parameters[24]/65535*100)} percent hardness, ${Math.round(preset.parameters[25]/65535*100)} percent resonance`}
              onPointerDown={e=>{if(!busy){e.currentTarget.setPointerCapture(e.pointerId);marbleMaterialMove(e);}}} onPointerMove={e=>{if(!busy&&e.currentTarget.hasPointerCapture(e.pointerId))marbleMaterialMove(e);}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
              onKeyDown={e=>{if(busy)return;const axis=e.key==="ArrowLeft"||e.key==="ArrowRight"?24:25;if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();setParameter(axis,Math.max(0,Math.min(65535,preset.parameters[axis]+(e.key==="ArrowRight"||e.key==="ArrowUp"?1:-1)*(e.shiftKey?6554:1311))));}}}><PadLabels corners={["Wood","Steel","Rubber","Plastic"]} x="Hardness" y="Resonance"/><span className="material-dot" style={{left:`${preset.parameters[24]/65535*100}%`,top:`${100-preset.parameters[25]/65535*100}%`}} /></div></div><div className="physical-grid mini-controls">{[24,25].map(control)}</div></div>}
          </>}
        </div>
      </fieldset>
    </fieldset>

    </div>
    </div>
    <div className="engine-side">
      <FxRackEditor bypass={bypassEdit} before={bodyPanel} rack={preset.effects} canApply={rack=>dspAllows(preset,{...preset,effects:rack})} onPreview={rack=>{setFxPreview(rack);setBudgetSource(undefined);}} targeting={{tool,source,values:[],lfoUnipolar:[!!preset.modulation.settings[14],!!preset.modulation.settings[pitchWords.secondMod+14]],drag,highlight,finish:()=>{if(!locked)setTool("value");},focus:()=>setSourceEditor(undefined)}} busy={busy} waiting={fxWaiting} onChange={(rack,reorder)=>reorder?setEffects(rack):setRackControls(rack)}/>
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
