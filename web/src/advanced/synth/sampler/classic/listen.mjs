// What a note sounds like, reduced to what an ear would notice: its loudness every 10 ms, and
// the level of 50 sixth-octave bands at 15 moments. Loudness is in dB, bands are linear power.
export const STEP = 0.01; // seconds per loudness step
export const STEPS = 400;
export const BANDS = 50;
export const PER_OCTAVE = 6;
/** Seconds after the key goes down at which the tone is measured. */
export const MOMENTS = [0.012, 0.03, 0.05, 0.08, 0.12, 0.17, 0.24, 0.34, 0.48, 0.66, 0.9, 1.2, 1.6, 2.1, 2.7];
export const bandHz = (band) => 50 * 2 ** (band / PER_OCTAVE);
/** The band, with a fraction, in which a frequency lies. */
export const bandAt = (hz) => PER_OCTAVE * Math.log2(hz / 50);
/** The 50 band powers of one moment. */
export const bandsAt = (bands, moment) => bands.subarray(moment * BANDS, moment * BANDS + BANDS);
export const loudest = (loud) => loud.reduce((a, b) => Math.max(a, b));

const powerToDb = (power) => 10 * Math.log10(power + 1e-14);

/** How loud each band sounds at ordinary playing level (B weighting). */
export const weight = Float64Array.from({ length: BANDS }, (_, band) => {
  const f = bandHz(band);
  return ((12194 ** 2 * f ** 3) / ((f * f + 424) * Math.sqrt(f * f + 25122) * (f * f + 12194 ** 2))) ** 2;
});

// One fixed-size Fourier transform. Its tables and work space are shared by every call.
const SIZE = 2048;
const HALF = SIZE / 2;
const bitReversed = new Uint16Array(SIZE);
const cos = new Float64Array(HALF);
const sin = new Float64Array(HALF);
const hann = new Float64Array(SIZE);
const re = new Float64Array(SIZE);
const im = new Float64Array(SIZE);
for (let i = 0; i < SIZE; i++) {
  for (let bit = 0; bit < 11; bit++) if ((i >> bit) & 1) bitReversed[i] |= 1024 >> bit;
  hann[i] = (1 - Math.cos((2 * Math.PI * (i + 0.5)) / SIZE)) / SIZE;
}
for (let i = 0; i < HALF; i++) {
  cos[i] = Math.cos((2 * Math.PI * i) / SIZE);
  sin[i] = -Math.sin((2 * Math.PI * i) / SIZE);
}

const placesByRate = new Map();
/** For every transform bin at this sample rate: its band, and how far it lies towards the next band. */
function bandPlaces(rate) {
  if (!placesByRate.has(rate)) {
    const first = new Int8Array(HALF);
    const part = new Float32Array(HALF);
    for (let k = 0; k < HALF; k++) {
      const place = bandAt((k * rate) / SIZE);
      first[k] = place < 0 || place >= BANDS ? -1 : Math.floor(place);
      part[k] = place - Math.floor(place);
    }
    placesByRate.set(rate, { first, part });
  }
  return placesByRate.get(rate);
}

/** Transforms left and right (which may be the same array) around sample `center`. */
function transform(left, right, center) {
  const from = Math.round(center) - HALF;
  for (let i = 0; i < SIZE; i++) {
    const at = from + i;
    const to = bitReversed[i];
    const inside = at >= 0 && at < left.length;
    re[to] = inside ? left[at] * hann[i] : 0;
    im[to] = inside ? right[at] * hann[i] : 0;
  }
  for (let half = 1, stride = HALF; half < SIZE; half *= 2, stride /= 2) {
    for (let offset = 0; offset < SIZE; offset += half * 2) {
      for (let k = 0, t = 0; k < half; k++, t += stride) {
        const i = offset + k;
        const j = i + half;
        const real = re[j] * cos[t] - im[j] * sin[t];
        const imaginary = re[j] * sin[t] + im[j] * cos[t];
        re[j] = re[i] - real;
        im[j] = im[i] - imaginary;
        re[i] += real;
        im[i] += imaginary;
      }
    }
  }
}
/** Power of both channels in bin k of the last transform. */
const binPower = (k) => re[k] ** 2 + im[k] ** 2 + re[SIZE - k] ** 2 + im[SIZE - k] ** 2;

/** Adds the band powers of both channels around `center` to out, from position `at`. */
function addBands(left, right, center, rate, out, at) {
  transform(left, right, center);
  // Each frequency is shared between its two nearest bands, so a small change of pitch is a small change here.
  const { first, part } = bandPlaces(rate);
  for (let k = 1; k < HALF; k++) {
    const band = first[k];
    if (band < 0) continue;
    const power = binPower(k);
    out[at + band] += power * (1 - part[k]);
    if (band < BANDS - 1) out[at + band + 1] += power * part[k];
  }
}

/** Cents by which the steady tone of `b` lies above that of `a`, both given as [left, right].
 * Compares where each strong partial lies on average between 0.3 and 2.9 s. */
