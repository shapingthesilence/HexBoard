// Plays one sound through the SoundFont synthesizer and finds the recordings behind it.
import { SpessaSynthProcessor, SpessaLog, GeneratorTypes as G } from "spessasynth_core";
import { mappedSoundFont } from "../import.mjs";
import { BANDS, MOMENTS, bandsAt, listen, profile, toneGap } from "./listen.mjs";
import { BOARD_RATE, unroll } from "./audio.mjs";

/** Seconds a note is held, and listened to after the key is let go. */
export const HOLD = 3.2;
const TAIL = 0.8;
const BLOCK = 128; // samples the synthesizer renders at a time
const OFF = -12000; // an envelope time of nothing, in the SoundFont's units
const LOUDNESS_ENVELOPE = [
  G.delayVolEnv, G.attackVolEnv, G.holdVolEnv, G.decayVolEnv, G.sustainVolEnv, G.keyNumToVolEnvHold, G.keyNumToVolEnvDecay,
];
/** What is left of a recording's level when the synthesizer plays it at full strength, without attenuation. */
const SYNTH_GAIN = 0.362;
/** GS keeps its sound effects at this drum program. Its keys are not the usual drums. */
const EFFECTS_PROGRAM = 56;

/** A map of recordings as a bank with one preset. The synthesizer applies 0.4 of an attenuation, hence the power. */
const loudestGain = (patch) => Math.max(...patch.zones.map((zone) => zone.gain ?? 1));
function bankFrom(patch) {
  const top = loudestGain(patch);
  return mappedSoundFont({
    ...patch,
    zones: patch.zones.map((zone) => ({ ...zone, gain: ((zone.gain ?? 1) / top) ** 2.5 })),
  });
}

/** Whether two channels differ in more than level. */
function isStereo(l, r) {
  let ll = 0;
  let rr = 0;
  let lr = 0;
  for (let i = 0; i < l.length; i++) {
    ll += l[i] * l[i];
    rr += r[i] * r[i];
    lr += l[i] * r[i];
  }
  return ll * rr > 0 && lr < 0.999 * Math.sqrt(ll * rr);
}

/** Mono without the hollow sound of a mix whose sides cancel: middle, left or right, whichever is closest
 * to both sides together. sound: what both sides together sound like. */
function toMono(l, r, rate, sound) {
  let same = true;
  for (let i = 0; i < l.length && same; i += 37) same = Math.abs(l[i] - r[i]) <= 1e-5;
  if (same) return l;
  let best;
  let least = Infinity;
  const middle = Float32Array.from(l, (v, i) => (v + r[i]) / 2);
  for (const x of [middle, l, r]) {
    const got = listen(x, x, rate);
    let error = best ? 0.15 : 0; // the middle wins unless a side is clearly better
    for (let m = 1; m < MOMENTS.length; m += 2) error += toneGap(profile(sound.bands, m), bandsAt(got.bands, m)) / 7;
    for (let i = 0; i < 150; i++) {
      error += Math.min(20, Math.abs(Math.max(-60, sound.loud[i]) - Math.max(-60, got.loud[i]))) / 1500;
    }
    if (error < least) {
      least = error;
      best = x;
    }
  }
  let want = 0;
  let got = 0;
  for (let i = 0; i < l.length; i++) {
    want += (l[i] ** 2 + r[i] ** 2) / 2;
    got += best[i] ** 2;
  }
  const gain = Math.sqrt(want / (got || 1));
  return best.map((v) => v * gain);
}

/** The synthesizer's low-pass, applied to a looped recording until the loop repeats exactly. */
function lowpass(x, loop, rate, hz, q) {
  let input = x;
  if (loop) {
    const length = loop[1] - loop[0];
    input = unroll(x, loop[0], loop[1], x.length + Math.ceil((0.05 * rate) / length + 1) * length);
  }
  const w = 2 * Math.PI * Math.min(0.49, hz / rate);
  const s = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + s;
  const b = (1 - c) / 2 / a0;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - s) / a0;
  const y = new Float32Array(input.length);
  for (let i = 0; i < y.length; i++) {
    y[i] =
      b * (input[i] + 2 * (input[i - 1] ?? 0) + (input[i - 2] ?? 0)) - a1 * (y[i - 1] ?? 0) - a2 * (y[i - 2] ?? 0);
  }
  return y;
}

