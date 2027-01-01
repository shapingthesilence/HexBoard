// For one stretch of keys: every sensible way to store its sound, with its size and how far off it would be.
// Nothing is built here. The result of each choice is predicted from measurements of the source.
import {
  BANDS, MOMENTS, PER_OCTAVE, STEP, STEPS,
  bandAt, bandHz, bandsAt, bandsOf, loudest, loudnessOf, profile, spectrumAt, toneGap, weight,
} from "./listen.mjs";
import { fitEnvelope } from "./envelope.mjs";
import { BOARD_RATE, board, makeLoop, unroll } from "./audio.mjs";
import { playableRange } from "../compact.mjs";

const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const sinc = (x) => (x < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** The most samples one recording may have; the board counts them in 16 bits. */
const LONGEST_FRAMES = 65000;
// Seconds of a recording to keep before its loop, and lengths of the loop.
const STARTS = [0.02, 0.05, 0.1, 0.18, 0.3, 0.5, 0.8, 1.25, 1.9, 2.7];
const LOOPS = [0.05, 0.12, 0.3, 0.7, 1.2];
/** Shares of the recording's own sample rate. */
const RATES = [1, 0.8, 0.63, 0.5, 0.4, 0.315, 0.25, 0.2];
/** Seconds over which a recording that is cut short fades out. */
const CUT_FADE = 0.015;
/** Moments from here on count as the later part of a note. */
const LATER = 7;

/** How many times as fast as recorded a material plays at `key`. */
export const pace = (material, key) => 2 ** (((key - material.root) * material.track) / 12);

/** What keeping a recording at `rate` does to each band: lost above half the rate, and mirrored faintly there by linear interpolation. */
export function mirror(rate) {
  return Array.from({ length: BANDS }, (_, band) => {
    const hz = bandHz(band);
    const image = rate - hz;
    return hz < 0.47 * rate ? { to: bandAt(image), gain: (sinc(image / rate) / sinc(hz / rate)) ** 4 } : null;
  });
}

// The result of heard(), reused because it is called for every choice.
const row = new Float64Array(BANDS);
function addToRow(place, power) {
  const band = Math.floor(place);
  const part = place - band;
  if (band >= 0 && band < BANDS) row[band] += power * (1 - part);
  if (band >= -1 && band < BANDS - 1) row[band + 1] += power * part;
}
/** Band powers of a recording so kept, played `shift` bands higher. The returned array is valid until the next call. */
export function heard(source, mirrors, shift) {
  row.fill(0);
  for (let band = 0; band < BANDS; band++) {
    if (!mirrors[band]) continue;
    const power = source[band] / weight[band];
    addToRow(band + shift, power);
    addToRow(mirrors[band].to + shift, power * mirrors[band].gain);
  }
  for (let band = 0; band < BANDS; band++) row[band] *= weight[band];
  return row;
}

/** A material as the board plays it `ratio` times as fast: its bands and loudness, each worked out when first needed. */
function atRatio(material, ratio) {
  if (ratio === 1 && material.rate === BOARD_RATE) return material;
  const known = (material.ratios ??= new Map());
  if (!known.has(ratio)) {
    let x;
    let bands;
    let loud;
    const play = () => (x ??= board(material.x, material.loop, (material.rate * ratio) / BOARD_RATE, 4 * BOARD_RATE));
    known.set(ratio, {
      get bands() {
        return (bands ??= bandsOf(play(), play(), BOARD_RATE));
      },
      get loud() {
        return (loud ??= loudnessOf(play(), play(), BOARD_RATE));
      },
    });
  }
  return known.get(ratio);
}

/** Seconds into the recording until which a plan plays it unchanged. */
const intactUntil = (plan) => plan.start - (plan.length || plan.whole ? 0 : CUT_FADE);

/** A material's loudness per 10 ms step without an envelope, cut or looped as planned. */
export function bareLoudness(material, plan, ratio) {
  const { loud } = atRatio(material, ratio);
  if (plan.exact) return loud;
  const out = loud.slice();
  const from = Math.ceil(intactUntil(plan) / ratio / STEP);
  if (from < STEPS) out.fill(plan.length ? levelAt(loud, plan.start / ratio, plan.length / ratio).level : -140, from);
  return out;
}

/** The level of a stretch in dB, and its slope in dB per second, from a straight line through its loudness. */
function levelAt(loud, start, length) {
  const first = clamp(Math.floor(start / STEP), 0, 398);
  const last = clamp(Math.ceil((start + length) / STEP), first + 1, 399);
  const from = Math.max(0, first - 4);
  const to = Math.min(399, Math.max(last, first + 40));
  let n = 0;
  let sx = 0;
  let sy = 0;
  let xx = 0;
  let xy = 0;
  for (let s = from; s < to; s++) {
    n++;
    sx += s;
    sy += loud[s];
    xx += s * s;
    xy += s * loud[s];
  }
  const slope = clamp((n * xy - sx * sy) / (n * xx - sx * sx || 1), -2, 2);
  const middle = (sy - slope * sx) / n;
  return { level: middle + slope * first, slope: slope / STEP };
}

/** A small copy of a material. About 10 kHz is enough to judge loops by. */
function coarse(material) {
  const every = Math.max(1, Math.round(material.rate / 10000));
  const source = material.loop ? unroll(material.x, ...material.loop, Math.ceil(3.4 * material.rate)) : material.x;
  const x = new Float32Array(Math.floor(source.length / every));
  for (let i = 0; i < x.length; i++) {
    let sum = 0;
    for (let j = 0; j < every; j++) sum += source[i * every + j];
    x[i] = sum / every;
  }
  return { x, rate: material.rate / every };
}

/** The ways to cut or loop a material: { start, length } in seconds, where length 0 means no loop.
 * exact keeps the material and its own loop; whole keeps all of it, without a loop. */
function plansFor(material, sustain) {
  const { loud, rate, loop } = material;
  const top = loudest(loud);
  let lastAudible = STEPS - 1;
  while (lastAudible > 4 && loud[lastAudible] < top - 55) lastAudible--;
  const full = loop ? 4 : Math.min(material.x.length / rate, (lastAudible + 4) * STEP);
  const plans = [];
  if (loop) {
    const start = loop[0] / rate;
    const length = (loop[1] - loop[0]) / rate;
    plans.push({ start, length, exact: true, ...levelAt(loud, Math.min(start, 3.9), Math.min(length, 4)) });
  } else plans.push({ start: full, length: 0, whole: true });
  for (const start of STARTS) {
    if (start >= full * 0.9) continue;
    if (!loop) plans.push({ start, length: 0 });
    for (const length of LOOPS) {
      if (length < start * 2.5 && start + length < Math.min(full, 3.2)) {
        plans.push({ start, length, ...levelAt(loud, start, length) });
      }
    }
  }
  if (!sustain) return plans;
  // A note that never ends needs a loop, taken while the sound is still strong.
  const looped = plans.filter((plan) => plan.length);
  const strong = looped.filter(
    (plan) => loud[Math.min(STEPS - 1, Math.floor((plan.start + plan.length) / STEP))] > top - 18,
  );
  return strong.length ? strong : looped.length ? looped.slice(0, 1) : plans;
}

/** The ways to store one of `materials` for a stretch of keys, smallest first, each better than the last.
 * probes: [{ key, note }], the keys to judge by and what they should sound like.
 * Returns options { material, rate, start, length, exact, whole, slope, frames, error }. */
export function menu(materials, probes, sustain) {
  const options = [];
  const canPlay = (material) => {
    const [lowest, highest] = playableRange({ rate: material.rate, rootMidi: material.root }, material.track);
    return probes.every(({ key }) => key > lowest && key < highest);
  };
  const playable = materials.filter(canPlay);
  for (const material of playable.length ? playable : materials) addOptions(options, material, probes, sustain);
  options.sort((a, b) => a.frames - b.frames || a.error - b.error);
  const better = [];
  for (const option of options) if (!better.length || option.error < better.at(-1).error - 0.002) better.push(option);
  return better;
}

function addOptions(options, material, probes, sustain) {
  const ratios = probes.map((probe) => pace(material, probe.key));
  const plans = plansFor(material, sustain);
  const rates = RATES.map((share) => share * material.rate).filter((rate) => rate >= 4000 || rate === material.rate);
  const sounds = ratios.map((ratio) => atRatio(material, ratio).bands);
  const mirrors = ratios.map((ratio) => rates.map((rate) => mirror(rate * ratio)));
  const small = coarse(material);
  // How much the tone still changes between 0.34 and 1.6 s. A short loop stops or repeats a living sound.
  const life = MOMENTS.reduce(
    (sum, _, m) => (m > 7 && m < 13 ? sum + toneGap(profile(material.bands, m), bandsAt(material.bands, m + 1)) / 5 : sum),
    0,
  );

  /** Band powers of the material at any time, for probe k. */
  const bandsAtTime = (k, t) => {
    let m = 0;
    while (m < MOMENTS.length - 2 && MOMENTS[m + 1] < t) m++;
    const part = clamp((t - MOMENTS[m]) / (MOMENTS[m + 1] - MOMENTS[m]), 0, 1);
    return Float64Array.from(
      { length: BANDS },
      (_, b) => sounds[k][m * BANDS + b] * (1 - part) + sounds[k][(m + 1) * BANDS + b] * part,
    );
  };
  /** Builds the plan's loop on the small copy. Returns how that loop sounds to each probe, and what it costs:
   * joining it may cancel some partials, and rough joins are heard. */
  const tryLoop = (plan) => {
    const made = makeLoop(
      small.x,
      Math.round(plan.start * small.rate),
      Math.round(plan.length * small.rate),
      plan.slope / small.rate,
      small.rate,
    );
    const center = plan.start + 0.1;
    const x = unroll(made.x, made.loopStart, made.loopEnd, Math.ceil((center + 0.25 + plan.length) * small.rate));
    const loopSounds = ratios.map((ratio, k) => {
      const rate = small.rate * ratio;
      const got = spectrumAt(x, (center + plan.length) / ratio, rate);
      const had = spectrumAt(small.x, center / ratio, rate);
      const scale = got.reduce((a, b) => a + b) / (had.reduce((a, b) => a + b) || 1);
      const highest = bandAt(rate * 0.32); // the small copy says nothing above this
      return bandsAtTime(k, (plan.start + 0.15) / ratio).map(
        (power, b) => power * (b < highest ? clamp(got[b] / (had[b] || 1e-14), scale / 30, scale * 30) : scale),
      );
    });
    return { loopSounds, loopCost: 0.03 + 0.1 * (1 - made.match) + 0.04 * life * Math.max(0.1, 1 - plan.length) };
  };
  const gaps = new Map();
  /** Tone difference for probe k at moment m, kept at rates[r]: from the recording itself, or from the loop of plans[p]. */
  const gap = (k, m, r, p, loopSounds) => {
    const id = `${k} ${m} ${r} ${loopSounds ? p : "unchanged"}`;
    let value = gaps.get(id);
    if (value === undefined) {
      const source = loopSounds ? loopSounds[k] : bandsAt(sounds[k], m);
      value = toneGap(probes[k].note.tone[m], heard(source, mirrors[k][r], 0));
      gaps.set(id, value);
    }
    return value;
  };

  const fits = new Map();
  /** How far the best envelope stays from the source's loudness, in dB. Loops of any length with the same start share it. */
  const loudnessGap = (plan) => {
    const id = `${plan.start} ${plan.length ? "loop" : "cut"} ${!!plan.exact}`;
    if (!fits.has(id)) {
      const total = probes.reduce((sum, probe, k) => {
        const raw = bareLoudness(material, plan, ratios[k]);
        return sum + fitEnvelope([{ want: probe.note.loud, raw }], true).error / probes.length;
      }, 0);
      fits.set(id, total);
    }
    return fits.get(id);
  };

  plans.forEach((plan, p) => {
    const fit = loudnessGap(plan);
    const { loopSounds, loopCost } = plan.length && !plan.exact ? tryLoop(plan) : { loopCost: 0 };
    rates.forEach((rate, r) => {
      const frames = Math.ceil((plan.start + plan.length) * rate) + 3;
      if (frames > LONGEST_FRAMES || (plan.length && plan.length * rate < 8)) return;
      let tone = 0;
      probes.forEach((probe, k) => {
        const top = loudest(probe.note.loud);
        let early = 0;
        let earlyWeight = 0;
        let late = 0;
        let lateWeight = 0;
        MOMENTS.forEach((t, m) => {
          if (m >= LATER && m % 2) return;
          const audible = clamp((probe.note.loud[Math.floor(t / STEP)] - top + 45) / 20, 0, 1);
          if (!audible) return;
          const ended = t * ratios[k] > intactUntil(plan) && !plan.exact;
          // Silence where the source still sounds counts as 12 dB off.
          const off = !ended ? gap(k, m, r) : plan.length ? gap(k, m, r, p, loopSounds) : 12;
          if (m < LATER) {
            early += audible * off;
            earlyWeight += audible;
          } else {
            late += audible * off;
            lateWeight += audible;
          }
        });
        const beyondHalf = (sum, count, scale) => (count ? Math.max(0, sum / count - 0.5) / scale : 0);
        tone += (beyondHalf(early, earlyWeight, 11) + beyondHalf(late, lateWeight, 9)) / probes.length;
      });
      const loudnessCost = sustain ? 0 : Math.max(0, fit - 0.4) / 4;
      options.push({ material, rate, ...plan, frames, error: tone + loudnessCost + loopCost + material.cost });
    });
  });
}

/** Shares `budget` samples between several menus so that the weighted error is least, or returns null if they cannot fit. */
export function share(menus, weights, budget) {
  // At a given price per sample, each menu has one best choice. Find the lowest price that fits the budget.
  const pick = (price) =>
    menus.map((list, i) =>
      list.reduce((a, b) =>
        b.error * weights[i] + price * b.frames < a.error * weights[i] + price * a.frames ? b : a,
      ),
    );
  const size = (choice) => choice.reduce((sum, option) => sum + option.frames, 0);
  let low = 1e-9;
  let high = 1;
  let chosen = pick(low);
  if (size(chosen) > budget) {
    if (size(pick(high)) > budget) return null;
    for (let i = 0; i < 40; i++) {
      const price = Math.sqrt(low * high);
      if (size(pick(price)) <= budget) high = price;
      else low = price;
    }
    chosen = pick(high);
  }
  // Spend what is left on single improvements.
  let left = budget - size(chosen);
  for (let improved = true; improved; ) {
    improved = false;
    menus.forEach((list, i) => {
      const better = list.filter((o) => o.error < chosen[i].error && o.frames - chosen[i].frames <= left).at(-1);
      if (!better) return;
      left -= better.frames - chosen[i].frames;
      chosen[i] = better;
      improved = true;
    });
  }
  return { chosen, error: chosen.reduce((sum, option, i) => sum + option.error * weights[i], 0) };
}