export function centsBetween(a, b, rate) {
  const averagePower = (channels) => {
    const power = new Float64Array(HALF);
    for (let t = 0.3; t < 2.9; t += 0.1) {
      if (t * rate + HALF >= channels[0].length) continue;
      transform(channels[0], channels[1], t * rate);
      for (let k = 1; k < HALF; k++) power[k] += binPower(k);
    }
    return power;
  };
  /** The exact place of a partial near bin k: the center of its power. */
  const place = (power, k) => {
    let sum = 0;
    let total = 0;
    for (let i = k - 4; i <= k + 4; i++) {
      sum += i * power[i];
      total += power[i];
    }
    return total ? sum / total : 0;
  };
  const powerA = averagePower(a);
  const powerB = averagePower(b);
  const top = powerA.reduce((most, v) => Math.max(most, v), 0);
  const partials = []; // [cents, weight]
  for (let k = 12; k < HALF - 8; k++) {
    if (powerA[k] <= top * 1e-3 || powerA[k] !== Math.max(...powerA.subarray(k - 4, k + 5))) continue;
    const had = place(powerA, k);
    const got = place(powerB, k);
    if (got) partials.push([1200 * Math.log2(got / had), Math.sqrt(powerA[k] / top) * Math.min(1, k / 60)]);
  }
  // The weighted median: one partial that moved by itself must not decide.
  partials.sort((x, y) => x[0] - y[0]);
  let half = partials.reduce((sum, partial) => sum + partial[1], 0) / 2;
  for (const [cents, partialWeight] of partials) if ((half -= partialWeight) <= 0) return cents;
  return 0;
}

/** Band powers of a mono sound around one moment. */
export function spectrumAt(x, seconds, rate) {
  const out = new Float64Array(BANDS);
  addBands(x, x, seconds * rate, rate, out, 0);
  for (let band = 0; band < BANDS; band++) out[band] *= weight[band];
  return out;
}

/** Power per moment and band. Left and right count equally. */
export function bandsOf(left, right, rate) {
  const power = new Float64Array(MOMENTS.length * BANDS);
  // Later moments average five looks instead of three, over a longer time, because the ear does too.
  MOMENTS.forEach((t, moment) => {
    const spread = Math.min(0.05, t * 0.18);
    const looks = t > 0.3 ? [-2 * spread, -spread, 0, spread, 2 * spread] : [-spread, 0, spread];
    for (const d of looks) {
      if ((t + d) * rate < left.length) addBands(left, right, (t + d) * rate, rate, power, moment * BANDS);
    }
  });
  for (let i = 0; i < power.length; i++) {
    power[i] *= weight[i % BANDS] / 2 / (MOMENTS[Math.floor(i / BANDS)] > 0.3 ? 5 : 3);
  }
  return power;
}

/** Loudness in dB per 10 ms step, without the lowest frequencies, which the ear hardly hears. */
export function loudnessOf(left, right, rate) {
  const loud = new Float32Array(STEPS);
  const keep = Math.exp((-2 * Math.PI * 160) / rate);
  const hop = STEP * rate;
  const energy = new Float64Array(STEPS + 2);
  let lastLeft = 0;
  let lastRight = 0;
  let highLeft = 0;
  let highRight = 0;
  for (let n = 0; n < left.length; n++) {
    const step = Math.floor(n / hop);
    if (step >= STEPS) break;
    highLeft = keep * (highLeft + left[n] - lastLeft);
    highRight = keep * (highRight + right[n] - lastRight);
    lastLeft = left[n];
    lastRight = right[n];
    energy[step] += (highLeft * highLeft + highRight * highRight) / 2 / hop;
  }
  for (let s = 0; s < STEPS; s++) loud[s] = powerToDb((energy[Math.max(0, s - 1)] + energy[s] + energy[s + 1]) / 3);
  return loud;
}

export const listen = (left, right, rate) => ({ bands: bandsOf(left, right, rate), loud: loudnessOf(left, right, rate) });

/** One moment of `bands` in dB relative to its total (own), with the level below which its own louder bands hide others (mask). */
export function profile(bands, moment) {
  const own = new Float32Array(BANDS);
  const mask = new Float32Array(BANDS);
  let total = 1e-14;
  for (let b = 0; b < BANDS; b++) total += bands[moment * BANDS + b];
  for (let b = 0; b < BANDS; b++) own[b] = powerToDb(bands[moment * BANDS + b] / total);
  // A loud band hides the bands above it over a wide range, and those below it over a narrow one.
  let hidden = -50;
  for (let b = 0; b < BANDS; b++) {
    mask[b] = hidden;
    hidden = Math.max(-50, hidden - 4, own[b] - 11);
  }
  hidden = -50;
  for (let b = BANDS - 1; b >= 0; b--) {
    mask[b] = Math.max(mask[b], hidden);
    hidden = Math.max(-50, hidden - 10, own[b] - 15);
  }
  return { own, mask };
}

const FIRST_BRIGHT_BAND = 29; // about 1.4 kHz
/** Average audible difference in dB between a profile and the band powers in `got`, at equal loudness.
 * Lost and added brightness count extra. */
export function toneGap({ own, mask }, got) {
  let total = 1e-14;
  let all = 0;
  let allWeight = 0;
  let bright = 0;
  let brightWeight = 2;
  for (let b = 0; b < BANDS; b++) total += got[b];
  for (let b = 0; b < BANDS; b++) {
    const level = powerToDb(got[b] / total);
    const top = Math.max(own[b], level);
    const audible = Math.max(0, Math.min(1, (top + 50) / 50)) * (top > mask[b] ? 1 : 0.15);
    const gap = audible * Math.min(24, Math.abs(Math.max(level, mask[b]) - Math.max(own[b], mask[b])));
    all += gap;
    allWeight += audible;
    if (b >= FIRST_BRIGHT_BAND) {
      brightWeight += audible;
      bright += gap;
    }
  }
  return all / (allWeight || 1) + (0.45 * bright) / brightWeight;
}
