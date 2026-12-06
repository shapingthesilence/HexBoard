import {eqBell, eqCells, eqGainDb, eqHigh, eqLow, eqQ, eqShelfQ, eqShelfQDefault} from './schema.ts';
// UI-only response of the rack EQ (mirrors Advanced rack.cpp): a low shelf,
// two peaking bells and a high shelf, each a biquad. Never feeds DSP.
const sampleRate = 44100;
type Complex = [number, number];
const multiply = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const divide = (a: Complex, b: Complex): Complex => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const response = (b: number[], a: number[], w: number): Complex => {
  const z1: Complex = [Math.cos(w), -Math.sin(w)], z2: Complex = [Math.cos(2 * w), -Math.sin(2 * w)];
  const at = (c: number[]): Complex => [c[0] + c[1] * z1[0] + c[2] * z2[0], c[1] * z1[1] + c[2] * z2[1]];
  return divide(at(b), at(a));
};
/** Second-order shelf: `gain` below the corner (low) or above it (high). Above Q 0.71 it overshoots at the corner. */
function shelf(high: boolean, gain: number, hz: number, q: number, w: number): Complex {
  const amplitude = Math.sqrt(gain), w0 = 2 * Math.PI * Math.min(hz, 20000) / sampleRate, cosine = (high ? -1 : 1) * Math.cos(w0), beta = Math.sqrt(amplitude) * Math.sin(w0) / q;
  const plus = amplitude + 1, minus = amplitude - 1, sign = high ? -1 : 1;
  return response([amplitude * (plus - minus * cosine + beta), sign * 2 * amplitude * (minus - plus * cosine), amplitude * (plus - minus * cosine - beta)],
    [plus + minus * cosine + beta, sign * -2 * (minus + plus * cosine), plus + minus * cosine - beta], w);
}
function bell(gain: number, hz: number, q: number, w: number): Complex {
  const amplitude = Math.sqrt(gain), w0 = 2 * Math.PI * Math.min(hz, 20000) / sampleRate, alpha = Math.sin(w0) / (2 * q), cosine = Math.cos(w0);
  const z1: Complex = [Math.cos(w), -Math.sin(w)], z2: Complex = [Math.cos(2 * w), -Math.sin(2 * w)];
  const at = (b0: number, b1: number, b2: number): Complex => [b0 + b1 * z1[0] + b2 * z2[0], b1 * z1[1] + b2 * z2[1]];
  return divide(at(1 + alpha * amplitude, -2 * cosine, 1 - alpha * amplitude), at(1 + alpha / amplitude, -2 * cosine, 1 - alpha / amplitude));
}
export interface EqBands {lowDb: number; lowHz: number; lowQ: number; highQ: number; bell1Db: number; bell1Hz: number; bell1Q: number; bell2Db: number; bell2Hz: number; bell2Q: number; highDb: number; highHz: number}
/** The EQ's settings in musical units, from a rack's stored words. */
export function eqBands(values: number[][]): EqBands {
  const word = (cell: readonly [number, number]) => values[cell[0]]?.[cell[1]] ?? eqShelfQDefault;
  return {lowQ: eqShelfQ.value(word(eqCells.lowQ)), highQ: eqShelfQ.value(word(eqCells.highQ)), lowDb: eqGainDb(word(eqCells.lowGain)), lowHz: eqLow.value(word(eqCells.lowHz)), bell1Db: eqGainDb(word(eqCells.bell1Gain)), bell1Hz: eqBell.value(word(eqCells.bell1Hz)), bell1Q: eqQ.value(word(eqCells.bell1Q)),
    bell2Db: eqGainDb(word(eqCells.bell2Gain)), bell2Hz: eqBell.value(word(eqCells.bell2Hz)), bell2Q: eqQ.value(word(eqCells.bell2Q)), highDb: eqGainDb(word(eqCells.highGain)), highHz: eqHigh.value(word(eqCells.highHz))};
}
const linear = (db: number) => 10 ** (db / 20);
/** The EQ's gain in dB at one frequency. */
export function eqResponseDb(b: EqBands, hz: number): number {
  const w = 2 * Math.PI * Math.min(hz, sampleRate / 2 - 1) / sampleRate;
  const shelved = multiply(shelf(false, linear(b.lowDb), b.lowHz, b.lowQ, w), shelf(true, linear(b.highDb), b.highHz, b.highQ, w));
  const total = multiply(multiply(shelved, bell(linear(b.bell1Db), b.bell1Hz, b.bell1Q, w)), bell(linear(b.bell2Db), b.bell2Hz, b.bell2Q, w));
  return 20 * Math.log10(Math.max(1e-6, Math.hypot(total[0], total[1])));
}
