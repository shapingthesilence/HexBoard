import type { Patch } from "../sampler/prepare.mjs";
import type { ConvertOptions } from "../sampler/classic/convert.mjs";
import { keysFixedWith, neutral, type Fix, type ShapeSettings } from "../sampler/classic/shape.mjs";

/** What the conversion is asked for. Changing it converts the sound again. */
export type Fit = Omit<ConvertOptions, "pool">;

/** The choices for the keys that are played most, which then get most of the memory. */
export const MAIN_NOTES = { all: undefined, wide: [36, 84], middle: [48, 72] } as const;

/** Everything the player can change about a sound. */
export interface Edit {
  name: string;
  settings: ShapeSettings;
  fixes: Fix[];
  fit: Fit;
  /** The sound as Detailed editing left it, which takes the place of the converted one. */
  hand?: Patch;
  /** Amp envelope stages that the sound's own settings on the HexBoard replace. */
  envelopeOverride: number;
}
/** Detailed editing in progress: what it started from, the sound now, and its own steps back and forth. */
export interface DetailedWork { opened: Patch; patch: Patch; history: Patch[]; redo: Patch[] }
/** An edit with the folder the sound goes to. */
export type Editable = Edit & { folder: string };

export const newEdit = (name: string): Edit => ({ name, settings: neutral, fixes: [], fit: {}, envelopeOverride: 0 });
export const isShaped = ({ settings, fixes }: Edit) =>
  fixes.length > 0 || (Object.keys(neutral) as (keyof ShapeSettings)[]).some((name) => settings[name] !== neutral[name]);

/** Whether two edits are the same by value, so that a change that was taken back is none. */
export function sameEdit({ hand, ...one }: Editable, { hand: otherHand, ...other }: Editable): boolean {
  const text = (edit: object) => JSON.stringify(Object.entries(edit).sort(([a], [b]) => (a < b ? -1 : 1)));
  return hand === otherHand && text(one) === text(other);
}

/** One step back: the values that a change replaced. Changes with the same tag in quick succession are one step. */
interface Step { tag: string; at: number; values: Partial<Editable> }
export interface History { undo: Step[]; redo: Step[] }
export const emptyHistory: History = { undo: [], redo: [] };

const GESTURE = 1000; // ms between changes that still belong to one turn of a control or one bit of typing
const LONGEST = 100; // steps
const SINGLE = ["fix"]; // made with a button, each press of which is a step of its own
const valuesOf = (from: Editable, keys: Partial<Editable>) =>
  Object.fromEntries(Object.keys(keys).map((key) => [key, from[key as keyof Editable]])) as Partial<Editable>;

/** Remembers what a change is about to replace. */
export function remember(history: History, before: Editable, change: Partial<Editable>, tag: string, at: number): History {
  const last = history.undo.at(-1);
  if (last?.tag === tag && !SINGLE.includes(tag) && at - last.at < GESTURE && !history.redo.length) {
    return { undo: [...history.undo.slice(0, -1), { ...last, at }], redo: [] };
  }
  return { undo: [...history.undo, { tag, at, values: valuesOf(before, change) }].slice(-LONGEST), redo: [] };
}
/** One step in a direction: the values to put back, and the history after it. */
export function stepBack(history: History, now: Editable, direction: "undo" | "redo"): { values: Partial<Editable>; history: History } | undefined {
  const step = history[direction].at(-1);
  if (!step) return undefined;
  const other = direction === "undo" ? "redo" : "undo";
  const inverse: Step = { ...step, at: 0, values: valuesOf(now, step.values) };
  return {
    values: step.values,
    history: { ...history, [direction]: history[direction].slice(0, -1), [other]: [...history[other], inverse] } as History,
  };
}

/** Whether a key makes a sound. */
export const keyPlays = (patch: Patch, key: number) => (patch.zones ?? []).some((zone) => key >= (zone.lowMidi ?? 0) && key < (zone.highMidi ?? 128));
/** The fixes that still have a key to play. Those for a drum that was left out wait until it is back. */
export const activeFixes = (patch: Patch, fixes: readonly Fix[]) => fixes.filter(({ key }) => keyPlays(patch, key));

export const FIX_RANGE = { gainDb: 12, cents: 100 } as const;
/** The fixes after one more step for a key. Fixes for the keys that change along with it count as the same fix. */
export function addFix(patch: Patch, fixes: readonly Fix[], key: number, change: { gainDb?: number; cents?: number }): Fix[] {
  const current = fixes.find((fix) => fix.key === key) ?? { key, gainDb: 0, cents: 0 };
  const total = fixAt(patch, fixes, key);
  const limited = (name: "gainDb" | "cents") => {
    const limit = FIX_RANGE[name];
    return Math.max(-limit, Math.min(limit, total[name] + (change[name] ?? 0))) - total[name];
  };
  const next = { key, gainDb: current.gainDb + limited("gainDb"), cents: current.cents + limited("cents") };
  const others = fixes.filter((fix) => fix.key !== key);
  return next.gainDb || next.cents ? [...others, next] : others;
}
/** All that the fixes do to a key. */
export function fixAt(patch: Patch, fixes: readonly Fix[], key: number): { gainDb: number; cents: number } {
  const { level, pitch } = keysFixedWith(patch, key);
  const sum = (keys: number[], name: "gainDb" | "cents") =>
    activeFixes(patch, fixes).filter((fix) => keys.includes(fix.key)).reduce((total, fix) => total + fix[name], 0);
  return { gainDb: sum(level, "gainDb"), cents: sum(pitch, "cents") };
}
/** The fixes without those that reach a key. */
export function removeFixesAt(patch: Patch, fixes: readonly Fix[], key: number): Fix[] {
  const { level, pitch } = keysFixedWith(patch, key);
  return fixes
    .map((fix) => ({ key: fix.key, gainDb: level.includes(fix.key) ? 0 : fix.gainDb, cents: pitch.includes(fix.key) ? 0 : fix.cents }))
    .filter((fix) => fix.gainDb || fix.cents);
}
