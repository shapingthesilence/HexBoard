import {describe, expect, it} from 'vitest';
import {advanceMeter, idleMeter, meterDb, meterLimiting, meterPosition, meterReading, publishMeter, subscribeMeter} from './outputMeter.ts';

describe('HexBoard output meter', () => {
  it('maps the board peak onto a 48 dB bar', () => {
    expect(meterDb(1)).toBe(0); expect(meterDb(.5)).toBeCloseTo(-6.02, 2); expect(meterDb(0)).toBe(-48); expect(meterDb(.0001)).toBe(-48);
    expect(meterPosition(1)).toBe(1); expect(meterPosition(0)).toBe(0); expect(meterPosition(10 ** (-24 / 20))).toBeCloseTo(.5, 6);
    expect(meterLimiting(1)).toBe(false); expect(meterLimiting(.97)).toBe(false); expect(meterLimiting(.8)).toBe(true);
  });
  it('publishes each reading to its listeners', () => {
    const seen: number[] = [], stop = subscribeMeter(reading => seen.push(reading.peak));
    publishMeter(.25, 1, 1000); publishMeter(.5, .9, 1060); stop(); publishMeter(.75, 1, 1120);
    expect(seen).toEqual([.25, .5]); expect(meterReading()).toEqual({peak: .75, limiter: 1, at: 1120});
  });
  it('rises at once, falls steadily, holds the peak and goes quiet when readings stop', () => {
    let display = advanceMeter(idleMeter(), {peak: 1, limiter: .5, at: 1000}, 1000, 16);
    expect(display.level).toBe(1); expect(display.hold).toBe(1); expect(display.limiting).toBe(true);
    // A quieter reading: the bar falls at its own rate instead of jumping down, and the mark stays.
    display = advanceMeter(display, {peak: .01, limiter: 1, at: 1100}, 1100, 100);
    expect(display.level).toBeCloseTo(.84, 6); expect(display.hold).toBe(1); expect(display.limiting).toBe(false);
    // After the hold time the mark follows the bar down.
    display = advanceMeter(display, {peak: .01, limiter: 1, at: 2300}, 2300, 100);
    expect(display.hold).toBeLessThan(1); expect(display.hold).toBeGreaterThanOrEqual(display.level);
    // No reading for longer than the poll interval is silence, not a frozen level.
    for (let now = 2400; now < 6000; now += 100) display = advanceMeter(display, {peak: 1, limiter: .5, at: 2300}, now, 100);
    expect(display.level).toBe(0); expect(display.hold).toBe(0); expect(display.limiting).toBe(false);
  });
});