/** Where a voice reads its sample: start and end, loop from start (or null), its rate with tuning, and root key. */
function readingOf({ sample, generators: g }) {
  const place = (fine, coarse) => g[fine] + 32768 * g[coarse];
  const length = sample.getAudioData().length;
  const mode = g[G.sampleModes] & 3;
  const start = place(G.startAddrsOffset, G.startAddrsCoarseOffset);
  const end = length + place(G.endAddrOffset, G.endAddrsCoarseOffset);
  const loop =
    mode === 1 || mode === 3
      ? [
          sample.loopStart + place(G.startloopAddrsOffset, G.startloopAddrsCoarseOffset) - start,
          sample.loopEnd + place(G.endloopAddrsOffset, G.endloopAddrsCoarseOffset) - start,
        ]
      : null;
  const rate = sample.sampleRate * 2 ** ((g[G.coarseTune] * 100 + g[G.fineTune] + sample.pitchCorrection) / 1200);
  return { length, start, end, loop, rate, root: rootOf({ sample, generators: g }) };
}
const rootOf = ({ sample, generators: g }) => (g[G.overridingRootKey] >= 0 ? g[G.overridingRootKey] : sample.originalKey);
const cutoffOf = (g) => 8.176 * 2 ** (g[G.initialFilterFc] / 1200);

/** Two voices that differ only in their sample and perhaps their place from left to right. */
function areAlike(a, b) {
  const p = a.sample;
  const q = b.sample;
  return (
    p !== q &&
    q.sampleRate === p.sampleRate &&
    q.loopStart === p.loopStart &&
    q.loopEnd === p.loopEnd &&
    q.getAudioData().length === p.getAudioData().length &&
    b.generators.every((value, i) => value === a.generators[i] || i === G.pan)
  );
}

/** The left and right side of one recording. */
const areSides = (a, b) => a.generators[G.pan] !== b.generators[G.pan] && areAlike(a, b);

/** For each of a bank's samples the first one equal to it. A map of recordings has a copy for every region. */
function firstEqual(samples) {
  const isEqual = (a, b) => {
    if (a.sampleRate !== b.sampleRate || a.originalKey !== b.originalKey || a.pitchCorrection !== b.pitchCorrection) return false;
    if (a.loopStart !== b.loopStart || a.loopEnd !== b.loopEnd) return false;
    const x = a.getAudioData();
    const y = b.getAudioData();
    return x.length === y.length && x.every((v, i) => v === y[i]);
  };
  return samples.map((sample) => samples.findIndex((other) => other === sample || isEqual(other, sample)));
}

// Above this the filter is not heard, and a recording can be kept as it is.
const OPEN_FILTER = 15000;
const filterMoves = (g) => Math.abs(g[G.modEnvToFilterFc]) > 300 || Math.abs(g[G.modLfoToFilterFc]) > 300;
const vibrates = (g) => Math.abs(g[G.modLfoToPitch]) + Math.abs(g[G.vibLfoToPitch]) > 8; // cents
const pitchSlides = (g) => Math.abs(g[G.modEnvToPitch]) > 20; // cents
const pulses = (g) => Math.abs(g[G.modLfoToVolume]) > 10; // tenths of a dB

