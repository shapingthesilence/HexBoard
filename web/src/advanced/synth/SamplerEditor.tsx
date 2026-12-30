import {PolyGlideOptions} from './MonoControls.tsx';
import {glideFromWord,glideToWord} from './sampler/glide.mjs';
import {curveName} from './sampler/velocity.mjs';
import {SoundHistory} from "./SynthShell.tsx";
import {AssetStorageSelector} from "./AssetStorageSelector.tsx";
import {MotionEditor} from "./sampler/MotionEditor.tsx";
import {useAutosave} from '../../editor/useAutosave.ts';
import {motionSettings} from "./sampler/motion.mjs";
import {InstrumentSetup,InstrumentResources,type SustainDesign} from './sampler/InstrumentSetup.tsx';
import { SamplerWorkspace } from "./sampler/SamplerWorkspace.tsx";
import { SamplerAudition } from "./sampler/SamplerAudition.tsx";
import { WorkspaceDialog } from "./sampler/WorkspaceDialog.tsx";
import { TuningAudition } from "./sampler/TuningAudition.ts";
import { hzForMidi } from "./sampler/analysis.ts";
import type { LoopCandidate } from "./sampler/analysis.ts";
import { useTuningTargets } from "../../editor/tuningTargets.ts";
import { readCompactPatch, compactLimits } from "./sampler/compact.mjs";
import { ClassicSamplerClient, newSamplerSound } from "./sampler/classicClient.ts";
import { decodeHexSound, encodeHexSound, hexSoundTitle, HEXSOUND_EXTENSION } from "../../catalogs/hexSound.ts";
import { HEXBOARD_PRESET_NAME_MAX_BYTES } from "../../catalogs/hexboardPresetCapacity.ts";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { BasicSoundBank } from "spessasynth_core";
import type { MidiTransport } from "../../midi/types.ts";
import {
  PhysicalSynthClient,
  type SamplerInstrument,
} from "./client.ts";
import {LiveSamplerPanel} from "./sampler/LiveSamplerPanel.tsx";
import {asksFirst, boardAction, boardCopy, boardLine, cardCopy, roughly, sendTime, usualFastRate, usualSendRate, workflow} from './sampler/boardCopy.ts';
import {boardPlace, saveToBoard} from './sampler/boardSave.ts';
import {SerialAudioUpload} from './serialAudioUpload.ts';
import {TransferCancelledError} from './requestError.ts';
import {boardMenuPath, cardPicker, saveToCard, type CardDirectory} from './sampler/cardSave.ts';
import portsFigure from '../../manual/generated/figures/ports.svg?url';
import {writeStoredText} from '../../editor/autosave.ts';
import {WorkflowSteps, useWorkflowGuide} from './sampler/WorkflowSteps.tsx';
import {sizeNote, soundSize} from './sampler/size.mjs';
import {PianoMixPanel} from "./sampler/PianoMixPanel.tsx";
import { samplerDrafts, draftWorthSaving } from "./sampler/draftStorage.ts";
import type {
  Patch,
  Recording,
  Prepared,
  Settings,
  Zone,
} from "./sampler/prepare.mjs";
import { defaults, defaultPerformance } from "./sampler/encode.mjs";
import {
  openSoundFont,
  convertSoundFont,
  importSFZ,
  normalizePath,
  noteName,
  type PresetChoice,
  type ImportedPatch,
} from "./sampler/import.mjs";
import { readBank } from "./sampler/bank.mjs";
import { PatchPreview } from "./sampler/preview.ts";
import { RegionEnvelope, changeRegionEnvelope, straightenRegions } from "./sampler/RegionEnvelope.tsx";
import { SourceAudition } from "./sampler/sourceAudition.ts";
import { PerformanceRow } from "./PerformanceRow.tsx";
import { usePerformance, usePerformanceVelocity } from "./performanceSchema.ts";
import { recallPlaying, samePlaying, useJi, type PlayingSettings } from "./dynamicJi.ts";
import { defaultJi, storedJi } from "./jiSettings.mjs";
import type { PhysicalVelocityEngine } from "./schema.ts";
import { defaultFx, type FxRack } from "./schema.ts";
import { FxRackEditor } from "./FxRackEditor.tsx";
import { samplerEffects } from "./sampler/rackRecord.mjs";
import { fitVoices, soundBudget } from "./sampler/budget.mjs";
import { hasOwnEffects, ownEffectsToRack, roomOfRack } from "./sampler/ownEffects.ts";
import { fadesAway, kitHit, looksLikeKit, soundNameFor } from "./sampler/newSound.ts";
import { fxBypassed, fxBypassPatch } from "./schema.ts";
import { Knob, KnobValue } from "./SynthControls.tsx";
import { centsText, quantityParser } from "./valueEntry.ts";
import { SamplerKeyPreview, recordingDrag } from "./SamplerKeyPreview.tsx";
import { DragNumber, GroupChips, VelocityBands } from "./sampler/DragControls.tsx";
import { SliceStrip } from "./sampler/SliceStrip.tsx";
import {
  assignSequentially,
  mappedZones,
  sliceAt,
  findHits,
  equalSlicePoints,
  assignToFreeKeys,
  assignFromKey,
  keyZones,
  keyMap,
  keySounds,
  sharing,
  soundsClash,
  splitByVelocity,
  takeTurns,
  addSounds,
  removeSound,
  soundEarlier,
  mostKeySounds,
  moveKey,
  sampleColors,
  type KeyMap,
} from "./sampler/mapping.ts";
import "./PhysicalSynthEditor.css";
import "./SynthIdentity.css";
import "./SamplerEditor.css";
function LoopReviewDialog({children, onClose}: {children: ReactNode; onClose: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="sampler-review-dialog" aria-labelledby="samplerLoopReviewTitle" onCancel={event => { event.preventDefault(); onClose(); }}>{children}</dialog>;
}
/** The Performance row's settings as a sampler sound keeps them. */
const playingOf = (p: Patch): PlayingSettings => ({ performance: p.performance ?? defaultPerformance(), velocityEngine: (p.velocityEngine ?? 0) as PhysicalVelocityEngine, dynamicJi: p.dynamicJi ?? defaultJi() });
export const withPlaying = (p: Patch, playing: PlayingSettings): Patch => ({ ...p, performance: playing.performance, velocityEngine: playing.velocityEngine, dynamicJi: storedJi(playing.dynamicJi), preparedSource: undefined });
/** Edits of one sound share recordings; another sound has its own. */
const sameSound = (a: Patch, b: Patch) => a.assets.length === 0 ? b.assets.length === 0 : a.assets.some(x => b.assets.some(y => x.channels === y.channels));
const empty = (): Patch => ({
  name: "New sound",
  assets: [],
  zones: [],
  settings: { ...defaults },
  velocityEngine: 0,
  performance: defaultPerformance(),
});
function automatic(assets: Recording[]): Zone[] {
  const sorted = assets
    .map((a, asset) => ({ asset, root: a.rootMidi }))
    .sort((a, b) => a.root - b.root);
  return sorted.map((a, i) => ({
    asset: a.asset,
    lowMidi: i ? (sorted[i - 1].root + a.root) / 2 : -0.5,
    highMidi: i + 1 < sorted.length ? (a.root + sorted[i + 1].root) / 2 : 127.5,
  }));
}
function followsRootMap(assets:Recording[], zones:Zone[]) {
  const expected=automatic(assets);
  return zones.length===expected.length && zones.every((z,i)=>z.asset===expected[i].asset&&z.lowMidi===expected[i].lowMidi&&z.highMidi===expected[i].highMidi&&Object.keys(z).every(k=>["asset","lowMidi","highMidi"].includes(k)));
}
export function appendSamplerRecordings(patch:Patch,recordings:Recording[]):Patch {
  const assets=[...patch.assets,...recordings];
  return {...patch,assets,zones:followsRootMap(patch.assets,patch.zones??[])?automatic(assets):(patch.zones??[])};
}
/** Remove one recording, keeping the remaining map (or rebuilding an automatic one). */
export function removeSamplerRecording(patch:Patch,index:number):Patch {
  const assets=patch.assets.filter((_,i)=>i!==index),zones=patch.zones??[];
  return {...patch,assets,zones:followsRootMap(patch.assets,zones)?automatic(assets):zones.filter(z=>z.asset!==index).map(z=>z.asset>index?{...z,asset:z.asset-1}:z)};
}
export function samplerFilename(name: string) {
  const base = name
    .trim()
    .replace(/[^\x20-\x7e]|[\\/:*?"<>|]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 60)
    .replace(/[. ]+$/, "");
  return `${base || "Sound"}.hbs`;
}
const sendRateKey = "hexboard.advanced.sampler-send-rate", fastRateKey = "hexboard.advanced.sampler-fast-rate", fastUsbKey = "hexboard.advanced.sampler-fast-usb";
const storedRate = (key: string) => { try { return Number(localStorage.getItem(key)) || undefined; } catch { return undefined; } };
const keepStored = (key: string, value: string) => { try { writeStoredText(localStorage, key, value); } catch { /* This visit only. */ } };
/** A failure in the player's words: no “Error:” in front. */
const told = (e: unknown) => e instanceof Error ? e.message : String(e);
const bytes = (n: number) =>
  n >= 1048576
    ? `${(n / 1048576).toFixed(1)} MiB`
    : `${Math.round(n / 1024)} KiB`;
/** A Classic sampler sound whose instrument the editor replaces: its settings
 *  stay, and sending or saving keeps its name, folder and object id. */
export interface SamplerSoundTarget { name: string; folderPath: string; presetBody: Uint8Array; instrument: Uint8Array }

export function SamplerEditor({ transport, target = "advanced", sound, onBack, away = false, onPlaying }: { transport?: MidiTransport; /** The board plays another synth: its playing settings are not this sound’s. */ away?: boolean; /** The board switched to a sound started from here. */ onPlaying?: () => void; target?: "advanced" | "classic"; sound?: SamplerSoundTarget; /** Returns to the sound library and editor this was opened from. */ onBack?: () => void }) {
  const classic = target === "classic";
  const compactClient = useMemo(() => classic && transport ? new ClassicSamplerClient(transport) : undefined, [classic, transport]);
  // Classic: an instrument lives inside its sound. Sending makes or updates one sound.
  const [soundTarget, setSoundTarget] = useState<SamplerSoundTarget | undefined>(sound);
  const [presetName, setPresetName] = useState("");
  const [presetFolder, setPresetFolder] = useState("Sampler");
  const [presetStatus, setPresetStatus] = useState("");
  const [preparationMessage, setPreparationMessage] = useState("");
  const [preparationError, setPreparationError] = useState("");
  const [preparationRevision, setPreparationRevision] = useState(0);
  const fittedAudio = useRef<{ source: Patch; converted: Patch } | undefined>(undefined);
  const [auditionVersion, setAuditionVersion] = useState<"source" | "converted">("converted");
  const filename = (name: string) => samplerFilename(name).replace(/\.hbs$/, classic ? ".hbc" : ".hbs");
  const [patch, setPatch] = useState<Patch>(empty),
    [template, setTemplate] = useState("instrument"),
    [selected, setSelected] = useState(0),
    [zoneIndex, setZoneIndex] = useState(0),
    [selectedKey, setSelectedKey] = useState(0),
    [slices, setSlices] = useState(16),
    [history, setHistory] = useState<Patch[]>([]),
    [redo, setRedo] = useState<Patch[]>([]),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [prepared, setPrepared] = useState<Prepared>(),
    [report, setReport] = useState<string[]>([]),
    [velocity, setVelocity] = useState(100),
    [lift, setLift] = useState(64),
    [pressure, setPressure] = useState(1),
    [bend, setBend] = useState(0),
    [octave, setOctave] = useState(4),
    [library, setLibrary] = useState<ImportedPatch[]>([]),
    [search, setSearch] = useState("");
  const [workspaceView,setWorkspaceView]=useState("sample");
  const [setupOpen,setSetupOpen]=useState(false);
  const [soundPage,setSoundPage]=useState("voice");
  // The selected key's settings, brought to hand after a sound is dropped on a key.
  const keyPanel=useRef<HTMLDivElement>(null),[keyFocus,setKeyFocus]=useState(0);
  // The list of recordings follows the one in hand, however long it is; it can show only those no key or region plays.
  const recordingList=useRef<HTMLDivElement>(null),[onlyUnmapped,setOnlyUnmapped]=useState(false),[soundsOver,setSoundsOver]=useState(false);
  // Sounds dropped on a key that has a choice to make: replace or layer, or one key or several.
  const [dropChoice,setDropChoice]=useState<{key:number;files?:File[];recording?:number}>();
  useEffect(()=>{recordingList.current?.querySelector('button[aria-pressed="true"]')?.scrollIntoView({block:"nearest"});},[selected]);
  useEffect(()=>{if(!keyFocus)return;const panel=keyPanel.current;panel?.scrollIntoView({block:"nearest"});panel?.querySelector<HTMLElement>("select,input,button")?.focus({preventScroll:true});},[keyFocus]);
  const [sliceMode,setSliceMode]=useState<"hits"|"equal">("hits");
  const [sliceSensitivity,setSliceSensitivity]=useState(.5);
  const [draftNotice,setDraftNotice]=useState("");
  const [draftError,setDraftError]=useState("");
  const [draftReady,setDraftReady]=useState(false);
  const savedDraft=useRef<{patch:Patch;template:string;id:string}|undefined>(undefined);
  const draftId=classic?"classic":"advanced";
  const [sustainDesign,setSustainDesign]=useState<SustainDesign>("natural");
  const [loopCycles,setLoopCycles]=useState(4);
  const [exportOpen,setExportOpen]=useState<"export" | "library">();
  const [loopAuditionError, setLoopAuditionError] = useState("");
  const [loopSelection, setLoopSelection] = useState<boolean[]>([]);
  const loopAudition = useRef<TuningAudition | undefined>(undefined);
  const [loopSuggestions, setLoopSuggestions] = useState<(LoopCandidate | null)[] | undefined>();
  const [bank, setBank] = useState<{
      source?: BasicSoundBank;
      presets: PresetChoice[];
      selected: number[];
      sfz?: Map<string, File>;
      paths?: string[];
    }>(),
    [chooserSearch, setChooserSearch] = useState(""),
    [auditionChoice, setAuditionChoice] = useState(0),
    [adaptation, setAdaptation] = useState<"faithful" | "compact">(classic ? "compact" : "faithful"),
    [sourceNote, setSourceNote] = useState(60),
    [exportFolder, setExportFolder] = useState("My sounds");
  const [folders, setFolders] = useState<SamplerInstrument[]>([]),
    [instruments, setInstruments] = useState<SamplerInstrument[]>([]),
    [folder, setFolder] = useState(0),
    [sdSource, setSdSource] = useState(0),
    [activeSource, setActiveSource] = useState<number>();
  // The sound as it last went to the HexBoard, where it was stored and the number the board lists it under.
  const [sent, setSent] = useState<{sound: Patch; source: number; folder: string; name: string}>();
  // The numbered steps: there until a sound has reached the board once, then out of the way.
  const guide = useWorkflowGuide();
  // The sound as it was last saved to the SD card, where it went, and the card itself while this page stays open.
  const [carded, setCarded] = useState<{sound: Patch; folder: string; name: string}>(), [cardNote, setCardNote] = useState("");
  // Which way to the board is at work, so its progress shows beside the button that was pressed; and whether the last files added became a kit.
  const [busyStep, setBusyStep] = useState<"card" | "usb">(), [madeKit, setMadeKit] = useState(false);
  const card = useRef<CardDirectory | undefined>(undefined), [cardFigure, setCardFigure] = useState(false);
  // Bytes a second the last send achieved on this computer and board, for the next estimate.
  const [sendRates, setSendRates] = useState(() => ({ usual: storedRate(sendRateKey), fast: storedRate(fastRateKey) }));
  // Faster USB goes through the board's serial port, which the player allows once; the choice is kept in this browser.
  const [fast, setFast] = useState(false), [usbNote, setUsbNote] = useState("");
  const rateOf = (faster: boolean) => faster ? sendRates.fast ?? usualFastRate : sendRates.usual ?? usualSendRate;
  // A send under way can be cancelled; one that takes a while is asked about first.
  const [sending, setSending] = useState<"sending" | "cancelling">(), [longSend, setLongSend] = useState(false);
  const tuningTargets = useTuningTargets();
  const [tuningStop, setTuningStop] = useState(0);
  const gesture = useRef(false);
  const lastSpace = useRef(0.18);
  const patchRef = useRef(patch);
  patchRef.current = patch;
  const client = useRef<PhysicalSynthClient | undefined>(undefined),
    preview = useRef<PatchPreview | undefined>(undefined),
    source = useRef<SourceAudition | undefined>(undefined),
    worker = useRef<Worker | undefined>(undefined);
  preview.current ??= new PatchPreview();
  source.current ??= new SourceAudition();
  useEffect(() => {
    if (!classic || !patch.assets.length) { setPreparationMessage(""); setPreparationError(""); return; }
    if (!patch.zones?.length || patch.zones.length > compactLimits.zones || new Set(patch.zones.map(z => z.asset)).size > compactLimits.assets) {
      setPreparationMessage(""); setPreparationError("Classic supports up to 16 recordings and 32 regions. Use fewer recordings or a smaller preset."); return;
    }
    let alive = true, preparationWorker: Worker | undefined;
    setPreparationMessage("Updating sound…"); setPreparationError("");
    const timer = setTimeout(() => {
      preparationWorker = new Worker(new URL("./sampler/prepare.worker.ts", import.meta.url), { type: "module" });
      preparationWorker.onmessage = event => {
        if (!alive || patchRef.current !== patch) return;
        if (event.data.progress) { setPreparationMessage(event.data.progress.label); return; }
        preparationWorker?.terminate(); setPreparationMessage("");
        if (event.data.error) { setPreparationError(event.data.error); return; }
        const result = event.data.result as Prepared;
        if (result.auditionPatch) fittedAudio.current = { source: patch, converted: result.auditionPatch };
        setPrepared(result);
        setReport([...new Set([...((patch as ImportedPatch).report ?? []), ...result.warnings])]);
      };
      preparationWorker.onerror = event => {
        if (!alive || patchRef.current !== patch) return;
        preparationWorker?.terminate(); setPreparationMessage(""); setPreparationError(event.message);
      };
      preparationWorker.postMessage({ operation: "prepare", patch, target: "classic" });
    }, 250);
    return () => { alive = false; clearTimeout(timer); preparationWorker?.terminate(); };
  }, [classic, patch, preparationRevision]);

  useEffect(() => {
    let alive = true;
    setDraftReady(false);
    if (typeof indexedDB === "undefined") { setDraftReady(true); return; }
    samplerDrafts.load(draftId).then(draft => {
      if (!alive || !draft || !draftWorthSaving(draft.patch) || patchRef.current.assets.length) return;
      savedDraft.current={patch:draft.patch,template:draft.template,id:draftId};
      setPatch(draft.patch); setTemplate(draft.template); setSelected(0); setZoneIndex(0);
      if (!classic && !transport) recallPlaying(playingOf(draft.patch));
      setDraftNotice(`Restored your unsaved sound from ${new Date(draft.savedAt).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})}.`);
    }).catch(e => { if (alive) setDraftError(`Couldn’t restore the autosaved sound: ${e instanceof Error ? e.message : e}`); })
      .finally(() => { if(alive)setDraftReady(true); });
    return () => { alive = false; };
  }, [draftId]);
  useAutosave(async () => {
    if (!draftReady || typeof indexedDB === "undefined" || patchRef.current!==patch) return;
    const old=savedDraft.current;
    if(old?.id===draftId&&old.patch===patch&&old.template===template)return;
    await (draftWorthSaving(patch) ? samplerDrafts.save(draftId, patch, template) : samplerDrafts.remove(draftId));
    savedDraft.current={patch,template,id:draftId};setDraftError("");
  }, [patch, template, draftId, draftReady], e => setDraftError(e instanceof DOMException && e.name === "QuotaExceededError" ? "This sound is too large to autosave in the browser. Export it to keep it." : `Autosave failed: ${e instanceof Error ? e.message : e}`), 800);
  useEffect(() => {
    client.current = transport && !classic ? new PhysicalSynthClient(transport) : undefined;
    setSent(undefined); setFast(false); setUsbNote("");
    const board = client.current;
    let asked = false;
    try { asked = localStorage.getItem(fastUsbKey) === "1"; } catch { /* Ask again. */ }
    if (board && asked) void board.resumeFastUploads().then(on => { if (client.current === board) setFast(on); }).catch(() => undefined);
    return () => board?.close();
  }, [transport, classic]);
  useEffect(
    () => () => {
      loopAudition.current?.close();
      preview.current?.close();
      source.current?.close();
      worker.current?.terminate();
    },
    [],
  );

  // The row plays the board, as in the synth editors. What the player changes
  // there is kept with this sound too; what the board changes by itself (another
  // instrument, a flick on the stick) is not, so the two can differ.
  const performance = usePerformance(), velocityEngine = usePerformanceVelocity(), dynamicJi = useJi().sound;
  const row = useMemo<PlayingSettings>(() => ({ performance, velocityEngine, dynamicJi }), [performance, velocityEngine, dynamicJi]);
  const differs = useMemo(() => !classic && !samePlaying(playingOf(patch), row), [classic, patch.performance, patch.velocityEngine, patch.dynamicJi, row]);
  // Known as the player edits, before anything is prepared: how big the sound will be on the board.
  const size = useMemo(() => {
    if (classic || !patch.assets.length) return undefined;
    try { const measured = soundSize(patch); return {...sizeNote(measured), bytes: measured.bytes}; } catch { return undefined; }
  }, [classic, patch.assets, patch.zones, patch.motion, patch.dynamicJi]);
  const addChooser = <label className={`sampler-file${patch.assets.length && !classic ? "" : " primary"}`} title="WAV recordings, SF2/SF3 SoundFonts, SFZ or saved sampler sounds">
          Add recordings or sound file
          <input
            aria-label="Add recordings or sound file"
            type="file"
            multiple
            accept={classic ? `.sf2,.sf3,.sfz,.wav,.hbs,.hbc,${HEXSOUND_EXTENSION}` : ".sf2,.sf3,.sfz,.wav,.hbs"}
            disabled={!!busy}
            onChange={(e) => {
              void importFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>;
  const onBoard = boardCopy({ connected: !!transport && !classic, sound: patch, sent: sent?.sound, playing: activeSource, source: sent?.source });
  const cardState = cardCopy(patch, carded?.sound);
  // Both ways to the board store the sound in the same folder, under the same name.
  const storeFolder = exportFolder.trim() || "My sounds", storeFile = samplerFilename(patch.name ?? "Sound"), storeName = storeFile.replace(/\.hbs$/i, "");
  const steps = workflow({ recordings: patch.assets.length, card: cardState, folder: storeFolder, name: storeName, carded, sent, usb: onBoard, bytes: size?.bytes, rate: rateOf(fast) });
  const cardButton = <button className={`sampler-board-send${cardState === "saved" ? " sent" : patch.assets.length && onBoard !== "current" ? " primary" : ""}`}
      disabled={!patch.assets.length || !!busy} title="Writes the sound into the sampler folder of your HexBoard’s SD card" onClick={() => void saveToSdCard()}>Save to SD card…</button>,
    whereButton = <button type="button" className="sampler-link" onClick={() => setCardFigure(true)}>Where is the card?</button>,
    // Sending is one button: it becomes Cancel while the sound is on its way.
    cancelButton = <button type="button" className="sampler-board-send" disabled={sending === "cancelling"} onClick={() => { setSending("cancelling"); client.current?.cancelTransfer(); }}>{sending === "cancelling" ? "Cancelling…" : "Cancel"}</button>,
    fastButton = SerialAudioUpload.supported && transport && <button type="button" className="sampler-link" aria-pressed={fast} disabled={!!busy} title={fast ? "Sounds go through the HexBoard’s serial port. Press to use ordinary USB again." : "Two to three times as fast. Your browser asks which port to use: choose HexBoard Advanced."} onClick={() => void (fast ? fastOff() : fastOn())}>{fast ? "Faster USB is on" : "Use faster USB…"}</button>,
    playButton = sending ? cancelButton : <><button className={`sampler-board-send${onBoard === "current" ? " sent" : ""}`} disabled={!transport || !patch.assets.length || !!busy}
      title={`Copies the sound to the HexBoard over USB${size ? `, ${sendTime(size.bytes, rateOf(fast))}` : ""}. It is stored there as ${storeFolder}/${storeName}, and plays when it arrives.`} onClick={() => void send()}>{boardAction[onBoard]}</button>{fastButton}</>,
    saveButton = <button disabled={!!busy} onClick={() => setExportOpen("export")}>Save / export…</button>;
  // Effects and held voices share one budget: adding an effect may take voices away, and says so.
  const held = useMemo(() => classic || !patch.assets.length ? { fits: true, voices: 16, most: 24 } : soundBudget(patch), [classic, patch.assets, patch.rack, patch.settings, patch.playback]);
  const [rackNote, setRackNote] = useState("");
  const changeRack = (rack: FxRack) => {
    const fitted = fitVoices({ ...patch, rack });
    if (!fitted) return;
    edit(fitted.patch);
    setRackNote(fitted.lowered ? `Held voices lowered to ${fitted.voices} to make room.` : "");
  };
  useEffect(() => {
    if (classic || !hasOwnEffects(patch)) return;
    setPatch(p => { const moved = ownEffectsToRack(p); return fitVoices(moved)?.patch ?? moved; }); setPrepared(undefined);
  }, [classic, patch]);
  // The piano page keeps its Room control: it is the rack's Reverb.
  const reverbOn = !!patch.rack?.order.includes(2) && !fxBypassed(patch.rack, 2), reverbAmount = reverbOn ? patch.rack!.values[1][0] / 65535 : 0;
  const setReverb = (amount: number) => {
    const rack = patch.rack ?? defaultFx(), values = rack.values.map(row => [...row]); values[1][0] = Math.round(65535 * Math.max(0, Math.min(1, amount)));
    changeRack(fxBypassPatch({ ...rack, values, order: rack.order.includes(2) ? rack.order : [2, ...rack.order] }, 2, false));
  };
  const toggleReverb = () => {
    const rack = patch.rack ?? defaultFx();
    if (!rack.order.includes(2)) setReverb(lastSpace.current); else changeRack(fxBypassPatch(rack, 2, reverbOn));
  };
  const keepPlaying = (playing: PlayingSettings) => { setPatch(p => withPlaying(p, playing)); setPrepared(undefined); };
  // A sound without recordings yet has nothing of its own to lose.
  useEffect(() => { if (differs && !patch.assets.length) keepPlaying(row); }, [differs, patch.assets.length, row]);

  // A drag changes a value many times: only its first change is a step to undo.
  const dragStep = useRef(false);
  const dragged = (first: boolean, change: () => void) => { dragStep.current = !first; try { change(); } finally { dragStep.current = false; } };
  // A slider's own drag: its first change opens the step, letting go closes it.
  const sliding = useRef(false), slid = { onPointerUp: () => { sliding.current = false; }, onKeyUp: () => { sliding.current = false; }, onBlur: () => { sliding.current = false; } };
  const slide = (change: () => void) => { dragged(!sliding.current, change); sliding.current = true; };
  const edit = (next: Patch, remember = true) => {
    if (remember && !dragStep.current) {
      setHistory((h) => [...h.slice(-39), patchRef.current]);
      setRedo([]);
    }
    loopAudition.current?.stop();
    setLoopSuggestions(undefined);
    setDraftNotice("");
    setError("");
    setCardNote("");
    setPatch({ ...next, preparedSource: undefined });
    setPrepared(undefined);
  };
  // The row is not part of the sound's history, but another sound brings its own settings back.
  const broughtBack = (p: Patch) => {
    if (classic) return p;
    if (sameSound(p, patch)) return { ...p, performance: patch.performance, velocityEngine: patch.velocityEngine, dynamicJi: patch.dynamicJi };
    recallPlaying(playingOf(p)); return p;
  };
  const undo = () => {
    if (!history.length) return;
    preview.current!.clear();
    setRedo((r) => [...r, patch]);
    const restored=broughtBack(history.at(-1)!);setPatch(restored);setTemplate(restored.zones?.some(z=>z.key!==undefined&&z.key!==65535)?(template==="slices"?"slices":"kit"):"instrument");
    setHistory((h) => h.slice(0, -1));
    setPrepared(undefined);
  };
  const redoEdit = () => {
    if (!redo.length) return;
    preview.current!.clear();
    setHistory((h) => [...h, patch]);
    const restored=broughtBack(redo.at(-1)!);setPatch(restored);setTemplate(restored.zones?.some(z=>z.key!==undefined&&z.key!==65535)?(template==="slices"?"slices":"kit"):"instrument");
    setRedo((r) => r.slice(0, -1));
    setPrepared(undefined);
  };
  // Opening a sound's instrument from Sounds.
  useEffect(() => {
    if (!classic || !sound) return;
    setSoundTarget(sound);
    restore({ ...readCompactPatch(sound.instrument), report: [`Opened the samples of “${sound.name}”.`] });
  }, [sound]);
  const restore = (p: ImportedPatch) => {
    preview.current!.clear();
    edit(p);
    if (!classic) recallPlaying(playingOf(p));
    setReport(p.report ?? []);
    setCarded(undefined); setSent(undefined); setCardNote(""); setMadeKit(false);
    setSelected(0);
    setZoneIndex(0);
    setTemplate(
      !classic && p.zones?.some((z) => z.key !== undefined && z.key !== 65535)
        ? "kit"
        : "instrument",
    );
  };
  const newInstrument = () => {
    preview.current!.clear();
    edit(classic ? empty() : withPlaying(empty(), row));
    setTemplate("instrument"); setSelected(0); setZoneIndex(0); setSelectedKey(0);
    setReport([]); setWorkspaceView("sample"); setError(""); setCarded(undefined); setSent(undefined); setCardNote(""); setMadeKit(false);
  };
  const removeRecording = (index: number) => {
    preview.current!.clear();
    const next = removeSamplerRecording(patch, index), at = Math.max(0, Math.min(index, next.assets.length - 1));
    edit(next); setSelected(at); setZoneIndex((next.zones ?? []).findIndex(z => z.asset === at));
  };
  const pitchMatters = template === "instrument";
  const zones = patch.zones ?? [],
    sample = patch.assets[selected],
    zone = template!=="instrument"
      ? zones.find(z=>z.key===selectedKey&&z.asset===selected)
      : zones[zoneIndex]?.asset === selected
        ? zones[zoneIndex]
        : zones.find((z) => z.asset === selected),
    map = useMemo<KeyMap>(() => keyMap(zones), [zones]);
  const changeSample = (change: Partial<Recording>, remember = true) => {
    if (!sample) return;
    const assets = patch.assets.map((a, i) => i === selected ? { ...a, ...change, ...(change.rootMidi !== undefined ? {pitchSource: "manual" as const} : {}) } : a);
    const followsRoots = template === "instrument" && followsRootMap(patch.assets,zones);
    const nextZones = change.rootMidi !== undefined && followsRoots ? automatic(assets) : zones;
    edit({ ...patch, assets, zones: nextZones }, remember);
    if (nextZones !== zones) setZoneIndex(nextZones.findIndex(z => z.asset === selected));
  };
  const changeZone = (change: Partial<Zone>) => {
    const index = zone ? zones.indexOf(zone) : -1;
    if (index >= 0)
      edit({
        ...patch,
        zones: zones.map((z, i) => (i === index ? { ...z, ...change } : z)),
      });
  };
  // A key keeps its own settings when its recording is replaced.
  const editMap = (next: KeyMap) =>
    edit({ ...patch, zones: keyZones(next, patch.assets.length, zones) });
  // The selected key's sounds, and the one in hand: the recording selected in the list when the key plays it, or its first.
  const sounds = keySounds(zones, selectedKey), keyZone = sounds.find((z) => z.asset === selected) ?? sounds[0], shared = sharing(sounds);
  const changeKey = (change: Partial<Zone>) => {
    if (keyZone) edit({ ...patch, zones: zones.map((z) => (z === keyZone ? { ...z, ...change } : z)) });
  };
  /** What belongs to the key itself reaches all its sounds. */
  const changeKeySounds = (change: Partial<Zone>) => edit({ ...patch, zones: zones.map((z) => (z.key === selectedKey ? { ...z, ...change } : z)) });
  // The groups this sound already uses, offered beside the first eight.
  const groupsUsed = useMemo(() => [...new Set(zones.flatMap((z) => [z.choke ?? 0, z.cutBy ?? 0]))].filter(Boolean), [zones]);
  // The keys that play the recording in hand, for the board to mark.
  const playing = useMemo(() => new Set(zones.filter((z) => z.asset === selected && z.key !== undefined && z.key !== 65535).map((z) => z.key!)), [zones, selected]);
  const clearKey = (key: number) => { const next = { ...map }; delete next[key]; editMap(next); };
  /** A recording from the list put on a key: in place of what the key plays, or beside it as one more sound. */
  const placeRecording = (key: number, asset: number, asSound: boolean) => {
    setSelectedKey(key); setSelected(asset);
    if (asSound) edit({ ...patch, zones: addSounds(zones, key, [asset]) });
    else editMap({ ...map, [key]: { asset, color: map[key]?.color ?? sampleColors[asset % sampleColors.length] } });
    setKeyFocus((n) => n + 1);
  };
  /** Every recording on its own key, in the list's order; hits play to their end. */
  const makeKit = () => { const assets = patch.assets.map(kitHit); edit({ ...patch, assets, zones: mappedZones(assignSequentially(assets.length), assets.length, zones) }); };
  // Recordings no region plays: in a big workspace they are found, placed or cleared out together.
  const unmapped = patch.assets.map((_, i) => i).filter((i) => !zones.some((z) => z.asset === i));
  const removeUnmapped = () => {
    preview.current!.clear();
    let next = patch;
    for (const index of [...unmapped].reverse()) next = removeSamplerRecording(next, index);
    edit(next); setOnlyUnmapped(false);
    const at = Math.max(0, Math.min(next.assets.length - 1, selected - unmapped.filter((i) => i < selected).length));
    setSelected(at); setZoneIndex((next.zones ?? []).findIndex((z) => z.asset === at));
  };
  /** A typed value is its own undo step. */
  const typedGlobal = (key: keyof Settings, value: number) => { gesture.current = false; global(key, value); gesture.current = false; };
  const global = (key: keyof Settings, value: number) => {
    if (!gesture.current) {
      setHistory((h) => [...h.slice(-39), patchRef.current]);
      setRedo([]);
      gesture.current = true;
    }
    let nextZones = zones;
    const override = (
      {
        attack: "attack",
        decay: "decay",
        sustain: "sustain",
        release: "release",
      } as Partial<Record<keyof Settings, keyof Zone>>
    )[key];
    if (override) nextZones = zones.map((z) => ({ ...z, [override]: value }));
    edit(
      {
        ...patch,
        zones: nextZones,
        settings: { ...patch.settings, [key]: value },
      },
      false,
    );
  };
  const run = <T,>(request: Record<string, unknown>) =>
    new Promise<T>((resolve, reject) => {
      const w = new Worker(
        new URL("./sampler/prepare.worker.ts", import.meta.url),
        { type: "module" },
      );
      worker.current = w;
      w.onmessage = (e) => {
        if (e.data.progress) {
          setBusy(e.data.progress.label);
          return;
        }
        w.terminate();
        worker.current = undefined;
        e.data.error ? reject(Error(e.data.error)) : resolve(e.data.result);
      };
      w.onerror = (e) => {
        w.terminate();
        worker.current = undefined;
        reject(Error(e.message));
      };
      w.postMessage({ ...request, target });
    });
  /**
   * `onKey`: the files were dropped on that key of the kit's board, which the first recording takes.
   * `asSounds`: they were dropped among that key's sounds and all join them.
   */
  async function importFiles(files: FileList | File[] | null, onKey?: number, asSounds = false) {
    if (!files?.length) return;
    let keysRanOut = "";
    setError("");
    setBusy("Reading sound…");
    try {
      const all = Array.from(files),
        soundfont = all.find((f) => /\.sf[23]$/i.test(f.name)),
        sfzs = all.filter((f) => /\.sfz$/i.test(f.name));
      if (soundfont) {
        const data = await soundfont.arrayBuffer(),
          opened = await openSoundFont(data);
        await source.current!.load(data);
        setBank({ source: opened.bank, presets: opened.presets, selected: [] });
        setAuditionChoice(0);
        setChooserSearch("");
        return;
      }
      if (sfzs.length) {
        const paths = new Map<string, File>();
        for (const f of all) {
          const path = normalizePath(
            f.webkitRelativePath || f.name,
          ).toLowerCase();
          if (paths.has(path))
            throw Error(`Ambiguous imported filename: ${path}`);
          paths.set(path, f);
        }
        const names = sfzs.map((f) =>
          normalizePath(f.webkitRelativePath || f.name),
        );
        setBank({
          source: undefined,
          presets: names.map((path, id) => ({
            id,
            name: path.split("/").at(-1)!,
            bank: 0,
            program: id,
            drums: false,
          })),
          selected: [],
          sfz: paths,
          paths: names,
        });
        setChooserSearch("");
        return;
      }
      const hexSound = classic ? all.find((f) => f.name.toLowerCase().endsWith(HEXSOUND_EXTENSION)) : undefined;
      if (hexSound) {
        const decoded = decodeHexSound(new Uint8Array(await hexSound.arrayBuffer()));
        const title = hexSoundTitle(decoded.presetBody);
        setSoundTarget({ ...title, ...decoded });
        restore({ ...readCompactPatch(decoded.instrument), report: [`Opened the samples of “${title.name}”.`] });
        return;
      }
      const hbc = all.find((f) => /\.hbc$/i.test(f.name));
      if (hbc) { setSoundTarget(undefined); restore({ ...readCompactPatch(new Uint8Array(await hbc.arrayBuffer())), report: ["Opened Classic mono samples."] }); return; }
      const hbs = all.find((f) => /\.hbs$/i.test(f.name));
      if (hbs) {
        restore({
          ...readBank(new Uint8Array(await hbs.arrayBuffer())),
          report: [
            "Opened prepared audio. Editing and exporting prepares a new device sound.",
          ],
        });
        return;
      }
      const wavs = all.filter((f) => /\.wav$/i.test(f.name));
      if (!wavs.length)
        throw Error("Choose SF2, SF3, an SFZ folder, HBS, or WAV recordings.");
      const imported = await run<Recording[]>({
          operation: "import",
          files: await Promise.all(
            wavs.map(async (f) => ({
              name: f.name,
              bytes: await f.arrayBuffer(),
            })),
          ),
        });
      // Several recordings with no pitch to find are hits, not notes of one instrument: each gets its own key.
      const fresh = !patch.assets.length, drums = !classic && fresh && template === "instrument" && looksLikeKit(imported);
      // A kit that has keys keeps them: new recordings take the key they were dropped on and the free keys after it,
      // or the first free keys when they were added from elsewhere.
      const first = patch.assets.length, keyed = onKey !== undefined || template !== "instrument" || drums;
      // On a kit's key a hit plays to its end, whatever the key does.
      const recordings = keyed && template !== "slices" ? imported.map(kitHit) : imported, assets = [...patch.assets, ...recordings];
      const nextMap = onKey !== undefined ? assignFromKey(map, onKey, first, recordings.length)
        : drums ? assignSequentially(assets.length) : assignToFreeKeys(map, first, recordings.length);
      const nextZones = asSounds && onKey !== undefined ? addSounds(zones, onKey, recordings.map((_, i) => first + i), "velocity", sampleColors[first % sampleColors.length])
        : keyed ? keyZones(nextMap, assets.length, zones) : appendSamplerRecordings(patch,recordings).zones??[];
      // One hit dropped on a key starts a kit, not a sound named after that hit.
      const named = onKey !== undefined && recordings.length === 1 ? "Drum kit" : soundNameFor(recordings, drums || onKey !== undefined);
      edit({...patch,name:fresh && patch.name === empty().name ? named ?? patch.name : patch.name,assets,zones:nextZones});
      if (drums || (onKey !== undefined && template === "instrument")) setTemplate("kit");
      if (drums || onKey !== undefined) setWorkspaceView("mapping");
      if (keyed) {
        const key = onKey ?? Object.entries(nextMap).find(([, a]) => a.asset === first)?.[0];
        if (key !== undefined) setSelectedKey(+key);
        // Dropped on a key: its settings come to hand.
        if (onKey !== undefined) setKeyFocus((n) => n + 1);
      }
      setMadeKit(drums);
      const placed = new Set(nextZones.map((z) => z.asset)), left = recordings.filter((_, i) => !placed.has(first + i)).length;
      keysRanOut = keyed && left > 0 ? `${left === 1 ? "1 recording" : `${left} recordings`} found no ${asSounds ? `room on that key, which holds ${mostKeySounds} sounds` : "free key"}. ${left === 1 ? "It is" : "They are"} in the list as unmapped: drag one onto a key to swap it in.` : "";
      setSelected(patch.assets.length);
      setZoneIndex(nextZones.findIndex(z => z.asset === patch.assets.length));
      setLoopSuggestions(undefined);
      setReport(keysRanOut ? [keysRanOut] : []);
    } catch (e) {
      setError(told(e));
    } finally {
      setBusy("");
    }
  }
  async function suggestCompactLoops() {
    const sourcePatch = patch;
    setBusy("Finding compact loops…"); setError("");
    try {
      const result = await run<(LoopCandidate | null)[]>({operation: "suggestLoops", assets: sourcePatch.assets});
      if (patchRef.current !== sourcePatch) throw Error("The sound changed during analysis. Try again.");
      setLoopAuditionError("");
      // A pluck or a hit is found a loop too, but is left unticked: looped, it would never die away.
      setLoopSelection(result.map((found, i) => !!found && !fadesAway(sourcePatch.assets[i])));
      setLoopSuggestions(result);
    } catch (e) { setError(told(e)); } finally { setBusy(""); }
  }
  function applyCompactLoops() {
    if (!loopSuggestions) return;
    const assets = patch.assets.map((a, i) => {
      const c = loopSuggestions[i];
      return c && loopSelection[i] && ![1, 3].includes(a.mode ?? 0) ? {...a, mode: 1 as const, loopStart: c.start, loopEnd: c.end, crossfade: c.crossfade} : a;
    });
    edit({...patch, assets}); setLoopSuggestions(undefined);
  }
  async function importChosen() {
    if (!bank?.selected.length) return;
    setBusy("Converting selected presets…");
    setError("");
    try {
      const converted: ImportedPatch[] = [];
      for (const id of bank.selected) {
        setBusy(`Importing ${bank.presets[id].name}…`);
        converted.push(
          bank.sfz
            ? await importSFZ(bank.paths![id], bank.sfz, (p) =>
                setBusy(p.label),
              )
            : await convertSoundFont(
                bank.source!,
                id,
                (p) => setBusy(p.label),
                {
                  adaptation: classic ? "compact" : adaptation,
                },
              ),
        );
      }
      // The same preset brought in again takes the place of its earlier copy.
      setLibrary((l) => [...l.filter(old => !converted.some(c => c.name === old.name)), ...converted]);
      restore(converted[0]);
      source.current!.off();
      setBank(undefined);
    } catch (e) {
      setError(told(e));
    } finally {
      setBusy("");
    }
  }
  /** Tells how far a send is and what is left of it, and learns this computer's rate for the next estimate. */
  function sendProgress(label: string, faster: boolean) {
    let began = 0, first = 0;
    return (n: number, total: number) => {
      const now = Date.now();
      if (!began) { began = now; first = n; }
      const seconds = (now - began) / 1000, rate = seconds > 2 ? (n - first) / seconds : 0, left = rate ? (total - n) / rate : 0;
      setBusy(`${label} · ${Math.round((n / total) * 100)}%${left > 20 ? ` · ${roughly(left)} left` : ""}`);
      if (n === total && rate) {
        setSendRates(rates => ({ ...rates, [faster ? "fast" : "usual"]: Math.round(rate) }));
        keepStored(faster ? fastRateKey : sendRateKey, String(Math.round(rate)));
      }
    };
  }
  async function fastOn() {
    setUsbNote("");
    try {
      await client.current?.enableFastUploads();
      setFast(true); keepStored(fastUsbKey, "1"); return true;
    } catch (e) {
      // Closing the browser's list of ports is a choice, not a fault.
      if (!(e instanceof DOMException && e.name === "NotFoundError")) setError(told(e));
      return false;
    }
  }
  function fastOff() { client.current?.disableFastUploads(); setFast(false); keepStored(fastUsbKey, "0"); }
  /** Stores the sound on the board and plays it. No size is refused; a long send is asked about first. */
  async function send(asked = false) {
    const board = client.current;
    if (!board) return;
    setUsbNote(""); setLongSend(false);
    let faster = board.fastUploads;
    if (faster && !await board.fastUploadsReady()) {
      faster = asked = false; board.disableFastUploads(); setFast(false);
      setUsbNote("Faster USB is off: another program is using the HexBoard’s serial port. Close it to use faster USB again.");
    }
    if (!asked && size && asksFirst(size.bytes, rateOf(faster))) { setLongSend(true); return; }
    await sendToBoard();
  }
  async function exportPatch(usb = false, prepareOnly = false) {
    if (!patch.assets.length) return;
    const preparingPatch = patch;
    setBusy(classic ? "Preparing sound…" : "Preparing pitch protection…");
    setError("");
    try {
      const result =
        prepared ?? (await run<Prepared>({ operation: "prepare", patch, target }));
      if (patchRef.current !== preparingPatch) throw Error("The sound changed during preparation. Prepare it again before sending.");
      setPrepared(result);
      if (classic) setAuditionVersion("converted");
      setReport((r) => [...new Set([...r, ...result.warnings])]);
      if (prepareOnly) return;
      if (classic) {
        const made = soundTarget
          ? { name: soundTarget.name, folderPath: soundTarget.folderPath, sound: encodeHexSound(soundTarget.presetBody, result.bytes) }
          : newSamplerSound(result.bytes, { name: presetName || patch.name || "", folderPath: presetFolder });
        if (usb) {
          if (!compactClient) throw Error("Connect HexBoard first.");
          setPresetStatus("");
          await compactClient.sendSound(made.sound, { play: true, progress: (n,total)=>setBusy(`Copying sound · ${Math.round(n/total*100)}%`) });
          setPresetStatus(`Saved sound “${made.name}” in ${made.folderPath === "/" ? "the root folder" : made.folderPath} on HexBoard.`);
        } else download(made.sound, `${made.name.replace(/[\\/:*?"<>|]/g, "_") || "Sound"}${HEXSOUND_EXTENSION}`);
        return;
      }
      download(result.bytes, samplerFilename(patch.name ?? "Sound"));
    } catch (e) {
      setError(told(e));
    } finally {
      setBusy("");
    }
  }
  /** One way to the board: the prepared sound, written into the card's sampler folder. */
  async function saveToSdCard() {
    if (!patch.assets.length) return;
    const picker = cardPicker(), saving = patch, folder = storeFolder, file = storeFile, name = storeName;
    setError(""); setCardNote("");
    if (!picker) {
      // No folder access in this browser: hand over the file and say where it goes.
      await exportPatch();
      setCardNote(`Copy ${file} to the card’s sampler/instruments/${folder} folder (make the folders if they are missing). Then put the card in your HexBoard and choose ${boardMenuPath(folder)}.`);
      return;
    }
    try {
      // Chosen first, while the click still counts as the player's permission.
      card.current ??= await picker({ mode: "readwrite", id: "hexboard-card" });
    } catch { return; /* The chooser was closed. */ }
    setBusy("Preparing sound…"); setBusyStep("card");
    try {
      const result = prepared ?? (await run<Prepared>({ operation: "prepare", patch, target }));
      if (patchRef.current !== saving) throw Error("The sound changed while it was prepared. Save it again.");
      setPrepared(result);
      setReport((r) => [...new Set([...r, ...result.warnings])]);
      setBusy(`Saving ${bytes(result.bytes.length)} to the card…`);
      const written = await saveToCard(card.current, folder, file, result.bytes, existing => window.confirm(`“${existing}” is already in ${folder} on the card. Replace it?`));
      if (!written) return;
      setCarded({ sound: saving, folder, name });
      setCardNote(`Saved to ${card.current.name}/${written.path}. Eject the card, put it in your HexBoard, then choose ${boardMenuPath(folder)}.`);
      guide.learned();
    } catch (e) {
      // A card that has been taken out leaves its handle dead: the next press asks for it again.
      card.current = undefined;
      setError(`The sound was not saved to the card. ${told(e)}`);
    } finally {
      setBusy(""); setBusyStep(undefined);
    }
  }
  /** The other: the prepared sound, sent over USB to the same folder and name, and played. */
  async function sendToBoard() {
    const board = client.current, sending = patch, folder = storeFolder, name = storeName;
    if (!board || !patch.assets.length) return;
    setBusy("Preparing sound…"); setBusyStep("usb");
    setError("");
    let stored = false;
    try {
      const place = await boardPlace(board, folder, storeFile);
      // Sending this sound's next version needs no question; another sound of the same name does.
      if (place.replaces && !(sent?.folder === folder && sent.name === name) && !window.confirm(`“${name}” is already in ${folder} on the HexBoard. Replace it?`)) return;
      const result = prepared ?? (await run<Prepared>({ operation: "prepare", patch, target }));
      if (patchRef.current !== sending) throw Error("The sound changed while it was prepared. Send it again.");
      setPrepared(result);
      setReport((r) => [...new Set([...r, ...result.warnings])]);
      setBusy(`Sending ${bytes(result.bytes.length)} to HexBoard…`);
      setSending("sending");
      const source = await board.sending(() => saveToBoard(board, place, result.bytes, sendProgress("Sending to HexBoard", board.fastUploads)));
      stored = true; setSending(undefined);
      setSent({ sound: sending, source, folder, name });
      // The library lists what was there before: it is read again when it is next opened.
      setFolders([]); setInstruments([]); setSdSource(source);
      setBusy("Loading sound…");
      await board.start(6, source, "Loading sound…");
      setActiveSource(source);
      onPlaying?.();
      guide.learned();
    } catch (e) {
      if (!(e instanceof TransferCancelledError)) setError(stored ? `The sound is stored on the HexBoard as ${folder}/${name}, but it isn’t playing. ${told(e)}` : `The sound was not sent to the HexBoard. ${told(e)}`);
    } finally {
      setSending(undefined); setBusy(""); setBusyStep(undefined);
    }
  }
  function download(data: Uint8Array, name: string) {
    const url = URL.createObjectURL(new Blob([data.slice().buffer]));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function refresh() {
    setBusy("Reading SD library…");
    try {
      const f = await client.current!.samplerLibrary(true, 32);
      setFolders(f);
      const id = f.some((x) => x.id === folder) ? folder : (f[0]?.id ?? 0);
      setFolder(id);
      setInstruments(await client.current!.samplerLibrary(true, id));
    } catch (e) {
      setError(told(e));
    } finally {
      setBusy("");
    }
  }
  async function devicePlay(source = sdSource) {
    setBusy("Loading sound…");
    setError("");
    try {
      await client.current!.start(6, source);
      onPlaying?.();
    } catch (error) {
      setError(told(error));
    } finally {
      setBusy("");
    }
  }

  async function stopDevice() {
    setBusy("Stopping sampler…");
    setError("");
    try {
      await client.current!.stopAndWait();
    } catch (error) {
      setError(told(error));
    } finally {
      setBusy("");
    }
  }

  const on = (key: string, note: number, physical?: number) => {
      void preview
        .current!.on(key, note, velocity, physical)
        .catch((e) => setError(told(e)));
    },
    off = (key: string) => preview.current!.off(key, lift);
  const number = (
    label: string,
    value: number,
    onChange: (v: number) => void,
    min: number,
    max: number,
    step = 1,
    hint?: string,
  ) => (
    <label key={label}>
      {label}
      <DragNumber label={label} value={value} min={min} max={max} step={step} onChange={(v, first) => dragged(first, () => onChange(v))} />
      {hint && <small>{hint}</small>}
    </label>
  );
  const slicePlan = useMemo(() => {
    if (template !== "slices" || !sample) return { points: [] as number[], error: "" };
    try { return { points: sliceMode === "hits" ? findHits(sample, 64, sliceSensitivity) : equalSlicePoints(sample, slices), error: "" }; }
    catch (e) { return { points: [] as number[], error: e instanceof Error ? e.message : String(e) }; }
  }, [template, sample, sliceMode, sliceSensitivity, slices]);
  const addSlices = () => {
    if (!sample) return;
    try {
      const pieces = sliceAt(sample, slicePlan.points), first = patch.assets.length, assets = [...patch.assets, ...pieces];
      const nextMap = assignToFreeKeys(map, first, pieces.length);
      edit({ ...patch, assets, zones: mappedZones(nextMap, assets.length, zones) });
      const firstKey = Object.entries(nextMap).find(([, a]) => a.asset === first)?.[0];
      setSelected(first); if (firstKey !== undefined) setSelectedKey(+firstKey);
    } catch (e) { setError(told(e)); }
  };
  const selectedAssignment = map[selectedKey],
    settings = { ...defaults, ...patch.settings };
  const editingControls = (<>
      <div className="sampler-studio" inert={!!busy}>
        <aside className="sampler-browser">
          {library.length > 1 && <div className="sampler-imported">
            <h3>Imported sounds<small> · {library.length}</small></h3>
            <p className="panel-note">Each is its own sound. Open one to shape and save it.</p>
            {library.map((p, i) => (
              <button key={i} aria-pressed={p.name === patch.name} onClick={() => restore(p)}>{p.name}</button>
            ))}
          </div>}
          <h3>Recordings{patch.assets.length > 0 && <small> · {patch.assets.length}</small>}</h3>
          {(unmapped.length > 0 || onlyUnmapped) && patch.assets.length > 1 && <p className="sampler-unmapped">
            <button aria-pressed={onlyUnmapped} title={template === "instrument" ? "Recordings no region plays. They are left out of the sound file." : "Recordings on no key. They are left out of the sound file."} onClick={() => setOnlyUnmapped(!onlyUnmapped)}>{unmapped.length} unmapped</button>
            {onlyUnmapped && unmapped.length > 0 && <button title="Take every unmapped recording out of the list" onClick={removeUnmapped}>Remove them</button>}
            {onlyUnmapped && <button onClick={() => setOnlyUnmapped(false)}>Show all</button>}
          </p>}
          {patch.assets.length > 8 && <input
            aria-label="Find recording"
            placeholder="Find a recording…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />}
          {pitchMatters && patch.assets.some(a => a.pitchSource === "fallback") && <p role="status" className="sampler-error">Some pitches couldn’t be found. Set the note of each marked recording{patch.assets.length > 1 && !classic ? ", or give every recording its own key if these are drums or effects" : ""}.
            {patch.assets.length > 1 && !classic && <> <button onClick={() => { setTemplate("kit"); makeKit(); setWorkspaceView("mapping"); }}>Make a kit</button></>}</p>}
          {madeKit && template === "kit" && <p role="status" className="sampler-hint">No pitch was found in these recordings, so each has its own key and plays to its end: a kit. <button onClick={() => { setTemplate("instrument"); const assets = patch.assets.map((a) => (a.mode === 2 ? { ...a, mode: 0 as const } : a)); edit({...patch,assets,zones:automatic(assets)}); setMadeKit(false); }}>Use as one instrument</button></p>}
          <div className="sampler-recordings" ref={recordingList}>
            {patch.assets.map(
              (a, i) =>
                a.name?.toLowerCase().includes(search.toLowerCase()) && (!onlyUnmapped || unmapped.includes(i)) && (
                  <button
                    key={i}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(recordingDrag, String(i));
                      setSelected(i);
                    }}
                    aria-pressed={i === selected}
                    onClick={() => {
                      setSelected(i);
                      setZoneIndex(zones.findIndex((z) => z.asset === i));
                      // In a kit the board follows: the first key that plays this recording.
                      const keyed = template === "instrument" ? undefined : zones.find((z) => z.asset === i && z.key !== undefined && z.key !== 65535);
                      if (keyed) setSelectedKey(keyed.key!);
                    }}
                  >
                    <i
                      style={{ background: `hsl(${(i * 47) % 360} 45% 64%)` }}
                    />
                    {template !== "instrument" && <b className="sampler-recording-number" title="Its number on the board's keys">{i + 1}</b>}
                    <span>
                      <strong>{a.name}</strong>
                      <small>
                        {((a.end ?? a.channels[0].length) - (a.start ?? 0)) /
                          a.rate <
                        1
                          ? "Short sample"
                          : `${(((a.end ?? a.channels[0].length) - (a.start ?? 0)) / a.rate).toFixed(1)} s`}{" "}
                        · {noteName(a.rootMidi)}{!zones.some(z=>z.asset===i)&&" · unmapped"}{pitchMatters && a.pitchSource === "fallback" && <em> · check pitch</em>}
                      </small>
                    </span>
                  </button>
                ),
            )}
          </div>
          {!patch.assets.length && (
            <p className="panel-note">
              No recordings yet.
            </p>
          )}
          {patch.assets.length > 0 && <div className="sampler-loop-batch">
            <button disabled={!!busy} title="Find short sustain loops for every recording that doesn’t loop yet" onClick={() => void suggestCompactLoops()}>Suggest loops for all…</button>
            {loopSuggestions && <LoopReviewDialog onClose={() => { loopAudition.current?.stop(); setLoopSuggestions(undefined); }}>
              <header className="sampler-loop-review-head"><h3 id="samplerLoopReviewTitle">Loop suggestions</h3>
                <span><button onClick={() => setLoopSelection(loopSuggestions.map(Boolean))}>Tick all</button><button onClick={() => setLoopSelection(loopSuggestions.map(() => false))}>Untick all</button></span></header>
              <p className="panel-note">{loopSuggestions.filter(Boolean).length} found. Tick the recordings to loop and listen to any you are unsure of. Recordings that already loop are not listed; ones that die away start unticked.</p>
              <div className="sampler-loop-review-list">
              {loopSuggestions.map((c, i) => c && <div className="sampler-loop-review-row" key={i} data-off={!loopSelection[i] || undefined}>
                <label><input type="checkbox" checked={!!loopSelection[i]} onChange={event => setLoopSelection(current => current.map((v, n) => n === i ? event.target.checked : v))}/>
                  <span><strong>{patch.assets[i].name}</strong>
                    <small>{((c.end-c.start)/patch.assets[i].rate*1000).toFixed(0)} ms loop · {c.analysis.hz ? `pitch moves ${Math.abs(c.changeCents ?? 0).toFixed(1)} cents` : "pitch uncertain"}{fadesAway(patch.assets[i]) ? " · dies away by itself" : ""}</small></span></label>
                <button aria-label={`Hear ${patch.assets[i].name} loop`} onClick={() => { const a = patch.assets[i]; loopAudition.current ??= new TuningAudition(); setLoopAuditionError(""); void loopAudition.current.play({...a, mode: 1, loopStart: c.start, loopEnd: c.end, crossfade: c.crossfade}, hzForMidi(a.rootMidi), "sample", true).catch(e => setLoopAuditionError(String(e))); }}>Listen</button></div>)}
              </div>
              {loopAuditionError && <p role="alert">{loopAuditionError}</p>}
              <footer className="sampler-loop-review-foot">
                <button onClick={() => { loopAudition.current?.stop(); setLoopSuggestions(undefined); }}>Cancel</button>
                <button className="primary" disabled={!loopSelection.some(Boolean)} onClick={applyCompactLoops}>{(n => n === 1 ? "Loop 1 recording" : `Loop ${n} recordings`)(loopSelection.filter(Boolean).length)}</button>
              </footer></LoopReviewDialog>}
          </div>}
        </aside>
        <main className="sampler-canvas"><SamplerWorkspace target={target} view={workspaceView} onViewChange={setWorkspaceView} recording={sample} onChange={changeSample} targets={tuningTargets} preparedBytes={prepared?.bytes.length} stopSignal={tuningStop} design={sustainDesign} cycles={loopCycles} onDesign={setSustainDesign} onCycles={setLoopCycles} level={zone?.gain??1} onLevel={gain=>changeZone({gain})} onRemove={sample?()=>removeRecording(selected):undefined} pitchMatters={pitchMatters} mapping={<>
      {!classic && <>
      <div className="sampler-tabs sampler-map-modes" role="group" aria-label="Mapping mode">
        {["instrument", "kit", "slices"].map((mode) => (
          <button
            key={mode}
            aria-pressed={template === mode}
            onClick={() => {
              setTemplate(mode);
              if (mode === "instrument" && template !== "instrument") edit({...patch,zones:automatic(patch.assets)});
              else if (mode === "kit" && !Object.keys(map).length) makeKit();
              else if (mode !== "instrument" && !Object.keys(map).length) editMap(assignSequentially(patch.assets.length));
            }}
          >
            {mode === "instrument" ? "Instrument" : mode === "kit" ? "Kit" : "Slices"}
          </button>
        ))}
        <span>
          {patch.assets.length} recordings · {zones.length} regions
        </span>
      </div>
      <p className="panel-note sampler-mode-hint">
        {template === "instrument"
          ? "Each recording plays a range of notes, repitched from its original pitch."
          : template === "kit"
            ? "Each HexBoard key plays its own recording. Good for drums and effects."
            : "Cut a recording at its hits, or into equal parts, and lay the slices across the keys."}
      </p></>}

          {template === "instrument" ? (
            <fieldset>
              <legend>Key & velocity map</legend>
              <div
                className="sampler-zone-map"
                role="group"
                aria-label="Sample key and velocity regions"
              >
                {zones.map((z, i) => (
                  <button
                    key={i}
                    aria-label={`${patch.assets[z.asset]?.name}, notes ${noteName(z.lowMidi ?? 0)} to ${noteName((z.highMidi ?? 128) - 1)}, velocity ${z.velocityLow ?? 1} to ${z.velocityHigh ?? 127}`}
                    aria-pressed={i === zoneIndex}
                    style={
                      {
                        left: `${(((z.lowMidi ?? -0.5) + 0.5) / 128) * 100}%`,
                        width: `${(((z.highMidi ?? 127.5) - (z.lowMidi ?? -0.5)) / 128) * 100}%`,
                        bottom: `${(((z.velocityLow ?? 1) - 1) / 127) * 100}%`,
                        height: `${(((z.velocityHigh ?? 127) - (z.velocityLow ?? 1) + 1) / 127) * 100}%`,
                        "--zone-color": `hsl(${(z.asset * 47) % 360} 45% 64%)`,
                      } as CSSProperties
                    }
                    onClick={() => {
                      setSelected(z.asset);
                      setZoneIndex(i);
                    }}
                  >
                    {patch.assets[z.asset]?.name}
                  </button>
                ))}
              </div>
              <div className="sampler-map-axis">
                <small>C−1</small>
                <small>C2</small>
                <small>C4</small>
                <small>C6</small>
                <small>G9</small>
              </div>
              <p className="panel-note">Notes run left to right; louder velocities sit higher. Select a region to edit it.</p>
              {zones.some(z => (z.highMidi ?? 127.5) <= (z.lowMidi ?? -0.5)) && <p className="sampler-error" role="status">A region has no notes. Check its range or use Map by original pitch.</p>}
              {zone ? (
                <div className="sampler-region-editor">
                  <strong>{patch.assets[zone.asset]?.name}</strong>
                  <div className="sampler-fields">
                    {number(
                      "Range start (MIDI)",
                      zone.lowMidi ?? -0.5,
                      (v) => changeZone({ lowMidi: v }),
                      -0.5,
                      (zone.highMidi ?? 127.5) - 0.01,
                      0.01,
                      `from ${noteName(Math.max(0, Math.ceil(zone.lowMidi ?? -0.5)))}`,
                    )}
                    {number(
                      "Range end (MIDI)",
                      zone.highMidi ?? 127.5,
                      (v) => changeZone({ highMidi: v }),
                      (zone.lowMidi ?? -0.5) + 0.01,
                      127.5,
                      0.01,
                      `up to ${noteName(Math.min(127, Math.ceil(zone.highMidi ?? 127.5) - 1))}`,
                    )}
                    {number(
                      "Lowest velocity",
                      zone.velocityLow ?? 1,
                      (v) => changeZone({ velocityLow: v }),
                      1,
                      zone.velocityHigh ?? 127,
                    )}
                    {number(
                      "Highest velocity",
                      zone.velocityHigh ?? 127,
                      (v) => changeZone({ velocityHigh: v }),
                      zone.velocityLow ?? 1,
                      127,
                    )}
                  </div>
                  <div className="sampler-fields">
                    <button
                      disabled={(zone.velocityHigh ?? 127) <= (zone.velocityLow ?? 1)}
                      title="Split this region into soft and loud halves"
                      onClick={() => {
                        const mid = Math.floor(((zone.velocityLow ?? 1) + (zone.velocityHigh ?? 127)) / 2);
                        edit({
                          ...patch,
                          zones: [
                            ...zones.map((z) => z === zone ? { ...z, velocityHigh: mid } : z),
                            { ...zone, velocityLow: mid + 1 },
                          ],
                        });
                        setZoneIndex(zones.length);
                      }}
                    >
                      Split velocity layer
                    </button>
                    <button onClick={() => edit({ ...patch, zones: zones.filter((z) => z !== zone) })}>
                      Remove region
                    </button>
                  </div>
                </div>
              ) : <p className="panel-note">Select a region on the map.</p>}
              <div className="sampler-fields sampler-map-actions">
                <button
                  disabled={!sample}
                  title="Rebuild the map so each recording covers the notes nearest its original pitch"
                  onClick={() => { const next = automatic(patch.assets); edit({ ...patch, zones: next }); setZoneIndex(next.findIndex(z => z.asset === selected)); }}
                >
                  Map by original pitch
                </button>
              </div>
            </fieldset>
          ) : (
            <fieldset className="sampler-mapping">
              <legend>
                {template === "kit" ? "Key assignments" : "Slice assignments"}
              </legend>
              <div>
                <p className="panel-note">
                  Drop sound files on a key, or drag recordings onto keys from the list. Click a key to set it up; drag it to another key to move it.
                </p>
                {template === "slices" && (
                  <div className="sampler-slicer">
                    <div className="sampler-fields">
                      <div className="sampler-segmented" role="group" aria-label="Slice by">
                        <button aria-pressed={sliceMode === "hits"} onClick={() => setSliceMode("hits")}>At hits</button>
                        <button aria-pressed={sliceMode === "equal"} onClick={() => setSliceMode("equal")}>Equal parts</button>
                      </div>
                      {sliceMode === "equal"
                        ? number("Slices", slices, setSlices, 2, 64)
                        : <label>Sensitivity<input aria-label="Hit sensitivity" type="range" min={0} max={1} step={0.05} value={sliceSensitivity} onChange={(e) => setSliceSensitivity(+e.target.value)} /></label>}
                    </div>
                    {sample && <SliceStrip recording={sample} points={slicePlan.points} />}
                    <p className="panel-note">
                      {!sample ? "Select a recording to slice." : slicePlan.error || (slicePlan.points.length < 2 ? "No separate hits found. Raise the sensitivity or use equal parts." : `${slicePlan.points.length} slices from ${sample.name}. They’re added as new recordings on free keys; the original stays.`)}
                    </p>
                    <button className="primary" disabled={!sample || slicePlan.points.length < 2} onClick={addSlices}>
                      Add {slicePlan.points.length >= 2 ? slicePlan.points.length : ""} slices
                    </button>
                  </div>
                )}
                <div className="sampler-key-panel" ref={keyPanel} data-empty={!selectedAssignment || undefined}>
                  <header>
                    <i style={{ background: selectedAssignment?.color ?? "#39434e" }} />
                    <strong>Key {selectedKey + 1}</strong>
                    <span>{!selectedAssignment ? "Empty" : sounds.length > 1 ? `${sounds.length} sounds` : patch.assets[selectedAssignment.asset]?.name}</span>
                  </header>
                  {!selectedAssignment && <>
                    <p className="panel-note">Drop a sound file on this key, drag a recording onto it from the list, or choose one here.</p>
                    {sample && unmapped.includes(selected) && <div className="sampler-fields">
                      <button className="primary" onClick={() => { editMap({ ...map, [selectedKey]: { asset: selected, color: sampleColors[selected % sampleColors.length] } }); setKeyFocus((n) => n + 1); }}>Put “{sample.name}” here</button>
                    </div>}
                    <div className="sampler-fields">
                      <label>
                        Sound
                        <select
                          aria-label="Sound for selected key"
                          value=""
                          onChange={(e) => {
                            if (e.target.value === "") return;
                            editMap({ ...map, [selectedKey]: { asset: +e.target.value, color: sampleColors[+e.target.value % sampleColors.length] } });
                            setSelected(+e.target.value);
                          }}
                        >
                          <option value="">Empty</option>
                          {patch.assets.map((a, i) => (
                            <option value={i} key={i}>
                              {i + 1}. {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </>}
                  {selectedAssignment && keyZone && <>
                    <div
                      className="sampler-key-sounds"
                      role="list"
                      aria-label="Sounds on this key"
                      data-over={soundsOver || undefined}
                      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; if (!soundsOver) setSoundsOver(true); }}
                      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSoundsOver(false); }}
                      onDrop={(e) => {
                        e.preventDefault(); e.stopPropagation(); setSoundsOver(false);
                        const files = Array.from(e.dataTransfer.files), recording = e.dataTransfer.getData(recordingDrag);
                        if (files.length) void importFiles(files, selectedKey, true);
                        else if (/^\d+$/.test(recording) && +recording < patch.assets.length) { edit({ ...patch, zones: addSounds(zones, selectedKey, [+recording]) }); setSelected(+recording); }
                      }}
                    >
                      {sounds.map((sound, i) => (
                        <div role="listitem" key={i} data-current={sound === keyZone || undefined}>
                          <button className="sampler-key-sound-pick" aria-pressed={sound === keyZone} aria-label={`Set up sound ${i + 1}`} title="Set up this sound below" onClick={() => setSelected(sound.asset)}>{i + 1}</button>
                          <select aria-label={`Recording of sound ${i + 1}`} value={sound.asset} onChange={(e) => { edit({ ...patch, zones: zones.map((z) => (z === sound ? { ...z, asset: +e.target.value } : z)) }); setSelected(+e.target.value); }}>
                            {patch.assets.map((a, n) => <option value={n} key={n}>{n + 1}. {a.name}</option>)}
                          </select>
                          {sounds.length > 1 && (shared === "turns"
                            ? <small>turn {i + 1}</small>
                            : shared === "velocity"
                            ? <small>{sound.velocityLow ?? 1}–{sound.velocityHigh ?? 127}</small>
                            : <span className="sampler-key-sound-band" title="The velocities this sound answers, 1 to 127, and its turn among sounds that overlap it">
                                <DragNumber label={`Sound ${i + 1} lowest velocity`} min={1} max={sound.velocityHigh ?? 127} value={sound.velocityLow ?? 1}
                                  onChange={(v, first) => dragged(first, () => edit({ ...patch, zones: zones.map((z) => (z === sound ? { ...z, velocityLow: Math.round(v) } : z)) }))} />
                                –
                                <DragNumber label={`Sound ${i + 1} highest velocity`} min={sound.velocityLow ?? 1} max={127} value={sound.velocityHigh ?? 127}
                                  onChange={(v, first) => dragged(first, () => edit({ ...patch, zones: zones.map((z) => (z === sound ? { ...z, velocityHigh: Math.round(v) } : z)) }))} />
                                <label>turn
                                  <DragNumber label={`Sound ${i + 1} turn`} min={1} max={16} value={(sound.roundRobin ?? 0) + 1}
                                    onChange={(v, first) => dragged(first, () => edit({ ...patch, zones: zones.map((z) => (z === sound ? { ...z, roundRobin: Math.round(v) - 1 || undefined } : z)) }))} /></label>
                              </span>)}
                          {sounds.length > 1 && <button aria-label={`Move sound ${i + 1} earlier`} title={shared === "turns" ? "Sooner in turn" : "Earlier: softer strikes"} disabled={i === 0 || shared === "custom"} onClick={() => edit({ ...patch, zones: soundEarlier(zones, sound) })}>↑</button>}
                          {sounds.length > 1 && <button aria-label={`Take sound ${i + 1} off the key`} title="Take this sound off the key. Its recording stays in the list." onClick={() => { edit({ ...patch, zones: removeSound(zones, sound) }); if (sound === keyZone) setSelected(sounds[i ? 0 : 1].asset); }}>×</button>}
                        </div>
                      ))}
                    </div>
                    {shared === "velocity" && <VelocityBands
                      bands={sounds.map((z) => ({ low: z.velocityLow ?? 1, high: z.velocityHigh ?? 127, name: patch.assets[z.asset]?.name ?? "Recording" }))}
                      selected={sounds.indexOf(keyZone)}
                      onSelect={(i) => setSelected(sounds[i].asset)}
                      onChange={(tops, first) => dragged(first, () => edit({ ...patch, zones: zones.map((z) => { const at = sounds.indexOf(z); return at < 0 ? z : { ...z, velocityLow: at ? tops[at - 1] + 1 : 1, velocityHigh: tops[at] ?? 127 }; }) }))}
                    />}
                    <div className="sampler-fields">
                      <label>
                        Add a sound
                        <select aria-label="Add a sound to selected key" value="" disabled={sounds.length >= mostKeySounds}
                          onChange={(e) => { if (e.target.value === "") return; edit({ ...patch, zones: addSounds(zones, selectedKey, [+e.target.value]) }); setSelected(+e.target.value); }}>
                          <option value="">{sounds.length >= mostKeySounds ? `A key holds ${mostKeySounds}` : "Choose a recording…"}</option>
                          {patch.assets.map((a, n) => <option value={n} key={n}>{n + 1}. {a.name}</option>)}
                        </select>
                      </label>
                      {sounds.length > 1 && <div className="sampler-segmented" role="group" aria-label="How the sounds share the key">
                        <button aria-pressed={shared === "velocity"} title="Each sound answers its own band of velocity: the first the softest strikes" onClick={() => edit({ ...patch, zones: splitByVelocity(zones, selectedKey) })}>By velocity</button>
                        <button aria-pressed={shared === "turns"} title="Every strike plays the next sound in the list" onClick={() => edit({ ...patch, zones: takeTurns(zones, selectedKey) })}>Take turns</button>
                      </div>}
                    </div>
                    <p className="panel-note">
                      {sounds.length < 2 ? "Add a sound, or drop files here, to give this key soft and hard hits or takes that alternate."
                        : shared === "velocity" ? "The first sound answers the softest strikes, the last the hardest. Drag the line between two bands to move where they meet."
                        : shared === "turns" ? "Each strike plays the next sound in the list."
                        : "Set by hand. Sounds whose velocities overlap need different turns."}
                    </p>
                    {soundsClash(sounds) && <p className="sampler-error" role="status">Two sounds here answer the same strike. Split them by velocity or let them take turns.</p>}
                    <h4>{sounds.length > 1 ? `Sound ${sounds.indexOf(keyZone) + 1} · ${patch.assets[keyZone.asset]?.name}` : "This sound"}</h4>
                    <div className="sampler-fields">
                      {patch.assets[keyZone.asset] && <label title="One shot plays the whole recording whatever the key does. Natural ending fades it out when the key lifts. This belongs to the recording, wherever it is played.">
                        Playback
                        <select aria-label="Playback for selected key" value={patch.assets[keyZone.asset].mode ?? 0} onChange={(e) => { const mode = +e.target.value as Recording["mode"]; edit({ ...patch, assets: patch.assets.map((a, n) => (n === keyZone.asset ? { ...a, mode } : a)) }); }}>
                          <option value={2}>One shot</option>
                          <option value={0}>Natural ending</option>
                          {(patch.assets[keyZone.asset].mode === 1 || patch.assets[keyZone.asset].mode === 3) && <option value={patch.assets[keyZone.asset].mode}>{patch.assets[keyZone.asset].mode === 1 ? "Loop through release" : "Loop → recorded tail"}</option>}
                        </select>
                      </label>}
                      <label>
                        Level · {Math.round((keyZone.gain ?? 1) * 100)}%
                        <input aria-label="Key level" title="Drag to set. Double-click for 100%." type="range" min={0} max={1.99} step={0.01} value={keyZone.gain ?? 1} onChange={(e) => { const gain = +e.target.value; slide(() => changeKey({ gain })); }} onDoubleClick={() => changeKey({ gain: 1 })} {...slid} />
                      </label>
                      <label>
                        Pan · {((p) => (Math.abs(p) < 0.005 ? "centre" : `${Math.round(Math.abs(p) * 100)}% ${p < 0 ? "left" : "right"}`))(keyZone.pan ?? 0)}
                        <input aria-label="Key pan" title="Drag to set. Double-click for the centre." type="range" min={-1} max={1} step={0.01} value={keyZone.pan ?? 0} onChange={(e) => { const pan = Math.abs(+e.target.value) < 0.03 ? 0 : +e.target.value; slide(() => changeKey({ pan })); }} onDoubleClick={() => changeKey({ pan: 0 })} {...slid} />
                      </label>
                      <label>
                        Tune · {((c) => (c ? `${c > 0 ? "+" : "−"}${(Math.abs(c) / 100).toFixed(2)} st` : "as recorded"))(keyZone.tuneCents ?? 0)}
                        <input aria-label="Key tune" title="Drag to tune by up to an octave either way. Double-click for the recording's own pitch." type="range" min={-1200} max={1200} step={10} value={keyZone.tuneCents ?? 0} onChange={(e) => { const cents = Math.abs(+e.target.value) < 25 ? 0 : +e.target.value; slide(() => changeKey({ tuneCents: cents || undefined })); }} onDoubleClick={() => changeKey({ tuneCents: undefined })} {...slid} />
                      </label>
                      <label>
                        cents
                        <DragNumber label="Tune (cents)" value={keyZone.tuneCents ?? 0} min={-1200} max={1200} reset={0} onChange={(v, first) => dragged(first, () => changeKey({ tuneCents: Math.round(v) || undefined }))} />
                      </label>
                    </div>
                    <h4>The key</h4>
                    <div className="sampler-key-colors" role="group" aria-label="Key color">
                      {sampleColors.map((color) => (
                        <button key={color} type="button" aria-label={`Color ${color}`} aria-pressed={selectedAssignment.color.toLowerCase() === color} style={{ background: color }}
                          onClick={() => editMap({ ...map, [selectedKey]: { ...selectedAssignment, color } })} />
                      ))}
                      <label title="Any other color">
                        <input
                          type="color"
                          aria-label="Key color"
                          value={selectedAssignment.color}
                          onChange={(e) => editMap({ ...map, [selectedKey]: { ...selectedAssignment, color: e.target.value } })}
                        />
                      </label>
                    </div>
                    <GroupChips label="Choke group" value={keyZone.choke ?? 0} used={groupsUsed} onChange={(v, first) => dragged(first, () => changeKeySounds({ choke: v ?? 0 }))} />
                    <GroupChips label="Cut by" value={keyZone.cutBy === undefined || keyZone.cutBy === (keyZone.choke ?? 0) ? undefined : keyZone.cutBy} used={groupsUsed} own="Its own group" none="Nothing"
                      onChange={(v, first) => dragged(first, () => changeKeySounds({ cutBy: v === (keyZone.choke ?? 0) ? undefined : v }))} />
                    <div className="sampler-fields">
                      <button
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          on("mapped", patch.assets[keyZone.asset]?.rootMidi ?? 60, selectedKey);
                        }}
                        onPointerUp={() => off("mapped")}
                        onPointerCancel={() => off("mapped")}
                        onLostPointerCapture={() => off("mapped")}
                      >
                        Hold to hear
                      </button>
                      <button title="Trim, fade or loop this sound's recording" onClick={() => { setSelected(keyZone.asset); setWorkspaceView("sample"); }}>Edit audio</button>
                      <button title="This sound's envelope, velocity curve and filter" onClick={() => { setSelected(keyZone.asset); setSoundPage("voice"); setWorkspaceView("sound"); }}>Envelope & more</button>
                      <button title="Take every sound off this key. The recordings stay in the list." onClick={() => clearKey(selectedKey)}>Clear key</button>
                    </div>
                  </>}
                </div>
                <div className="sampler-fields">
                  <button
                    title="Put every recording on consecutive keys from the first, in the list's order"
                    disabled={!patch.assets.length}
                    onClick={() => edit({ ...patch, zones: mappedZones(assignSequentially(patch.assets.length), patch.assets.length, zones) })}
                  >
                    Map in order
                  </button>
                </div>
              </div>
              <div className="sampler-board-area">
              <SamplerKeyPreview
                map={map}
                names={patch.assets.map((a) => a.name ?? "Recording")}
                selected={selectedKey}
                marked={playing}
                onSelect={(key) => {
                  setSelectedKey(key);
                  if (map[key]) setSelected(map[key].asset);
                }}
                onPress={(key) => on(`hex:${key}`, patch.assets[map[key]?.asset]?.rootMidi ?? 60, key)}
                onRelease={(key) => off(`hex:${key}`)}
                onAssign={(key, asset) => {
                  setSelectedKey(key);
                  // A key that already plays something asks whether to replace it or add to it.
                  if (map[key] && !(map[key].asset === asset && (map[key].sounds ?? 1) === 1)) setDropChoice({ key, recording: asset });
                  else placeRecording(key, asset, false);
                }}
                disabled={!!busy}
                onFiles={(key, files) => {
                  const recordings = files.filter((f) => /\.wav$/i.test(f.name));
                  // A SoundFont or a saved sound opens as it would anywhere.
                  if (!recordings.length) { void importFiles(files); return; }
                  // One recording on an empty key simply lands; anything else has a choice.
                  if (recordings.length > 1 || map[key]) { setSelectedKey(key); setDropChoice({ key, files: recordings }); }
                  else void importFiles(recordings, key);
                }}
                onMove={(from, to) => { edit({ ...patch, zones: moveKey(zones, from, to) }); setSelectedKey(to); if (map[from]) setSelected(map[from].asset); }}
                onClear={clearKey}
              />
              {dropChoice && (() => {
                const { key, files, recording } = dropChoice, held = keySounds(zones, key), count = files?.length ?? 1;
                const name = files ? files[0].name.replace(/\.wav$/i, "") : patch.assets[recording!]?.name ?? "Recording";
                const done = () => setDropChoice(undefined);
                const go = (asSounds: boolean) => { done(); if (files) void importFiles(files, key, asSounds); else placeRecording(key, recording!, asSounds); };
                return <div className="sampler-drop-choice" role="dialog" aria-label="Where the dropped sounds go" onKeyDown={(e) => { if (e.key === "Escape") done(); }}>
                  <strong>{count > 1 ? `${count} recordings` : `“${name}”`} on key {key + 1}</strong>
                  {held.length > 0 && <p>This key plays {patch.assets[held[0].asset]?.name}{held.length > 1 ? ` and ${held.length - 1} more` : ""}.</p>}
                  {count > 1
                    ? <>
                        <button autoFocus onClick={() => go(false)}><b>One per key from here</b><small>The first lands on this key{held.length ? ", in place of what it plays" : ""}, the rest on the free keys after it.</small></button>
                        <button disabled={held.length >= mostKeySounds} onClick={() => go(true)}><b>{held.length ? "Add all to this key" : "All on this key"}</b><small>{held.length + count > mostKeySounds ? `A key holds ${mostKeySounds} sounds: the first ${Math.max(0, mostKeySounds - held.length)} join it.` : "They share the key: soft to hard by velocity, or taking turns."}</small></button>
                      </>
                    : <>
                        <button autoFocus onClick={() => go(false)}><b>Replace</b><small>The key plays this instead, with its color and settings.</small></button>
                        <button disabled={held.length >= mostKeySounds} onClick={() => go(true)}><b>Add as a layer</b><small>{held.length >= mostKeySounds ? `A key holds ${mostKeySounds} sounds.` : "The key plays both: by velocity, or taking turns."}</small></button>
                      </>}
                  <button className="sampler-drop-cancel" onClick={done}>Cancel</button>
                </div>;
              })()}
              </div>
            </fieldset>
          )}
</>} sound={<>
          <nav className="sampler-tabs sampler-sound-pages" aria-label="Sound sections">{([['voice','Envelope'],...(!classic?[['response','Touch & release'], ...(settings.pianoDamper ? [['piano','Piano']] : [])]:[]),['motion','Motion'],['room',classic?'Room':'Effects']] as [string,string][]).map(([id,label])=><button key={id} aria-pressed={(soundPage==='piano'&&!settings.pianoDamper?'response':soundPage)===id} onClick={()=>setSoundPage(id)}>{label}</button>)}</nav>
          <div className="sampler-sound-page" hidden={soundPage!=='voice'}>
            <RegionEnvelope zones={zones} index={zone ? zones.indexOf(zone) : -1} names={patch.assets.map(a => a.name ?? "Recording")} settings={settings}
            onSelect={index => { setZoneIndex(index); setSelected(zones[index].asset);if(zones[index].key!==undefined&&zones[index].key!==65535)setSelectedKey(zones[index].key!); }}
            onChange={(change, all, remember) => {
              const current = patchRef.current;
              edit({ ...current, zones: changeRegionEnvelope(current.zones ?? [], zone ? zones.indexOf(zone) : -1, change, all) }, remember);
            }} onShape={classic ? undefined : (key, bend) => global(key, bend)}
            onStraight={classic ? undefined : (straight, all) => {
              const current = patchRef.current;
              edit({ ...current, zones: straightenRegions(current.zones ?? [], zone ? zones.indexOf(zone) : -1, straight, all, settings) });
            }}/>
            <fieldset className="sampler-region-card">
              <legend>Region{zone && sample ? ` · ${sample.name}` : ""}</legend>
              {zone ? (
                <>
                  <div className="sampler-fields">
                    {!classic && number("Pan", zone.pan ?? 0, (v) => changeZone({ pan: v }), -1, 1, 0.01, "−1 left · +1 right")}
                    {number("Key tracking %", (zone.keyTrack ?? 1) * 100, (v) => changeZone({ keyTrack: v / 100 }), 0, 200, 1, "100 = normal pitch")}
                    {!classic && number("Round robin", zone.roundRobin ?? 0, (v) => changeZone({ roundRobin: v }), 0, 15, 1, "its turn, lowest first")}
                    {!classic && number("Choke group", zone.choke ?? 0, (v) => changeZone({ choke: v }), 0, 255, 1, "0 = none")}
                    {!classic && number("Cut by group", zone.cutBy ?? zone.choke ?? 0, (v) => changeZone({ cutBy: v === (zone.choke ?? 0) ? undefined : v }), 0, 255, 1, "0 = nothing cuts it")}
                    {!classic && <label>
                      Velocity curve
                      <select value={zone.velocityCurve === 103 ? 1 : zone.velocityCurve ?? 0} onChange={(e) => changeZone({ velocityCurve: +e.target.value })}>
                        {/* An imported region keeps the power measured from its source; 103 is velocity squared too. */}
                        {[...new Set([0, 1, 2, zone.velocityCurve === 103 ? 1 : zone.velocityCurve ?? 0])].map(code => <option key={code} value={code}>{curveName(code)}</option>)}
                      </select>
                    </label>}
                  </div>
                  <details>
                    <summary>Delay, hold & filter</summary>{classic&&<p className="panel-note">Heard in the browser only; Classic export omits filters.</p>}
                    <div className="sampler-fields">
                      {([["delay","Delay (ms)"],["hold","Hold (ms)"],["cutoff","Filter cutoff (Hz)"]] as const).map(([key,label]) =>
                        number(
                          label,
                          zone[key] ?? (key in settings ? settings[key as keyof Settings] : 0) ?? 0,
                          (v) => changeZone({ [key]: v }),
                          key === "cutoff" ? 40 : 0,
                          key === "delay" ? 10000 : 20000,
                          1,
                        ),
                      )}
                      {number("Resonance",zone.resonance??settings.resonance,v=>changeZone({resonance:v}),.5,4,.01)}
                    </div>
                  </details>
                </>
              ) : (
                <p className="panel-note">Select a region in Map.</p>
              )}
            </fieldset>
          </div>
          {!classic && <div className="sampler-sound-page" hidden={soundPage!=='response'&&(soundPage!=='piano'||!!settings.pianoDamper)}>
            <div className="sampler-shaping">
              {[
                {
                  title: "Touch & tone",
                  controls: [
                    ["velocitySensitivity", "Velocity sensitivity", 0, 2, ""],
                    ["cutoff", "Tone", 40, 20000, "Hz"],
                    ["velocityCutoff", "Velocity to cutoff", -4800, 4800, "cents"],
                    ["pressure", "Pressure → tone", 0, 1, ""],
                    ["pressureGain", "Pressure → level", 0, 1, ""],
                  ],
                },
                {
                  title: "Key release",
                  controls: [
                    ["fastRelease", "Fast lift", 5, 1000, "ms"],
                    ["releaseResponse", "Lift response", 0, 1, ""],
                    ["releaseCurve", "Lift curve", 0.25, 4, ""],
                    ["pedalRelease", "Pedal up", 5, 1000, "ms"],
                  ],
                },
              ].map((group) => (
                <fieldset key={group.title}>
                  <legend>{group.title}</legend>
                  {group.title==="Key release"&&<label>
                    <input type="checkbox" checked={!!settings.pianoDamper} onChange={e=>edit({...patch,settings:{...patch.settings,pianoDamper:Number(e.target.checked)}})}/>
                    Piano damping <small>Works with switch and continuous sustain pedals.</small>
                  </label>}
                  <div className="knob-bank">
                    {group.controls.map(([k, label, min, max, unit]) => (
                      <div className="sampler-knob" key={k}>
                        <span>{label}</span>
                        <Knob
                          label={String(label)}
                          min={Number(min)}
                          max={Number(max)}
                          value={settings[k as keyof Settings]}
                          onChange={(v) => global(k as keyof Settings, v)}
                          onRelease={() => {
                            gesture.current = false;
                          }}
                        />
                        <KnobValue label={String(label)} parse={quantityParser(String(unit), Number(min), Number(max))} onCommit={v => typedGlobal(k as keyof Settings, v)}
                          text={`${unit === "cents" ? centsText(settings[k as keyof Settings]) : settings[k as keyof Settings].toFixed(Number(max) <= 4 ? 2 : 0)}${unit ? ` ${unit}` : ""}`}/>
                      </div>
                    ))}
                  </div>
                </fieldset>
              ))}
              <fieldset className="glide-panel"><legend>Glide</legend>
                <PolyGlideOptions value={glideFromWord(settings.glide,settings.glideOff)} disabled={false} onRelease={()=>{gesture.current=false;}}
                  onChange={next=>{const word=glideToWord(next),off=Number(!next.on),sliding=next.ms!==glideFromWord(settings.glide).ms;if(!gesture.current||!sliding){setHistory(h=>[...h.slice(-39),patchRef.current]);setRedo([]);}gesture.current=sliding;edit({...patchRef.current,settings:{...patchRef.current.settings,glide:word,glideOff:off}},false);}}/>
                <small>Heard on HexBoard, not in the browser.</small>
              </fieldset>
            </div>
          </div>}
          {!classic && !!settings.pianoDamper && <div className="sampler-sound-focus" hidden={soundPage !== 'piano'}>
            <PianoMixPanel
              mix={settings}
              onChange={global}
              onRelease={() => { gesture.current = false; }}
              room={{ amount: reverbAmount, onChange: setReverb, onToggle: () => { toggleReverb(); gesture.current = false; } }}
            />
          </div>}
          <div className="sampler-sound-focus" hidden={soundPage!=='motion'}>{zone?<MotionEditor classic={classic} value={{...patch.motion,...zone?.motion}} onEnd={()=>{gesture.current=false;}} onChange={change=>{if(!zone)return;const m=motionSettings({...patch.motion,...zone.motion,...change});edit({...patch,zones:zones.map(z=>z===zone?{...z,motion:m}:z)},!gesture.current);gesture.current=true;}} onApplyAll={()=>{const m=motionSettings({...patch.motion,...zone?.motion});edit({...patch,motion:m,zones:zones.map(z=>({...z,motion:m}))});}}/>:<p className="panel-note">Select a recording with a mapped region to edit its motion.</p>}</div>
          {classic&&<div className="sampler-sound-focus" hidden={soundPage!=='room'}><fieldset><legend>Room</legend><button aria-pressed={settings.space>0} onClick={()=>{if(settings.space>0)lastSpace.current=settings.space;global('space',settings.space>0?0:lastSpace.current);gesture.current=false;}}>Room · {settings.space>0?'On':'Off'}</button>
            <p className="panel-note">{classic?'Heard in the browser only; Classic export omits reverb.':'One shared reverb for the whole sound.'}</p>
            <div className="knob-bank">{([['space','Amount',0,1,''],['roomDecay','Decay',200,8000,'ms'],['roomTone','Tone',0,1,''],['roomWidth','Width',0,1,'']] as const).map(([k,label,min,max,unit])=><div className="sampler-knob" key={k}><span>{label}</span><Knob label={'Room '+label} min={min} max={max} value={settings[k]} onChange={v=>global(k,v)} onRelease={()=>{gesture.current=false;}}/><KnobValue label={'Room '+label} text={`${settings[k].toFixed(max>1?0:2)}${unit?` ${unit}`:''}`} parse={quantityParser(unit,min,max)} onCommit={v=>typedGlobal(k,v)}/></div>)}</div></fieldset></div>}
          {!classic&&<div className="sampler-effects" hidden={soundPage!=='room'}>
            <p className="panel-note sampler-budget" role="status" data-full={!held.fits || undefined}>{held.fits
              ? `Effects and held voices share the board’s time. This sound has ${held.voices} held voices; with these effects it could have up to ${Math.min(held.most, 24)}.`
              : `These effects leave room for ${held.most} held voices, and the sound asks for ${held.voices}. Lower Held voices in Setup or remove an effect.`}
              {rackNote && <> {rackNote}</>}</p>
            <FxRackEditor layout="grid" available={samplerEffects} rack={patch.rack ?? defaultFx()} busy={!!busy} onChange={changeRack} canApply={rack => !!fitVoices({ ...patch, rack })}/>
            <p className="panel-note">Effects play on your HexBoard. The keys below play the sound with its Reverb and without the others.</p>
          </div>}
      </>}/></main>
      </div>

  </>);
  const panic=()=>{preview.current!.clear();source.current!.off();loopAudition.current?.stop();setTuningStop(n=>n+1);};
  // What an import changed, listed where the sound is shaped and again where it is saved.
  const reportNotes = (open: boolean) => report.length > 0 && (
    <details className="sampler-report" open={open}>
          <summary>
            Conversion notes · {report.length}
          </summary>
          <ul>
            {report.map((line, i) => (
              <li key={i}>{line}{patch.assets.map((a,index)=>a.name&&line.includes(a.name)&&<button key={index} aria-label={`Review ${a.name}`} onClick={()=>{setSelected(index);setZoneIndex(zones.findIndex(z=>z.asset===index));setWorkspaceView("sample");setExportOpen(undefined);}}>Review</button>)}</li>
            ))}
          </ul>
          <button
            onClick={() =>
              download(
                new TextEncoder().encode(
                  JSON.stringify(
                    {
                      instrument: patch.name,
                      source: patch.provenance,
                      changes: report,
                    },
                    null,
                    2,
                  ),
                ),
                `${patch.name} - conversion report.json`,
              )
            }
          >
            Download report
          </button>
        </details>
  );
  const auditionControls = <SamplerAudition preview={preview.current!} patch={classic ? patch : { ...patch, settings: { ...patch.settings, ...roomOfRack(patch.rack) } }} selected={selected} zoneIndex={zone?zones.indexOf(zone):-1} transport={transport} prepared={prepared} classic={classic} onPanic={panic}/>;
  return (
    <section
      className="physical-editor card sampler-editor"
      aria-label={classic?"Sampler editor":"EmberTape editor"}
      aria-busy={!!busy}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && !setupOpen && e.dataTransfer.files.length)
          void importFiles(e.dataTransfer.files);
      }}
    >
      <div className="instrument-title">
        {onBack && <button type="button" className="sampler-back" onClick={onBack}>← Sounds</button>}
        <h2>{classic?"Sampler":"EmberTape"}</h2>
        {classic && <span>HexBoard Classic · eight voices</span>}
        {(busy || draftError || draftNotice) && <p role="status" className={!busy && draftError ? "error" : ""}>{busy || draftError || draftNotice}</p>}
      </div>
      {!classic && <LiveSamplerPanel client={client} transport={transport} paused={!!busy}
        onPlayback={setActiveSource} onBrowse={() => setExportOpen("library")}/>}
      <div className="sampler-toolbar">
        <SoundHistory canUndo={!!history.length} canRedo={!!redo.length} disabled={!!busy} onUndo={undo} onRedo={redoEdit}/>
        <input
          aria-label="Sound name"
          disabled={!!busy}
          value={patch.name ?? ""}
          maxLength={32}
          onChange={(e) => edit({ ...patch, name: e.target.value }, false)}
        />
        <button disabled={!!busy || (!patch.assets.length && patch.name === "New sound")} title="Start an empty sampler sound (Undo brings this one back)" onClick={newInstrument}>{classic?"New":"Initialize patch"}</button>
        {(classic || !guide.shown) && addChooser}
        <label className="sampler-file" title="Choose a folder containing an SFZ file and its samples">
          SFZ folder…
          <input
            aria-label="Import SFZ folder"
            type="file"
            multiple
            {...{ webkitdirectory: "" }}
            disabled={!!busy}
            onChange={(e) => {
              void importFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <InstrumentResources patch={patch} classic={classic} disabled={!!busy} onSetup={()=>setSetupOpen(true)}/>
        {size && <span className="sampler-size" data-state={size.state} title={size.detail} tabIndex={0} role="note" aria-label={`Size on the HexBoard: ${size.label}. ${size.detail}`}>{size.label}</span>}
        {classic && <button className="sampler-toolbar-end" disabled={!!busy} onClick={()=>setExportOpen("export")}>Save / export…</button>}
        {!classic && !guide.shown && <span className="sampler-toolbar-end sampler-toolbar-group">
          {patch.assets.length > 0 && <span className="sampler-board-state" role="status" data-state={busy && busyStep ? "busy" : steps[2].state}>{busy && busyStep ? busy : boardLine(steps, { card: cardState, usb: onBoard })}</span>}
          {cardButton}{playButton}{saveButton}
          <button type="button" className="sampler-guide-button" title="Show the steps from recordings to your HexBoard" onClick={guide.show}>How it works</button>
        </span>}
      </div>
      {!classic && guide.shown && <WorkflowSteps steps={steps} more={saveButton} onHide={guide.hide} busy={busy && busyStep ? { way: busyStep, text: busy } : undefined}
        controls={{ add: addChooser }} ways={{ card: <>{cardButton}{whereButton}</>, usb: playButton }}/>}
      {!classic && !exportOpen && reportNotes(false)}
      {cardNote && <p className="sampler-guide-note" role="status">{cardNote} {!guide.shown && whereButton}</p>}
      {usbNote && <p className="sampler-guide-note" role="status">{usbNote}</p>}
      {longSend && size && <WorkspaceDialog title={`Send “${patch.name || "this sound"}” over USB?`} onClose={() => setLongSend(false)}>
        <p>This takes <strong>{sendTime(size.bytes, rateOf(fast))}</strong>. Your HexBoard can’t play until it’s done, and you can cancel at any time.</p>
        <p>It is stored on the HexBoard as <strong>{storeFolder}/{storeName}</strong>, the same as saving it to the SD card.</p>
        <p className="panel-note">{usbNote || "For a sound this size, saving to the SD card in a card reader is usually quicker."}</p>
        <div className="sampler-fields">
          {!fast && !usbNote && SerialAudioUpload.supported && <button className="primary" title="Your browser asks which port to use: choose HexBoard Advanced." onClick={() => void fastOn().then(on => { if (on) void send(true); })}>Use faster USB · {sendTime(size.bytes, rateOf(true))}</button>}
          <button onClick={() => void send(true)}>Send · {sendTime(size.bytes, rateOf(fast))}</button>
          <button onClick={() => { setLongSend(false); void saveToSdCard(); }}>Save to SD card…</button>
        </div>
      </WorkspaceDialog>}
      {cardFigure && <WorkspaceDialog title="Where the SD card is" onClose={() => setCardFigure(false)}>
        <p className="panel-note">The microSD card is in the left edge of the HexBoard, below the Pedal jack.</p>
        <img className="sampler-card-figure" src={portsFigure} alt="The HexBoard Advanced from above. Down its left edge, from the top: Link 1, Link 2, MIDI Out, MIDI In, Pedal, then the microSD card slot, with Audio and Volume near the bottom."/>
      </WorkspaceDialog>}
      {size?.state === "crowded" && <p className="sampler-board-note" role="status" data-state="edited">{size.detail}</p>}
      {!classic && <><PerformanceRow transport={away ? undefined : transport} disabled={!!busy} lfo={false} browserAudition onEdit={change => keepPlaying({ ...row, ...change })} onClear={() => preview.current!.clear()}/>
        {differs && !away && patch.assets.length > 0 && <p className="sampler-playing-note" role="status">The HexBoard has other performance settings than “{patch.name || "this sound"}”.
          <button type="button" disabled={!!busy} onClick={() => recallPlaying(playingOf(patch))}>Use the sound’s</button>
          <button type="button" disabled={!!busy} onClick={() => keepPlaying(row)}>Save these with it</button></p>}</>}
      {classic && <section className="sampler-workflow" aria-label="Prepare and send sound">
        <div>
          <strong>{prepared ? "Ready for HexBoard" : preparationMessage || "Add recordings to begin"}</strong>
          <p>{prepared
            ? `${bytes(prepared.residentBytes)} of 48 KiB sample RAM · ${prepared.auditionPatch?.assets.length ?? 0} mono recordings`
            : "48 KiB sample RAM · conversion updates automatically as you edit."}</p>
        </div>
        <div className="sampler-fields">
          {preparationError && <button disabled={!!busy} onClick={() => setPreparationRevision(value => value + 1)}>Retry conversion</button>}
          <button className={prepared ? "primary" : ""} disabled={!transport || !prepared || !!busy} onClick={() => void exportPatch(true)}>Send to HexBoard</button>
          <button disabled={!prepared || !!busy} onClick={() => void exportPatch()}>Save sound file</button>
        </div>
        {soundTarget
          ? <div className="sampler-fields" aria-label="HexBoard sound">
              <p>Replaces the samples in “{soundTarget.name}” ({soundTarget.folderPath === "/" ? "root folder" : soundTarget.folderPath}); its settings stay.</p>
              <button disabled={!!busy} onClick={() => { setSoundTarget(undefined); setPresetName(soundTarget.name); }}>Make a new sound instead</button>
            </div>
          : <div className="sampler-fields" aria-label="HexBoard sound">
              <label>Sound name<input aria-label="HexBoard sound name" value={presetName} placeholder={patch.name ?? "Sound"} maxLength={HEXBOARD_PRESET_NAME_MAX_BYTES} onChange={e=>setPresetName(e.target.value)}/></label>
              <label>Folder<input aria-label="HexBoard sound folder" value={presetFolder} maxLength={47} placeholder="Root" onChange={e=>setPresetFolder(e.target.value)}/></label>
            </div>}
        {presetStatus && <p role="status">{presetStatus}</p>}
      </section>}
      {(error || preparationError) && <p className="sampler-error sampler-notice" role="alert">{error || preparationError}
        {error && <button type="button" aria-label="Dismiss message" onClick={() => setError("")}>×</button>}</p>}
      {setupOpen&&<InstrumentSetup patch={patch} classic={classic} design={sustainDesign} cycles={loopCycles} mode={template} onClose={()=>setSetupOpen(false)} onApply={(next,design,cycles,mode)=>{preview.current!.clear();const zones=mode!==template?(mode==="instrument"?automatic(next.assets):mappedZones(assignSequentially(next.assets.length),next.assets.length)):next.zones;edit({...next,zones});setTemplate(mode);setSustainDesign(design);setLoopCycles(cycles);if(mode!==template)setWorkspaceView(mode==="instrument"?"sample":"mapping");}}/>}
      {editingControls}
      {auditionControls}
      {exportOpen&&<WorkspaceDialog title={exportOpen === "library" ? "HexBoard sound library" : "Save, export and HexBoard library"} onClose={()=>setExportOpen(undefined)}><div className="sampler-bottom">
        {exportOpen === "export" && <label className="sampler-export-name">Sound name<input aria-label="Export sound name" value={patch.name??""} maxLength={32} onChange={e=>edit({...patch,name:e.target.value},false)}/></label>}
        {!classic && exportOpen === "export" && <fieldset>
          <legend>Export sound</legend>
          <div className="sampler-fields">
            <label>
              Pitch quality
              <select
                value={patch.pitchQuality ?? "balanced"}
                onChange={(e) =>
                  edit({
                    ...patch,
                    pitchQuality: e.target.value as Patch["pitchQuality"],
                  })
                }
              >
                <option value="balanced">
                  Balanced · gentle bend aliasing
                </option>
                <option value="clean">Clean · protect ±2 bend</option>
                <option value="character">Character · allow aliasing</option>
              </select>
            </label>
            <label>
              Folder on the HexBoard
              <input
                aria-label="Folder on the HexBoard"
                value={exportFolder}
                maxLength={32}
                onChange={(e) => setExportFolder(e.target.value)}
              />
            </label>
            {pitchMatters && patch.assets.some(a => a.pitchSource === "fallback") && <p className="sampler-error" role="status">Review uncertain pitches before exporting.</p>}
            <button
              className="primary"
              disabled={!patch.assets.length || !!busy}
              onClick={() => void exportPatch()}
            >
              Export {filename(patch.name ?? "Sound")}
            </button>
            <button
              disabled={!transport || !patch.assets.length || !!busy}
              onClick={() => void send()}
            >
              Send to HexBoard over USB
            </button>
            {sending ? cancelButton : fastButton}
          </div>
          {!transport&&<p className="panel-note">Connect your HexBoard in Sync to send over USB.</p>}
          <p className="panel-note">
            {prepared ? `${bytes(prepared.bytes.length)} prepared. ` : ""}{size && transport ? `Over USB this sound takes ${sendTime(size.bytes, rateOf(fast))}. ` : ""}Large sounds are quicker to save to the card in a card reader. Each folder holds up to 32 sounds.
          </p>
        </fieldset>}
        {!classic && <fieldset>
          <legend>HexBoard library</legend>
          <AssetStorageSelector client={client.current} disabled={!!busy} fastUsb={false} onChange={()=>{setFolders([]);setInstruments([]);}}/>
          <div className="sampler-fields">
            <button
              disabled={!transport || !!busy}
              onClick={() => void refresh()}
            >
              Refresh library
            </button>
            <select
              aria-label="SD folder"
              disabled={!transport || !!busy}
              value={folder}
              onChange={(e) => {
                const id = +e.target.value;
                setFolder(id);
                setBusy("Reading folder…");
                void client.current
                  ?.samplerLibrary(true, id)
                  .then(setInstruments)
                  .catch((e) => setError(told(e)))
                  .finally(() => setBusy(""));
              }}
            >
              {!folders.length && <option value={0}>Choose a folder</option>}
              {folders.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <select
              aria-label="SD sound"
              disabled={!transport || !!busy}
              value={sdSource}
              onChange={(e) => {
                const id = +e.target.value;
                setSdSource(id);
                if (activeSource !== undefined) void devicePlay(id);
              }}
            >
              <option value={0}>Saved sampler patch</option>
              <option value={1}>KW upright · compact</option>
              {instruments.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button
              disabled={!transport || !!busy}
              onClick={() => void (activeSource === sdSource ? stopDevice() : devicePlay())}
            >
              {activeSource === sdSource ? "Stop HexBoard" : "Play on HexBoard"}
            </button>
          </div>
        </fieldset>}
      </div>
      {reportNotes(true)}
      </WorkspaceDialog>}

      {bank && (
        <div className="sampler-modal-backdrop">
          <div
            className="sampler-preset-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Choose presets to import"
          >
            <header>
              <div>
                <h2>Choose sounds to import</h2>
                <p>
                  Audition the original, then import only the presets you want.
                </p>
              </div>
              <button
                disabled={!!busy}
                onClick={() => {
                  source.current!.off();
                  setBank(undefined);
                }}
              >
                Close
              </button>
            </header>
            <input
              autoFocus
              aria-label="Find preset"
              placeholder="Search presets…"
              value={chooserSearch}
              onChange={(e) => setChooserSearch(e.target.value)}
            />
            <div className="sampler-fields">
            <label>
              Note to hear
              <select aria-label="Note to hear" value={sourceNote} onChange={(e) => setSourceNote(Number(e.target.value))}>
                {Array.from({ length: 9 }, (_, octave) => 12 + 12 * octave).map(n => <option key={n} value={n}>{noteName(n)}</option>)}
                {sourceNote % 12 !== 0 && <option value={sourceNote}>{noteName(sourceNote)}</option>}
              </select>
            </label>
            {!classic && <label title="Some presets layer several samples or move while they sound. They can be recorded note by note as the SoundFont plays them, or brought in as their bare samples.">
              Layered and moving presets
              <select
                aria-label="Layered and moving presets"
                value={adaptation}
                onChange={(e) =>
                  setAdaptation(e.target.value as "faithful" | "compact")
                }
              >
                <option value="faithful">
                  Sound like the original · larger
                </option>
                <option value="compact">
                  Keep the samples small · simpler sound
                </option>
              </select>
            </label>}
            </div>
            <div className="sampler-preset-list">
              {bank.presets
                .filter((p) =>
                  p.name.toLowerCase().includes(chooserSearch.toLowerCase()),
                )
                .map((p) => (
                  <div
                    key={p.id}
                    className={p.id === auditionChoice ? "selected" : ""}
                  >
                    <label>
                      <input
                        type="checkbox"
                        checked={bank.selected.includes(p.id)}
                        disabled={!!busy}
                        onChange={(e) => {
                          setBank({
                            ...bank,
                            selected: e.target.checked
                              ? [...bank.selected, p.id]
                              : bank.selected.filter((id) => id !== p.id),
                          });
                          setAuditionChoice(p.id);
                        }}
                      />
                      <span>
                        <strong>{p.name}</strong>
                        <small>
                          {bank.sfz
                            ? "SFZ sound"
                            : `Bank ${p.bank} · program ${p.program}${p.drums ? " · drums" : ""}`}
                        </small>
                      </span>
                    </label>
                    {!bank.sfz && (
                      <button
                        disabled={!!busy}
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setAuditionChoice(p.id);
                          void source
                            .current!.on(p, sourceNote, velocity)
                            .catch((e) => setError(told(e)));
                        }}
                        onPointerUp={() => source.current!.off()}
                        onPointerCancel={() => source.current!.off()}
                        onLostPointerCapture={() => source.current!.off()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.repeat)
                            void source.current!.on(p, sourceNote, velocity);
                        }}
                        onKeyUp={() => source.current!.off()}
                      >
                        Hold to hear
                      </button>
                    )}
                  </div>
                ))}
            </div>
            <p className="panel-note">
              Each preset you tick becomes its own sound. What changed on the way in is listed afterwards, under Conversion notes.
            </p>
            <footer>
              <span>{bank.selected.length} selected</span>
              <button
                disabled={!bank.selected.length || !!busy}
                onClick={() => void importChosen()}
              >
                {bank.selected.length > 1 ? `Import ${bank.selected.length} sounds` : "Import"}
              </button>
            </footer>
            {busy && <p role="status">{busy}</p>}
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
