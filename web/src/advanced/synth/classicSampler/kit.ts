import type { Patch } from "../sampler/prepare.mjs";
import type { Drum } from "../sampler/classic/convert.mjs";
import { drumName } from "../sampler/classic/drumNames.mjs";
import { noteName } from "../sampler/import.mjs";
import { keyPlays } from "./edits.ts";

const allKeys = Array.from({ length: 128 }, (_, key) => key);

/** The drums of a sound that came from a HexBoard, which stores no word about them, or undefined when it is no kit:
 *  kits have silent keys and change their sound every key or two. */
export function drumsOf(patch: Patch): Drum[] | undefined {
  const regions = patch.zones ?? [];
  const keys = allKeys.filter((key) => keyPlays(patch, key));
  const narrow = regions.filter(({ lowMidi = 0, highMidi = 128 }) => highMidi - lowMidi <= 2).length;
  if (regions.length < 4 || narrow <= regions.length / 2 || keys.length > 100) return undefined;
  return keys.map((key) => ({ key, name: drumName(key) ?? `Key ${key}`, kept: true }));
}

/** Drums with names that tell them apart: those that share a name also get their key. */
export function distinctDrums(drums: readonly Drum[]): Drum[] {
  const uses = new Map<string, number>();
  for (const { name } of drums) uses.set(name, (uses.get(name) ?? 0) + 1);
  return drums.map((drum) => (uses.get(drum.name)! > 1 ? { ...drum, name: `${drum.name} · ${noteName(drum.key)}` } : drum));
}

// A beat's essentials: each place takes the first key of its list that the kit has.
const BASIC = [[36, 35], [38, 40], [37], [39], [42], [46], [45, 43, 41], [48, 50, 47], [49, 57], [51, 59]];
/** The ten drums most beats need, or undefined for a kit that has few of them in the usual places. */
export function basicDrums(drums: readonly Drum[]): number[] | undefined {
  const standard = new Map(drums.filter(({ key, name }) => name === drumName(key)).map(({ key }) => [key, true]));
  const keys = BASIC.flatMap((choices) => choices.find((key) => standard.has(key)) ?? []);
  return keys.length >= 6 && keys.length < drums.length ? keys.sort((a, b) => a - b) : undefined;
}

/** Pads in playing order: from the bass drum up, then the effects that some kits have below it. */
export const padOrder = (drums: readonly Drum[]) =>
  [...drums].sort((a, b) => Number(a.key < 35) - Number(b.key < 35) || a.key - b.key);
