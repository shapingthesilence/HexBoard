import {expect, it} from 'vitest';
import {isTwelveEqual, pitchOffsetText, signedSemitones} from './pitchUnits.ts';
import {defaultTuning} from './wavetableIntervals.ts';
import {matchReadout} from './valueEntry.ts';

it('shows pitch offsets in semitones only when the tuning is 12 equal steps', () => {
  expect(isTwelveEqual(defaultTuning)).toBe(true);
  expect(isTwelveEqual({...defaultTuning, count: 19, pitches: Array.from({length: 19}, (_, i) => i / 19)})).toBe(false);
  // Twelve unequal steps (a well temperament) keep cents.
  expect(isTwelveEqual({...defaultTuning, pitches: defaultTuning.pitches.map((p, i) => i === 4 ? p - .002 : p)})).toBe(false);
  // Twelve equal divisions of a stretched period are not semitones either.
  expect(isTwelveEqual({...defaultTuning, period: Math.log2(3), pitches: Array.from({length: 12}, (_, i) => i / 12 * Math.log2(3))})).toBe(false);
  expect(pitchOffsetText(700, true)).toBe('+7 st'); expect(pitchOffsetText(700, false)).toBe('+700¢');
  expect(signedSemitones(-1200)).toBe('-12 st'); expect(signedSemitones(0)).toBe('0 st'); expect(signedSemitones(25)).toBe('+0.25 st'); expect(signedSemitones(-150)).toBe('-1.5 st');
});
it('accepts typed semitones or cents on a semitone readout', () => {
  const describe = (v: number) => signedSemitones((v - 32768) / 32767 * 2400), cents = (v: number) => (v - 32768) / 32767 * 2400;
  expect(cents(matchReadout('7', describe, 0, 65535, '0 st')!)).toBeCloseTo(700, 0);
  expect(cents(matchReadout('-12 st', describe, 0, 65535, '0 st')!)).toBeCloseTo(-1200, 0);
  expect(cents(matchReadout('50 cents', describe, 0, 65535, '0 st')!)).toBeCloseTo(50, 0);
});
