/** How far each key's reading moves from rest to a firm press, and sets of keys
 * as the board takes them. */
export type RangeRow = { key: number; range: number; percent: number; weak: boolean; change: number | null };
export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}
/** Every key from the weakest. `copy` is the factory or first calibration's ranges, when the board has one. */
export function rangeRows(peaks: number[], weakBelow: number, copy: number[] = []): RangeRow[] {
  const middle = median(peaks);
  return peaks.map((range, key) => ({ key, range, percent: middle ? Math.round(range / middle * 100) : 0,
    weak: range < weakBelow, change: copy[key] ? range - copy[key] : null })).sort((a, b) => a.range - b.range || a.key - b.key);
}
/** Red at 85% of the board's median or less, green at the median, blue at 115% or more. */
export function rangeColor(range: number, middle: number) {
  const ratio = middle ? range / middle : 0;
  return `hsl(${Math.round(240 * Math.max(0, Math.min(1, (ratio - .85) / .3)))} 80% 38%)`;
}
/** 34 hex digits, one for each four keys from key 0; bit 0 of the first is key 0. */
export function keySet(keys: Iterable<number>): string {
  const digits = Array<number>(34).fill(0);
  for (const key of keys) {
    if (!Number.isInteger(key) || key < 0 || key > 132) throw Error("Choose keys on the board.");
    digits[key >> 2] |= 1 << (key & 3);
  }
  return digits.map(d => d.toString(16)).join("");
}
/** Lighter than 90% of the press it replaces: worth another try before saving. */
export function lightPress(before: number, after: number) { return before > 0 && after < before * .9; }
export function keyList(keys: number[]) { return keys.length === 1 ? `key ${keys[0]}` : `keys ${keys.slice(0, -1).join(", ")} and ${keys[keys.length - 1]}`; }
