import {eqBell, eqCells, eqGainDb, eqHigh, eqLow, eqQ} from './schema.ts';
// UI-only response of the rack EQ (mirrors Advanced rack.cpp): a one-pole low
// shelf and high shelf, then two peaking bells. Never feeds DSP.
const sampleRate = 44100;
type Complex = [number, number];
const multiply = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const divide = (a: Complex, b: Complex): Complex => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
/** One-pole low-pass with the board's coefficient for a corner in Hz. */
function onePole(cornerHz: number, w: number): Complex {
  const p = 1 - Math.exp(-2 * Math.PI * cornerHz / sampleRate);
  return divide([p, 0], [1 - (1 - p) * Math.cos(w), (1 - p) * Math.sin(w)]);
}
function bell(gain: number, hz: number, q: number, w: number): Complex {
  const amplitude = Math.sqrt(gain), w0 = 2 * Math.PI * Math.min(hz, 20000) / sampleRate, alpha = Math.sin(w0) / (2 * q), cosine = Math.cos(w0);
  const z1: Complex = [Math.cos(w), -Math.sin(w)], z2: Complex = [Math.cos(2 * w), -Math.sin(2 * w)];
  const at = (b0: number, b1: number, b2: number): Complex => [b0 + b1 * z1[0] + b2 * z2[0], b1 * z1[1] + b2 * z2[1]];
  return divide(at(1 + alpha * amplitude, -2 * cosine, 1 - alpha * amplitude), at(1 + alpha / amplitude, -2 * cosine, 1 - alpha / amplitude));
}
export interface EqBands {lowDb: number; lowHz: number; bell1Db: number; bell1Hz: number; bell1Q: number; bell2Db: number; bell2Hz: number; bell2Q: number; highDb: number; highHz: number}
/** The EQ's settings in musical units, from a rack's stored words. */
export function eqBands(values: number[][]): EqBands {
  const word = (cell: readonly [number, number]) => values[cell[0]][cell[1]];
  return {lowDb: eqGainDb(word(eqCells.lowGain)), lowHz: eqLow.value(word(eqCells.lowHz)), bell1Db: eqGainDb(word(eqCells.bell1Gain)), bell1Hz: eqBell.value(word(eqCells.bell1Hz)), bell1Q: eqQ.value(word(eqCells.bell1Q)),
    bell2Db: eqGainDb(word(eqCells.bell2Gain)), bell2Hz: eqBell.value(word(eqCells.bell2Hz)), bell2Q: eqQ.value(word(eqCells.bell2Q)), highDb: eqGainDb(word(eqCells.highGain)), highHz: eqHigh.value(word(eqCells.highHz))};
}
const linear = (db: number) => 10 ** (db / 20);
/** The EQ's gain in dB at one frequency. */
export function eqResponseDb(b: EqBands, hz: number): number {
  const w = 2 * Math.PI * Math.min(hz, sampleRate / 2 - 1) / sampleRate;
  const low = onePole(b.lowHz, w), high = onePole(b.highHz, w), lowGain = linear(b.lowDb) - 1, highGain = linear(b.highDb) - 1;
  const shelved: Complex = [1 + lowGain * low[0] + highGain * (1 - high[0]), lowGain * low[1] - highGain * high[1]];
  const total = multiply(multiply(shelved, bell(linear(b.bell1Db), b.bell1Hz, b.bell1Q, w)), bell(linear(b.bell2Db), b.bell2Hz, b.bell2Q, w));
  return 20 * Math.log10(Math.max(1e-6, Math.hypot(total[0], total[1])));
}
