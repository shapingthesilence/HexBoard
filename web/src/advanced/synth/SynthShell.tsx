import type { ReactNode } from "react";
import { HistoryIcon } from "./HistoryIcon";
import { SynthProgress } from "./SynthProgress.tsx";
import type { SynthProgress as Progress } from "./progress.ts";
import "./SynthShell.css";

/** The frame every Advanced engine editor shares, so the same control is in the
 * same place with the same words whichever engine is open: undo and redo, the
 * modulation toolbar with its budget, the title row and the transport bar. */

export const engineNames: Record<number, string> = { 2: "Physical Strings", 3: "Physical Strings", 4: "Juno", 5: "DX7", 6: "Sampler", 7: "Wavetable" };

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

/** History, Edit values, the source chips, a hint, then the budget and any open source editor. */
export function ModulationToolbar({ history, editingValues, onEditValues, sources, tools, hint, budget, children }: {
  history?: ReactNode; editingValues: boolean; onEditValues: () => void; sources: ReactNode; tools?: ReactNode; hint: ReactNode; budget?: ReactNode; children?: ReactNode;
}) {
  return <div className="modulation-toolbar" role="toolbar" aria-label="Modulation tools">
    {history}
    <button aria-pressed={editingValues} onClick={onEditValues}>Edit values</button>
    {sources}
    {tools}
    <small>{hint}</small>
    {budget && <div className="shell-budget">{budget}</div>}
    {children}
  </div>;
}

/** Engine name, a one-line description, then the current status or progress. */
export function InstrumentTitle({ name, detail, activity, message, failed, children }: {
  name: string; detail: ReactNode; activity?: Progress; message?: ReactNode; failed?: boolean; children?: ReactNode;
}) {
  return <header className="instrument-title"><h2>{name}</h2><span>{detail}</span>{children}
    {activity ? <SynthProgress progress={activity}/> : <p role="status" className={failed ? "error" : ""}>{message}</p>}</header>;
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

/** One status line, the storage choice and the start/stop buttons. */
export function SynthTransport({ engine, state, away, hint, storage, busy, onStart, onStop, children }: {
  engine: string; state: BoardState; away?: string; hint?: ReactNode; storage?: ReactNode; busy?: boolean;
  onStart: () => void; onStop: () => void; children?: ReactNode;
}) {
  const title = state === "offline" ? "Connect Advanced to play" : state === "elsewhere" ? `The board is on ${away}`
    : state === "unavailable" ? "Synth connection unavailable" : state === "starting" ? "Starting synth…"
    : state === "playing" ? `${engine} running` : state === "other" ? "Another engine is playing" : "Synth stopped";
  const guide = state === "offline" ? "Edits stay in this browser. Use Connect HexBoard above to hear them."
    : state === "elsewhere" ? `Edits stay in this browser until you switch the board to ${engine}.`
    : state === "unavailable" ? "Waiting for the synth controls. Retry if the connection was interrupted."
    : state === "playing" ? "Play the keys. Edits apply as you make them."
    : `Start loads this sound and switches the board to ${engine}.`;
  const live = state !== "offline" && state !== "elsewhere" && state !== "unavailable";
  return <div className="synth-activation" aria-label="Instrument playback" data-state={state}>
    <div><strong>{title}</strong><small>{hint ?? guide}</small></div>
    {storage}
    <div className="button-row">
      <button className="synth-start" disabled={!live || busy || state === "playing"} onClick={onStart}>Start synth</button>
      <button disabled={!live || busy || (state !== "playing" && state !== "other")} onClick={onStop}>Stop synth</button>
      {children}
    </div>
  </div>;
}
