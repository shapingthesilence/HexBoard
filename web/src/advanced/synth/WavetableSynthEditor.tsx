import {ModulationSources} from "./ModulationSources.tsx";
import {fxBypassed,fxBypassCell} from './schema.ts';
import {fromPhysical,keptRange} from './modulation.ts';
import {fxRouteDepth,fxRoutePatch,fxRouteRange,rackDragOffset,rackDrop,rackRouteCount} from './fxRouting.ts';
import type {SoundPreset} from './presetLibrary.ts';
import {springPatch, springSettings} from './modSpring.ts';
import {SampleEditor} from './SampleEditor.tsx';
import {factoryAttackSamples,validateAttack,upgradeLegacyAttack,sampleChecksum,attackDescriptor,attackChannels,attackSampleRate,attackRate,maxAttackWords,AttackEncoding,attackPitchCents,attackPitchCentre} from './wavetableAttack.ts';
import {auditionAttack,attackPlaybackRatio,builtInAttack,pcmChannels,shapedAttack} from './attackAudition.ts';
import {isTwelveEqual,pitchOffsetText} from './pitchUnits.ts';
import {defaultSample,type SampleExciter} from './schema.ts';
import {AssetStorageSelector} from "./AssetStorageSelector.tsx";
import {LayersPicture,SubWave,WaveIcon,IntervalControls,PartialsDialog,PartialsPicture,ratioChoices} from './WavetableIntervalControls.tsx';
import {CurveEditor,type CurvePreset} from './CurveEditor.tsx';
import {MatrixButton,ModulationMatrix} from './ModulationMatrix.tsx';
import {CurveSelect, ModifierList, newModifier} from './ConnectionEditor.tsx';
import {bipolar,bodyPartials,unisonPitches,customBody,defaultTuning,type TuningGrid} from './wavetableIntervals.ts';
import {MonoControls} from './MonoControls.tsx';
import {useBoardGlide} from './useBoardGlide.ts';
import {PresetLibrary} from './PresetLibrary.tsx';
import {isWavetablePreset,presetDraftKey} from './presetLibrary.ts';
import {defaultMono, type MonoConfig} from './mono.ts';
import {CurvedEnvelope} from './CurvedEnvelope.tsx';
import {curveBend, curveWord} from './envelopeCurve.ts';
import {factoryTables} from './wavetable/factory.ts';
import {WavetableImporter} from './WavetableImporter.tsx';
import {getTable,listTables,putTable,importTable,exportTable,presetTable,type TableAsset,type TableRef} from './wavetable/library.ts';
import {getAsset,listAssets,putAsset} from './assets/store.ts';
import {attackAsset,attackSample,type StoredAsset} from './assets/assets.ts';
import {hasFactorySource,factoryAssets} from './assets/factory.ts';
import {FxRackEditor} from './FxRackEditor.tsx';
import {useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import type {MidiTransport} from '../../midi/types.ts';
import {PhysicalSynthClient, type PhysicalState} from './client.ts';
import {TableUpdatePrompt} from './TableUpdate.tsx';
import {synthErrorMessage} from './requestError.ts';
import {useAutosave} from '../../editor/useAutosave.ts';
import {writeStoredText} from '../../editor/autosave.ts';
import {useEditHistory} from './useEditHistory.ts';
import {wavetableDraft, wavetableDraftKey as draftKey} from './editorDraft.ts';
import {startVisibleAnimation} from '../../animation.ts';
import {WavetablePreview} from './wavetablePreview.ts';
import {PreviewNote, PreviewContext, PreviewSource, PreviewValues} from './SynthVisualPreview.tsx';
import {PerformanceRow} from './PerformanceRow.tsx';
import {ControllerControls} from './ControllerControls.tsx';
import {ModulationBudget,useBudgetNoticeExpiry} from './ModulationBudget.tsx';
import {ModSourceEditor, timeValue} from './ModSourceEditor.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import {Knob, KnobValue,  modulationCursor} from './SynthControls.tsx';
import {depthParser, depthPercent, eitherParser, readoutParser, signedCents} from './valueEntry.ts';
import {targetingEscape} from './modulationTargeting.ts';
import {KnobRoutes, RouteMenu, SourceMenu, dropDepth, useSourceDrag, bypassStore, withBypassed, type BypassEdit} from './modulationGestures.tsx';
import {type FxRack,fxPressureCell, pressureSmoothingPatch, fxSharedRow,fxShared,modulationRate, modulationSeconds} from './schema.ts';
import {
  P, S, Warp, curveWords, driveCustom, subNames, driveNames, unisonNames,bodyMotionNames,partialBase,partialField,modSettingCount, osc2Names, osc2IndependentTable, osc2LinkedTable, filterNames, filterHasAmount, filterGain, modulatable, option, optionValue, parameterCount,
  resonatorNames, tableCrc, routeDepth, routesUsed, sameWavetable, activeSource, transientNames, warpAmountDescription, warpNames, wavetableEngine,
  wavetableParameters, wavetablePreset, wavetableSourceColors, matrixBase, curveBase, modifierKey, rackConnectionOf, matrixCurvePresets, bakedWavetable, routeActive, routeInUse, withBypass, rackConnection, rackConnectionTarget, unusedModifier, type WavetableModifier, wavetableSourceShort, wavetableSourceIds, wavetableSources, withRoute, withSource, routeSwings, bipolarSource, pitchDepthSpan, sourceCount, type WavetablePreset,
  attackFadeText, attackGainText, attackGainWord,
} from './wavetableSchema.ts';
import {overBudget,silentText,useSilentSound} from './overBudget.ts';
import {filterOpen, wavetableAmountActive, dspLimitUs, wavetableCost, wavetableSourceCost, type WavetableStage} from './dspBudget.ts';
import {DriveScope, FilterCurve, ResonatorPartials, SignalFlow, TableTerrain, UnisonField, WarpScope, type FlowPower} from './WavetableVisuals.tsx';
import {EffectPower} from './FxRackEditor.tsx';
import './PhysicalSynthEditor.css';
import './SynthIdentity.css';
import './WavetableSynthEditor.css';
import {SynthHeader, ModulationToolbar, ExpressionPanel, SoundHistory, SoundSyncButtons, boardState, engineNames, historyKey, tiltDegrees} from './SynthShell.tsx';

// Browser storage can be unavailable (private windows, tests); nothing here depends on it.
const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: unknown) => { try { writeStoredText(localStorage, key, JSON.stringify(value)); } catch { /* Keep working without persistence. */ } };
// Controls whose neutral value is the centre (double-click resets there). Level resets to 0 dB instead.
const centredParameters = new Set<number>([...Array.from({length:4},(_,j)=>P.Partial1Pan+j*7),...Array.from({length:4},(_,j)=>P.Partial1Interval+j*7),P.Coarse, P.Fine, P.SubCoarse, P.SubFine, P.Osc2Coarse, P.Osc2Fine, P.FilterStereo, P.FilterGain, P.AttackPitch, P.AmpAttackCurve, P.AmpDecayCurve, P.AmpReleaseCurve]);
// Starting shapes for the drawn curves.
const warpCurvePresets: CurvePreset[] = [
  {name: 'Early', nodes: [{x: .25, y: .6, bend: 0}, {x: 1, y: 1, bend: 0}]},
  {name: 'Hold', nodes: [{x: .35, y: .5, bend: 0}, {x: .65, y: .5, bend: 0}, {x: 1, y: 1, bend: 0}]},
  {name: 'Steps', nodes: [{x: .25, y: .25, bend: -1}, {x: .5, y: .5, bend: -1}, {x: .75, y: .75, bend: -1}, {x: 1, y: 1, bend: -1}]},
];
const driveCurvePresets: CurvePreset[] = [
  {name: 'Soft', nodes: [{x: .6, y: .85, bend: -.25}, {x: 1, y: 1, bend: -.4}]},
  {name: 'Hard', nodes: [{x: .5, y: 1, bend: 0}, {x: 1, y: 1, bend: 0}]},
  {name: 'Fold', nodes: [{x: .5, y: 1, bend: 0}, {x: 1, y: 0, bend: 0}]},
  {name: 'Crush', nodes: [{x: .25, y: .3, bend: -1}, {x: .5, y: .55, bend: -1}, {x: .75, y: .8, bend: -1}, {x: 1, y: 1, bend: -1}]},
];
const stageOrder: {id: WavetableStage; label: string}[] = [
  {id: 'oscillator', label: 'Osc 1'}, {id: 'warp', label: 'Warp'}, {id: 'unison', label: 'Unison'},
  {id: 'resonator', label: 'Resonator'}, {id: 'drive', label: 'Drive'}, {id: 'filter', label: 'Filter'}, {id: 'amp', label: 'Volume'}, {id: 'fx', label: 'FX rack'}, {id: 'output', label: 'Output'}
];
/** Pitch offsets (not Fine or Detune) read in semitones when the board's tuning is 12 equal steps. */
const isPitchOffset = (id: number) => id === P.Coarse || id === P.SubCoarse || id === P.Osc2Coarse || id === P.AttackPitch || partialField(id) === 1;
/** `random`: the LFO is Random, whose Smoothing is the part of each step spent gliding. */
function modText(id: number, v: number, random = false) {
  if (id === 15 && random) return `${Math.round(v / 65535 * 100)}% glide`;
  if (id === 2) return `${Math.round(v / 65535 * 100)}%`;
  if (id === 8) return `${modulationRate(v).toFixed(2)} Hz`;
  if (id === 11) return `${Math.round(v / 65535 * 360)}°`;
  if (id === 15) return `${Math.round(v / 65535 * 500)} ms`;
  if (id === 6) return v < 24000 ? 'Fast rise' : v > 41000 ? 'Slow rise' : 'Linear';
  const t = modulationSeconds(v); return t < 1 ? `${Math.round(t * 1000)} ms` : `${t.toFixed(1)} s`;
}

