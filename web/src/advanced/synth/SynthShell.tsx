import { useEffect, useState, type ReactNode } from "react";
import { writeStoredText } from "../../editor/autosave.ts";
import { HistoryIcon } from "./HistoryIcon";
import { SynthProgress } from "./SynthProgress.tsx";
import { OutputMeter } from "./OutputMeter.tsx";
import type { SynthProgress as Progress } from "./progress.ts";
import "./SynthShell.css";

/** The frame every Advanced engine editor shares, so the same control is in the
 * same place with the same words whichever engine is open: undo and redo, the
 * modulation toolbar with its budget, the title row and the transport bar. */

export const engineNames: Record<number, string> = { 2: "SkyBow", 3: "SkyBow", 6: "EmberTape", 7: "LunaWave" };

export function SoundHistory({ canUndo, canRedo, disabled, onUndo, onRedo }: {
  canUndo: boolean; canRedo: boolean; disabled?: boolean; onUndo: () => void; onRedo: () => void;
}) {
  return <div className="sound-history" role="group" aria-label="Sound edit history">
    <button type="button" disabled={!canUndo || disabled} title="Undo sound edit · Ctrl/⌘ Z" onClick={onUndo}><HistoryIcon direction="undo"/>Undo</button>
    <button type="button" disabled={!canRedo || disabled} title="Redo sound edit · Ctrl/⌘ Shift Z" onClick={onRedo}><HistoryIcon direction="redo"/>Redo</button>
  </div>;
}

/** Undo/redo keys for an editor root; text fields keep their own. */
export function historyKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; target: EventTarget | null }): "undo" | "redo" | undefined {
  const text = (e.target as HTMLElement | null)?.closest?.('input:not([type="range"]):not([type="radio"]):not([type="checkbox"]),textarea,[contenteditable="true"]');
  if (!(e.metaKey || e.ctrlKey) || e.altKey || text || !["z", "y"].includes(e.key.toLowerCase())) return undefined;
  return e.key.toLowerCase() === "y" || e.shiftKey ? "redo" : "undo";
}

/** Tilt sources read as the angle the board is held at; full scale is 45°. */
export const tiltDegrees = (value: number) => `${Math.round(value * 45)}°`;

/** A source chip's route count: hidden at zero, so a bare number never reads as part of the name. */
export const routeCount = (count: number, limit?: number): ReactNode => count ? (limit ? `${count}/${limit}` : count) : undefined;

/** Keep the same sections open across engines without changing the sound. */
export function usePanelFold(panel: "expression" | "performance" | "modulation" | "sampler-live", foldedAtFirst = false) {
  const key = `hexboard.advanced.${panel}.hidden`;
  const [hidden, setHidden] = useState(() => {
    try { const stored = localStorage.getItem(key); return stored === null ? foldedAtFirst : stored === "1"; } catch { return foldedAtFirst; }
  });
  return [hidden, () => {
    setHidden(!hidden);
    try { writeStoredText(localStorage, key, hidden ? "0" : "1"); } catch { /* Session only. */ }
  }] as const;
}

export function SectionToggle({label, folded, onToggle}: {label: string; folded: boolean; onToggle: () => void}) {
  return <button type="button" className="section-toggle" aria-expanded={!folded} onClick={onToggle}>
    <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>{label}
  </button>;
}

export function ModulationToolbar({ history, sources, tools, hint, budget, children, onFold }: {
  history?: ReactNode; sources: ReactNode; tools?: ReactNode; hint: ReactNode; budget?: ReactNode; children?: ReactNode; onFold: () => void;
}) {
  const [folded, toggle] = usePanelFold("modulation");
  return <div className="modulation-toolbar" role="toolbar" aria-label="Modulation tools" data-folded={folded || undefined}>
    <SectionToggle label="Modulation" folded={folded} onToggle={() => { if (!folded) onFold(); toggle(); }}/>
    {(!tools || folded) && history}
    {!folded && sources}
    {folded ? tools : tools ? <div className="modulation-toolbar-center"><div className="modulation-toolbar-start">{history}</div>{tools}<small>{hint}</small></div> : <small>{hint}</small>}
    {budget && <div className="shell-budget">{budget}</div>}
    {!folded && children}
  </div>;
}

export type BoardState = "offline" | "elsewhere" | "unavailable" | "starting" | "playing" | "other" | "stopped";
/** Where this editor stands with the board. `away` names the engine the board is on when the open editor is a different one. */
export function boardState({ connected, away, ready, deviceState, playingThis = deviceState === "playing" }: {
  connected: boolean; away?: string; ready: boolean; deviceState?: string; playingThis?: boolean;
}): BoardState {
  if (away) return "elsewhere";
  if (!connected) return "offline";
  if (!ready) return "unavailable";
  if (playingThis) return "playing";
  if (deviceState === "loading") return "starting";
  return deviceState === "playing" ? "other" : "stopped";
}

/** The two buttons that load a whole sound from this editor or from the board.
 * Edits already reach the board as they are made, so these are for getting the
 * two back in step: after changing the sound on the HexBoard itself, or when
 * what you hear does not match the editor. */
