import {signedCents} from './valueEntry.ts';
import type {TuningGrid} from './wavetableIntervals.ts';

/** True when the board's tuning is twelve equal steps to the octave, where a
 * pitch offset reads most naturally in semitones. Any other tuning keeps cents,
 * which mean the same thing whatever the tuning's own steps are. */
export function isTwelveEqual(grid: TuningGrid) {
  return grid.count === 12 && Math.abs(grid.period - 1) < 1e-4 && grid.pitches.length === 12 && grid.pitches.every((pitch, i) => Math.abs(pitch - i / 12) < 1e-4);
}
/** A pitch offset in semitones: +7 st, -12 st, +0.25 st. */
export function signedSemitones(cents: number) {
  const semitones = Math.round(cents) / 100 || 0;
  const text = Number.isInteger(semitones) ? String(semitones) : semitones.toFixed(2).replace(/0$/, '');
  return `${semitones > 0 ? '+' : ''}${text} st`;
}
/** A pitch offset in the unit that suits the tuning. */
export const pitchOffsetText = (cents: number, semitones: boolean) => semitones ? signedSemitones(cents) : signedCents(cents);
