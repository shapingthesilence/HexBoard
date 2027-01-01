// Whole-instrument controls and fixes for single notes, on an already converted patch. They change numbers only,
// except Tone, which filters the stored recordings. Always start from the converted patch, as readCompactPatch
// returns it: applied to their own result the controls would add up.

/** Every control at its neutral place, which leaves the patch as it is. */
export const neutral = Object.freeze({ volume: 0, tone: 0, attack: 0, release: 0, fade: 0, octave: 0, cents: 0 });
/** [lowest, highest] setting of each control. Volume ends at +3 dB because louder chords would clip. */
export const ranges = Object.freeze({
  volume: [-12, 3], // dB
  tone: [-100, 100], // darker to brighter
  attack: [0, 100],
  release: [-100, 100],
  fade: [0, 20], // seconds a held note takes to fade away, 0 for as recorded
  octave: [-2, 2],
  cents: [-50, 50],
});

const LOWEST_KEY = -0.5;
const HIGHEST_KEY = 127.5;
const NO_KEY = 0.01; // what rounding leaves of a region that ends at either end of the keyboard
const LOUDEST_GAIN = 1.99; // the format ends just below 2
const LOUDEST_CONVERTED = 0.933; // convert.mjs stops at -0.6 dB
const LONGEST_RELEASE = 20000; // ms
const SHORTEST_RELEASE = 4;

const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const amplitude = (db) => 10 ** (db / 20);
const isLooped = (recording) => recording.mode === 1 || recording.mode === 3;
const peakOf = (x) => x.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-6);
const levelOf = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

/** Milliseconds the sound takes to fade in at this setting, unless it is slower by itself. */
export const fadeInMs = (attack) => 2000 * (attack / 100) ** 3;
/** A release time in milliseconds after the Ring control. */
export function ringMs(release, setting) {
  if (!setting) return release;
  const scaled = Math.max(release, 30) * 2 ** ((setting / 100) * (setting > 0 ? 5 : 4));
  return clamp(scaled, SHORTEST_RELEASE, LONGEST_RELEASE);
}

/** The recording through a high shelf at 2 kHz, or lower for recordings that hardly reach it. */
function shelf(recording, db) {
  const { rate, loopStart, loopEnd } = recording;
  const a = 10 ** (db / 40);
  const w = (2 * Math.PI * Math.min(2000, rate * 0.2)) / rate;
  const c = Math.cos(w);
  const q = Math.SQRT2 * Math.sin(w) * Math.sqrt(a);
  const a0 = a + 1 - (a - 1) * c + q;
  const b0 = (a * (a + 1 + (a - 1) * c + q)) / a0;
  const b1 = (-2 * a * (a - 1 + (a + 1) * c)) / a0;
  const b2 = (a * (a + 1 + (a - 1) * c - q)) / a0;
  const a1 = (2 * (a - 1 - (a + 1) * c)) / a0;
  const a2 = (a + 1 - (a - 1) * c - q) / a0;
  const x = recording.channels[0];
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const run = (from, to) => {
    for (let i = from; i < to; i++) {
      const out = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x[i];
      y2 = y1;
      y1 = out;
      y[i] = out;
    }
  };
  if (!isLooped(recording)) {
    run(0, x.length);
    return y;
  }
  // The loop is filtered again and again until its start follows from its end.
  run(0, loopStart);
  const rounds = Math.max(2, Math.ceil(200 / (loopEnd - loopStart)));
  for (let round = 0; round < rounds; round++) run(loopStart, loopEnd);
  run(loopEnd, x.length);
  return y;
}
/** Applies Tone to a recording and stores it at full scale again. lift: the gain that then gives its old loudness. */
function toned(recording, tone) {
  if (!tone) return { recording, lift: 1 };
  const before = recording.channels[0];
  const after = shelf(recording, tone > 0 ? tone * 0.12 : tone * 0.18);
  const peak = peakOf(after) / 0.98;
  const lift = peak * Math.min(4, levelOf(before) / (levelOf(after) || 1));
  return { recording: { ...recording, channels: [after.map((v) => v / peak)] }, lift };
}

/** Moves a map by whole octaves, so that every key plays what the key `octave` octaves above it played. The regions
 * that end up at the edges are extended, so no key goes silent. */
