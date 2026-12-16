// The velocity curve's speed axis is logarithmic: equal steps are equal ratios,
// so soft and hard strikes get the same room, and changing the distance between
// thresholds slides the measured speeds sideways without bending the curve.
// Speeds are integer micrometers/second, as in model.ts.

export const minSpeed = 1000, maxSpeed = 4000000;
const clampSpeed = (speed: number) => Math.max(minSpeed, Math.min(maxSpeed, speed));
/** 1-2-5 values in mm/s from 1 to 4000, in µm/s. */
const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 4000].map(mm => mm * 1000);

/** A range that holds every speed with some margin, widened to at least a
 * twentyfold span and rounded out to 1-2-5 values. */
export function speedRange(speeds: number[]): [number, number] {
  const known = speeds.filter(s => Number.isFinite(s) && s > 0).map(clampSpeed);
  let lo = known.length ? Math.min(...known) / 1.3 : 30000, hi = known.length ? Math.max(...known) * 1.3 : 1500000;
  if (hi / lo < 20) { const middle = Math.sqrt(lo * hi); lo = middle / Math.sqrt(20); hi = middle * Math.sqrt(20); }
  lo = [...nice].reverse().find(v => v <= lo) ?? minSpeed;
  hi = nice.find(v => v >= hi) ?? maxSpeed;
  return [lo, hi];
}
/** Where a speed sits across the range, 0…1. */
export const speedPosition = (speed: number, [lo, hi]: [number, number]) => Math.log(speed / lo) / Math.log(hi / lo);
/** The speed at a place across the range, 0…1. */
export const speedAt = (position: number, [lo, hi]: [number, number]) => clampSpeed(lo * Math.pow(hi / lo, position));
/** Labelled ticks: every 1-2-5 value in range, or only the powers of ten when that would crowd. */
export function speedTicks([lo, hi]: [number, number]) {
  const ticks = nice.filter(v => v >= lo && v <= hi);
  return ticks.length > 9 ? ticks.filter(v => /^1/.test(String(v / 1000)) || v === lo || v === hi) : ticks;
}
export function speedText(speed: number) {
  // Three significant figures, so soft points a few mm/s apart still read apart.
  const mm = speed / 1000;
  return `${mm < 10 ? Number(mm.toFixed(2)) : mm < 100 ? Number(mm.toFixed(1)) : Math.round(mm)} mm/s`;
}
/** Milliseconds to cover `distance16` (0…65535 = 0…4 mm) at a speed. */
export const travelTime = (speed: number, distance16: number) => distance16 * 4 / 65535 / (speed / 1000) * 1000;
export function timeText(ms: number) {
  return `${ms < 10 ? Number(ms.toFixed(1)) : Math.round(ms)} ms`;
}
/** A typed speed: mm/s by default, or a time in ms across `distance16`. */
export function parseSpeed(input: string, distance16: number): number | undefined {
  const match = /^\s*(\d*\.?\d+)\s*(mm\/s|mm\s*\/\s*s|ms)?\s*$/i.exec(input);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!(value > 0)) return undefined;
  const speed = match[2]?.toLowerCase() === "ms" ? distance16 * 4 / 65535 / (value / 1000) * 1000 : value * 1000;
  return Math.round(clampSpeed(speed));
}