export function SoundSyncButtons({ disabled, onSend, onLoad, unsaved }: { disabled?: boolean; onSend: () => void; onLoad?: () => void; /** The editor's sound has changes that are not saved. */ unsaved?: boolean }) {
  // Loading from the board replaces the sound in the browser: with unsaved
  // work in it, ask first.
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (!unsaved || disabled) setAsking(false); }, [unsaved, disabled]);
  return <span className="sound-sync" role="group" aria-label="Load the sound from this editor or from the HexBoard">
    <small>Load sound</small>
    <button type="button" disabled={disabled} onClick={onSend}
      title="Send the sound in this editor to the HexBoard again. Use it if what you hear does not match what you see.">Editor → HexBoard</button>
    {onLoad && <button type="button" disabled={disabled} aria-expanded={unsaved ? asking : undefined} onClick={() => { if (unsaved) setAsking(v => !v); else onLoad(); }}
      title={`Bring the sound the HexBoard is playing into this editor, for example after changing it on the HexBoard itself.${unsaved ? " This sound is not saved: it asks before replacing it." : ""} Undo restores what was here.`}>HexBoard → Editor{unsaved && <span className="sound-sync-warn" aria-hidden="true"> ⚠</span>}</button>}
    {onLoad && asking && <span className="sound-sync-confirm" role="alertdialog" aria-label="Replace the sound in this editor?">
      <span>This replaces the sound in this browser, which is not saved.</span>
      <button type="button" className="danger" onClick={() => { setAsking(false); onLoad(); }}>Replace it</button>
      <button type="button" onClick={() => setAsking(false)}>Keep editing</button>
    </span>}
  </span>;
}

/** The engine's one header row: its name, one status line (or the progress of
 * what is running), then the output meter, the storage choice, start/stop and
 * whatever the editor adds (loading the sound either way, a retry). `detail`
 * describes the engine on hover. Each new `flash` count flashes the status
 * line, so a refusal or error is seen. While the board waits to be started,
 * Start synth pulses; while it is not connected, the status pulses gently. */
export function SynthHeader({ name, detail, activity, message, failed, flash = 0, state, away, hint, storage, busy, silent = false, onStart, onStop, children }: {
  name: string; detail?: string; activity?: Progress; message?: ReactNode; failed?: boolean; flash?: number; state: BoardState; away?: string; hint?: string;
  storage?: ReactNode; busy?: boolean; /** The sound is past the DSP budget, so there is nothing to start yet. */ silent?: boolean; onStart: () => void; onStop: () => void; children?: ReactNode;
}) {
  const fallback = state === "offline" ? "Connect Advanced to play · edits stay in this browser"
    : state === "elsewhere" ? `The board is on ${away} · edits stay in this browser`
    : state === "unavailable" ? "Synth connection unavailable"
    : state === "starting" ? "Starting synth…"
    : state === "playing" ? `${name} running · edits apply as you make them`
    : state === "other" ? "Another engine is playing" : `Stopped · Start loads this sound and switches the board to ${name}`;
  const live = state !== "offline" && state !== "elsewhere" && state !== "unavailable";
  const running = state === "playing" || state === "other";
  return <header className="synth-header" aria-label="Instrument playback" data-state={state}>
    <h2 title={detail}>{name}</h2>
    {activity ? <SynthProgress progress={activity}/>
      : <p role="status" className={failed ? "error" : ""} title={hint} data-waiting={!failed && !message && state === "offline" || undefined}><i className="synth-state-dot" aria-hidden="true"/><span key={flash} data-pulse={failed && flash > 0 || undefined}>{message || fallback}</span></p>}
    <div className="synth-header-tools">
      {live && <OutputMeter/>}
      {storage}
      <button type="button" className={running?undefined:"synth-start"} data-waiting={state === "stopped" && !busy && !silent || undefined} disabled={!live||busy||state==="starting"||silent&&!running} onClick={running?onStop:onStart}>{running?"Stop synth":"Start synth"}</button>
      {children}
    </div>
  </header>;
}

/** The live Expression meters, which fold down to their title with the − button. The choice is kept in this browser
 * for every engine, and folded meters stop following the preview. */
export function ExpressionPanel({ className, disabled, children }: { className: string; disabled?: boolean; children: ReactNode }) {
  const [hidden, toggle] = usePanelFold("expression");
  return <fieldset className={`${className} expression-fold`} disabled={disabled} data-folded={hidden || undefined}>
    <legend><span>Expression</span><button type="button" className="panel-fold" aria-expanded={!hidden} aria-label={hidden ? "Show the expression meters" : "Hide the expression meters"} title={hidden ? "Show" : "Hide"} onClick={toggle}>
      <svg viewBox="0 0 10 10" aria-hidden="true">{hidden ? <path d="M2 5h6M5 2v6"/> : <path d="M2 5h6"/>}</svg></button></legend>
    {!hidden && children}
  </fieldset>;
}
