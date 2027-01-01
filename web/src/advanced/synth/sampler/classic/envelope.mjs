// Fits the Classic's straight-line envelope to measured loudness.
import { STEP, loudest } from "./listen.mjs";
import { BOARD_RATE } from "./audio.mjs";

/** The board's output stage turns the mix up as envelopes fall, so a lone voice is louder than its
 * envelope: amplitude e leaves as e * (64 - 40 e) / 24. */
const boardGain = (e) => (e * (64 - 40 * e)) / 24;
const gainDb = Float32Array.from({ length: 1025 }, (_, i) => (i ? 20 * Math.log10(boardGain(i / 1024)) : -140));
export const gainDbAt = (level) => gainDb[Math.round(1024 * level)];

// Values tried, in milliseconds and as a share of full level.
const TIMES = [
  0, 4, 8, 15, 25, 40, 60, 90, 130, 190, 270, 380, 540, 760, 1070, 1500, 2100, 3000, 4200, 6000, 8500, 12000, 17000, 20000,
];
const LEVELS = [0, 0.01, 0.02, 0.035, 0.05, 0.07, 0.1, 0.14, 0.19, 0.25, 0.32, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const LONGEST = { attack: 10000, hold: 20000, decay: 20000, sustain: 1 };
const STAGES = ["decay", "sustain", "hold", "attack"];
// Each fit climbs from these places, given as positions in TIMES and a sustain level, and keeps the best.
const SEEDS = [
  { attack: 0, hold: 0, decay: 0, sustain: 1 }, // organ
  { attack: 0, hold: 0, decay: 15, sustain: 0 }, // pluck
  { attack: 0, hold: 9, decay: 12, sustain: 0.1 }, // ring, then fall
  { attack: 10, hold: 0, decay: 0, sustain: 1 }, // swell
];
const PLAIN = { attack: 0, hold: 0, decay: 0, sustain: 1 };

// Loudness steps to compare: the first quarter second closely, then to the end of a long note.
const POINTS = [...Array.from({ length: 25 }, (_, i) => i), ...Array.from({ length: 45 }, (_, i) => 26 + i * 6)];
const POINT_WEIGHTS = POINTS.map((point) => (point < 25 ? 0.4 / 25 : 0.6 / 45));
const QUICK = POINTS.map((_, i) => i).filter((i) => i % 3 === 1);
const ALL = POINTS.map((_, i) => i);
const FLOOR = -45; // dB below a note's top at which it no longer counts

/** The envelope's level `ms` after the key goes down. */
export function envelopeAt(env, ms) {
  if (ms < env.attack) return (ms + 2) / (env.attack + 2);
  ms -= env.attack;
  if (ms < env.hold) return 1;
  ms -= env.hold;
  return ms < env.decay ? 1 - ((1 - env.sustain) * ms) / env.decay : env.sustain;
}

/** One envelope and gain for several notes that share a recording.
 * notes: [{ want, raw }] loudness in dB per 10 ms step, of the source and of the bare recording.
 * Returns { env, error }, the error in dB; env.gain is in dB. quick looks at a third of the moments. */
export function fitEnvelope(notes, quick = false) {
  const looks = quick ? QUICK : ALL;
  const count = looks.length;
  const tops = notes.map((n) => n.want.reduce((a, b) => Math.max(a, b), -140));
  const peaks = notes.map((n) => n.raw.reduce((a, b) => Math.max(a, b), -140));
  const shape = new Float32Array(count);
  const gaps = new Float32Array(count * notes.length);
  const weights = new Float32Array(count * notes.length);

  /** Average audible error of an envelope in dB. Sets env.gain to the gain that suits it best. */
  const cost = (env) => {
    looks.forEach((look, i) => {
      shape[i] = gainDbAt(envelopeAt(env, POINTS[look] * STEP * 1000 + 5));
    });
    let sum = 0;
    let weight = 0;
    notes.forEach((note, k) => {
      for (let i = 0; i < count; i++) {
        const step = POINTS[looks[i]];
        const want = Math.max(FLOOR, note.want[step] - tops[k]);
        const got = note.raw[step] + shape[i] - tops[k];
        const at = k * count + i;
        gaps[at] = want - got;
        weights[at] = note.raw[step] < peaks[k] - 60 ? 0 : (POINT_WEIGHTS[looks[i]] * Math.max(0, want + 45)) / 45;
        sum += weights[at] * Math.max(-20, Math.min(20, gaps[at]));
        weight += weights[at];
      }
    });
    let gain = sum / (weight || 1);
    // Two rounds of favoring the gaps near the average bring it close to the median.
    for (let round = 0; round < 2; round++) {
      let s = 0;
      let w = 0;
      for (let at = 0; at < gaps.length; at++) {
        const near = weights[at] / (1 + Math.abs(gaps[at] - gain));
        s += near * gaps[at];
        w += near;
      }
      gain = s / (w || 1);
    }
    notes.forEach((_, k) => {
      gain = Math.min(gain, tops[k] - peaks[k] + 6);
    });
    let error = 0;
    let total = 0;
    notes.forEach((note, k) => {
      for (let i = 0; i < count; i++) {
        const want = Math.max(FLOOR, note.want[POINTS[looks[i]]] - tops[k]);
        const got = Math.max(-75, want - gaps[k * count + i] + gain);
        const audible = POINT_WEIGHTS[looks[i]] * Math.max(0, Math.min(1, (Math.max(want, got) + 45) / 45));
        error += audible * Math.min(30, Math.abs(want - got));
        total += audible;
      }
    });
    env.gain = gain;
    return total ? error / total : 0;
  };

  const fromPlaces = (p) => ({
    attack: Math.min(LONGEST.attack, TIMES[p.attack]),
    hold: TIMES[p.hold],
    decay: TIMES[p.decay],
    sustain: LEVELS[p.sustain],
  });
  let best;
  let least = Infinity;
  for (const seed of SEEDS) {
    const places = { ...seed, sustain: LEVELS.indexOf(seed.sustain) };
    let now = cost(fromPlaces(places));
    for (let round = 0; round < 6; round++) {
      const before = now;
      for (const stage of STAGES) {
        const last = (stage === "sustain" ? LEVELS : TIMES).length - 1;
        for (const jump of [-3, -1, 1, 3]) {
          // Keep going this way for as long as it helps.
          for (;;) {
            const next = { ...places, [stage]: places[stage] + jump };
            if (next[stage] < 0 || next[stage] > last) break;
            const error = cost(fromPlaces(next));
            if (error > now - 0.005) break;
            now = error;
            places[stage] = next[stage];
          }
        }
      }
      if (now > before - 0.02) break;
    }
    if (now < least) {
      least = now;
      best = fromPlaces(places);
    }
  }
  if (!quick) {
    // Between the values of the two lists.
    for (let round = 0, factor = 1.25; round < 4; round++, factor = Math.sqrt(factor)) {
      for (const stage of STAGES) {
        for (const scale of [factor, 1 / factor]) {
          const next = { ...best, [stage]: Math.min(LONGEST[stage], best[stage] * scale) };
          const error = cost(next);
          if (error < least) {
            least = error;
            best = next;
          }
        }
      }
    }
  }
  const plain = { ...PLAIN };
  if (cost(plain) < least + 0.1) best = plain;
  return { env: best, error: cost(best) };
}

/** Has an envelope end its fall at `level`, if it goes lower. Until then it stays as it is. */
export function stopFallingAt(env, level) {
  if (env.sustain >= level) return;
  env.decay *= (1 - level) / (1 - env.sustain);
  env.sustain = level;
}

const RELEASE_STEPS = 78; // 0.78 s after the key is let go
/** The release time in milliseconds that suits several notes sharing one envelope.
 * notes: [{ want, raw, step }], loudness in dB per 10 ms step, the key being let go at `step`. */
export function fitRelease(notes, env) {
  // Levels are compared as an ear hears them, averaged over about 50 ms.
  const smooth = (levelAt) =>
    Float32Array.from({ length: RELEASE_STEPS }, (_, i) => {
      let power = 0;
      for (let d = -2; d <= 2; d++) power += ((3 - Math.abs(d)) / 9) * 10 ** (levelAt(i + d) / 10);
      return 10 * Math.log10(power + 1e-15);
    });
  const sides = notes.map((note) => {
    const top = loudest(note.want);
    const from = envelopeAt(env, note.step * STEP * 1000);
    const last = note.want.length - 1;
    const offset = note.want[note.step - 2] - note.raw[note.step - 2] - gainDbAt(from);
    return { ...note, top, from, last, offset, heard: smooth((i) => note.want[Math.min(last, note.step + i)] - top) };
  });
  // Measured loudness averages three steps, so the release it is compared with must too.
  const falling = (from, ms, i) => {
    let power = 0;
    for (let t = i * 10 - 7.5; t < i * 10 + 20; t += 5) {
      power += 10 ** (gainDbAt(from * Math.max(0, Math.min(1, 1 - t / ms))) / 10) / 6;
    }
    return 10 * Math.log10(power + 1e-14);
  };
  let best = 4;
  let least = Infinity;
  for (let ms = 4; ms <= 20000; ms *= 1.19) {
    let error = 0;
    let total = 0;
    for (const { raw, step, last, offset, top, from, heard } of sides) {
      const got = smooth((i) => raw[Math.min(last, step + i)] + offset - top + falling(from, ms, i));
      for (let i = 0; i < RELEASE_STEPS; i++) {
        const a = Math.max(FLOOR, heard[i]);
        const b = Math.max(-70, got[i]);
        const audible = Math.max(0, Math.min(1, (Math.max(a, b) + 45) / 45));
        error += audible * Math.min(40, Math.abs(a - b));
        total += audible;
      }
    }
    if (total && error / total < least) {
      least = error / total;
      best = ms;
    }
  }
  return Math.round(best + Math.min(12, best * 0.1));
}

/** Loudest 300 ms of a note as the board plays it, in dB below full scale. x: its bare recording at the board's rate. */
export function heldLoudness(x, env) {
  const window = Math.round(0.3 * BOARD_RATE);
  const energy = new Float32Array(x.length);
  let sum = 0;
  let most = 0;
  for (let i = 0; i < x.length; i++) {
    const e = envelopeAt(env, i / (BOARD_RATE / 1000));
    energy[i] = ((x[i] * e * (64 - 40 * e)) / 24) ** 2;
    sum += energy[i];
    if (i >= window) sum -= energy[i - window];
    if (sum > most) most = sum;
  }
  return 10 * Math.log10(most / window + 1e-12);
}
