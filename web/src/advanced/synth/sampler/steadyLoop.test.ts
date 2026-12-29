import { describe, it, expect } from "vitest";
import { steadyLoop, steadyLimits } from "./steadyLoop.mjs";

const rate = 44100,
  frames = 6 * rate;
/** A pattern that repeats every `period` frames and no sooner: partials that share no shorter period. */
const partials = [
  [90, 0.3, 0.1],
  [181, 0.2, 1.3],
  [272, 0.15, 2.9],
  [500, 0.1, 0.7],
  [1333, 0.05, 4.1],
];
const pattern = (t: number, period: number) => partials.reduce((sum, [turns, level, phase]) => sum + level * Math.sin((2 * Math.PI * turns * t) / period + phase), 0);
/** A strike that has died away to nothing well inside the first second. */
const strike = (t: number) => 0.5 * Math.exp(-t / 2000) * Math.sin(0.195 * t);
const recording = (value: (t: number) => number) => Float32Array.from({ length: frames }, (_, t) => value(t));
const level = (x: Float32Array) => Math.hypot(...x.subarray(frames - 2 * rate)) / Math.sqrt(2 * rate);

describe("a held recording that settles into a repeat", () => {
  it("ends after the first pass of the repeat and loops it, within the limits", () => {
    const period = 20000.1,
      x = recording((t) => strike(t) + pattern(t, period)),
      loop = steadyLoop([x], rate)!;
    expect(loop).toBeDefined();
    // One pass, a tenth of a frame short of the repeat: 0.009 cents.
    expect(loop.loopEnd - loop.loopStart).toBe(20000);
    expect(loop.drift).toBeCloseTo(0.1, 2);
    expect(loop.speed).toBeCloseTo(1 + 0.1 / 20000, 8);
    expect((Math.abs(loop.drift) / 20000) * (1200 / Math.LN2)).toBeLessThanOrEqual(steadyLimits.cents);
    expect(loop.difference).toBeLessThanOrEqual(steadyLimits.difference);
    expect(loop.peak).toBeLessThanOrEqual(steadyLimits.peak);
    // It starts once the strike is 60 dB under the sound, and the recording ends with it.
    expect(loop.loopStart).toBeGreaterThan(0.2 * rate);
    expect(loop.loopStart).toBeLessThan(0.7 * rate);
    expect(loop.channels[0]).toHaveLength(loop.loopEnd);
    // Before the loop the recording is untouched.
    expect(loop.channels[0].subarray(0, loop.loopStart)).toEqual(x.subarray(0, loop.loopStart));
    // Played round and round for the whole six seconds, the loop is the pattern itself at the
    // loop's speed, with no step where its end meets its start.
    const stored = loop.channels[0],
      heard = (t: number) => stored[t < loop.loopEnd ? t : loop.loopStart + ((t - loop.loopStart) % 20000)],
      held = level(x);
    let apart = 0,
      step = 0;
    for (let t = loop.loopStart; t < frames; t++) {
      apart = Math.max(apart, Math.abs(heard(t) - pattern(loop.loopStart + (t - loop.loopStart) * loop.speed, period)));
      step = Math.max(step, Math.abs(heard(t) - heard(t - 1)));
    }
    expect(apart / held).toBeLessThan(0.002);
    // No frame-to-frame step larger than the pattern's own steepest.
    let steepest = 0;
    for (let t = 2 * rate; t < 3 * rate; t++) steepest = Math.max(steepest, Math.abs(x[t] - x[t - 1]));
    expect(step).toBeLessThanOrEqual(steepest * 1.01);
  });
  it("takes as many passes as keep the loop in tune", () => {
    // 5,000.4 frames would loop 0.14 cents sharp as 5,000; five passes are 25,002 exactly.
    const loop = steadyLoop([recording((t) => strike(t) + pattern(t, 5000.4))], rate)!;
    expect(loop.loopEnd - loop.loopStart).toBe(25002);
    expect(Math.abs(loop.drift)).toBeLessThan(0.01);
  });
  it("keeps both sides of a stereo recording in step", () => {
    const left = recording((t) => strike(t) + pattern(t, 30000)),
      right = recording((t) => 0.5 * pattern(t + 777, 30000)),
      loop = steadyLoop([left, right], rate)!;
    expect(loop.loopEnd - loop.loopStart).toBe(30000);
    expect(loop.channels).toHaveLength(2);
    expect(loop.channels[1]).toHaveLength(loop.loopEnd);
  });
});
describe("a held recording that does not settle", () => {
  it("is left alone when it keeps growing or fading, however slowly", () => {
    // One per cent louder by the end: every pass is a hair above the one before.
    expect(steadyLoop([recording((t) => (1 + (0.01 * t) / frames) * pattern(t, 20000.1))], rate)).toBeUndefined();
    expect(steadyLoop([recording((t) => Math.exp(-t / (4 * rate)) * pattern(t, 20000.1))], rate)).toBeUndefined();
  });
  it("is judged by what can be heard, not by a steady offset under it", () => {
    // A faint pattern on an offset 58 dB above it. A hundredth of growth in the pattern is 40 dB
    // under the pattern, though 98 dB under the whole.
    const faint = (grow: number) => recording((t) => 0.5 + 0.002 * (1 + (grow * t) / frames) * pattern(t, 20000.1));
    expect(steadyLoop([faint(0.01)], rate)).toBeUndefined();
    expect(steadyLoop([faint(0)], rate)!.loopEnd - steadyLoop([faint(0)], rate)!.loopStart).toBe(20000);
    // An offset alone is no sound to loop.
    expect(steadyLoop([recording(() => 0.25)], rate)).toBeUndefined();
  });
  it("is left alone when two parts never come round together", () => {
    const golden = (1 + Math.sqrt(5)) / 2;
    expect(steadyLoop([recording((t) => 0.3 * Math.sin((2 * Math.PI * t) / 100.3) + 0.3 * Math.sin((2 * Math.PI * t) / (100.3 * golden)))], rate)).toBeUndefined();
  });
  it("is left alone when its pitch wavers", () => {
    // A slow vibrato of two cents that has no whole number of turns in any repeat of the pattern.
    expect(steadyLoop([recording((t) => pattern(t + 3 * Math.sin((2 * Math.PI * t) / 61234.5), 20000.1))], rate)).toBeUndefined();
  });
  it("is left alone when the repeat settles too late to be heard round once in what remains", () => {
    // The strike lasts into the last two seconds, the stretch a loop must give back.
    const late = (t: number) => 0.5 * Math.exp(-t / 40000) * Math.sin(0.195 * t);
    expect(steadyLoop([recording((t) => late(t) + pattern(t, 20000.1))], rate)).toBeUndefined();
  });
  it("is not looked for in a recording too short to hold a repeat and the rest", () => {
    expect(steadyLoop([Float32Array.from({ length: rate }, (_, t) => pattern(t, 2000))], rate)).toBeUndefined();
    expect(steadyLoop([new Float32Array(frames)], rate)).toBeUndefined();
  });
});