/** source: { bank, presetId } for a SoundFont or DLS, or { patch, drums? } for a map of recordings. */
export async function openSource({ bank, presetId, patch, drums }) {
  SpessaLog.setLogLevel(false, false, false);
  if (patch) {
    bank = bankFrom(patch);
    presetId = 0;
  }
  const preset = bank.presets[presetId];
  const synth = new SpessaSynthProcessor(BOARD_RATE, { effectsEnabled: false, eventsEnabled: false, maxBufferSize: BLOCK });
  await synth.ready;

  /** What the preset plays for a key, at the nearest strength that plays anything. */
  const voices = (key, strength) => {
    for (const v of [strength, 127, 100, 64, 30, 1]) {
      const found = preset.getVoiceParameters(key, v);
      if (found.length) return found;
    }
    return [];
  };
  const equal = patch && firstEqual(bank.samples);
  const sampleId = (voice) => {
    const index = bank.samples.indexOf(voice.sample);
    return equal ? equal[index] : index;
  };
  const samplesOf = (list) => list.map(sampleId).join();
  const settingsOf = (list) => list.map((voice) => sampleId(voice) + ":" + voice.generators.join()).join("|");
  const keys = Array.from({ length: 128 }, (_, key) => key).filter((key) => voices(key, 127).length);
  if (!keys.length) throw Error("This sound has no notes to play.");
  // Keys always play at 127, but a layer kept for the very hardest hits is not the preset's usual sound.
  const middle = keys[keys.length >> 1];
  const velocity = settingsOf(voices(middle, 100)) !== settingsOf(voices(middle, 127)) ? 100 : 127;

  // The preset as it is, and with its loudness envelopes switched off.
  const playing = (change) =>
    Object.create(preset, { getVoiceParameters: { value: (key, v) => voices(key, v).map(change) } });
  const whole = playing((voice) => voice);
  const steady = playing((voice) => {
    const g = voice.generators.slice();
    g[G.delayVolEnv] = g[G.attackVolEnv] = g[G.holdVolEnv] = g[G.decayVolEnv] = OFF;
    g[G.sustainVolEnv] = 0;
    return { ...voice, generators: g };
  });
  // Never destroy the synthesizer: that would empty the bank, which belongs to the caller.
  const render = (key, hold, tail, sound) => {
    const count = Math.round(BOARD_RATE * (hold + tail));
    const release = Math.round((BOARD_RATE * hold) / BLOCK) * BLOCK;
    const l = new Float32Array(count);
    const r = new Float32Array(count);
    synth.stopAll(true);
    synth.clearCache();
    synth.midiChannels[0].preset = sound;
    synth.noteOn(0, key, velocity);
    for (let at = 0; at < count; at += BLOCK) {
      if (at === release) synth.noteOff(0, key);
      synth.process(l, r, at, Math.min(BLOCK, count - at));
    }
    // Played many octaves too fast, a recording can leave the synthesizer without a number.
    for (const side of [l, r]) for (let i = 0; i < count; i++) if (!Number.isFinite(side[i])) side[i] = 0;
    return { l, r };
  };

  const cache = new Map();
  const once = (name, make) => {
    if (!cache.has(name)) cache.set(name, make());
    return cache.get(name);
  };

  /** One voice, or two alike such as the sides of a stereo recording, as an unrendered material. Nothing when
   * the synthesizer does more to it than a fixed filter. */
  const original = (list) => {
    const g = list[0].generators;
    if (list.length > 2 || (list.length === 2 && !areAlike(list[0], list[1]))) return;
    if (pitchSlides(g) || filterMoves(g) || g[G.keyNum] >= 0) return;
    if (g[G.scaleTuning] < 0 || g[G.scaleTuning] > 200) return; // The board follows the keys at up to twice the usual pace.
    const { length, start, end, loop: recordedLoop, rate, root } = readingOf(list[0]);
    let loop = recordedLoop;
    if (!(start >= 0 && end <= length && end - start > 3)) return;
    if (loop && !(loop[0] >= 0 && loop[1] <= end - start && loop[1] - loop[0] > 3)) return;
    const cut = list.map((voice) => voice.sample.getAudioData().slice(start, loop ? start + loop[1] : end));
    const filtered = cutoffOf(g) < OPEN_FILTER;
    const resonance = 10 ** ((g[G.initialFilterQ] / 10 - 3.01) / 20);
    const sides = filtered ? cut.map((side) => lowpass(side, loop, rate, cutoffOf(g), resonance)) : cut;
    if (filtered && loop) {
      // Filtering needed more rounds of the loop, so it now lies later.
      const shift = sides[0].length - cut[0].length;
      loop = [loop[0] + shift, loop[1] + shift];
    }
    const long = Math.ceil(rate * 4.2 * 2);
    const lasting = (x) => (loop ? unroll(x, ...loop, Math.max(x.length, long)) : x);
    const hear = (l, r) => listen(lasting(l), lasting(r), rate);
    const x = sides.length > 1 ? toMono(sides[0], sides[1], rate, hear(...sides)) : sides[0];
    return {
      kind: "original",
      x,
      loop,
      rate,
      root,
      track: g[G.scaleTuning] / 100,
      stereo: sides.length > 1 && areSides(list[0], list[1]) && isStereo(sides[0], sides[1]),
      ...hear(x, x),
      cost: vibrates(g) ? 0.05 : 0,
    };
  };

  const source = {
    name: preset.name,
    keys,
    /** How many times as loud the source's own player is as the notes rendered here. For a SoundFont it is this one. */
    playerGain: patch ? loudestGain(patch) / SYNTH_GAIN : 1,
    drums: patch ? !!drums : preset.isDrum,
    /** Whether the keys follow the General MIDI list of drums. */
    standardDrums: !patch && preset.isDrum && preset.program !== EFFECTS_PROGRAM,
    velocity,
    /** The samples behind a key. Keys with equal samples play the same recordings. */
    sign: (key) => samplesOf(voices(key, velocity)),
    /** The same, with every setting. */
    exact: (key) => once("exact" + key, () => settingsOf(voices(key, velocity))),
    roots: (key) => voices(key, velocity).map(rootOf),
    /** Semitones, comparable between keys that play the same recording. */
    pitch: (key) => {
      const [voice] = voices(key, velocity);
      const g = voice.generators;
      const played = g[G.keyNum] >= 0 ? g[G.keyNum] : key;
      return ((played - rootOf(voice)) * g[G.scaleTuning]) / 100 + g[G.coarseTune] + g[G.fineTune] / 100;
    },
    /** The whole note, held 3.2 s: what the conversion should sound like. */
    note: (key) =>
      once("note" + key, () => {
        const { l, r } = render(key, HOLD, TAIL, whole);
        const sound = listen(l, r, BOARD_RATE);
        return { l, r, held: Math.round(HOLD * BOARD_RATE), ...sound, tone: MOMENTS.map((_, m) => profile(sound.bands, m)) };
      }),
    /** Loudness after a short press. */
    short: (key) =>
      once("short" + key, () => {
        const { l, r } = render(key, 0.3, TAIL, whole);
        return listen(l, r, BOARD_RATE).loud;
      }),
    /** Recordings to start from: the untouched original when one is behind this key, and the played note,
     * with and without its envelope. */
    materials: (key) =>
      once("material" + key, () => {
        const list = voices(key, velocity);
        const g = list[0].generators;
        const note = source.note(key);
        const materials = [];
        const untouched = original(list);
        if (untouched) materials.push(untouched);
        const add = (kind, l, r, sound) =>
          materials.push({
            kind,
            x: toMono(l, r, BOARD_RATE, sound),
            rate: BOARD_RATE,
            root: key,
            track: 1,
            stereo: isStereo(l, r),
            cost: 0.05,
            bands: sound.bands,
            loud: sound.loud,
          });
        const oneEnvelope = list.every((voice) => LOUDNESS_ENVELOPE.every((k) => voice.generators[k] === g[k]));
        const moving = g[G.attackVolEnv] > -7000 || (g[G.sustainVolEnv] > 10 && g[G.decayVolEnv] > -11000);
        if (!untouched && oneEnvelope && moving) {
          const { l, r } = render(key, HOLD, 0, steady);
          add("steady", l, r, listen(l, r, BOARD_RATE));
        }
        add("played", note.l.subarray(0, note.held), note.r.subarray(0, note.held), note);
        return materials;
      }),

    // Facts for the notes on what a conversion changed.
    /** The recordings heard together at a key. The two sides of a stereo recording count as one. */
    recordings: (key) => {
      const list = voices(key, velocity);
      return list.filter((voice, i) => !list.slice(0, i).some((other) => areSides(other, voice))).map(sampleId);
    },
    /** How many different recordings a key has for different strengths, and whether the hardest of them is the one used. */
    strengths: (key) => {
      const found = new Set();
      for (let v = 1; v <= 127; v++) found.add(samplesOf(preset.getVoiceParameters(key, v)));
      found.delete("");
      return { layers: found.size, hardest: samplesOf(voices(key, 127)) === samplesOf(voices(key, velocity)) };
    },
    /** Seconds of recorded sound behind a key, up to the end of its loop if it has one. */
    seconds: (key) =>
      Math.max(
        ...voices(key, velocity).map((voice) => {
          const { start, end, loop, rate, root } = readingOf(voice);
          const g = voice.generators;
          const played = g[G.keyNum] >= 0 ? g[G.keyNum] : key;
          return (loop ? loop[1] : end - start) / rate / 2 ** (((played - root) * g[G.scaleTuning]) / 1200);
        }),
      ),
    /** The highest frequency in Hz that the recordings behind a key can hold as it plays them. */
    highest: (key) =>
      Math.max(
        ...voices(key, velocity).map((voice) => {
          const { rate, root } = readingOf(voice);
          const g = voice.generators;
          const played = g[G.keyNum] >= 0 ? g[G.keyNum] : key;
          return 0.47 * rate * 2 ** (((played - root) * g[G.scaleTuning]) / 1200);
        }),
      ),
    /** dB below its top at which a held note goes on for ever, or Infinity when it ends. */
    lasting: (key) =>
      Math.min(
        ...voices(key, velocity).map((voice) => (readingOf(voice).loop ? voice.generators[G.sustainVolEnv] / 10 : Infinity)),
      ),
    looped: (key) => voices(key, velocity).some((voice) => readingOf(voice).loop),
    filterMoves: (key) => voices(key, velocity).some((voice) => filterMoves(voice.generators)),
    /** Vibrato, tremolo or sliding pitch. */
    moving: (key) => voices(key, velocity).some(({ generators: g }) => vibrates(g) || pitchSlides(g) || pulses(g)),
    sampleName: (key) => voices(key, velocity)[0].sample.name?.trim() ?? "",
  };
  return source;
}
