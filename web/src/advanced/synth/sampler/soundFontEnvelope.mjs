// A SoundFont's volume envelope falls in a straight line in decibels: its decay and release
// times are how long a fall of 100 dB would take, and a decay stops early, at the sustain level.
// A region marked `straight` keeps those times, and firmware from 1.0.14 plays them so (a
// record of falls in the sound file, docs/sampler-format.md in the Advanced firmware).
// The board's other stages (src/synth/modulators.h) run from one linear level to another over
// their time, bent by a curve the whole sound shares. They cannot follow a straight fall, so
// the nearest times and bends are fitted here for firmware that does not read the record.

/** The board's envelope curve: 0 is straight, negative moves fast first and then settles. */
export const boardCurve = (x, bend) => (bend === 0 ? x : x / (x + Math.exp(4 * bend) * (1 - x)));

const floor = -60, points = 48;
/**
 * The mean squared error, in dB, between a SoundFont stage that falls `depth` dB (of the 100 its
 * time stands for) and the board's stage lasting `scale` of that time with `bend`. Compared down
 * to -60 dB, and a little past the end so a long tail counts against a fit.
 */
function error(depth, scale, bend) {
  const end = Math.min(depth, -floor) / 100 * 1.25, target = 10 ** (-depth / 20);
  let sum = 0;
  for (let i = 1; i <= points; i++) {
    const t = end * i / points, source = Math.max(floor, -Math.min(depth, 100 * t));
    const level = 1 + (target - 1) * boardCurve(Math.min(1, t / scale), bend);
    const board = Math.max(floor, 20 * Math.log10(Math.max(level, 1e-6)));
    sum += (board - source) ** 2;
  }
  return sum / points;
}
const bends = Array.from({ length: 51 }, (_, i) => -i / 50), scales = Array.from({ length: 120 }, (_, i) => (i + 1) / 100);
const best = new Map();
/** The share of the SoundFont's time, and optionally the bend, that follow a fall of `depth` dB most closely. */
export function fitStage(depth, bend) {
  depth = Math.max(0, Math.min(100, Math.round(depth)));
  const key = `${depth}:${bend ?? ""}`;
  if (best.has(key)) return best.get(key);
  let found = { scale: 1, bend: bend ?? 0, error: Infinity };
  if (depth >= 1)
    for (const b of bend === undefined ? bends : [bend])
      for (const scale of scales) { const e = error(depth, scale, b); if (e < found.error) found = { scale, bend: b, error: e }; }
  best.set(key, found);
  return found;
}

const decibels = (level) => -20 * Math.log10(Math.max(level, 1e-5));
/** How far below full a level lies, as a share of the 100 dB a straight fall's time stands for. */
export const fallDepth = (level) => Math.min(1, Math.max(0, decibels(level) / 100));
/** The longest a straight fall's 100 dB may take, in ms: what a sound file's record holds. */
export const longestFall = 60000;
const sustainOf = (zone, settings) => zone.sustain ?? settings?.sustain ?? 1;
/**
 * The board's curved stages nearest a straight region's falls, in ms: what the region's own
 * record holds, and what firmware that does not read falls plays.
 */
export function curvedTimes(zone, settings = {}) {
  const depth = decibels(sustainOf(zone, settings)), decay = zone.decay ?? 0, release = zone.release ?? settings.release ?? 0;
  return {
    decay: Math.min(20000, depth >= 1 && decay > 0 ? decay * fitStage(depth, settings.decayShape ?? 0).scale : decay),
    release: Math.min(20000, release > 0 ? release * fitStage(100, settings.releaseShape ?? 0).scale : release),
  };
}
/** The straight falls nearest a region's curved stages, in ms for 100 dB: the other way round. */
export function straightTimes(zone, settings = {}) {
  const depth = decibels(sustainOf(zone, settings)), decay = zone.decay ?? settings.decay ?? 0, release = zone.release ?? settings.release ?? 0;
  return {
    decay: Math.min(longestFall, depth >= 1 && decay > 0 ? decay / fitStage(depth, settings.decayShape ?? 0).scale : decay),
    release: Math.min(longestFall, release > 0 ? release / fitStage(100, settings.releaseShape ?? 0).scale : release),
  };
}
/**
 * Marks directly imported regions as falling straight in decibels, as their SoundFont plays
 * them: `decay` and `release` stay the SoundFont's own times (ms for 100 dB). Returns the two
 * bends for the sound's settings, which shape the curved stages an older board plays instead:
 * one decay bend for every region, chosen for the regions that fall furthest across the most
 * keys, and the release bend of a fall to silence.
 */
export function fitEnvelopes(regions) {
  let weighted = 0, weight = 0;
  for (const z of regions) {
    const depth = decibels(z.sustain ?? 1);
    z.straight = true;
    if (depth < 1 || !(z.decay > 0)) continue;
    const w = Math.max(1, z.highMidi - z.lowMidi) * Math.min(depth, 60);
    weighted += fitStage(depth).bend * w; weight += w;
  }
  return { decayShape: weight ? Math.round(weighted / weight * 50) / 50 : 0, releaseShape: fitStage(100).bend };
}
