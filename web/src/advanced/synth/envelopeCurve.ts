// Envelope segment curves shared by every engine. Mirrors Advanced
// src/synth/modulators.h (Modulators::curve): bend -1..1, 0 is a straight
// line, negative rises fast then settles, positive starts slowly.
export const linearCurveWord = 32768;
export const curveBend = (word: number) => Math.max(-1, Math.min(1, (word - linearCurveWord) / 32767));
export const curveWord = (bend: number) => Math.round(Math.max(0, Math.min(65535, linearCurveWord + Math.max(-1, Math.min(1, bend)) * 32767)));
export function envelopeCurve(x: number, bend: number) {
  if (!bend) return x;
  const k = Math.exp(4 * bend);
  return x / (x + k * (1 - x));
}
/** A stretch's bend handle in a box `width` × `height` on screen, as fractions
 * of the box: halfway along the drawn curve, so it stays in the middle of the
 * line however wide or tall the box is. Every bend is symmetric about the
 * box's anti-diagonal, so in a square box this is where the curve crosses it. */
export function curveMiddle(bend: number, width: number, height: number) {
  const steps = 128, w = Math.abs(width), h = Math.abs(height), along: number[] = [0];
  let x = 0, y = 0;
  for (let i = 1; i <= steps; ++i) {
    const nx = i / steps, ny = envelopeCurve(nx, bend);
    along.push(along[i - 1] + Math.hypot((nx - x) * w, (ny - y) * h)); x = nx; y = ny;
  }
  const half = along[steps] / 2;
  let i = 1; while (i < steps && along[i] < half) ++i;
  const share = along[i] > along[i - 1] ? (half - along[i - 1]) / (along[i] - along[i - 1]) : 0;
  // Refine within the step so the handle sits on the curve, not on its chord.
  const t = (i - 1 + share) / steps;
  return {x: t, y: envelopeCurve(t, bend)};
}
/** The bend whose middle handle (curveMiddle) lies nearest a point given as
 * fractions of a `width` × `height` box, so a dragged handle stays under the pointer. */
export function bendAtMiddle(x: number, y: number, width: number, height: number) {
  const w = Math.abs(width), h = Math.abs(height);
  const miss = (bend: number) => { const m = curveMiddle(bend, width, height); return Math.hypot((m.x - x) * w, (m.y - y) * h); };
  let best = 0, least = Infinity;
  for (let i = -20; i <= 20; ++i) { const d = miss(i / 20); if (d < least) { least = d; best = i / 20; } }
  let low = Math.max(-1, best - .05), high = Math.min(1, best + .05);
  for (let i = 0; i < 24; ++i) {
    const a = low + (high - low) / 3, b = high - (high - low) / 3;
    if (miss(a) <= miss(b)) high = b; else low = a;
  }
  return Math.max(-1, Math.min(1, (low + high) / 2));
}
/** The bend whose curve passes through `fraction` of the segment at its midpoint. */
export function bendThrough(fraction: number) {
  const f = Math.max(.02, Math.min(.98, fraction));
  return Math.max(-1, Math.min(1, Math.log((1 - f) / f) / 4));
}
export interface EnvelopeShape {delay?: number; attack: number; hold?: number; decay: number; sustain: number; release?: number; attackBend?: number; decayBend?: number; releaseBend?: number}
/** Level 0..1 at `t` seconds after note-on while held (no release). */
export function envelopeLevel(e: EnvelopeShape, t: number) {
  let x = t - (e.delay ?? 0);
  if (x < 0) return 0;
  if (x < e.attack) return envelopeCurve(x / e.attack, e.attackBend ?? 0);
  x -= e.attack;
  if (x < (e.hold ?? 0)) return 1;
  x -= e.hold ?? 0;
  return x < e.decay ? 1 + (e.sustain - 1) * envelopeCurve(x / e.decay, e.decayBend ?? 0) : e.sustain;
}
/** Schedule a curved Web Audio ramp; straight segments use a linear ramp. */
export function rampCurve(param: AudioParam, from: number, to: number, start: number, duration: number, bend: number) {
  if (!bend || duration < .002) { param.linearRampToValueAtTime(to, start + Math.max(.0001, duration)); return; }
  const points = new Float32Array(33);
  for (let i = 0; i < points.length; ++i) points[i] = from + (to - from) * envelopeCurve(i / (points.length - 1), bend);
  // A curve may not share its start time with an earlier set-value event.
  param.setValueCurveAtTime(points, start + 1e-5, duration - 1e-5);
}
