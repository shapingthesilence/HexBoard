// Converts any SoundFont preset, map of recordings or single recording into one small Classic instrument, automatically.
import { compactLimits, prepareCompactPatch, readCompactPatch } from "../compact.mjs";
import { openSource, HOLD } from "./source.mjs";
import { menu, share, pace, bareLoudness } from "./menu.mjs";
import { envelopeAt, fitEnvelope, fitRelease, gainDbAt, heldLoudness, stopFallingAt } from "./envelope.mjs";
import { BOARD_RATE, board, makeLoop, resample, shrink, unroll } from "./audio.mjs";
import { STEP, centsBetween, loudest } from "./listen.mjs";
import { isKit, planKit } from "./kit.mjs";
import { describeChanges } from "./changes.mjs";

const COUNTS = [1, 2, 3, 4, 6, 8, 11, 16]; // recordings to try for a pitched sound
const WORTH_MORE = 0.015; // what the predicted error must improve by to use more recordings
const GOOD_ENOUGH = 0.03;
const WORTH_SPLITTING = 1; // dB times keys a region must gain from being split
const TOO_LITTLE_MEMORY = "There is not enough memory for this sound.";
/** A recording whose loudest sample is below this (-100 dB) holds no sound. */
const SILENCE = 1e-5;
/** The level of a single note as the board plays it, which leaves room for chords. */
const ONE_VOICE = 0.372;

/** Cuts, loops and resamples the recording an option describes. */
function build({ material, exact, whole, start, length, slope, rate }) {
  let made;
  if (exact) made = { x: material.x, loopStart: material.loop[0], loopEnd: material.loop[1] };
  else if (length) {
    const source = material.loop ? unroll(material.x, ...material.loop, Math.ceil(4 * material.rate)) : material.x;
    const at = (seconds) => Math.round(seconds * material.rate);
    made = makeLoop(source, at(start), at(length), slope / material.rate, material.rate);
  } else {
    const x = material.x.slice(0, Math.ceil(start * material.rate));
    const fade = whole ? 32 : Math.min(x.length >> 2, Math.round(0.03 * material.rate));
    for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= i / fade;
    made = { x };
  }
  let step = 1;
  if (rate < material.rate) {
    step = material.rate / rate;
    if (made.loopEnd) {
      made = shrink(made, step);
      step = made.step;
    } else made.x = resample(made.x, step, Math.ceil(made.x.length / step), true);
  }
  // Stored as loud as the board's 16 bits allow; the regions bring the level back.
  const x = made.loopEnd ? made.x.subarray(0, made.loopEnd) : made.x;
  const peak = x.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-9);
  return {
    x: x.map((v) => (v * 0.98) / peak),
    peak,
    lift: 20 * Math.log10(0.98 / peak),
    rate: material.rate / step,
    loopStart: made.loopStart,
    loopEnd: made.loopEnd,
  };
}

/** Every fourth sample, each the sum of four: enough to compare pitch by. */
const thin = (x, count = x.length) =>
  Float32Array.from({ length: count >> 2 }, (_, i) => x[4 * i] + x[4 * i + 1] + x[4 * i + 2] + x[4 * i + 3]);
/** How much slower to play a built recording so that it is in tune with the source at `key`.
 * A loop from the top of a vibrato, or one side of a detuned stereo pair, is otherwise always sharp. */
function tuning(source, built, material, key) {
  const note = source.note(key);
  const loop = built.loopEnd ? [built.loopStart, built.loopEnd] : null;
  const got = thin(board(built.x, loop, (built.rate * pace(material, key)) / BOARD_RATE, note.held));
  const cents = centsBetween([thin(note.l, note.held), thin(note.r, note.held)], [got, got], BOARD_RATE / 4);
  return Math.abs(cents) < 40 ? 2 ** (-cents / 1200) : 1;
}

/** Keys the preset was made for: near its recordings, within a piano's range, and within `range` if that leaves any. */
function usefulKeys(source, range) {
  const near = source.keys.filter((key) => key >= 21 && key <= 108);
  const list = near.length ? near : source.keys;
  const roots = list.flatMap(source.roots);
  const lowest = Math.min(...roots) - 18;
  const highest = Math.max(...roots) + 18;
  const useful = list.filter((key) => key >= lowest && key <= highest);
  const pick = useful.length > 4 ? useful : list;
  const within = range ? pick.filter((key) => key >= range[0] && key <= range[1]) : pick;
  return within.length ? within : pick;
}

