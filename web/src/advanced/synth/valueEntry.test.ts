import {describe, expect, it} from 'vitest';
import {centsText, depthParser, eitherParser, matchReadout, parseReading, quantityParser, readoutParser, signedCents} from './valueEntry.ts';
import {wavetableParameters, P} from './wavetableSchema.ts';
import {physicalParameters, effectDescription} from './schema.ts';

const wt = (id: number) => wavetableParameters[id].describe;
const typeInto = (id: number, input: string, current = 32768) => matchReadout(input, wt(id), 0, 65535, wt(id)(current));

describe('reading typed values', () => {
  it('reads numbers, signs and units into base units', () => {
    expect(parseReading('+7¢')).toMatchObject({value: 7, dimension: 'pitch'});
    expect(parseReading('−12.5 cents')).toMatchObject({value: -12.5, dimension: 'pitch'});
    expect(parseReading('2 st')).toMatchObject({value: 200, dimension: 'pitch'});
    expect(parseReading('1.2k')).toMatchObject({value: 1200, dimension: 'frequency'});
    expect(parseReading('300ms').value).toBeCloseTo(.3);
    expect(parseReading('−∞ dB')).toMatchObject({value: -Infinity, dimension: 'level'});
    expect(parseReading('×1.50')).toMatchObject({value: 1.5, dimension: 'ratio'});
    expect(parseReading('Fast 30%')).toMatchObject({value: -30, dimension: 'percent'});
    expect(parseReading('R +0.50 oct')).toMatchObject({value: 600, dimension: 'pitch'});
    expect(parseReading('16 harmonics')).toMatchObject({value: 16, words: 'harmonics'});
    expect(parseReading('1,200 Hz').value).toBe(1200);
    expect(parseReading('1,5').value).toBe(1.5);
  });
  it('shows cents whole, or to a tenth between whole cents', () => {
    expect(centsText(7.03)).toBe('7');
    expect(centsText(7.47)).toBe('7.5');
    expect(signedCents(-0.01)).toBe('0¢');
    expect(signedCents(1200)).toBe('+1200¢');
    expect(signedCents(-12.34)).toBe('-12.3¢');
  });
});

describe('typing into a knob', () => {
  it('sets a cents offset to the nearest stored step', () => {
    const v = typeInto(P.Coarse, '7')!;
    expect(wt(P.Coarse)(v)).toBe('+7¢');
    expect(Math.abs((v - 32768) / 32767 * 2400 - 7)).toBeLessThan(.04);
    expect(wt(P.Coarse)(typeInto(P.Coarse, '-12.5')!)).toBe('-12.5¢');
    expect(wt(P.Coarse)(typeInto(P.Coarse, '1 st')!)).toBe('+100¢');
    expect(wt(P.Fine)(typeInto(P.Fine, '+3.2c')!)).toBe('+3.2¢');
  });
  it('clamps beyond the range and rejects other units', () => {
    expect(typeInto(P.Coarse, '9000')).toBeGreaterThan(65530);
    expect(wt(P.Coarse)(typeInto(P.Coarse, '-1 oct')!)).toBe('-1200¢');
    expect(typeInto(P.Coarse, '50%')).toBeUndefined();
    expect(typeInto(P.Coarse, 'loud')).toBeUndefined();
  });
  it('borrows the unit the readout shows', () => {
    const cutoff = wt(P.Cutoff), at1k = matchReadout('1', cutoff, 0, 65535, '2.0 kHz')!;
    expect(cutoff(at1k)).toBe('1.0 kHz');
    expect(cutoff(matchReadout('440', cutoff, 0, 65535, '1.0 kHz')!)).toBe('440 Hz');
    const release = wt(P.AmpRelease);
    expect(release(matchReadout('250', release, 0, 65535, '120 ms')!)).toBe('250 ms');
    expect(release(matchReadout('1.5 s', release, 0, 65535, '120 ms')!)).toBe('1.50 s');
  });
  it('lands in the middle of a run of equal readouts', () => {
    const v = typeInto(P.Width, '40')!;
    expect(wt(P.Width)(v)).toBe('40%');
    expect(Math.abs(v / 65535 * 100 - 40)).toBeLessThan(.02);
  });
  it('accepts words and signed curves', () => {
    const curve = wt(P.AmpDecayCurve);
    expect(curve(typeInto(P.AmpDecayCurve, 'straight')!)).toBe('Straight');
    expect(curve(typeInto(P.AmpDecayCurve, 'fast 30')!)).toBe('Fast 30%');
    expect(curve(typeInto(P.AmpDecayCurve, '-30')!)).toBe('Fast 30%');
    expect(curve(typeInto(P.AmpDecayCurve, '30')!)).toBe('Slow 30%');
    expect(wt(P.Brightness)(typeInto(P.Brightness, '16')!)).toBe('16 harmonics');
    expect(wt(P.Level)(typeInto(P.Level, '-inf')!)).toBe('−∞ dB');
    expect(wt(P.Level)(typeInto(P.Level, '-6')!)).toBe('-6.0 dB');
  });
  it('reads ratios and offsets on other engines', () => {
    expect(effectDescription(6, 3, matchReadout('3/2', v => effectDescription(6, 3, v), 0, 65535, '×1.00')!)).toBe('×1.50');
    const along = physicalParameters[4].describe;
    expect(along(matchReadout('50', along, 0, 65535, along(0))!)).toBe('50% along string');
  });
  it('steps through small integer ranges exactly', () => {
    const labels = ['1 ms', '5 ms', '20 ms', '100 ms', '0.5 s', '2 s'];
    const pick = readoutParser(i => labels[i], 0, labels.length - 1);
    expect(pick('20', '5 ms')).toBe(2);
    expect(pick('0.4 s', '5 ms')).toBe(4);
    expect(pick('3', '2 s')).toBe(5);
  });
});

describe('modulation depth and plain quantities', () => {
  it('types depth as percent of the range', () => {
    expect(depthParser('25', '0%')).toBe(16384);
    expect(depthParser('-100%', '0%')).toBe(-65536);
  });
  it('tries cents before percent', () => {
    const cents = readoutParser(d => signedCents(d / 65536 * 200), -65536, 65536);
    const parse = eitherParser(cents, depthParser);
    expect(parse('+10', '0¢')).toBe(3277);
    expect(parse('5%', '0¢')).toBe(3277);
  });
  it('reads quantities directly in the knob unit', () => {
    expect(quantityParser('cents', 0, 200)('12.5', '')).toBe(12.5);
    expect(quantityParser('cents', 0, 200)('1 st', '')).toBe(100);
    expect(quantityParser('ms', 5, 1000)('0.2 s', '')).toBeCloseTo(200);
    expect(quantityParser('Hz', 40, 20000)('30', '')).toBe(40);
    expect(quantityParser('', 0, 1)('35%', '')).toBeCloseTo(.35);
    expect(quantityParser('', 0, 1)('0.7', '')).toBe(.7);
    expect(quantityParser('ms', 5, 1000)('7¢', '')).toBeUndefined();
  });
});
