import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { boardForHello, canEditConnectedSynth, hasAdvancedDevice } from "../midi/boardContext.ts";
import { MockMidiTransport } from "../midi/mockTransport.ts";
import type { MidiTransport } from "../midi/types.ts";
import { initialPreset } from "../advanced/synth/schema.ts";
import { CapabilityFlag } from "../protocol/index.ts";
import type { HelloResponsePayload } from "../protocol/index.ts";
import type { SamplerSoundTarget, SamplerWork } from "../advanced/synth/SamplerEditor.tsx";

const SamplerEditor = lazy(() => import("../advanced/synth/SamplerEditor.tsx").then(module => ({ default: module.SamplerEditor })));
const SynthPresetLibrary = lazy(() => import("./SynthPresetLibrary.tsx").then(module => ({ default: module.SynthPresetLibrary })));
const AdvancedSynthEditor = lazy(() => import("../advanced/synth/AdvancedSynthEditor.tsx").then(module => ({ default: module.AdvancedSynthEditor })));

const offlineBoardKey = "hexboard-sync-offline-synth-board", advancedSeenKey = "hexboard-sync-advanced-seen";
type OfflineStore = Pick<Storage, "getItem" | "setItem">;
const browserStore = (): OfflineStore | undefined => { try { return window.localStorage; } catch { return undefined; } };
/** Advanced is unreleased: its editors stay out of sight until this browser has had an Advanced board connected. */
export function offlineAdvanced(store: OfflineStore | undefined): { known: boolean; chosen: boolean } {
  try { const known = store?.getItem(advancedSeenKey) === "1"; return { known, chosen: known && store?.getItem(offlineBoardKey) === "advanced" }; }
  catch { return { known: false, chosen: false }; }
}
export function rememberAdvancedSeen(store: OfflineStore | undefined) { try { store?.setItem(advancedSeenKey, "1"); } catch { /* Offline Advanced editing stays hidden. */ } }
export function SynthContext({ transport, hello }: { transport: MidiTransport; hello: HelloResponsePayload | null }) {
  // Sounds are the home view; the sampler editor opens from a sampler sound or New sampler sound.
  const [classicTab, setClassicTab] = useState<"wavetable" | "sampler">("wavetable");
  // The sampler sound whose samples are open in the sampler editor.
  const [instrumentSound, setInstrumentSound] = useState<SamplerSoundTarget>();
  const samplerWork = useRef<SamplerWork | undefined>(undefined);
  const showSampler = (sound?: SamplerSoundTarget) => { samplerWork.current = undefined; setInstrumentSound(sound); setClassicTab("sampler"); };
  const leaveSampler = () => { samplerWork.current = undefined; setInstrumentSound(undefined); setClassicTab("wavetable"); };
  const offlineTransport = useMemo(() => new MockMidiTransport(), []);
  // With no board connected, an Advanced owner can edit either board's sounds; the choice is remembered.
  const [offlineBoard, setOfflineBoard] = useState<"classic" | "advanced">(() => offlineAdvanced(browserStore()).chosen ? "advanced" : "classic");
  const chooseOfflineBoard = (next: "classic" | "advanced") => { setOfflineBoard(next); try { browserStore()?.setItem(offlineBoardKey, next); } catch { /* The choice still applies to this visit. */ } };
  const offline = transport instanceof MockMidiTransport && offlineAdvanced(browserStore()).known;
  hello = transport instanceof MockMidiTransport ? null : hello;
  const board = boardForHello(hello);
  const physical = hasAdvancedDevice(hello) && !(transport instanceof MockMidiTransport);
  const connectedPhysical = Boolean(physical && hello && (hello.capabilityFlags & CapabilityFlag.AdvancedPhysicalSynth));
  useEffect(() => { if (physical) rememberAdvancedSeen(browserStore()); }, [physical]);
  return <>
    {hello && <p className="synthContextNote">
      Synth context: {board.label}
      {physical && !connectedPhysical && " · Connect updated Advanced firmware to audition this physical instrument."}
      {board.synth && !canEditConnectedSynth(hello) && " · This firmware does not support synth preset writes."}
    </p>}
    {offline && <div className="synth-board-choice" role="group" aria-label="Board to edit sounds for"><span>Editing sounds for</span>
      <button type="button" aria-pressed={offlineBoard === "classic"} onClick={() => chooseOfflineBoard("classic")}>HexBoard</button>
      <button type="button" aria-pressed={offlineBoard === "advanced"} onClick={() => chooseOfflineBoard("advanced")}>HexBoard Advanced</button>
      <span>Connect a board to hear them; the editor then follows the board.</span></div>}
    <Suspense fallback={<p role="status">Opening synth editor…</p>}>
    {offline && offlineBoard === "advanced" ? <AdvancedSynthEditor engines sampler key="offline-advanced"/> : physical ? <AdvancedSynthEditor sampler={Boolean(hello && (hello.capabilityFlags & CapabilityFlag.AdvancedSampler))} engines={Boolean(hello && (hello.capabilityFlags & CapabilityFlag.AdvancedSynthEngines))} key={`${transport.label}:${initialPreset.format}`} transport={connectedPhysical ? transport : undefined} /> : board.synth && <>{classicTab === "sampler" && hello && (hello.capabilityFlags & CapabilityFlag.CompactSampler) ? <SamplerEditor target="classic" transport={transport} sound={instrumentSound} work={samplerWork} onBack={leaveSampler}/> : <SynthPresetLibrary key={board.synth} transport={canEditConnectedSynth(hello) ? transport : offlineTransport} onEditInstrument={hello && (hello.capabilityFlags & CapabilityFlag.CompactSampler) ? showSampler : undefined} onNewSamplerSound={hello && (hello.capabilityFlags & CapabilityFlag.CompactSampler) ? () => showSampler() : undefined} />}</>}
    </Suspense>
  </>;
}
