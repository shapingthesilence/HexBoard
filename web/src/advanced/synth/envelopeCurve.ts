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
/** A stretch's bend handle, as shares of its box `w` × `h` on screen (signed:
 * the stretch runs from the box's start corner to the opposite one): the point
 * on the curve as far from one end as from the other, so it sits in the middle
 * of the line in a box of any shape. In a square box that is where the curve
 * crosses the box's anti-diagonal. */
export function bendHandle(bend: number, w: number, h: number) {
  // Along the curve, the distance from the start grows and from the end shrinks: bisect.
  const ww = w * w, hh = h * h, half = (ww + hh) / 2;
  let low = 0, high = 1;
  for (let i = 0; i < 48; ++i) { const t = (low + high) / 2; if (t * ww + envelopeCurve(t, bend) * hh < half) low = t; else high = t; }
  const t = (low + high) / 2;
  return {x: t, y: envelopeCurve(t, bend)};
}
/** How far a bend's handle sits from the middle of the stretch's straight line,
 * at right angles to it, in screen units. A straight stretch's is zero. */
export function handleOffset(bend: number, w: number, h: number) {
  const length = Math.hypot(w, h), m = bendHandle(bend, w, h);
  return length ? w * h * (m.y - m.x) / length : 0;
}
/** The bend whose handle sits `offset` from the middle of the straight line
 * (handleOffset's inverse): the curve through that point, at most fully bent. */
export function bendAtOffset(offset: number, w: number, h: number) {
  const length = Math.hypot(w, h);
  if (!w || !h) return 0;
  const share = (v: number) => Math.max(1e-9, Math.min(1 - 1e-9, v));
  const x = share(.5 - offset * h / (length * w)), y = share(.5 + offset * w / (length * h));
  // envelopeCurve(x, bend) = y, solved for the bend.
  return Math.max(-1, Math.min(1, Math.log(x * (1 - y) / (y * (1 - x))) / 4));
}
/** A stretch on screen: where it starts and the signed size of its box. */
export interface BendBox {x: number; y: number; w: number; h: number}
/** Drag a stretch's bend handle from where it was grabbed: it moves with the
 * pointer, at right angles to the straight line, so it stays under the pointer
 * however the stretch slopes; `fine` moves it a quarter as far. Returns the
 * bend (-1..1) for each later pointer position, on screen. */
export function bendDrag(bend: number, box: BendBox, from: {x: number; y: number}) {
  const {w, h} = box, length = Math.hypot(w, h) || 1, mx = box.x + w / 2, my = box.y + h / 2;
  const across = (p: {x: number; y: number}) => ((p.y - my) * w - (p.x - mx) * h) / length;
  let offset = handleOffset(bend, w, h), last = across(from);
  return (p: {x: number; y: number}, fine = false) => {
    const now = across(p);
    offset += (now - last) * (fine ? .25 : 1); last = now;
    return bendAtOffset(offset, w, h);
  };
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

export function curveAt(words: number[], x: number, at = 0): number {
  let x0 = 0, y0 = (words[at] >> 4) / 4095; const count = Math.max(1, Math.min(8, words[at] & 15));
  for (let i = 0; i < count; ++i) {
    const last = i + 1 === count, x1 = last ? 1 : Math.max(x0, words[at + 1 + 3 * i] / 65535), y1 = words[at + 2 + 3 * i] / 65535;
    if (x <= x1 || last) { const span = x1 - x0, t = span > 0 ? Math.max(0, Math.min(1, (x - x0) / span)) : 1; return y0 + (y1 - y0) * envelopeCurve(t, curveBend(words[at + 3 + 3 * i])); }
    x0 = x1; y0 = y1;
  }
  return x;
}