function moveRegions(zones, octave) {
  if (!octave) return zones;
  const all = zones.map((zone) => ({
    ...zone,
    lowMidi: zone.lowMidi - 12 * octave,
    highMidi: zone.highMidi - 12 * octave,
  }));
  const lowestOf = (list) => Math.min(...list.map((zone) => zone.lowMidi));
  const highestOf = (list) => Math.max(...list.map((zone) => zone.highMidi));
  let moved = all.filter((zone) => zone.highMidi > LOWEST_KEY + NO_KEY && zone.lowMidi < HIGHEST_KEY - NO_KEY);
  // A map of a few keys may have left the keyboard. Then its nearest region plays everywhere.
  if (!moved.length) {
    moved = all.filter((zone) => (octave > 0 ? zone.highMidi === highestOf(all) : zone.lowMidi === lowestOf(all)));
  }
  const lowest = lowestOf(moved);
  const highest = highestOf(moved);
  return moved.map((zone) => ({
    ...zone,
    lowMidi: zone.lowMidi === lowest ? LOWEST_KEY : zone.lowMidi,
    highMidi: zone.highMidi === highest ? HIGHEST_KEY : zone.highMidi,
  }));
}
/** A recording played `cents` higher at every key. Changing its rate, not its root, moves all its notes equally, also in
 * regions that follow the keyboard at another pace. */
const tuned = (recording, cents) => (cents ? { ...recording, rate: recording.rate * 2 ** (cents / 1200) } : recording);
/** Moves a recording's root with the map. A root has to stay within -24 to 150; the rate makes up for the rest. */
function moveRoot(recording, octave) {
  const root = recording.rootMidi - 12 * octave;
  const rootMidi = clamp(root, -24, 150);
  return tuned({ ...recording, rootMidi }, 100 * (rootMidi - root));
}

/** The patch with the whole-instrument controls applied. Settings left out are neutral; others are kept within `ranges`. */
export function shape(patch, settings) {
  const s = Object.fromEntries(
    Object.entries(neutral).map(([name, value]) => [name, clamp(settings?.[name] ?? value, ...ranges[name])]),
  );
  const octave = Math.round(s.octave);
  const made = patch.assets.map((recording) => toned(recording, s.tone));
  const assets = made.map(({ recording }) => tuned(moveRoot(recording, octave), s.cents));
  const zones = patch.zones.map((zone) => ({ ...zone, gain: zone.gain * made[zone.asset].lift }));
  // A brighter recording has higher peaks at the same loudness, so it needs more gain. Tone may take as much as the
  // loudest conversion gets from Volume.
  const loudest = (list) => Math.max(...list.map((zone) => zone.gain));
  const level = Math.min(amplitude(s.volume), (Math.max(LOUDEST_CONVERTED, loudest(patch.zones)) * amplitude(ranges.volume[1])) / loudest(zones));
  return {
    ...patch,
    assets,
    zones: moveRegions(zones, octave).map((zone) => ({
      ...zone,
      gain: Math.min(LOUDEST_GAIN, zone.gain * level),
      attack: Math.max(zone.attack, fadeInMs(s.attack)),
      release: ringMs(zone.release, s.release),
      ...(s.fade ? { hold: 0, sustain: 0, decay: s.fade * 1000 } : {}),
    })),
  };
}

const plays = (zone, key) => key >= zone.lowMidi && key < zone.highMidi;
/** The regions a key plays. Keys beyond the map count as its nearest end. */
function regionsAt(patch, key) {
  const lowest = Math.min(...patch.zones.map((zone) => zone.lowMidi));
  const highest = Math.max(...patch.zones.map((zone) => zone.highMidi));
  const inside = clamp(key, Math.ceil(lowest), Math.ceil(highest) - 1);
  return patch.zones.filter((zone) => plays(zone, inside));
}

/** The keys that change with a fix for `key`: level moves its region, and pitch moves every key that plays the same
 * recording, because the board's format cannot give one recording two tunings. */
export function keysFixedWith(patch, key) {
  const regions = regionsAt(patch, key);
  const recordings = new Set(regions.map((zone) => zone.asset));
  const keysOf = (zones) => Array.from({ length: 128 }, (_, k) => k).filter((k) => zones.some((zone) => plays(zone, k)));
  return { level: keysOf(regions), pitch: keysOf(patch.zones.filter((zone) => recordings.has(zone.asset))) };
}

/** The patch with single notes made louder (gainDb) or higher (cents). fixes: [{ key, gainDb, cents }] with keys of this
 * patch, before the Octave control. Fixes for the same region or recording add up. Gains may pass the format's limit here:
 * shape(), which comes next, may turn them down again, and then keeps to it. */
export function applyFixes(patch, fixes) {
  const gains = new Map();
  const cents = new Map();
  const addTo = (map, entry, value) => map.set(entry, (map.get(entry) ?? 0) + value);
  for (const fix of fixes ?? []) {
    const regions = regionsAt(patch, fix.key);
    for (const zone of regions) addTo(gains, zone, fix.gainDb ?? 0);
    for (const asset of new Set(regions.map((zone) => zone.asset))) addTo(cents, asset, fix.cents ?? 0);
  }
  return {
    ...patch,
    assets: patch.assets.map((recording, i) => tuned(recording, cents.get(i) ?? 0)),
    zones: patch.zones.map((zone) =>
      gains.get(zone) ? { ...zone, gain: zone.gain * amplitude(gains.get(zone)) } : zone,
    ),
  };
}
