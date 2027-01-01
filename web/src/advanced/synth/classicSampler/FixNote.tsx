import { useRef } from "react";
import type { Patch } from "../sampler/prepare.mjs";
import { keysFixedWith } from "../sampler/classic/shape.mjs";
import { noteName } from "../sampler/import.mjs";
import { addFix, fixAt, FIX_RANGE, keyPlays, removeFixesAt, type Edit } from "./edits.ts";
import { SteadyButton } from "./SteadyButton.tsx";
import { fixText, keysText } from "./words.ts";

// Just below where the HexBoard's format ends.
const LOUDEST = 1.98;

interface FixNoteProps {
  edit: Edit;
  base: Patch;
  /** The sound with all its settings, as it plays. */
  built?: Patch;
  /** The key played last. */
  played?: number;
  drumName?: (key: number) => string | undefined;
  canUndo: boolean;
  /** key: the one to hear again. */
  onChange(fixes: Edit["fixes"], key: number): void;
  onUndo(): void;
}

/** Corrects one note: play it, then say what is wrong with it. */
export function FixNote({ edit, base, built, played, drumName, canUndo, onChange, onUndo }: FixNoteProps) {
  const louder = useRef<HTMLButtonElement>(null);
  const what = drumName ? "drum" : "note", title = `Fix one ${what}`;
  const moved = 12 * edit.settings.octave;
  const key = played === undefined ? undefined : Math.round(played) + moved;
  const silent = key === undefined || !keyPlays(base, key);
  const nameOf = (of: number) => drumName?.(of) ?? noteName(of);
  const fixed = [...new Set(edit.fixes.map((fix) => fix.key - moved).filter((each) => each >= 0 && each < 128))].sort((a, b) => a - b).map(nameOf);
  if (silent) return <fieldset className="cs-panel"><legend>{title}</legend>
    <p className="cs-hint">{fixed.length > 0 && `Fixed from ${fixed.join(", ")}. `}{played === undefined ? `Play a ${what} that sounds wrong, then fix it here.` : "That key has no sound. Play another one."}</p></fieldset>;

  const { level, pitch } = keysFixedWith(base, key);
  // In keys of the keyboard, not of the recordings.
  const text = (keys: number[]) => keysText(keys, drumName, moved);
  const total = fixAt(base, edit.fixes, key);
  const gain = built?.zones?.find((zone) => played! >= zone.lowMidi! && played! < zone.highMidi!)?.gain ?? 0;
  const step = (change: { gainDb?: number; cents?: number }) => onChange(addFix(base, edit.fixes, key, change), played!);
  const name = nameOf(Math.round(played!));
  return <fieldset className="cs-panel"><legend>{title}</legend>
    <p className="cs-hint">Last played: <strong>{name}</strong>{(total.gainDb || total.cents) ? <> · {fixText(total)}</> : null}</p>
    <div className="cs-fix">
      <div role="group" aria-label={`Level of this ${what}`}>
        <SteadyButton off={total.gainDb <= -FIX_RANGE.gainDb} onClick={() => step({ gainDb: -1 })}>Quieter</SteadyButton>
        <SteadyButton ref={louder} off={total.gainDb >= FIX_RANGE.gainDb || gain > LOUDEST} title={gain > LOUDEST ? "It can't get louder" : undefined} onClick={() => step({ gainDb: 1 })}>Louder</SteadyButton>
        <small>Changes {text(level)}</small>
      </div>
      <div role="group" aria-label={`Pitch of this ${what}`}>
        <SteadyButton off={total.cents <= -FIX_RANGE.cents} onClick={() => step({ cents: -5 })}>Flatter</SteadyButton>
        <SteadyButton off={total.cents >= FIX_RANGE.cents} onClick={() => step({ cents: 5 })}>Sharper</SteadyButton>
        <small>Changes {text(pitch)}{pitch.length > level.length ? ", which use the same recording" : ""}</small>
      </div>
      <div><SteadyButton off={!canUndo} onClick={onUndo}>Undo</SteadyButton>
        <button type="button" disabled={!total.gainDb && !total.cents} onClick={() => { onChange(removeFixesAt(base, edit.fixes, key), played!); louder.current?.focus(); }}>Remove this fix</button></div>
    </div>
  </fieldset>;
}