const middleOf = (keys) => keys[keys.length >> 1];
/** Keys near both ends, and the middle one. */
const spread = (keys) => [
  keys[Math.floor(keys.length * 0.15)],
  middleOf(keys),
  keys[Math.floor(keys.length * 0.85)],
];
/** Runs of neighboring keys that play the same source recordings. */
function runsOf(source, keys) {
  const runs = [];
  let last;
  for (const key of keys) {
    const sign = source.sign(key);
    if (runs.length && sign === last) runs.at(-1).push(key);
    else runs.push([key]);
    last = sign;
  }
  return runs;
}
/** Keys to judge a stretch by: near both ends and the middle, and one for every source recording it covers. */
function probesOf(source, keys) {
  const probes = new Set(spread(keys));
  for (const run of runsOf(source, keys)) if (!run.some((key) => probes.has(key))) probes.add(middleOf(run));
  return [...probes].sort((a, b) => a - b);
}
/** Stretches of keys, each to get its own recording: the preset's own, joined or split until there are `count`. */
function stretches(source, keys, count) {
  const list = runsOf(source, keys);
  while (list.length > count) {
    let at = 0;
    for (let i = 1; i < list.length - 1; i++) {
      if (list[i].length + list[i + 1].length < list[at].length + list[at + 1].length) at = i;
    }
    list.splice(at, 2, [...list[at], ...list[at + 1]]);
  }
  while (list.length < count) {
    const widest = list.reduce((a, b) => (b.length > a.length ? b : a));
    if (widest.length < 3) break;
    const half = widest.length >> 1;
    list.splice(list.indexOf(widest), 1, widest.slice(0, half), widest.slice(half));
  }
  return list;
}

/** Keys that share one envelope and level for one recording. */
function regionOf(source, option, recording, own) {
  const { material } = option;
  const keys = [...new Set(spread(own))];
  const notes = keys.map((key) => ({
    want: source.note(key).loud,
    raw: bareLoudness(material, option, pace(material, key)),
  }));
  return { recording, own, keys, track: material.track, error: fitEnvelope(notes, true).error };
}
/** A region as two, and how much closer that follows the source. */
function halvesOf(source, option, region) {
  const half = region.own.length >> 1;
  if (!half) return;
  const parts = [region.own.slice(0, half), region.own.slice(half)].map((own) =>
    regionOf(source, option, region.recording, own),
  );
  return { parts, gain: (region.error - (parts[0].error + parts[1].error) / 2) * region.own.length };
}

/** Returns null if nothing fits. useful: the keys the preset was made for, whatever the options. */
function planPitched(source, budget, { keys: range, sustain }) {
  const keys = usefulKeys(source, range);
  const menus = new Map();
  const menuOf = (stretch) => {
    const id = stretch[0] + "-" + stretch.at(-1);
    if (!menus.has(id)) {
      const probes = probesOf(source, stretch).map((key) => ({ key, note: source.note(key) }));
      menus.set(id, menu(source.materials(middleOf(stretch)), probes, sustain));
    }
    return menus.get(id);
  };
  const own = Math.min(compactLimits.assets, runsOf(source, keys).length);
  let best;
  let worse = 0;
  for (const count of [...new Set([...COUNTS, own])].sort((a, b) => a - b)) {
    const parts = stretches(source, keys, count);
    if (parts.length < count) break;
    const lists = parts.map(menuOf);
    if (lists.some((list) => !list.length)) continue;
    const plan = share(lists, parts.map((part) => part.length / keys.length), budget);
    if (plan && (!best || plan.error < best.error - WORTH_MORE)) {
      best = { ...plan, parts };
      worse = 0;
      if (best.error < GOOD_ENOUGH) break;
    } else if (best && ++worse === 3) break;
  }
  if (!best) return null;

  const { chosen, parts } = best;
  const regions = chosen.map((option, recording) => regionOf(source, option, recording, parts[recording]));
  // More regions let level and envelope follow the source more closely. Split where that helps most, and only where it helps.
  const addHalves = (region) => {
    region.halves = halvesOf(source, chosen[region.recording], region);
  };
  regions.forEach(addHalves);
  while (regions.length < compactLimits.zones) {
    const at = regions.reduce((a, r, i) => (r.halves && r.halves.gain > (regions[a].halves?.gain ?? 0) ? i : a), 0);
    const { halves } = regions[at];
    if (!halves || halves.gain < WORTH_SPLITTING) break;
    halves.parts.forEach(addHalves);
    regions.splice(at, 1, ...halves.parts);
  }
  // The regions at both ends also serve the keys the preset was not made for.
  regions.forEach((region, i) => {
    region.low = i ? region.own[0] : source.keys[0];
    region.high = i < regions.length - 1 ? regions[i + 1].own[0] - 1 : source.keys.at(-1);
  });
  return { recordings: chosen.map((option, i) => ({ ...option, own: middleOf(parts[i]) })), regions, useful: usefulKeys(source) };
}

