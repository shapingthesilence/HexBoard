import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react";
import type { MidiTransport } from "../../../midi/types.ts";
import type { Patch } from "../sampler/prepare.mjs";
import type { Drum } from "../sampler/classic/convert.mjs";
import { noteName } from "../sampler/import.mjs";
import { SamplerMidiInput } from "../sampler/SamplerMidiInput.ts";
import { keyPlays } from "./edits.ts";
import { padOrder } from "./kit.ts";
import { playComputerKeys, type ComputerKeys } from "./computerKeys.ts";
import { useOneTabStop } from "./oneTabStop.ts";

const KEYS = 25;
const isBlack = (key: number) => [1, 3, 6, 8, 10].includes(key % 12);

interface PlayDockProps {
  /** The sound as it plays; keys it leaves silent are marked. */
  patch?: Patch;
  drums?: readonly Drum[];
  /** Without an original there is nothing to compare with. */
  hasOriginal: boolean;
  original: boolean;
  onOriginal(original: boolean): void;
  volume: number;
  onVolume(volume: number): void;
  hearChanges: boolean;
  onHearChanges(on: boolean): void;
  transport?: MidiTransport;
  /** The connected HexBoard plays this very sound by itself. */
  boardPlays: boolean;
  onPress(holder: string, key: number): void;
  onRelease(holder: string): void;
  /** A key that sounds on the HexBoard, not here. */
  onPlayed(key: number): void;
  onStop(): void;
}

/** The keyboard or drum pads at the foot of the screen, which also listens to the computer's keys and the HexBoard. */
export function PlayDock({ patch, drums, hasOriginal, original, onOriginal, volume, onVolume, hearChanges, onHearChanges, transport, boardPlays, onPress, onRelease, onPlayed, onStop }: PlayDockProps) {
  const [lowest, setLowest] = useState(48);
  const [fromBoard, setFromBoard] = useState(true);
  const pads = drums && padOrder(drums);
  const plays = (key: number) => Boolean(patch && (original || keyPlays(patch, key)));
  const keys = pads ? pads.map(({ key }) => key) : Array.from({ length: KEYS }, (_, i) => lowest + i).filter((key) => key < 128);
  const stop = useOneTabStop(keys.filter(plays));

  const computer = useRef<ComputerKeys>(undefined!);
  computer.current = { keyAt: (index) => (pads ? pads[index]?.key : lowest + index), onPress, onRelease, onStop };
  useEffect(() => playComputerKeys(window, () => computer.current), []);

  useEffect(() => {
    if (!transport || !fromBoard) return;
    const bends = new Map<string, number>();
    const input = new SamplerMidiInput({
      on: (id, note) => {
        const key = note + (bends.get(id) ?? 0);
        if (boardPlays) onPlayed(key); else onPress(id, key);
      },
      off: onRelease, stop: onRelease,
      // A tuned note arrives as a key with a bend, which comes just before it.
      expression: (id, _pressure, bend) => { bends.set(id, bend); },
    });
    const unsubscribe = transport.subscribe((bytes) => input.receive(bytes));
    return () => { unsubscribe(); input.stop(); };
  }, [transport, fromBoard, boardPlays, onPress, onRelease, onPlayed]);

  const keyProps = (key: number) => ({
    disabled: !plays(key),
    "data-entry": key,
    tabIndex: stop.tabIndex(key),
    onFocus: stop.onFocus(key),
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => { event.currentTarget.setPointerCapture(event.pointerId); onPress(`screen ${key}`, key); },
    onPointerUp: () => onRelease(`screen ${key}`),
    onLostPointerCapture: () => onRelease(`screen ${key}`),
    onKeyDown: (event: ReactKeyboardEvent) => {
      if ((event.key === " " || event.key === "Enter") && !event.repeat) { event.preventDefault(); onPress(`screen ${key}`, key); }
    },
    onKeyUp: () => onRelease(`screen ${key}`),
    onBlur: () => onRelease(`screen ${key}`),
  });
  const firstWhite = (key: number) => Array.from({ length: key - lowest }, (_, i) => lowest + i).filter((other) => !isBlack(other)).length;

  return <section className="cs-dock" aria-label="Play the sound">
    <div className="cs-dock-tools">
      <div className="cs-hear"><span id="cs-hear">Hear</span><div className="sampler-segmented" role="group" aria-labelledby="cs-hear">
        <button type="button" aria-pressed={!original} title="Just as your HexBoard plays it" onClick={() => onOriginal(false)}>HexBoard</button>
        <button type="button" aria-pressed={original} disabled={!hasOriginal} title={hasOriginal ? "The file as it is, before it was fitted" : "The original file is not open"} onClick={() => onOriginal(true)}>Original</button>
      </div></div>
      {!pads && <div className="cs-octave" role="group" aria-label="Octave of the keyboard">
        <button type="button" aria-label="Keyboard one octave lower" disabled={lowest <= 0} onClick={() => { onStop(); setLowest(lowest - 12); }}>−</button>
        <span>{noteName(lowest)}</span>
        <button type="button" aria-label="Keyboard one octave higher" disabled={lowest >= 96} onClick={() => { onStop(); setLowest(lowest + 12); }}>+</button>
      </div>}
      <label className="cs-volume">Listening volume
        <input type="range" min={0} max={1} step={0.01} value={volume} aria-valuetext={`${Math.round(volume * 100)}%`} onChange={(event) => onVolume(Number(event.target.value))}/></label>
      <label className="cs-check" title="Plays a note when a sound opens or changes"><input type="checkbox" checked={hearChanges} onChange={(event) => onHearChanges(event.target.checked)}/>Hear changes</label>
      {transport && <label className="cs-check" title="Play this page from your HexBoard's keys"><input type="checkbox" checked={fromBoard} onChange={(event) => setFromBoard(event.target.checked)}/>HexBoard keys</label>}
      <p className="cs-dock-note">{!transport || !fromBoard ? "Also plays from computer keys A W S E D…"
        : boardPlays ? "Your HexBoard has this sound and plays it itself."
        : "Your HexBoard also plays its own sound. Turn its volume down to hear only this one."}</p>
    </div>
    {pads
      ? <div key="pads" className="cs-pads" role="group" aria-label="Drum pads" onKeyDown={stop.onKeyDown}>{pads.map(({ key, name }) =>
          <button type="button" key={key} {...keyProps(key)}>{name}</button>)}</div>
      : <div key="keys" className="cs-keys" role="group" aria-label="Keyboard" onKeyDown={stop.onKeyDown}>{keys.map((key) =>
          <button type="button" key={key} className={isBlack(key) ? "black" : undefined} aria-label={noteName(key)} style={{ "--white": firstWhite(key) } as CSSProperties}
            data-second={key > lowest + 12 || undefined} {...keyProps(key)}>{key % 12 === 0 && <span>{noteName(key)}</span>}</button>)}</div>}
  </section>;
}