export function WavetableSynthEditor({ transport,onDeviceEngineLoaded,away,incoming }: { transport?: MidiTransport;onDeviceEngineLoaded?:(engine:2|7)=>void;away?:string;incoming?:SoundPreset }) {
  const {value: preset, set: setPreset, reset: resetPreset, replace: replacePreset, undo, redo, canUndo, canRedo, begin: beginEdit, end: endEdit} = useEditHistory<WavetablePreset>(()=>incoming&&isWavetablePreset(incoming)?incoming:wavetableDraft(), sameWavetable);
  const [tables,setTables]=useState<TableRef[]>([]),[selectedTable,setSelectedTable]=useState<TableAsset>(),[importing,setImporting]=useState<'new'|'edit'|undefined>();
  useEffect(()=>{void listTables().then(setTables).catch(()=>undefined);},[]);
  useEffect(()=>{let disposed=false;setSelectedTable(undefined);if(tableCrc(preset))void presetTable(tableCrc(preset),preset.table?.id).then(t=>{if(!disposed)setSelectedTable(t);}).catch(error=>{if(!disposed)fail(error);});return()=>{disposed=true;};},[preset.table?.id,tableCrc(preset)]);
  // Attack recordings: yours (in this browser) and those the factory sounds carry.
  const [attacks,setAttacks]=useState<StoredAsset[]>([]);
  const refreshAttacks=()=>listAssets('attack').then(setAttacks).catch(()=>undefined);
  useEffect(()=>{void refreshAttacks();},[]);
  // A sound names its attack by identity; fetch the audio for editing and playing.
  const [attackMissing,setAttackMissing]=useState(false);
  useEffect(()=>{
    const a=preset.attack;setAttackMissing(false);if(!a||a.frames)return;let disposed=false;
    void getAsset(a.id!).then(asset=>{if(disposed)return;if(asset?.kind!=='attack'){setAttackMissing(true);return;}replacePreset(x=>x.attack&&x.attack.id===a.id&&!x.attack.frames?{...x,attack:{...attackSample(asset),name:a.name}}:x);}).catch(()=>{if(!disposed)setAttackMissing(true);});
    return()=>{disposed=true;};
  },[preset.attack?.id,preset.attack?.frames]);
  const [attackOpen,setAttackOpen]=useState(false),[curveOpen,setCurveOpen]=useState<'warp'|'drive'>(),[matrixOpen,setMatrixOpen]=useState(false);
  // A matrix curve opened from a knob's route popup.
  const [curveDrawing,setCurveDrawing]=useState<number>();
  const [partsOpen,setPartsOpen]=useState(false),[activePart,setActivePart]=useState<number>(),[tuning,setTuning]=useState<TuningGrid>(defaultTuning);
  const p = preset.parameters;
  const bypassEdit:BypassEdit={routes:preset.bypassed,update:change=>{retainedDraft.current=true;setPreset(x=>withBypassed(x,change));}};
  const toRackSource=(i:number)=>i===S.Joystick?7:i===S.Pedal?8:i===S.Spring?9:i===S.Lfo2?11:i===S.TiltX||i===S.TiltY||i===S.Lfo1?i:-1;
  const bypassedChoices = useRef<Record<number, number>>({});
  const root = useRef<HTMLElement>(null);
  const [preview] = useState(() => new WavetablePreview(preset));
  const [client, setClient] = useState<PhysicalSynthClient>();
  const [device, setDevice] = useState<PhysicalState>(), [ready, setReady] = useState(false), [loading, setLoading] = useState(false), [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState(''), [failed, setFailed] = useState(false), [progress, setProgress] = useState<Progress>(), [operationLabel, setOperationLabel] = useState('Updating synth…');
  const [unsaved,setUnsaved]=useState(false);
  const [tool, setTool] = useState<'value' | 'modulate'>('value'), [locked, setLocked] = useState(false), [source, setSource] = useState<number>(S.Pressure);
  const [sourceMenu, setSourceMenu] = useState<{target: number; x: number; y: number}>();
  const [routeMenu, setRouteMenu] = useState<{target: number; source: number; x: number; y: number}>(), [sourceEditor, setSourceEditor] = useState<number>(), [budgetSource, setBudgetSource] = useState<number>(), [hoverTarget, setHoverTarget] = useState<number>();
  const [focused, setFocused] = useState<string>();
  // Which modulation each knob's route row shows, where the player has picked one.
  const [routeFocus, setRouteFocus] = useState<Record<number, number>>({});
  const edits = useRef(new Map<string, () => Promise<unknown>>()), flushing = useRef(false), libraryBusy=useRef(false), alive = useRef(true), progressRef = useRef<Progress | undefined>(undefined), retainedDraft = useRef(!!incoming||stored(draftKey) !== null);
  const deviceRef = useRef<PhysicalState | undefined>(undefined); deviceRef.current = device;
  const cost = useMemo(() => wavetableCost(preset), [preset]);
  // Silent: the board cannot play this sound yet, so nothing is sent to it.
  const silent = useSilentSound(preset, cost.fits, loading || !!progress || !client || !ready, async () => await loadOnDevice(preset, true) !== false);
  const onDevice = ready && !silent.on && device?.instrument === wavetableEngine;
  // Pitch offsets in the unit that suits the board's tuning; other readouts as the schema describes them.
  const semitones = isTwelveEqual(tuning);
  const describeOf = (id: number) => id === P.AttackPitch ? (v: number) => pitchOffsetText(attackPitchCents(v), semitones)
    : isPitchOffset(id) ? (v: number) => pitchOffsetText(bipolar(v) * 2400, semitones) : wavetableParameters[id].describe;
  /** Modulation depth on a pitch knob reads as the pitch it swings; elsewhere as percent of the range. */
  const depthText = (id: number, depth: number) => { const span = pitchDepthSpan(id); return span ? isPitchOffset(id) ? pitchOffsetText(depth / 65536 * span, semitones) : signedCents(depth / 65536 * span) : depthPercent(depth); };
  const depthEntry = (id: number) => pitchDepthSpan(id) ? eitherParser(readoutParser(d => depthText(id, d), -65536, 65536), depthParser) : depthParser;
  // Each refusal or error flashes the status line (and the meter for the DSP budget), so it is noticed.
  const [alerts, setAlerts] = useState(0), [budgetAlerts, setBudgetAlerts] = useState(0);
  const notify = (text: string) => { setFailed(true); setMessage(text); setAlerts(n => n + 1); if (text.startsWith('DSP budget full')) setBudgetAlerts(n => n + 1); };
  const fail = (error: unknown) => { const text = synthErrorMessage(error); if (alive.current && text !== undefined) notify(text); };

  useAutosave(() => store(draftKey, preset), [preset]);
  useEffect(() => preview.configure(preset, !!client && ready, 0), [preview, preset, client, ready]);
  useEffect(() => startVisibleAnimation(root.current!, preview.advance), [preview]);
  useEffect(() => {
    let disposed = false, polling = false, statusPolling = true;
    const c = transport ? new PhysicalSynthClient(transport, value => { if (!disposed) { progressRef.current = value; setProgress(value); if (value) setFailed(false); } }, true) : undefined;
    setClient(c); setReady(false); silent.set(false); preview.setExpression(); preview.setController(); edits.current.clear(); flushing.current = false; alive.current = true;
    if (!c) { setMessage(''); return () => { alive.current = false; }; }
    void (async () => {
      try {
        const state = await c.status(); if (disposed) return;
        const grid=await c.readTuning();if(!disposed)setTuning(grid);
        setDevice(state); setReady(true); setFailed(false);
        if (retainedDraft.current && state.state === 'stopped' && overBudget(preset)) silent.set(true);
        if (state.instrument === wavetableEngine && !retainedDraft.current) {
          const held = await c.readWavetable(), attack=await c.readWavetableAttack(held.patch), effects = await c.readEffects(), mono = await c.monoSettings();
          const crc = tableCrc(held.patch);
          const found = crc ? [...factoryTables, ...await listTables()].find(t => t.crc === crc) : undefined;
          if (!disposed && !retainedDraft.current)
            resetPreset({...wavetablePreset('Device RAM', {...held.patch,attack}), effects, mono, table: found ? {id: found.id, name: found.name} : undefined});
        }
        setMessage(state.instrument === wavetableEngine ? state.state === 'playing' ? 'LunaWave running. Play the keys.' : 'LunaWave selected. Start the synth to play.' : retainedDraft.current ? 'Draft retained. Start synth to hear it.' : 'Start synth to load this sound.');
      } catch (error) { if (!disposed) fail(error); } finally { statusPolling = false; }
    })();
    const poll = setInterval(() => { if (disposed || statusPolling || document.hidden || libraryBusy.current || progressRef.current || flushing.current) return; statusPolling = true; void c.status().then(s => { if (!disposed) { setDevice(s); setReady(true); } }).then(async()=>{const grid=await c.readTuning();if(!disposed)setTuning(grid);}).catch(error => { if (!disposed) fail(error); }).finally(() => { statusPolling = false; }); }, 2000);
    const expression = setInterval(() => { if (polling || disposed || document.hidden || libraryBusy.current || progressRef.current) return; polling = true; void c.expression().then(v => { if (!disposed) preview.setExpression(v); }).catch(() => undefined).finally(() => { polling = false; }); }, 60);
    const flush = setInterval(() => {
      if (libraryBusy.current || flushing.current || !edits.current.size) return; flushing.current = true;
      void (async () => {
        try { while (edits.current.size && !disposed) { const [key, update] = edits.current.entries().next().value!; edits.current.delete(key); await update(); } if (!disposed) setFailed(false); }
        catch (error) { if (!disposed) { edits.current.clear(); fail(error); } }
        finally { flushing.current = false; }
      })();
    }, 100);
    return () => { disposed = true; alive.current = false; clearInterval(poll); clearInterval(expression); clearInterval(flush); edits.current.clear(); c.close(); };
  }, [transport, attempt]);
  useEffect(() => { if (tool === 'value') return; return targetingEscape(document, () => { setTool('value'); setLocked(false); setSourceEditor(undefined); }); }, [tool]);
  useEffect(() => {
    const finish = () => endEdit();
    for (const e of ['pointerup', 'pointercancel', 'keyup', 'blur']) window.addEventListener(e, finish);
    return () => { for (const e of ['pointerup', 'pointercancel', 'keyup', 'blur']) window.removeEventListener(e, finish); };
  }, [endEdit]);

  // Live edits reach the board only while it holds the wavetable patch.
  const queue = (key: string, update: () => Promise<unknown>) => { if (client && !silent.now.current && deviceRef.current?.instrument === wavetableEngine) edits.current.set(key, update); };
  const operation = async (run: () => Promise<PhysicalState>, label: string) => {
    setOperationLabel(label); setFailed(false); setLoading(true);
    try { const state = await run(); if (alive.current) { setDevice(state); setMessage(state.state === 'playing' ? 'Sound updated · play the keys.' : 'LunaWave patch loaded.'); } return true; }
    catch (error) { fail(error);return false; } finally { if (alive.current) setLoading(false); }
  };
  const settle = async () => { edits.current.clear(); while (flushing.current && alive.current) await new Promise(r => setTimeout(r, 15)); };
  /** `attack` words the progress for a load whose reason is a new attack sample. */
  const loadOnDevice = (next: WavetablePreset, start: boolean, attack = false) => client && ready ? operation(async () => {
    if (overBudget(next)) throw Error('DSP budget full. Reduce modulation or another stage first.');
    await settle(); const state = await client.status();
    let tableChanged=state.instrument!==wavetableEngine,attackChanged=Boolean(next.attack),attackRestart=false;
    if(!tableChanged){const held=await client.readWavetable();tableChanged=tableCrc(held.patch)!==tableCrc(next);attackChanged=[P.AttackFrames,P.AttackCrcLow,P.AttackCrcHigh].some(id=>held.patch.parameters[id]!==next.parameters[id]);}
    if(tableChanged||state.state==='stopped'){
      const crc=tableCrc(next);
      try{await client.selectWavetableTable(crc);}catch(error){
        const asset=await presetTable(crc,next.table?.id);if(!asset)throw error;
        const report=(value?:Progress)=>{progressRef.current=value;if(alive.current)setProgress(value);};
        try{await client.selectWavetableTable(crc,asset.prepared,(completed,total)=>report({label:'Sending the table to the HexBoard…',completed,total}));}finally{report(undefined);}
      }
    }
    if(next.attack&&(attackChanged||state.state==='stopped')){await client.setWavetableAttack(next.attack);attackRestart=state.state==='playing';}
    // The board admits a patch against the rack it holds; clear the previous
    // sound's rack first so the new patch and rack are each checked once.
    await client.effects({...next.effects, order: [], routes: next.effects.routes?.map(() => 0)});
    // Mono shares Physical Strings' main-owned setting; a voice-mode change needs a stopped synth.
    const mono=next.mono??defaultMono(),held=await client.monoSettings();let restart=false;
    if((held.flags&3)!==(mono.flags&3)&&(await client.status()).state!=='stopped'){await client.stopAndWait();restart=state.state==='playing';}
    await client.monoSettings(mono);
    await client.applyWavetable(next);
    await client.effects(next.effects);
    return (start||restart||attackRestart||(tableChanged&&state.state==='playing')) && (await client.status()).state !== 'playing' ? client.start(wavetableEngine, undefined, attack ? 'Starting the synth with the new attack…' : undefined) : client.status();
  }, attack ? 'Loading the attack sample…' : start ? 'Starting wavetable…' : 'Loading sound…') : Promise.resolve();
  const silence = () => operation(async () => { await settle(); await client!.stopAndWait(); return client!.status(); }, 'Opening the sound…');
  const apply = async (next: WavetablePreset, quiet = false) => {
    if(quiet&&!silent.now.current){if(!await silence())throw Error('The HexBoard could not stop its synth.');silent.set(true);}
    else if(onDevice&&await loadOnDevice(next,false)===false)throw Error('The HexBoard could not load this sound.');
    retainedDraft.current=true;resetPreset(next);setTool('value');setLocked(false);setRouteMenu(undefined);
    setTables(await listTables().catch(()=>[]));
  };
  const restore = (direction: 'undo' | 'redo') => { setRouteMenu(undefined); const next = direction === 'undo' ? undo() : redo(); if (!next || !onDevice) return; if (overBudget(next)) void silence().then(ok => { if (ok) silent.set(true); }); else void loadOnDevice(next, false); };

  const chooseTable=(asset?:TableAsset)=>{const crc=asset?.crc??0,parameters=[...preset.parameters];parameters[P.TableLow]=crc&65535;parameters[P.TableHigh]=crc>>>16;const next={...preset,parameters,table:asset?{id:asset.id,name:asset.name}:undefined};retainedDraft.current=true;setSelectedTable(asset);setPreset(next);setTool('value');setLocked(false);setRouteMenu(undefined);return onDevice?loadOnDevice(next,false):Promise.resolve(true);};
  // The importer stays open, showing progress, until the board has the table.
  const useTable=async(asset:TableAsset)=>{setTables(await listTables());if(await chooseTable(asset)===false)throw Error('The HexBoard could not load the table. It is saved in this browser: check the connection and choose it again from the table list.');setImporting(undefined);};
  const download=(data:unknown,name:string)=>{const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);};
  const importPresetAsset=async(value:unknown)=>{
    if((value as {format?:string})?.format!=='hexboard.table.v1')return false;
    await useTable(await putTable(importTable(value)));return true;
  };
  /** An FX connection that is bypassed keeps its depth in the sound's record. */
  const fxBypass=bypassStore(bypassEdit,'fx:');
  const fxHeld=(connection:number)=>{const {parameter,source}=rackConnectionTarget(connection);return !!fxBypass.depth(parameter,source);};
  const setEffects = (effects:FxRack) => {
    retainedDraft.current=true;setPreset(p=>({...p,effects}));
    queue('fx',()=>client!.effects(effects));
    // A connection made where a removed one was starts plain: the removed
    // one's modifiers, left on the board with nothing to scale, go now.
    preset.modifiers.forEach((m,i)=>{
      const cell=m.route-rackConnection;
      if(m.source!==sourceCount&&cell>=0&&!preset.effects.routes?.[cell]&&effects.routes?.[cell]&&!fxHeld(m.route))setModifier(i,unusedModifier());
    });
  };
  useBoardGlide(client, ready && device?.instrument === wavetableEngine, mono => {
    if (!edits.current.size && !flushing.current && !libraryBusy.current) setPreset(p => JSON.stringify(p.mono ?? defaultMono()) === JSON.stringify(mono) ? p : {...p, mono});
  });
  const setMono = (mono: MonoConfig) => {
    const modeChanged = (mono.flags & 3) !== ((preset.mono?.flags ?? 0) & 3), next = {...preset, mono};
    retainedDraft.current = true; setPreset(x => ({...x, mono}));
    if (!onDevice) return;
    if (modeChanged) void loadOnDevice(next, false); else queue('mono', () => client!.monoSettings(mono));
  };
  const canUse=(next:WavetablePreset)=>{const before=wavetableCost(preset).us,after=wavetableCost(next).us;if(after>dspLimitUs&&after>before){notify('DSP budget full. Reduce voices or effects before adding this feature.');return false;}return true;};
  const setFields=(fields:Record<number,number>)=>{
    const custom=Object.keys(fields).some(id=>partialField(Number(id))>=0)||(fields[P.Resonator]!==undefined&&option(P.Resonator,fields[P.Resonator])===3);
    const base=custom?customBody(preset):preset,parameters=[...base.parameters];for(const [id,value] of Object.entries(fields))parameters[Number(id)]=value;
    const next={...base,parameters};if(!canUse(next))return;retainedDraft.current=true;setPreset(next);edits.current.clear();queue('whole-patch',()=>client!.applyWavetable(next));
  };
  /** Customize partials: copy a built-in body's partials in as the custom ones, to edit from there. */
  const startPartials=(mode:number)=>{
    const parameters=[...preset.parameters];parameters[P.Resonator]=optionValue(P.Resonator,mode);
    const values:Record<number,number>={};
    bodyPartials({...preset,parameters}).forEach((part,j)=>part.forEach((value,field)=>{values[partialBase(j)+field]=value;}));
    setFields(values);
  };
  /** The layers with a switch and no mode of their own, and the level a silent one comes in at. */
  const layerGroups:number[][]=[[P.Osc1Level],[P.Osc2Level,P.PhaseMod],[P.Noise,P.Transient],[P.Sub]];
  const layerDefaults:Record<number,number>={[P.Osc1Level]:65535,[P.Osc2Level]:32768,[P.Transient]:30000,[P.Sub]:32768};
  const layerMuted=(ids:number[])=>Object.keys(preset.bypassed??{}).some(key=>ids.some(id=>key===`p:${id}`||key.startsWith(`m:${id}:`)));
  /** Bring a switched-off layer back: its levels and the modulation on them return. */
  const unmuteLayer=(ids:number[],start:WavetablePreset)=>{
    let work=start;const bypassed={...work.bypassed??{}};
    for(const key of Object.keys(bypassed)){
      const [kind,id,source]=key.split(':'),target=Number(id);
      if(!ids.includes(target)||(kind!=='p'&&kind!=='m'))continue;
      if(kind==='p'){if(!work.parameters[target])work.parameters[target]=bypassed[key];}
      else{const routed=withBypass(work,target,Number(source),false);if(routed)work={...work,...routed.patch};}
      delete bypassed[key];
    }
    return {...work,bypassed:Object.keys(bypassed).length?bypassed:undefined};
  };
  const commitWhole=(next:WavetablePreset)=>{
    if(!canUse(next))return;
    retainedDraft.current=true;setPreset(next);edits.current.clear();queue('whole-patch',()=>client!.applyWavetable(next));
  };
  /** A/B switch for a layer that has no mode of its own: off sends its levels and
   * the modulation on them as zero and keeps both with the sound; on puts them
   * back. Switching on a silent layer brings it in at a useful level. */
  const layerPower=(ids:number[],active:boolean)=>{
    const muted=layerMuted(ids);
    return {on:!muted&&active,toggle:()=>{
      let work:WavetablePreset={...preset,parameters:[...preset.parameters]};
      if(muted)work=unmuteLayer(ids,work);
      else if(!active){const id=ids.find(i=>layerDefaults[i]!==undefined)!;work.parameters[id]=layerDefaults[id];}
      else{
        // Its routes are bypassed, keeping their depths and modifiers; the
        // record marks the ones the switch bypassed, so it brings back only those.
        const bypassed={...preset.bypassed??{}};
        for(const id of ids)if(work.parameters[id]){bypassed[`p:${id}`]=work.parameters[id];work.parameters[id]=0;}
        work.routes=work.routes.map(r=>{
          if(!ids.includes(r.destination)||!routeActive(r))return r;
          bypassed[`m:${r.destination}:${r.source}`]=r.depth;return {...r,bypassed:true};
        });
        work={...work,bypassed};
      }
      commitWhole(work);
    }};
  };
  const setParameter = (id:number,input:number)=>{
    if(partialField(id)>=0||(id===P.Resonator&&option(P.Resonator,input)===3)){setFields({[id]:input});return;}
    // Turning up a level on a switched-off layer switches it back on, at the new level.
    const layer=input>0?layerGroups.find(ids=>ids.includes(id)&&layerMuted(ids)):undefined;
    if(layer){const work=unmuteLayer(layer,{...preset,parameters:[...preset.parameters]});work.parameters[id]=input;commitWhole(work);return;}
    const next={...preset,parameters:preset.parameters.map((v,i)=>i===id?input:v)};if(!canUse(next))return;
    retainedDraft.current=true;setPreset(next);queue(`p${id}`,()=>client!.editWavetable(id,input));
  };
  /** Several words from one gesture (the filter graph's cutoff with its resonance or amount), changed together. */
  const setWords=(words:[number,number|undefined][])=>{
    const changed=words.flatMap(([id,w])=>w===undefined||preset.parameters[id]===w?[]:[[id,w] as const]);if(!changed.length)return;
    const parameters=[...preset.parameters];for(const [id,w] of changed)parameters[id]=w;
    const next={...preset,parameters};if(!canUse(next))return;
    retainedDraft.current=true;setPreset(next);for(const [id,w] of changed)queue(`p${id}`,()=>client!.editWavetable(id,w));
  };
  /** A drawn curve changes a few words at a time; each goes to the board as its own edit. */
  const setCurve=(at:number,words:number[])=>{
    const changed=words.flatMap((w,i)=>preset.parameters[at+i]===w?[]:[[at+i,w]]);if(!changed.length)return;
    const parameters=[...preset.parameters];for(const [id,w] of changed)parameters[id]=w;
    retainedDraft.current=true;setPreset({...preset,parameters});for(const [id,w] of changed)queue(`p${id}`,()=>client!.editWavetable(id,w));
  };
  const useAttack=async(sample:SampleExciter & {channels?:1|2;rate?:number;encoding?:AttackEncoding},preview=false)=>{
    const encoding=sample.encoding??(sample.rate===attackRate?(sample.channels===2?AttackEncoding.Stereo32:AttackEncoding.Mono32):AttackEncoding.Mono16);
    const attack=upgradeLegacyAttack(validateAttack({name:sample.name,frames:sample.frames,encoding})!),parameters=[...preset.parameters],crc=sampleChecksum(attack.frames);
    parameters[P.AttackFrames]=attackDescriptor(attack);parameters[P.AttackCrcLow]=crc&65535;parameters[P.AttackCrcHigh]=crc>>>16;
    parameters[P.TransientShape]=optionValue(P.TransientShape,3);parameters[P.Transient]=sample.gain;
    const next={...preset,parameters,attack};if(!canUse(next))throw Error('Reduce voices or effects before adding the attack.');
    if(client&&ready){if(await loadOnDevice(next,preview,true)===false)throw Error('Could not load the attack sample.');if(preview)await client.previewWavetableAttack();}
    else if(preview)throw Error('Connect Advanced to preview through the synth.');
    retainedDraft.current=true;setPreset(next);
    // A new recording joins this browser's attack list.
    if(!preview&&!factoryAssets.some(a=>a.id===next.attack?.id)){await putAsset(attackAsset(attack));void refreshAttacks();}
  };
  const chooseAttack=(value:string)=>{
    if(value==='import'){setAttackOpen(true);return;}
    if(value.startsWith('sample:')){const attack=factoryAttackSamples[Number(value.slice(7))];void useAttack({...defaultSample(),...attack,enabled:true,gain:p[P.Transient]||30000}).catch(fail);return;}
    if(value.startsWith('asset:')){void getAsset(value.slice(6)).then(asset=>{if(asset?.kind!=='attack')throw Error('That attack sample is no longer in this browser.');const attack=attackSample(asset);return useAttack({...defaultSample(),...attack,enabled:true,gain:p[P.Transient]||30000});}).catch(fail);return;}
    if(value==='custom'){setParameter(P.TransientShape,optionValue(P.TransientShape,3));return;}
    // A built-in attack follows the note from its own pitch, so it starts unshifted.
    setFields({[P.TransientShape]:optionValue(P.TransientShape,Number(value)),[P.Transient]:p[P.Transient]||30000,[P.AttackPitch]:attackPitchCentre});
  };
  const setModSetting = (bank: number, id: number, value: number) => {
    retainedDraft.current = true; setPreset(x => ({...x, mod: x.mod.map((m, b) => b === bank ? m.map((v, i) => i === id ? value : v) : m) as [number[], number[]]}));
    queue(`m${bank}:${id}`, () => client!.editWavetable(parameterCount + bank * modSettingCount + id, value));
  };
  /** Every modulation on one control, removed in one step (bypassed ones too). */
  const clearRoutes = (destination: number) => {
    const sources = preset.routes.filter(r => r.destination === destination && r.source !== sourceCount && r.depth).map(r => r.source);
    if (!sources.length) return;
    const bodyEdit=partialField(destination)>=0&&option(P.Resonator,preset.parameters[P.Resonator])!==3;
    let patch: Parameters<typeof withRoute>[0] = bodyEdit ? customBody(preset) : preset; const cleared: number[] = [];
    for (const from of sources) { const result = withRoute(patch, destination, from, 0); if (!result) continue; patch = result.patch; if (result.index >= 0) cleared.push(result.index); }
    retainedDraft.current = true; setPreset(x => ({...x, parameters: patch.parameters, routes: patch.routes, modifiers: patch.modifiers}));
    if (bodyEdit) { edits.current.clear(); queue('whole-patch', () => client!.applyWavetable({...preset, ...patch})); return; }
    for (const index of cleared) { const route = patch.routes[index] ?? {source: sourceCount, destination: 0, depth: 0}; queue(`r${index}`, () => client!.routeWavetable(index, route.source, route.destination, route.depth, route.bypassed, route.curve ?? 0, route.range ?? 0)); }
  };
  const setRoute = (destination: number, from: number, depth: number) => {
    const bodyEdit=partialField(destination)>=0&&option(P.Resonator,preset.parameters[P.Resonator])!==3;
    const result = withRoute(bodyEdit?customBody(preset):preset, destination, from, depth);
    if (!result) { notify("DSP budget full. Reduce modulation or another stage first."); return false; }
    if (result.index < 0) return true;
    if (!canUse({...preset,...result.patch})) return false;
    retainedDraft.current = true; setPreset(x => ({...x,parameters:result.patch.parameters,routes: result.patch.routes,modifiers: result.patch.modifiers}));
    const route = result.patch.routes[result.index] ?? {source:sourceCount,destination:0,depth:0};
    if(bodyEdit){edits.current.clear();queue('whole-patch',()=>client!.applyWavetable({...preset,...result.patch}));return true;}
    queue(`r${result.index}`, () => client!.routeWavetable(result.index, route.source, route.destination, route.depth, route.bypassed, route.curve ?? 0, route.range ?? 0));
    return true;
  };
  /** Bypass a route or bring it back: its depth and modifiers stay with it. */
  const setRouteBypass = (destination: number, from: number, bypassed: boolean) => {
    const result = withBypass(preset, destination, from, bypassed);
    if (!result || !canUse({...preset, ...result.patch})) return false;
    retainedDraft.current = true; setPreset(x => ({...x, routes: result.patch.routes}));
    const route = result.patch.routes[result.index];
    queue(`r${result.index}`, () => client!.routeWavetable(result.index, route.source, route.destination, route.depth, route.bypassed, route.curve ?? 0, route.range ?? 0));
    return true;
  };

  /** One matrix modifier: two words on the board. A modifier coming into use is
   * named before its depth arrives; one being removed loses its depth first. */
  const setModifier = (index: number, modifier: WavetableModifier) => {
    const next = {...preset, modifiers: preset.modifiers.map((m, i) => i === index ? modifier : m)};
    if (!canUse(next)) return false;
    retainedDraft.current = true; setPreset(x => ({...x, modifiers: x.modifiers.map((m, i) => i === index ? modifier : m)}));
    queueModifier(index, modifier);
    return true;
  };
  const queueModifier = (index: number, modifier: WavetableModifier) => {
    const at = matrixBase + 2 * index, key = modifierKey(modifier), depth = modifier.depth + 32768;
    queue(`x${index}`, async () => {
      if (modifier.source === sourceCount) { await client!.editWavetable(at + 1, depth); await client!.editWavetable(at, key); }
      else { await client!.editWavetable(at, key); await client!.editWavetable(at + 1, depth); }
    });
  };
  /** Another source takes over a connection, with its depth, bypass and modifiers. */
  const swapRouteSource = (target: number, from: number, to: number) => {
    const index = preset.routes.findIndex(r => r.destination === target && r.source === from && routeInUse(r)), route = preset.routes[index];
    if (!route || !modulatable(target, to)) return false;
    const patch = {...preset, routes: preset.routes.map((r, i) => i === index ? withSource(r, to) : r)}, next = patch.routes[index];
    if (!canUse(patch)) return false;
    retainedDraft.current = true; setPreset(patch);
    queue(`r${index}`, () => client!.routeWavetable(index, to, target, next.depth, next.bypassed, next.curve ?? 0, next.range ?? 0));
    return true;
  };
  /** How a connection reads its source: linearly (0) or through matrix curve n. */
  const setRouteCurve = (target: number, source: number, curve: number) => {
    const index = preset.routes.findIndex(r => r.destination === target && r.source === source && routeInUse(r)), route = preset.routes[index];
    if (!route || (route.curve ?? 0) === curve) return;
    const {curve: _, ...plain} = route, next = {...preset, routes: preset.routes.map((r, i) => i === index ? (curve ? {...plain, curve} : plain) : r)};
    if (!canUse(next)) return;
    retainedDraft.current = true; setPreset(next);
    queue(`r${index}`, () => client!.routeWavetable(index, route.source, route.destination, route.depth, route.bypassed, curve, route.range ?? 0));
  };
  /** Which way a connection reads its source (modulation.ts). */
  const setRouteRange = (target: number, source: number, range: number) => {
    const index = preset.routes.findIndex(r => r.destination === target && r.source === source && routeInUse(r)), route = preset.routes[index];
    if (!route || (route.range ?? 0) === range) return;
    const {range: _, ...plain} = route;
    retainedDraft.current = true; setPreset({...preset, routes: preset.routes.map((r, i) => i === index ? (range ? {...plain, range} : plain) : r)});
    queue(`r${index}`, () => client!.routeWavetable(index, route.source, route.destination, route.depth, route.bypassed, route.curve ?? 0, range));
  };
  /** The same for an FX connection, active or bypassed. Sources are Physical-numbered (fxSourceIds). */
  const setFxRange = (parameter: number, source: number, range: number) => {
    const held = fxBypass.depth(parameter, source);
    if (held) fxBypass.set(parameter, source, held, range);
    else setEffects(fxRoutePatch(preset.effects, parameter, source, fxRouteDepth(preset.effects, parameter, source), range));
  };
  /** The same for an FX connection: its depth (or its bypassed depth) and its modifiers move to the new source. */
  const swapFxSource = (parameter: number, from: number, to: number) => {
    const depth = fxRouteDepth(preset.effects, parameter, from), was = rackConnectionOf(parameter, from), now = rackConnectionOf(parameter, to);
    if (was < 0 || now < 0) return;
    const effects = depth ? fxRoutePatch(fxRoutePatch(preset.effects, parameter, from, 0), parameter, to, depth, keptRange(fromPhysical(to), fxRouteRange(preset.effects, parameter, from))) : preset.effects;
    const moved = preset.modifiers.flatMap((m, i) => m.source !== sourceCount && m.route === was ? [i] : []);
    const modifiers = preset.modifiers.map((m, i) => moved.includes(i) ? {...m, route: now} : m), next = {...preset, effects, modifiers};
    if (!canUse(next)) return;
    retainedDraft.current = true; setPreset(next);
    if (depth) queue('fx', () => client!.effects(effects)); else fxBypass.move(parameter, from, to);
    for (const i of moved) queueModifier(i, modifiers[i]);
  };
  /** A connection's depth from the matrix; a bypassed FX connection keeps its new depth for when it comes back. */
  const setFxDepth = (parameter: number, source: number, depth: number) => {
    if (fxBypass.depth(parameter, source)) { fxBypass.set(parameter, source, depth); return; }
    const effects = fxRoutePatch(preset.effects, parameter, source, depth), after = wavetableCost({...preset, effects});
    if (!after.fits && after.us > cost.us) { notify('DSP budget full. Reduce modulation or another stage first.'); return; }
    setEffects(effects);
  };
  /** Modifiers in use: their connection exists, active or bypassed. */
  const modifierLive = (m: WavetableModifier) => {
    if (m.source === sourceCount) return false;
    if (m.route < rackConnection) return routeInUse(preset.routes[m.route]);
    const {parameter, source} = rackConnectionTarget(m.route);
    return !!(fxRouteDepth(preset.effects, parameter, source) || fxBypass.depth(parameter, source));
  };
  /** A modifier curve, a few words at a time like the warp and drive curves. */
  const setMatrixCurve = (curve: number, words: number[]) => {
    const changed = words.flatMap((w, i) => preset.curves[curve][i] === w ? [] : [[i, w]]); if (!changed.length) return;
    retainedDraft.current = true; setPreset(x => ({...x, curves: x.curves.map((c, j) => j === curve ? [...words] : c)}));
    for (const [i, w] of changed) queue(`c${curve}:${i}`, () => client!.editWavetable(curveBase + curve * curveWords + i, w));
  };

  /** A typed value is one undo step of its own, even when the click that applied it starts another gesture. */
  const typedStep = (apply: () => void) => { endEdit(); apply(); beginEdit(); };
  useBudgetNoticeExpiry(message,cost.us,budgetAlerts,()=>{setMessage('');setFailed(false);});
  const hoverCost = hoverTarget !== undefined && tool === 'modulate' ? wavetableCost(withRoute(preset, hoverTarget, source, 1)?.patch ?? preset).us : undefined;
  const busy = loading || Boolean(progress) || (!failed && device?.state === 'loading');
  const activity = failed ? undefined : progress ?? (loading ? {label: operationLabel} : undefined);
  const playing = onDevice && device?.state === 'playing';
  const pct = (us: number) => Math.round(us / dspLimitUs * 100);

  /** A source reaches a knob when the parameter accepts it and the patch has DSP capacity. */
  const canDrop = (id: number, src: number) => {
    if(!modulatable(id,src))return false;
    if(routeDepth(preset,id,src))return true;
    const candidate=withRoute(preset,id,src,dropDepth);
    return !!candidate&&wavetableCost({...preset,...candidate.patch}).fits;
  };
  const {drag, bind: dragBind, dragged} = useSourceDrag((id, src) => { if(id>=rackDragOffset){
    const next=rackDrop(preset.effects,id,toRackSource(src),dropDepth);
    if(next!==preset.effects)setEffects(next);
    return;
  } if (canDrop(id, src) && !routeDepth(preset, id, src)) setRoute(id, src, dropDepth); });
  const highlight = drag?.source ?? budgetSource;
  const control = (id: number, label = wavetableParameters[id].name, describe = describeOf(id)): ReactNode => {
    const canRoute = modulatable(id, source), modulating = tool === 'modulate' && canRoute;
    const menu = (i: number, x: number, y: number) => setRouteMenu({target: id, source: i, x, y});
    const routes = preset.routes.filter(r => r.destination === id && routeActive(r)).map(r => ({label: wavetableSources[r.source], i: r.source, depth: r.depth, color: wavetableSourceColors[r.source], bipolar: routeSwings(r, preset)}));
    const shownRoutes=wavetableSourceIds.flatMap(i=>{
      const route=preset.routes.find(r=>r.destination===id&&r.source===i&&routeInUse(r));
      return route?[{i,label:wavetableSources[i],color:wavetableSourceColors[i],depth:route.depth,bypassed:!!route.bypassed,curve:route.curve,range:route.range}]:[];
    });
    const full = modulating && !canDrop(id,source);
    const value = modulating ? routeDepth(preset, id, source) : p[id];
    const why = tool === 'modulate' && !canRoute ? 'Not modulatable' : full ? "DSP budget full" : undefined;
    const alternate = tool === 'value' && canDrop(id, source) ? {value: routeDepth(preset, id, source), onChange: (d: number) => { setRoute(id, source, d); }} : undefined;
    return <div className="physical-control" key={id} data-mod-target={id} data-drop={drag ? canDrop(id, drag.source) ? 'ok' : 'blocked' : undefined} data-drop-hover={drag?.target === id || undefined}
      data-source-route={highlight === undefined ? undefined : routes.some(r => r.i === highlight) ? 'yes' : modulatable(id, highlight) ? 'no' : 'unavailable'} data-modulatable={canRoute} data-route-full={full || undefined} title={why}
      onPointerEnter={() => setHoverTarget(id)} onPointerLeave={() => setHoverTarget(undefined)}>
      <strong>{label}</strong>
      <PreviewValues ids={[id]}>{([live]) => {const effective=partsOpen&&partialField(id)>=0&&option(P.Resonator,preset.parameters[P.Resonator])!==3?p[id]/65535:live;return <><div className="knob-wrap">
        <Knob key={modulating ? `route-${source}` : 'value'} label={modulating ? `${wavetableSources[source]} to ${label}` : label} value={value} min={modulating ? -65536 : 0} max={modulating ? 65536 : 65535} neutral={modulating ? undefined : id === P.Level ? 65535 : centredParameters.has(id) ? 32768 : undefined} keyStep={undefined}
          disabled={busy || full || (tool === 'modulate' && !canRoute)} baseValue={p[id]} effectiveValue={effective} routes={routes}
          onRouteDepth={(i, d) => { setRoute(id, i, d); }} onRouteMenu={menu} alternate={alternate} onSourceMenu={tool === 'value' ? (x, y) => { setRouteMenu(undefined); setSourceMenu({target: id, x, y}); } : undefined}
          onChange={v => modulating ? setRoute(id, source, Math.round(v)) : setParameter(id, Math.round(v))} onRelease={() => { if (modulating && !locked) setTool('value'); }}/>
      </div>
      <KnobValue label={modulating ? `${wavetableSources[source]} to ${label}` : label} title={`Live: ${describe(Math.round(effective * 65535))}`}
        text={modulating ? depthText(id, value) : describe(value)} parse={modulating ? depthEntry(id) : readoutParser(describe)}
        disabled={busy || full || (tool === 'modulate' && !canRoute)}
        onCommit={v => typedStep(() => { if (!modulating) { setParameter(id, v); return; } setRoute(id, source, v); if (!locked) setTool('value'); })}/></>;}}</PreviewValues>
      <KnobRoutes routes={shownRoutes.map(r => ({i: r.i, short: wavetableSourceShort[r.i], label: r.label, color: r.color, depth: r.depth,bypassed:r.bypassed,curve:r.curve,range:r.range}))} target={label} prefer={source}
        selected={routeFocus[id]} onSelect={i => setRouteFocus(f => f[id] === i ? f : {...f, [id]: i})}
        format={pitchDepthSpan(id) ? d => depthText(id, d) : undefined} disabled={busy} onDepth={(i, d) => { setRoute(id, i, d); }} onMenu={menu}/>
    </div>;
  };
  const choice = (id: number, names: readonly string[], label: string, values?: number[]) => <div className="source-tabs wt-choice" role="radiogroup" aria-label={label}>
    {names.map((name, i) => <button type="button" role="radio" key={name} aria-checked={option(id, p[id]) === i} aria-pressed={option(id, p[id]) === i} disabled={busy} onClick={() => setParameter(id, values?.[i] ?? optionValue(id, i))}>{name}</button>)}
  </div>;
  /** The switch beside a section's title is the same one as its chip in the signal flow. */
  const powerSwitch = (name: string, power?: FlowPower) => power && <EffectPower name={name} on={power.on} disabled={busy || power.disabled} onToggle={power.toggle}/>;
  const stage = (id: WavetableStage, title: string, active: boolean, children: ReactNode, note?: string, hint?: string, power?: FlowPower) =>
    <fieldset id={`wt-stage-${id}`} className={`wt-stage wt-stage-${id}`} data-active={active || undefined} data-focused={focused === id || undefined} disabled={busy}>
      <legend>{powerSwitch(title, power ?? switches[id])}{title}{cost.stages[id] > 0 && <span className="wt-cost" title="Share of the DSP estimate">{pct(cost.stages[id])}%</span>}{hint && <span className="wt-hint" role="note" tabIndex={0} aria-label={hint} title={hint}>?</span>}</legend>
      {note && <p className="panel-note wt-stage-note">{note}</p>}
      {children}
    </fieldset>;

  const attackShape = option(P.TransientShape, p[P.TransientShape]), attackFollows = option(P.AttackPlayback, p[P.AttackPlayback]) === 1;
  const auditionCurrentAttack = () => {
    const custom = attackShape === 3 ? preset.attack : undefined, encoding = custom?.encoding ?? 0;
    if (attackShape === 3 && !custom) { notify('Import an attack sample to hear it.'); return; }
    if (custom && !custom.frames) { notify(`The attack “${custom.name}” is not in this browser. Import the pack that carries it.`); return; }
    void auditionAttack(custom?.frames ? shapedAttack(pcmChannels(custom.frames, attackChannels(encoding)), {start: p[P.AttackStart], length: p[P.AttackLength], fadeIn: p[P.AttackFadeIn], fadeOut: p[P.AttackFadeOut], reverse: option(P.AttackReverse, p[P.AttackReverse]) === 1, gain: p[P.AttackGain]}) : [builtInAttack(attackShape)], custom ? attackSampleRate(encoding) : 44100, attackPlaybackRatio(p[P.AttackPitch], attackFollows, attackShape))
      .catch(() => notify('This browser could not play the preview.'));
  };
  // Attack gain is stored signed (0: as recorded); its knob is centred.
  const attackGainControl = <div className="physical-control" key="attack-gain"><strong>Gain</strong>
    <div className="knob-wrap"><Knob label="Attack gain" value={p[P.AttackGain] ^ 0x8000} min={0} max={65535} neutral={32768} disabled={busy} onChange={v => setParameter(P.AttackGain, Math.round(v) ^ 0x8000)}/></div>
    <KnobValue label="Attack gain" text={attackGainText(p[P.AttackGain])} disabled={busy} parse={input => {const db = Number.parseFloat(input.replace('−', '-')); return Number.isFinite(db) ? attackGainWord(db) : undefined;}} onCommit={v => setParameter(P.AttackGain, v)}/></div>;
  const copies = option(P.Unison, p[P.Unison]) + 1, warpMode = option(P.WarpMode, p[P.WarpMode]), resonator = option(P.Resonator, p[P.Resonator]);
  const warpCurve = useMemo(() => p.slice(P.WarpCurve, P.WarpCurve + curveWords), [p.slice(P.WarpCurve, P.WarpCurve + curveWords).join()]);
  const driveCurve = useMemo(() => p.slice(P.DriveCurve, P.DriveCurve + curveWords), [p.slice(P.DriveCurve, P.DriveCurve + curveWords).join()]);
  // The modulation shown along the frame axis: the source being assigned if it
  // moves Frame, else the one picked under the Frame knob, else the first there.
  const frameRoutes = preset.routes.filter(r => r.destination === P.Frame && activeSource(r.source) && r.depth);
  const frameRoute = (tool === 'modulate' ? frameRoutes.find(r => r.source === source) : undefined) ?? frameRoutes.find(r => r.source === routeFocus[P.Frame]) ?? frameRoutes.find(r => r.source === source) ?? frameRoutes[0];
  const frameReach = frameRoute && {color: wavetableSourceColors[frameRoute.source], depth: frameRoute.depth, bipolar: routeSwings(frameRoute, preset)};
  const filterBypassed = filterOpen(preset), filterOff = option(P.FilterBypass, p[P.FilterBypass]) === 1, driveMode = option(P.DriveMode, p[P.DriveMode]);
  const osc2Active = wavetableAmountActive(preset, P.Osc2Level) || wavetableAmountActive(preset, P.PhaseMod);
  const attackAndNoiseActive = wavetableAmountActive(preset, P.Noise) || wavetableAmountActive(preset, P.Transient);
  const subActive = wavetableAmountActive(preset, P.Sub), osc1Active = wavetableAmountActive(preset, P.Osc1Level);
  const osc1Power = layerPower([P.Osc1Level], osc1Active), osc2Power = layerPower([P.Osc2Level, P.PhaseMod], osc2Active);
  const layersPower = layerPower([P.Noise, P.Transient], attackAndNoiseActive), subPower = layerPower([P.Sub], subActive);
  const stagePower = (id:number, off:number, fallback:number) => {
    const on = option(id, p[id]) !== off;
    return {on, toggle: () => {
      if (on) bypassedChoices.current[id] = p[id];
      setParameter(id, on ? optionValue(id, off) : bypassedChoices.current[id] ?? optionValue(id, fallback));
    }};
  };
  const rackBypassMask=useRef(0);
  const rackActive=preset.effects.order.some(id=>!fxBypassed(preset.effects,id));
  const toggleRack=()=>{
    const values=preset.effects.values.map(row=>[...row]);
    if(rackActive)rackBypassMask.current=values[fxBypassCell[0]][fxBypassCell[1]];
    values[fxBypassCell[0]][fxBypassCell[1]]=rackActive?rackBypassMask.current|preset.effects.order.reduce((mask,id)=>mask|(1<<(id-1)),0):rackBypassMask.current;
    setEffects({...preset.effects,values});
  };
  const switches: Partial<Record<WavetableStage, ReturnType<typeof stagePower>>> = {
    oscillator: osc1Power, warp: stagePower(P.WarpMode, 0, Warp.BendUp), unison: stagePower(P.Unison, 0, 1),
    resonator: stagePower(P.Resonator, 0, 1), drive: stagePower(P.DriveMode, 0, 1), filter: stagePower(P.FilterBypass, 1, 0),
    fx: preset.effects.order.length?{on:rackActive,toggle:toggleRack}:undefined
  };
  const flow = stageOrder.map(s => ({...s, cost: pct(cost.stages[s.id]), power: switches[s.id],
    active: s.id === 'filter' ? !filterBypassed : s.id === 'fx' ? rackActive : switches[s.id]?.on ?? true}));
  const select = (id: string) => { setFocused(id); document.getElementById(`wt-stage-${id}`)?.scrollIntoView({behavior: 'smooth', block: 'nearest'}); window.setTimeout(() => setFocused(f => f === id ? undefined : f), 1200); };
  const editorBank = sourceEditor === undefined ? 0 : sourceEditor === S.Env1 || sourceEditor === S.Lfo1 ? 0 : 1;
  const hint = tool === 'modulate' ? `${wavetableSources[source]}${locked ? ' locked' : ''} → drag knobs · ${locked ? 'click it again or Esc to finish' : 'Shift-click to lock'}` : `Drag knobs or pictures · drag a source onto a knob · ⌥/Alt-drag adds ${wavetableSourceShort[source]} · drag a route ring or chip for depth`;

  return <PreviewContext.Provider value={preview}><section ref={root} className="card physical-editor wavetable-editor" aria-label="LunaWave synth editor" data-modulating={tool === 'modulate' || undefined}
    data-source-dragging={drag ? true : undefined} data-source-preview={(drag === undefined && budgetSource !== undefined) || undefined}
    style={{'--modulation-cursor': modulationCursor(0, wavetableSourceColors[source], wavetableSourceShort[source]), '--modulation-color': wavetableSourceColors[source], '--highlight-color': wavetableSourceColors[highlight ?? source]} as CSSProperties}
    onPointerDownCapture={() => beginEdit()} onClick={() => endEdit()} onKeyUp={() => endEdit()}
    onKeyDownCapture={e => {
      const direction = historyKey(e);
      if (direction) { e.preventDefault(); restore(direction); return; }
      if (!e.metaKey && !e.ctrlKey && !e.altKey) beginEdit();
    }}>
    {importing&&<WavetableImporter initial={importing==='edit'?selectedTable:undefined} progress={activity} onClose={()=>setImporting(undefined)} onUse={useTable}/>}
    {/* Development only: the one-time move to HWT2 tables (TableUpdate.tsx). */}
    <TableUpdatePrompt client={ready?client:undefined}/>
    <PresetLibrary preset={preset} onUnsaved={setUnsaved} client={ready?client:undefined} disabled={busy}
      onSaved={()=>{
        // The save left out what is bypassed; the editor and the board drop it too.
        const baked=bakedWavetable(preset);if(sameWavetable(baked,preset))return;
        retainedDraft.current=true;setPreset(baked);edits.current.clear();queue('whole-patch',()=>client!.applyWavetable(baked));
      }}
      onRename={name=>replacePreset(p=>({...p,name}))} onBusy={async busy=>{libraryBusy.current=busy;setLoading(busy);if(busy)await settle();}} onImportAsset={importPresetAsset}
      onLoad={async(p,quiet)=>{if(!isWavetablePreset(p))throw Error('Select the matching engine.');await apply(p,quiet);}}
      onDeviceLoad={async(engine,name)=>{
        await settle();silent.set(false);const value=await client!.readSound(name);
        if(engine!==wavetableEngine){store(presetDraftKey(engine),value);onDeviceEngineLoaded?.(2);return;}
        if(!isWavetablePreset(value))return;
        retainedDraft.current=true;resetPreset(value);setDevice(await client!.status());
      }}/>
    <PerformanceRow transport={transport} disabled={busy} voiceControls={<MonoControls value={preset.mono ?? defaultMono()} disabled={busy} onChange={setMono}/>}/><ControllerControls transport={transport} disabled={busy} onState={preview.setController}/>

    <ModulationToolbar onFold={() => {
      setTool("value"); setLocked(false); setSourceEditor(undefined); setBudgetSource(undefined);
    }} history={<SoundHistory canUndo={canUndo} canRedo={canRedo} disabled={busy} onUndo={() => restore('undo')} onRedo={() => restore('redo')}/>}
      sources={<ModulationSources
        selected={tool==="modulate"?source:undefined} locked={locked} editor={sourceEditor}
        dragged={dragged} edit={setSourceEditor} count={i=>preset.routes.filter(r => r.source === i && r.depth).length+rackRouteCount(preset.effects,toRackSource(i))}
        events={i=>({...dragBind(i), onPointerEnter: () => setBudgetSource(i), onPointerLeave: () => setBudgetSource(undefined), onFocus: () => setBudgetSource(i), onBlur: () => setBudgetSource(undefined)})}
        select={(id,lock)=>{setLocked(lock);if(id===undefined){setTool("value");return;}setSource(id);setTool("modulate");}}/>}      tools={<MatrixButton open={matrixOpen} disabled={busy} onOpen={()=>setMatrixOpen(true)}/>}
      hint={hint}
      budget={<><ModulationBudget label="DSP budget" capacity={dspLimitUs} used={cost.us} connections={routesUsed(preset)} projected={hoverCost}
        contribution={budgetSource !== undefined ? wavetableSourceCost(preset, budgetSource) : undefined} silent={silent.on} flash={budgetAlerts}/>
        <small title="Fitted to measured 8-voice workloads. The board refuses changes that exceed the budget.">8 voices + 2 tails · estimated</small></>}>
      {sourceEditor !== undefined && <ModSourceEditor source={sourceEditor === S.Pressure || sourceEditor === S.TiltX || sourceEditor === S.TiltY ? sourceEditor : sourceEditor === S.Env1 || sourceEditor === S.Env2 ? 5 : 6} title={wavetableSources[sourceEditor].replace('Env ', 'Envelope ')} settings={preset.mod[editorBank]}
        spring={sourceEditor === S.Spring ? {settings: springSettings(preset.effects), live: S.Spring, onChange: (setting, value) => setEffects(springPatch(preset.effects, setting, value))} : undefined}
        pressure={sourceEditor === S.Pressure ? {smoothing: preset.effects.values[fxPressureCell[0]][fxPressureCell[1]], onChange: word => setEffects(pressureSmoothingPatch(preset.effects, word))} : undefined}
        tilt={sourceEditor === S.TiltX || sourceEditor === S.TiltY ? {mode: preset.effects.values[fxSharedRow][sourceEditor === S.TiltX ? fxShared.tiltX : fxShared.tiltY], onChange: mode => { const values = preset.effects.values.map(row => [...row]); values[fxSharedRow][sourceEditor === S.TiltX ? fxShared.tiltX : fxShared.tiltY] = mode; setEffects({...preset.effects, values}); }} : undefined}
        onChange={(id, v) => setModSetting(editorBank, id, v)} onClose={() => setSourceEditor(undefined)} onAssign={() => { setSource(sourceEditor); setTool('modulate'); setSourceEditor(undefined); }} disabled={busy}
        renderControl={(id, label) => <div className="mod-source-control"><span>{label}</span><Knob label={label} value={preset.mod[editorBank][id]} disabled={busy} onChange={v => setModSetting(editorBank, id, Math.round(v))}/><KnobValue label={label} text={modText(id, preset.mod[editorBank][id], Math.round(preset.mod[editorBank][9] / 13107) === 5)} disabled={busy} parse={readoutParser(v => modText(id, v))} onCommit={v => typedStep(() => setModSetting(editorBank, id, v))}/></div>}/>}
    </ModulationToolbar>

    <SynthHeader flash={alerts} name={engineNames[wavetableEngine]} detail={`Stereo · ${preset.table?.name??(tableCrc(preset)?'Custom':'Basic Shapes')} table`} activity={activity} message={silent.on&&!failed?silentText(preset.name,cost.us):message} failed={failed}
      away={away} busy={busy} silent={silent.on} storage={<AssetStorageSelector client={client??undefined} disabled={busy}/>}
      state={boardState({connected: !!transport, away, ready, deviceState: device?.state, playingThis: playing})}
      hint={playing ? 'Edits apply on the next audio block.' : undefined}
      onStart={() => void loadOnDevice(preset, true)} onStop={() => void operation(() => client!.stop(), 'Stopping…')}>
        {onDevice && <SoundSyncButtons unsaved={unsaved} disabled={busy} onSend={() => void loadOnDevice(preset, false)}
          onLoad={() => void operation(async()=>{await settle();const sound=await client!.readSound(preset.name);if(!isWavetablePreset(sound))throw Error('Select LunaWave on the board first.');retainedDraft.current=true;setPreset(sound);return client!.status();}, 'Reading the HexBoard’s sound…')}/>}
        {transport && failed && <button onClick={() => setAttempt(v => v + 1)}>Retry synth connection</button>}
    </SynthHeader>

    <PreviewNote>{(_key, held) => <SignalFlow stages={flow} subActive={subActive} osc2Active={osc2Active} layersActive={attackAndNoiseActive} disabled={busy}
      osc2Power={osc2Power} layersPower={layersPower} subPower={subPower} playing={held} onSelect={select}/>}</PreviewNote>

    <datalist id="wt-ratio-choices">{ratioChoices.map(([v,name])=><option key={v} value={v} label={name}/>)}</datalist>
    {attackOpen&&<SampleEditor progress={progress} options={{maxWords:maxAttackWords,rate:attackRate,stereo:true,looping:false,title:'LunaWave attack',previewLabel:'Preview in synth',gain:false,fadeIn:0,hint:'Choose a pluck, breath, key click or any short hit'}} sample={{...defaultSample(),name:preset.attack?.name??'',frames:preset.attack?.frames??[],channels:attackChannels(preset.attack?.encoding??0),rate:attackSampleRate(preset.attack?.encoding??0),gain:p[P.Transient]||30000}} onApply={sample=>useAttack(sample)} onPreview={sample=>useAttack(sample,true)} onClose={()=>setAttackOpen(false)}/>}
    {matrixOpen&&<ModulationMatrix patch={preset} rack={preset.effects} fxHeld={fxBypass.depth} disabled={busy} routeText={depthText} onModifier={setModifier} onCurve={setMatrixCurve}
      canRoute={modulatable} onRouteDepth={(target,from,d)=>{setRoute(target,from,d);}} onRouteSource={swapRouteSource} onRouteCurve={setRouteCurve} onRouteRange={setRouteRange} fxHeldRange={fxBypass.range} onFxRange={setFxRange} onFxDepth={setFxDepth} onFxSource={swapFxSource}
      onRouteBypass={setRouteBypass} onFxBypass={(parameter,source,bypassed)=>{
        // The rack is shared by every engine and keeps no bypass of its own:
        // the depth waits in the sound's record and the board gets zero. The
        // connection's modifiers stay on the board.
        const held=fxBypass.depth(parameter,source),depth=bypassed?fxRouteDepth(preset.effects,parameter,source):held,range=bypassed?fxRouteRange(preset.effects,parameter,source):fxBypass.range(parameter,source);
        const next=fxRoutePatch(preset.effects,parameter,source,bypassed?0:held,range);
        if(!bypassed){const after=wavetableCost({...preset,effects:next});if(!after.fits&&after.us>cost.us){notify('DSP budget full. Reduce modulation or another stage first.');return;}}
        setEffects(next);fxBypass.set(parameter,source,bypassed?depth:0,range);
      }} onClose={()=>setMatrixOpen(false)}/>}
    {curveDrawing!==undefined&&<CurveEditor title={`Curve ${curveDrawing+1}`} words={preset.curves[curveDrawing]} presets={matrixCurvePresets} disabled={busy} across="Source" up="Share of the effect"
      note="Connections and modifiers set to this curve read their source through it. Linear reads the source as it is; a bipolar source (tilt, LFO, joystick) uses the same curve on either side. Raise the start and even the lowest reading has some effect."
      onChange={words=>setMatrixCurve(curveDrawing,words)} onClose={()=>setCurveDrawing(undefined)}/>}
    {curveOpen==='warp'&&<CurveEditor title="Warp curve" words={warpCurve} presets={warpCurvePresets} disabled={busy} across="Position in the cycle" up="Part of the wave played"
      note="A straight line plays the cycle as it is. Where the curve is steep the wave is squeezed (brighter); where it is flat the wave is held." onChange={words=>setCurve(P.WarpCurve,words)} onClose={()=>setCurveOpen(undefined)}/>}
    {curveOpen==='drive'&&<CurveEditor title="Drive curve" words={driveCurve} presets={driveCurvePresets} disabled={busy} across="Level in" up="Level out" fixedStart="The start stays at zero so silence stays silent."
      note="A straight line leaves the sound clean. The curve is mirrored for the negative half of the wave, and Drive pushes the signal further along it." onChange={words=>setCurve(P.DriveCurve,words)} onClose={()=>setCurveOpen(undefined)}/>}
    {partsOpen&&<PartialsDialog onClose={()=>{setPartsOpen(false);setActivePart(undefined);}} actions={<div className="wt-partial-presets"><button title="Start from the Bell partials" onClick={()=>startPartials(1)}>Bell</button><button title="Start from the Wood partials" onClick={()=>startPartials(2)}>Wood</button><button onClick={()=>{const values:Record<number,number>={};[1,2,3,4].forEach((n,j)=>{values[P.Partial1Interval+j*7]=32768;values[P.Partial1Num+j*7]=n;values[P.Partial1Den+j*7]=1;});setFields(values);}}>Harmonic</button><button onClick={()=>{const values:Record<number,number>={};[1,3,3,6].forEach((n,j)=>{values[P.Partial1Interval+j*7]=32768;values[P.Partial1Num+j*7]=n;values[P.Partial1Den+j*7]=j===1?2:1;});setFields(values);}}>Open fifths</button></div>}>
      <PartialsPicture parts={Array.from({length:4},(_,j)=>p.slice(partialBase(j),partialBase(j)+7))} active={activePart} disabled={busy} onActive={setActivePart} onFields={setFields}/>
      <p className="panel-note">The played note excites four resonances. Across is pitch, height is level, and the trail shows how long each keeps ringing. Drag a number to retune it or change its level; drag a dot under stereo to pan. Each partial is a ratio of the played note plus an offset in cents, so it keeps its relationship in every tuning. Editing a partial creates a Custom body.</p>
      <div className="wt-partial-controls">{Array.from({length:4},(_,j)=>{const at=partialBase(j);return <fieldset key={j} data-part={j+1} data-on={activePart===j||undefined} onPointerEnter={()=>setActivePart(j)} onPointerLeave={()=>setActivePart(undefined)} onFocus={()=>setActivePart(j)}><legend><span>{j+1}</span>Partial {j+1}</legend><IntervalControls label={`Partial ${j+1}`} parameters={p} spec={{amount:at+1,num:at+2,den:at+3}} disabled={busy} onFields={setFields} control={control}/><div className="knob-bank">{control(at+4,'Level')}{control(at+5,'Decay')}{control(at+6,'Pan')}</div></fieldset>;})}</div>
    </PartialsDialog>}
    <div className="wt-workspace">
      <div className="wt-stages">
        {stage('oscillator', 'Osc 1', osc1Power.on, <>
          <div className="wt-table-viewer" data-table-missing={!!tableCrc(preset)&&!selectedTable||undefined}><div className="wt-table-picker"><select aria-label="Wavetable table" disabled={busy} value={selectedTable?.id??preset.table?.id??'basic'} onChange={e=>{const id=e.target.value;if(id==='import'){setImporting('new');return;}if(id==='edit'){if(selectedTable?.source){setImporting('edit');return;}void getTable(selectedTable!.id,true).then(t=>{if(!t?.source)throw Error('This table arrived without its original WAV, so its import settings cannot change. Import the WAV to make a new table.');setSelectedTable(t);setImporting('edit');}).catch(fail);return;}if(id==='export'){if(selectedTable)download(exportTable(selectedTable),`${selectedTable.name.replace(/[^a-z0-9_-]/gi,'_')}.hexboard.json`);return;}if(id==='basic')void chooseTable();else void getTable(id).then(t=>{if(!t)throw Error('The table is no longer in this browser.');void chooseTable(t);}).catch(fail);}}><option value="basic">Basic Shapes</option><optgroup label="HexBoard Classic">{factoryTables.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>{tables.length>0&&<optgroup label="My tables">{tables.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}{preset.table&&![...factoryTables,...tables].some(t=>t.id===(selectedTable?.id??preset.table?.id))&&<option value={selectedTable?.id??preset.table.id}>{preset.table.name}</option>}<option value="import">Import WAV…</option>{selectedTable&&<>{(selectedTable.source||hasFactorySource(selectedTable.id))&&<option value="edit">Edit import settings…</option>}<option value="export">Export table…</option></>}</select></div>{!!tableCrc(preset)&&!selectedTable&&<div className="wt-table-unavailable">This sound uses a custom table. Import its sound file or original WAV to preview it.</div>}
          <PreviewValues ids={p[P.Osc2Shape] === osc2IndependentTable ? [P.Frame, P.FrameSpread, P.WarpAmount, P.Brightness, P.Osc2Frame] : [P.Frame, P.FrameSpread, P.WarpAmount, P.Brightness]}>{([frame, spread, amount, brightness, osc2Position]) => <TableTerrain table={selectedTable?.prepared} frame={p[P.Frame] / 65535} live={frame} osc2Position={osc2Position} spread={spread} copies={copies} warpMode={warpMode} warpAmount={amount} warpCurve={warpCurve} reach={frameReach} brightness={brightness} disabled={busy || tool !== 'value'} onFrame={v => setParameter(P.Frame, v)}/>}</PreviewValues></div>
          <div className="knob-bank">{control(P.Frame,'Frame',tableCrc(preset)?v=>`${(v/65535*15+1).toFixed(1)} / 16`:undefined)}{control(P.Brightness)}{control(P.Osc1Level)}</div><IntervalControls label="Carrier" parameters={p} spec={{amount:P.Coarse,num:P.CarrierRatioNum,den:P.CarrierRatioDen,fine:P.Fine}} disabled={busy} onFields={setFields} control={control}/>
        </>, 'Scan the table with Frame · pressure moves it by default.')}
        <div className="wt-column">
        {stage('osc2', 'Osc 2', osc2Active, <>
          <label className="wt-layer-row">Waveform
            <select aria-label="Osc 2 shape" disabled={busy}
              value={p[P.Osc2Shape]===osc2IndependentTable ? osc2IndependentTable : optionValue(P.Osc2Shape,option(P.Osc2Shape,p[P.Osc2Shape]))}
              onChange={e=>setParameter(P.Osc2Shape,Number(e.target.value))}>
              {osc2Names.slice(0,-1).map((name,i)=><option key={name} value={optionValue(P.Osc2Shape,i)}>{name}</option>)}
              <optgroup label="Current wavetable">
                <option value={osc2LinkedTable}>Wavetable · linked</option>
                <option value={osc2IndependentTable}>Wavetable · independent</option>
              </optgroup>
            </select>
          </label>
          <IntervalControls label="Osc 2" parameters={p} spec={{amount:P.Osc2Coarse,num:P.Osc2RatioNum,den:P.Osc2RatioDen,fine:P.Osc2Fine}} disabled={busy} onFields={setFields} control={control} before={<>{control(P.Osc2Level, 'Level')}{control(P.PhaseMod)}{p[P.Osc2Shape]===osc2IndependentTable && control(P.Osc2Frame,'Position')}</>}/>
        </>, undefined, 'Mixed in after Osc 1’s warp and unison. Phase mod also uses Osc 2 to bend Osc 1’s phase.', osc2Power)}
        {stage('warp', 'Warp', warpMode > 0, <>
          {choice(P.WarpMode, warpNames, 'Warp mode')}
          <PreviewValues ids={[P.WarpAmount, P.Frame, P.Brightness]}>{([amount, frame, brightness]) => <WarpScope table={selectedTable?.prepared} mode={warpMode} amount={amount} frame={frame} brightness={brightness} curve={warpCurve}/>}</PreviewValues>
          {warpMode === Warp.Custom && <button type="button" className="wt-curve-open" disabled={busy} onClick={() => setCurveOpen('warp')}>Draw curve…</button>}
          <div className="knob-bank">{control(P.WarpAmount, warpMode === Warp.Sync ? 'Sync ratio' : 'Amount', v => warpAmountDescription(warpMode, v))}{control(P.WarpBias)}</div>
        </>, undefined, warpMode === Warp.Sync ? 'Sync restarts the cycle at the ratio. Its level is matched to the plain table automatically.' : warpMode === Warp.Pwm ? 'PWM widens one half of the cycle and narrows the other.' : warpMode === Warp.Custom ? 'Custom plays the cycle along a curve you draw; Amount moves from the plain cycle to the curve.' : warpMode ? 'Bend + pulls the cycle early, Bend − late, Bend ± toward the middle; Mirror plays it forward then back. Alias guard trades sparkle for cleaner highs.' : 'Bend the phase for new harmonics without another oscillator.')}
        </div>
        {stage('unison', 'Unison', copies > 1, <>
          {choice(P.Unison, ['1', '2', '3', '4', '5', '6', '7'], 'Unison voices')}
          <PreviewValues ids={[P.Detune,P.Width,P.FrameSpread,P.EdgeBlend,P.Coarse,P.Fine,P.BeatRate]}>{([detune,width,spread,blend,coarse,fine,beat]) => {const values=p.map(v=>v/65535);for(const [id,v] of [[P.Detune,detune],[P.Coarse,coarse],[P.Fine,fine],[P.BeatRate,beat]])values[id]=v;return <UnisonField blend={blend} copies={copies} width={width} spread={spread} pitches={unisonPitches(preset,tuning,values)}/>;}}</PreviewValues>
          {choice(P.UnisonMode,unisonNames,'Unison mode')}<div className="knob-bank">{option(P.UnisonMode,p[P.UnisonMode])===1?control(P.BeatRate):control(P.Detune)}{control(P.Width)}{control(P.FrameSpread)}{control(P.EdgeBlend)}</div>{choice(P.PhaseMode,['Random','Reset','Evenly spread'],'Start phase')}<p className="panel-note">Copies spread evenly around the played note; Frame spread fans them across neighbouring frames. Start phase applies to new notes. Reset strengthens the attack; evenly spread can thin the sound at very low detune.</p>
        </>)}
        <div className="wt-column">
        {stage('layers', 'Attack & noise', attackAndNoiseActive, <>
          <div className="wt-layer">
            <div className="wt-layer-row"><select aria-label="Attack sample" disabled={busy} value={option(P.TransientShape,p[P.TransientShape])===3?'custom':String(option(P.TransientShape,p[P.TransientShape]))} onChange={e=>chooseAttack(e.target.value)}>{transientNames.slice(0,3).map((name,i)=><option key={name} value={i}>{name}</option>)}{preset.attack&&<option value="custom">{attackMissing?`${preset.attack.name} (missing)`:preset.attack.name}</option>}<optgroup label="Textures">{factoryAttackSamples.slice(0,3).map((sample,i)=><option key={sample.name} value={`sample:${i}`}>{sample.name}</option>)}</optgroup><optgroup label="Recordings · CC0">{factoryAttackSamples.slice(3).map((sample,i)=><option key={sample.name} value={`sample:${i+3}`}>{sample.name}</option>)}</optgroup><optgroup label="From factory sounds">{factoryAssets.filter(a=>a.kind==='attack'&&a.collection==='Factory sounds').map(a=><option key={a.id} value={`asset:${a.id}`}>{a.name}</option>)}</optgroup>{attacks.length>0&&<optgroup label="Your recordings">{attacks.map(a=><option key={a.id} value={`asset:${a.id}`}>{a.name}</option>)}</optgroup>}<option value="import">Import audio…</option></select><button type="button" disabled={busy} onClick={()=>setAttackOpen(true)}>{preset.attack?'Edit…':'Import…'}</button></div>
            <div className="wt-layer-picture"><LayersPicture shape={option(P.TransientShape,p[P.TransientShape])} frames={option(P.TransientShape,p[P.TransientShape])===3?preset.attack?.frames:undefined} level={p[P.Transient]/65535} noise={p[P.Noise]/65535}/>
              <button type="button" className="wt-audition" aria-label="Hear the attack on its own" title={`Hear the attack on its own through this computer, ${attackFollows?'as it plays on middle C':'at its fixed pitch'}. Use it to tune Pitch by ear.`} onClick={auditionCurrentAttack}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6"/></svg></button></div>
            <button type="button" className="wt-keytrack" aria-pressed={attackFollows} disabled={busy} title={attackFollows?'Key tracking on: the attack follows the note you play. Click to play it at one pitch on every key.':'Key tracking off: the attack plays at one pitch on every key. Click to follow the note you play.'} onClick={()=>setParameter(P.AttackPlayback,optionValue(P.AttackPlayback,attackFollows?0:1))}><svg viewBox="0 0 24 16" aria-hidden="true"><path d="M4.4 7.69 7.52 9.49v3.6L4.4 14.89 1.28 13.09v-3.6Z"/><path d="M8.2 1.11 11.32 2.91v3.6L8.2 8.31 5.08 6.51v-3.6Z"/><path d="M12 7.69 15.12 9.49v3.6L12 14.89 8.88 13.09v-3.6Z"/><path d="M15.8 1.11 18.92 2.91v3.6L15.8 8.31 12.68 6.51v-3.6Z"/><path d="M19.6 7.69 22.72 9.49v3.6L19.6 14.89 16.48 13.09v-3.6Z"/><path className="wt-keytrack-slash" d="M2.5 15 21.5 1"/></svg>Key tracking</button>
            <div className="knob-bank">{control(P.Transient,'Attack level')}{control(P.AttackPitch,'Pitch')}{control(P.Noise)}</div>
            {attackShape===3&&<>
              <div className="knob-bank">{control(P.AttackStart,'Start')}{control(P.AttackLength,'Length')}{control(P.AttackFadeIn,'Fade in',v=>attackFadeText(v,attackSampleRate(preset.attack?.encoding??0)))}{control(P.AttackFadeOut,'Fade out',v=>attackFadeText(v,attackSampleRate(preset.attack?.encoding??0)))}{attackGainControl}</div>
              <button type="button" className="wt-keytrack" aria-pressed={option(P.AttackReverse,p[P.AttackReverse])===1} disabled={busy} title="Play the part of the recording you chose backwards" onClick={()=>setParameter(P.AttackReverse,optionValue(P.AttackReverse,option(P.AttackReverse,p[P.AttackReverse])?0:1))}>Reverse</button>
            </>}
            <small>{attackFollows?(attackShape===3?'Key tracking: follows the note you play, taking the sample as recorded at middle C. Pitch transposes it.':'Key tracking: follows the note you play. Pitch transposes it.'):'Plays at the same pitch on every key. Pitch transposes it.'}</small></div>
        </>, undefined, 'Mixed in after Osc 1’s warp and unison.', layersPower)}
        {stage('sub', 'Sub', subActive, <>
          <div className="wt-layer wt-sub"><div className="wt-layer-row"><div className="source-tabs wt-choice wt-wave-choice" role="radiogroup" aria-label="Sub shape">{subNames.map((name, i) => <button type="button" role="radio" key={name} aria-label={name} title={name} aria-checked={option(P.SubShape, p[P.SubShape]) === i} aria-pressed={option(P.SubShape, p[P.SubShape]) === i} disabled={busy} onClick={() => setParameter(P.SubShape, optionValue(P.SubShape, i))}><WaveIcon shape={i}/></button>)}</div><SubWave shape={option(P.SubShape,p[P.SubShape])} level={p[P.Sub]/65535}/></div><IntervalControls label="Sub" parameters={p} spec={{amount:P.SubCoarse,num:P.SubRatioNum,den:P.SubRatioDen,fine:P.SubFine}} disabled={busy} onFields={setFields} control={control} before={control(P.Sub,'Level')}/></div>
        </>, undefined, 'The clean sub skips the resonator, filter and FX rack.', subPower)}
        </div>
        {stage('resonator', 'Resonator', resonator > 0, <>
          {choice(P.Resonator, resonatorNames, 'Resonator')}
          <div className="wt-partials-visual"><PreviewValues ids={[P.ResonatorTune, P.ResonatorDecay, P.ResonatorMix]}>{([tune, decay, mix]) => <ResonatorPartials mode={resonator} tune={tune} decay={decay} mix={mix} patch={preset} grid={tuning}/>}</PreviewValues>
            <button type="button" className="wt-audition wt-edit" disabled={busy} aria-label="Customize partials" title="Customize partials" onClick={()=>setPartsOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4-.8L20 7l-3-3L5 16zM14 7l3 3"/></svg></button>
          </div>
          <div className="knob-bank">{control(P.ResonatorMix, 'Mix')}{control(P.BodyLevel)}{control(P.ResonatorTune,option(P.BodyMotion,p[P.BodyMotion])===3?'Partial focus':'Pitch',v=>option(P.BodyMotion,p[P.BodyMotion])===3?`${(1+3*v/65535).toFixed(2)}`:`${(3*v/65535).toFixed(2)} periods`)}{control(P.NaturalTuned,'Tuned')}{control(P.ResonatorDecay)}{control(P.BodyAir,'Air')}
            <label className="wt-body-movement">Pitch movement<select aria-label="Pitch movement" title={bodyMotionNames[option(P.BodyMotion,p[P.BodyMotion])]} disabled={busy} value={option(P.BodyMotion,p[P.BodyMotion])} onChange={e=>setParameter(P.BodyMotion,optionValue(P.BodyMotion,Number(e.target.value)))}>{bodyMotionNames.map((name,index)=><option key={name} value={index}>{name}</option>)}</select></label>
          </div><p className="panel-note">Follows the board’s current tuning · {tuning.count} steps · period ×{(2**tuning.period).toFixed(3)}. Ratios and cents stay the same when the tuning changes.</p>
        </>, resonator ? 'Body level balances wet and dry. Continuous sweep can leave the tuning; snapped/crossfaded pitches and partial-level movement follow it at 100% Tuned.' : undefined)}
        <div className="wt-column">
        {stage('drive', 'Drive', driveMode > 0, <>
          {choice(P.DriveMode, driveNames, 'Drive shape')}
          <div className="wt-scope-row">
          <PreviewValues ids={[P.Drive, P.Frame, P.Brightness, P.WarpAmount]}>{([drive, frame, brightness, amount]) => <DriveScope table={selectedTable?.prepared} mode={driveMode} amount={drive} frame={frame} brightness={brightness} warpMode={warpMode} warpAmount={amount} warpCurve={warpCurve} drawn={driveCurve}/>}</PreviewValues>
          <div className="knob-bank">{control(P.Drive)}</div>
          </div>
          {driveMode === driveCustom && <button type="button" className="wt-curve-open" disabled={busy} onClick={() => setCurveOpen('drive')}>Draw curve…</button>}
        </>, undefined, driveMode ? 'Per voice, before the filter. Harder strikes and louder envelope stages distort more; level stays matched.' : 'Add grit ahead of the filter: Soft warms, Hard clips, Fold wraps the peaks, Custom follows a curve you draw.')}
        {stage('filter', 'Filter', !filterBypassed, <>
          <label className="wt-layer-row">Mode
            <select aria-label="Filter mode" disabled={busy} value={filterOff ? -1 : option(P.FilterMode, p[P.FilterMode])}
              onChange={e => {
                const mode = Number(e.target.value);
                if (mode < 0) setParameter(P.FilterBypass, 65535);
                else if (filterOff) setFields({[P.FilterMode]: optionValue(P.FilterMode, mode), [P.FilterBypass]: 0});
                else setParameter(P.FilterMode, optionValue(P.FilterMode, mode));
              }}>
              <option value={-1}>Off</option>
              {filterNames.map((name, i) => <option key={name} value={i}>{name}</option>)}
            </select>
          </label>
          <PreviewValues ids={[P.Cutoff, P.FilterStereo, P.FilterGain]}>{([cutoff, stereo, amount]) => <FilterCurve cutoff={p[P.Cutoff] / 65535} resonance={p[P.Resonance] / 65535} mode={option(P.FilterMode, p[P.FilterMode])} gain={filterHasAmount(option(P.FilterMode, p[P.FilterMode])) ? filterGain(amount * 65535) : 1} amount={filterHasAmount(option(P.FilterMode, p[P.FilterMode])) ? p[P.FilterGain] : undefined} live={cutoff} stereo={(stereo - .5) * 2} disabled={busy || tool !== 'value'}
            onChange={edit => setWords([[P.Cutoff, edit.cutoff], [P.Resonance, edit.resonance], [P.FilterGain, edit.amount]])}/>}</PreviewValues>
          <div className="knob-bank">{control(P.Cutoff)}{control(P.Resonance)}{filterHasAmount(option(P.FilterMode, p[P.FilterMode])) && control(P.FilterGain, 'Amount')}{control(P.KeyTrack)}{control(P.FilterStereo, 'Stereo')}</div>
        </>, undefined, filterOff ? 'Off · voices skip the filter. Its settings are kept.' : filterBypassed ? 'Fully open · bypassed to save DSP.' : 'Per voice, stereo. Stereo raises the right cutoff and lowers the left by up to an octave each; below center the sides swap.')}
        </div>
        <div className="wt-column wt-tail">
        {stage('amp', 'Amp', true, <>
          <CurvedEnvelope label="Amp" disabled={busy || tool !== 'value'}
            values={{attack: modulationSeconds(p[P.AmpAttack]), decay: modulationSeconds(p[P.AmpDecay]), sustain: p[P.AmpSustain] / 65535, release: modulationSeconds(p[P.AmpRelease])}}
            bends={{attack: curveBend(p[P.AmpAttackCurve]), decay: curveBend(p[P.AmpDecayCurve]), release: curveBend(p[P.AmpReleaseCurve])}}
            onTime={(segment, seconds) => setParameter(segment === 'attack' ? P.AmpAttack : segment === 'decay' ? P.AmpDecay : P.AmpRelease, timeValue(seconds))}
            onSustain={v => setParameter(P.AmpSustain, Math.round(v * 65535))}
            onBend={(segment, bend) => setParameter(segment === 'attack' ? P.AmpAttackCurve : segment === 'decay' ? P.AmpDecayCurve : P.AmpReleaseCurve, curveWord(bend))}/>
          <div className="knob-bank">{control(P.AmpAttack)}{control(P.AmpDecay)}{control(P.AmpSustain)}{control(P.AmpRelease)}{control(P.AmpVelocity)}{control(P.Level)}</div>
        </>)}
        </div>
      </div>
      <aside className="wt-side">
        <div id="wt-stage-fx" className="wt-stage-fx" data-focused={focused === 'fx' || focused === 'output' || undefined}>
        <FxRackEditor available={client?.supportsDelay===false?[1,2,3,4,5,6,7,8]:undefined} delaySides={client?.supportsDelaySides!==false} pingPongAmount={client?.supportsPingPongAmount!==false} bypass={bypassEdit} rack={preset.effects} busy={busy} onChange={setEffects} canApply={rack => { const next = wavetableCost({...preset, effects: rack}); return next.fits || next.us <= cost.us; }}
          outputId="wt-stage-output"
          targeting={{tool,source:toRackSource(source),values:[],lfoUnipolar:[!!preset.mod[0][14],!!preset.mod[1][14]],highlight:highlight===undefined?undefined:toRackSource(highlight),
            drag:drag?{...drag,source:toRackSource(drag.source)}:undefined,
            previewSource:i=>i===7?S.Joystick:i===8?S.Pedal:i===9?S.Spring:i===11?S.Lfo2:i,
            finish:()=>{if(!locked)setTool('value');},focus:()=>setSourceEditor(undefined)}}/>
        </div>
        <ExpressionPanel className="wt-expression">
          <PreviewNote>{(key, held) => <p className="panel-note">{client && ready ? key == null ? 'Play a key to see its pressure.' : `Key ${key} · ${held ? 'held' : 'released'}` : 'Offline preview'}</p>}</PreviewNote>
          {wavetableSources.map((label, i) => !label ? null : <div className="source-meter" key={label} style={{'--meter-color': wavetableSourceColors[i]} as CSSProperties}><span className="wt-meter-label" style={{borderColor: wavetableSourceColors[i]}}>{wavetableSourceShort[i]}</span><PreviewSource id={i}>{value => <><meter aria-label={`${label} meter`} min={bipolarSource(i, preset) ? -1 : 0} max={1} value={value}/><output aria-live="off">{i === S.TiltX || i === S.TiltY ? tiltDegrees(value) : `${Math.round(value * 100)}%`}</output></>}</PreviewSource></div>)}
          <p className="panel-note preview-caution">LFO and envelope meters, and the controls they move, are previews. They won’t line up exactly with the sound.</p>
        </ExpressionPanel>

      </aside>
    </div>
    {drag && <div className="mod-drag-ghost" data-blocked={(drag.target !== undefined && !canDrop(drag.target, drag.source)) || undefined} style={{left: drag.x + 14, top: drag.y + 14, borderColor: wavetableSourceColors[drag.source]}}><span className="source-dot" style={{background: wavetableSourceColors[drag.source]}}/>{wavetableSourceShort[drag.source]}</div>}
    {sourceMenu && <SourceMenu title={wavetableParameters[sourceMenu.target].name} x={sourceMenu.x} y={sourceMenu.y} onClose={() => setSourceMenu(undefined)}
      choices={wavetableSources.flatMap((label, i) => label && modulatable(sourceMenu.target, i) ? [{id: i, label, color: wavetableSourceColors[i], depth: routeDepth(preset, sourceMenu.target, i),
        depthText: pitchDepthSpan(sourceMenu.target) ? depthText(sourceMenu.target, routeDepth(preset, sourceMenu.target, i)) : undefined,
        blocked: !canDrop(sourceMenu.target,i) ? "DSP budget full" : undefined}] : [])}
      onClearAll={() => clearRoutes(sourceMenu.target)}
      onPick={i => { const {target, x, y} = sourceMenu; setSourceMenu(undefined); if (!routeDepth(preset, target, i) && !setRoute(target, i, dropDepth)) return; setSource(i); setRouteMenu({target, source: i, x, y}); }}/>}
    {routeMenu&&(()=> {
      const {target,source,x,y}=routeMenu,index=preset.routes.findIndex(r=>r.destination===target&&r.source===source&&routeInUse(r)),route=preset.routes[index];
      if(!route)return null;
      return <RouteMenu title={`${wavetableSources[source]} → ${wavetableParameters[target].name}`} color={wavetableSourceColors[source]}
        depth={route.depth} x={x} y={y} span={pitchDepthSpan(target)||undefined} unit={pitchDepthSpan(target)?'¢':undefined}
        bypassed={!!route.bypassed} onBypass={()=>{setRouteBypass(target,source,!route.bypassed);}}
        replacements={wavetableSourceIds.filter(i=>i!==source&&modulatable(target,i)&&!routeDepth(preset,target,i)).map(id=>({id,label:wavetableSources[id]}))}
        onReplace={next=>{if(swapRouteSource(target,source,next))setRouteMenu({...routeMenu,source:next});}}
        range={{source,value:route.range??0,onChange:range=>setRouteRange(target,source,range)}}
        onDepth={d=>{setRoute(target,source,d);}} onClose={()=>setRouteMenu(undefined)}>
        <label className="route-menu-curve">Curve<CurveSelect label={`${wavetableSources[source]} → ${wavetableParameters[target].name}: curve`} curve={route.curve??0} curves={preset.curves} disabled={busy}
          onChange={curve=>setRouteCurve(target,source,curve)} onEdit={k=>{setRouteMenu(undefined);setCurveDrawing(k-1);}}/></label>
        <ModifierList name={`${wavetableSources[source]} → ${wavetableParameters[target].name}`} disabled={busy}
          modifiers={preset.modifiers.flatMap((m,i)=>m.source!==sourceCount&&m.route===index?[{m,i}]:[])}
          choices={wavetableSources.flatMap((label,id)=>label&&activeSource(id)?[{id,label}]:[])}
          free={preset.modifiers.findIndex(m=>!modifierLive(m))} total={preset.modifiers.length} onModifier={setModifier}
          onAdd={slot=>{setModifier(slot,newModifier(index,source,false));}}/>
      </RouteMenu>;
    })()}

  </section></PreviewContext.Provider>;
}