/** Cuts the recordings and fits level, envelope and release of every region. */
function make(source, plan, kit, sustain) {
  const built = plan.recordings.map(build);
  const assets = plan.recordings.map((option, i) => {
    const { material, own } = option;
    const { x, loopStart = 0, loopEnd = 0 } = built[i];
    let { rate } = built[i];
    if (kit) rate = rate * option.rateScale * pace(material, own);
    else rate *= tuning(source, built[i], material, own);
    return {
      name: `Recording ${i + 1}`,
      channels: [x],
      rate,
      rootMidi: option.root ?? material.root,
      mode: loopEnd ? 1 : 0,
      loopStart,
      loopEnd,
    };
  });
  const zones = plan.regions.map((region) => {
    const option = plan.recordings[region.recording];
    const notes = region.keys.map((key) => {
      const ratio = region.ratio?.(key) ?? pace(option.material, key);
      return { key, want: source.note(key).loud, raw: bareLoudness(option.material, option, ratio) };
    });
    const { env } = fitEnvelope(notes);
    if (sustain) Object.assign(env, { hold: 0, decay: 0, sustain: 1 });
    else if (!kit) {
      lastAsLong(source, notes, env);
      region.outlasts = outlasts(notes, env);
    }
    region.sustained = env.sustain > 0;
    // Let go after a short press, and after a long one.
    const releases = notes.flatMap(({ key, want, raw }) => [
      { want: source.short(key), raw, step: 30 },
      { want, raw, step: Math.round(HOLD / STEP) },
    ]);
    return {
      asset: region.recording,
      lowMidi: region.low - 0.5,
      highMidi: region.high + 0.5,
      velocityLow: 1,
      velocityHigh: 127,
      keyTrack: region.track,
      attack: env.attack,
      hold: env.hold,
      decay: env.decay,
      sustain: env.sustain,
      release: fitRelease(releases, env),
      level: env.gain - built[region.recording].lift,
    };
  });
  const match = kit ? matchKit : matchInstrument;
  const turnedUp = setGains(plan, assets, zones, match);
  return { assets, zones, turnedUp, silent: built.every(({ peak }) => peak < SILENCE) };
}

const END = Math.round(HOLD / STEP) - 1;
/** The test note is over before slow sounds are. A note that goes on for ever in the source does so here too, as far down
 * as it falls there. */
function lastAsLong(source, notes, env) {
  const { key, want } = middleOf(notes);
  const stillToFall = Math.max(0, want[END] - loudest(want) + source.lasting(key));
  stopFallingAt(env, envelopeAt(env, 1000 * HOLD) * 10 ** (-stillToFall / 20));
}
/** Whether a held note can still be heard at the end of the test note, where the source's has died away. */
const outlasts = (notes, env) =>
  notes.some(({ want, raw }) => raw[END] + env.gain + gainDbAt(env.sustain) > Math.max(loudest(want) - 40, want[END] + 15));

// How loud regions may be, in dB: `target` is for the loudness that `of` picks, and a region more than `above` the middle
// one is turned down to that.
/** The loudest drum is the measure, and the others keep their distance. */
const matchKit = { above: 12, of: (loudness) => Math.max(...loudness) };
/** The usual key is the measure. With the loudest one, a set with one strong recording would be too quiet to play. */
const matchInstrument = {
  above: 6,
  of: (loudness, keys) => middleOf(loudness.flatMap((db, i) => Array(keys[i]).fill(db)).sort((a, b) => a - b)),
};
/** Turns each region's level in dB into its gain. Returns how many dB louder than the source that makes them. */
function setGains(plan, assets, zones, { above, of }) {
  // One unusually loud region must not push all others down into the board's noise. Then the same loudness for every sound:
  // the loudest 300 ms at -10 dB, as long as no peak passes -0.6 dB.
  const levels = zones.map((zone) => zone.level).sort((a, b) => a - b);
  const full = Math.min(levels.at(-1), levels[levels.length >> 1] + above);
  const loudness = zones.map((zone, i) => {
    const { channels, rate, rootMidi, loopStart, loopEnd } = assets[zone.asset];
    const key = middleOf(plan.regions[i].keys);
    const step = (rate * 2 ** (((key - rootMidi) * zone.keyTrack) / 12)) / BOARD_RATE;
    const x = board(channels[0], loopEnd ? [loopStart, loopEnd] : null, step, BOARD_RATE);
    return heldLoudness(x, zone) + Math.min(0, zone.level - full);
  });
  const shift = Math.min(-10 - of(loudness, plan.regions.map((region) => region.own?.length ?? 1)), -0.6);
  for (const zone of zones) {
    zone.gain = 10 ** ((Math.min(0, zone.level - full) + shift) / 20);
    delete zone.level;
  }
  return shift - full;
}

/** source: { bank, presetId } for a SoundFont or DLS, or { patch, drums? } for a map of recordings.
 * pool: sample bytes on the board. keys: [low, high] source keys that matter most. sustain: held notes never end.
 * drums: source keys to keep in a kit. Ranges and lists that match nothing are ignored. */
export async function convert(input, { pool, keys, sustain = false, drums }) {
  const source = await openSource(input);
  const budget = Math.floor(Math.min(pool, compactLimits.maxPcmBytes) / 2);
  const kit = isKit(source);
  const plan = kit ? planKit(source, budget, drums) : planPitched(source, budget, { keys, sustain });
  if (!plan) throw Error(TOO_LITTLE_MEMORY);
  const { assets, zones, turnedUp, silent } = make(source, plan, kit, sustain && !kit);
  const { bytes } = await prepareCompactPatch({ name: source.name, assets, zones }, () => {}, pool);
  return {
    bytes,
    patch: readCompactPatch(bytes),
    changes: silent ? [] : describeChanges(source, plan, input.patch),
    sourceGain: (ONE_VOICE * 10 ** (turnedUp / 20)) / source.playerGain,
    silent,
    kit: kit ? { drums: plan.drums } : null,
  };
}
