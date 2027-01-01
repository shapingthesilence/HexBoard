import {describe, it, expect} from 'vitest';
import {curveName, curvePower, storedCurve, velocityLevel} from './velocity.mjs';
import {preparePatch} from './prepare.mjs';
import {readBank} from './bank.mjs';
import type {Patch} from './prepare.mjs';

const recording = {name: 'Reed', rate: 44100, rootMidi: 60, channels: [Float32Array.from({length: 1000}, (_, i) => .1 * Math.sin(i * .1))]};
const patch = (curves: number[], velocitySensitivity?: number): Patch => ({
  assets: [recording],
  zones: curves.map((velocityCurve, i) => ({asset: 0, lowMidi: 60 + i, highMidi: 61 + i, velocityCurve})),
  settings: velocitySensitivity === undefined ? undefined : {velocitySensitivity},
});
const stored = async (curves: number[], sensitivity?: number) =>
  readBank((await preparePatch(patch(curves, sensitivity))).bytes).zones!.map(zone => zone.velocityCurve);

describe('Velocity sensitivity', () => {
  it('leaves every region as authored at 100%', async () => {
    expect(await stored([0, 1, 2, 47, 103])).toEqual([0, 1, 2, 47, 103]);
    expect(await stored([0, 1, 2, 47, 103], 1)).toEqual([0, 1, 2, 47, 103]);
  });
  it("scales each region's power and keeps a region that ignores velocity", async () => {
    // Half sensitivity: velocity squared plays as velocity, velocity as its square root.
    expect(await stored([0, 1, 2, 47, 103], .5)).toEqual([28, 53, 2, 25, 53]);
    expect(await stored([0, 1, 47], 0)).toEqual([3, 3, 3]);
  });
  it('stops at velocity squared, the steepest response the board plays', async () => {
    expect(await stored([0, 1, 47], 2)).toEqual([103, 103, 91]);
    await expect(preparePatch(patch([0], 2.01))).rejects.toThrow(/device range/);
    await expect(preparePatch(patch([0], -.01))).rejects.toThrow(/device range/);
  });
  it('gives the browser the level the board plays', () => {
    expect(velocityLevel(1, 32)).toBeCloseTo((32 / 127) ** 2, 6);
    expect(velocityLevel(1, 32, .5)).toBeCloseTo(32 / 127, 6);
    expect(velocityLevel(2, 32, .5)).toBe(1);
    expect(velocityLevel(0, 127, 1.7)).toBe(1);
    for (const code of [0, 1, 2, 3, 47, 103]) expect(curvePower(storedCurve(code, 1))).toBeCloseTo(curvePower(code), 6);
  });
  it('names a measured curve by its power', () => {
    expect([0, 1, 2, 103, 47].map(curveName)).toEqual(['Follows velocity', 'Velocity squared', 'Ignores velocity', 'Velocity squared', 'Power 0.88']);
  });
});
