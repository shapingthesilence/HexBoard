// Cutting, looping and resampling one mono recording.
/** Samples per second the board plays. */
export const BOARD_RATE = 40690;
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

/** Band-limited reading of x, `step` samples apart. The board reads with linear interpolation,
 * which dulls the top, so `lift` raises it here to match. */
export function resample(x, step, count, lift) {
  const cut = 0.47 / Math.max(1, step);
  const reach = 16 * Math.max(1, step);
  const out = new Float32Array(count);
  for (let n = 0; n < count; n++) {
    const center = n * step;
    const from = Math.max(0, Math.ceil(center - reach));
    const to = Math.min(x.length - 1, Math.floor(center + reach));
    let sum = 0;
    for (let i = from; i <= to; i++) {
      const d = i - center;
      const a = 2 * Math.PI * cut * d;
      const window = Math.cos((Math.PI * d) / reach / 2);
      sum += x[i] * (Math.abs(a) < 1e-9 ? 1 : Math.sin(a) / a) * window * window;
    }
    out[n] = 2 * cut * sum;
  }
  if (!lift) return out;
  const lifted = out.slice();
  const k = 0.11;
  for (let n = 1; n < count - 1; n++) lifted[n] = out[n] * (1 + 2 * k) - k * (out[n - 1] + out[n + 1]);
  return lifted;
}

/** Finds the loop length near `length` whose end best continues into its start, for a loop starting at `start`. */
export function findLoop(x, start, length, rate) {
  const fade = Math.min(length, start, 6000);
  const skip = Math.max(1, Math.round(fade / 300));
  const shortest = Math.max(32, Math.ceil(length * 0.72), length - Math.round(0.07 * rate));
  /** How alike the sound before the loop's start and before its end are, from -1 to 1. */
  const likeness = (candidate, every) => {
    let xy = 0;
    let xx = 1e-9;
    let yy = 1e-9;
    for (let i = -fade; i < 0; i += every) {
      const a = x[start + i];
      const b = x[start + candidate + i];
      xy += a * b;
      xx += a * a;
      yy += b * b;
    }
    return xy / Math.sqrt(xx * yy);
  };
  // First roughly over the whole range, then sample by sample around the best.
  let best = length;
  let top = -2;
  const jump = Math.max(1, Math.ceil((length - shortest) / 500));
  for (let candidate = shortest; candidate <= length; candidate += jump) {
    const match = likeness(candidate, skip);
    if (match > top) {
      top = match;
      best = candidate;
    }
  }
  const middle = best;
  top = -2;
  for (let candidate = Math.max(shortest, middle - jump); candidate <= Math.min(length, middle + jump); candidate++) {
    const match = likeness(candidate, 1);
    if (match > top) {
      top = match;
      best = candidate;
    }
  }
  return { length: best, fade, match: top };
}

/** The recording up to the end of a seamless, level loop. slope: dB per sample by which the recording
 * changes there, undone inside the loop so that repeating it does not pump. */
export function makeLoop(x, start, length, slope, rate) {
  const lead = Math.min(length, start);
  const level = x.slice(start - lead, start + length);
  const perSample = 10 ** (-slope / 20);
  let gain = perSample ** -lead;
  for (let i = 0; i < level.length; i++) {
    level[i] *= gain;
    gain *= perSample;
  }
  const found = findLoop(level, lead, length, rate);
  const loopLength = found.length;
  const out = x.slice(0, start + loopLength);
  out.set(level.subarray(lead, lead + loopLength), start);
  // Fade the loop's end into the sound before its start. The divisor keeps the level where the two do not match.
  const match = clamp(found.match, 0, 1);
  for (let i = 0; i < found.fade; i++) {
    const t = (i + 0.5) / found.fade;
    const a = Math.cos((t * Math.PI) / 2) ** 2;
    const b = 1 - a;
    const ending = level[lead + loopLength - found.fade + i];
    const before = level[lead - found.fade + i];
    out[start + loopLength - found.fade + i] = (a * ending + b * before) / Math.sqrt(a * a + b * b + 2 * a * b * match);
  }
  return { x: out, loopStart: start, loopEnd: start + loopLength, match: found.match };
}

/** The recording with its loop repeated until it is `count` samples long. */
export function unroll(x, loopStart, loopEnd, count) {
  const out = new Float32Array(count);
  out.set(x.subarray(0, Math.min(loopEnd, count)));
  for (let i = loopEnd; i < count; i++) out[i] = out[i - loopEnd + loopStart];
  return out;
}

/** Lowers a looped recording's rate by `step` while the loop stays a whole number of samples. */
export function shrink({ x, loopStart, loopEnd }, step) {
  const length = loopEnd - loopStart;
  const frames = Math.max(4, Math.ceil(length / step));
  const exactStep = length / frames;
  const newStart = Math.ceil(loopStart / exactStep);
  const newEnd = newStart + frames;
  const source = unroll(x, loopStart, loopEnd, Math.ceil((newEnd + 20) * exactStep));
  return { x: resample(source, exactStep, newEnd, true), loopStart: newStart, loopEnd: newEnd, step: exactStep };
}

/** What the board plays: x read `step` samples at a time with linear interpolation, looping if it has a loop. */
export function board(x, loop, step, count) {
  const out = new Float32Array(count);
  const end = loop ? loop[1] : x.length - 1;
  const span = loop ? loop[1] - loop[0] : 0;
  for (let n = 0, position = 0; n < count; n++, position += step) {
    while (position >= end) {
      if (!span) return out;
      position -= span;
    }
    const i = Math.floor(position);
    const here = x[i];
    const next = loop && i + 1 >= end ? x[loop[0]] : x[i + 1];
    out[n] = here + (next - here) * (position - i);
  }
  return out;
}
