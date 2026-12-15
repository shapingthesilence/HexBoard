import { describe, expect, it } from "vitest";
import { parseSpeed, speedAt, speedPosition, speedRange, speedText, speedTicks, travelTime } from "./speedAxis.ts";
import { addPoint, curveValue, curveVelocity, removePoint, respacePoints, validPoints, type CurvePoint } from "./model.ts";

// Board B's attack curve on 2026-12-15, the reference calibration for this editor.
const boardB: CurvePoint[] = [[11600, 1], [13572, 4], [77550, 38], [134356, 60], [318119, 93], [464139, 110], [701121, 122], [1006769, 127]]
  .map(([speed, velocity]) => ({ speed, velocity }));

describe("velocity curve speed axis", () => {
  it("gives soft and hard strikes the same room", () => {
    const range = speedRange(boardB.map(p => p.speed));
    expect(range).toEqual([5000, 2000000]);
    // Doubling the speed moves the same distance anywhere on the axis.
    expect(speedPosition(20000, range) - speedPosition(10000, range)).toBeCloseTo(speedPosition(800000, range) - speedPosition(400000, range), 10);
    // The two softest points sit far enough apart to grab on a 588-unit plot.
    expect((speedPosition(boardB[1].speed, range) - speedPosition(boardB[0].speed, range)) * 588).toBeGreaterThan(15);
    expect(speedAt(speedPosition(123456, range), range)).toBeCloseTo(123456, 3);
  });
  it("widens narrow ranges, stays within what the board accepts, and labels 1-2-5 values", () => {
    const [lo, hi] = speedRange([100000, 120000]);
    expect(hi / lo).toBeGreaterThanOrEqual(20);
    expect(speedRange([1, 9e9])).toEqual([1000, 4000000]);
    expect(speedRange([])).toEqual([20000, 2000000]);
    expect(speedTicks([5000, 2000000])).toEqual([5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000]);
    expect(speedTicks([1000, 4000000]).length).toBeLessThanOrEqual(9);
  });
  it("reads typed speeds in mm/s, or as a time across the measured travel", () => {
    expect(parseSpeed("240", 37998)).toBe(240000);
    expect(parseSpeed("12.5 mm/s", 37998)).toBe(12500);
    // 2.32 mm (Start 0.48 → End 2.8) in 60 ms is 38.7 mm/s.
    expect(parseSpeed("60 ms", 38011)).toBe(Math.round(2.32 / .06 * 1000));
    expect(parseSpeed("fast", 38011)).toBeUndefined();
    expect(parseSpeed("0", 38011)).toBeUndefined();
    expect(travelTime(38667, 38011)).toBeCloseTo(60, 0);
    expect(speedText(11600)).toBe("11.6 mm/s");
    expect(speedText(1006769)).toBe("1007 mm/s");
  });
});

describe("velocity curve points", () => {
  it("draws what the board plays: straight lines in speed, rounded at the end", () => {
    expect(curveValue(boardB, 45561)).toBeCloseTo(21, 5);
    expect(curveVelocity(boardB, 45561)).toBe(21);
    expect(curveVelocity(boardB, 5000)).toBe(1);
    expect(curveVelocity(boardB, 4000000)).toBe(127);
  });
  it("spreads points evenly by ratio, keeping the ends", () => {
    const even = respacePoints(boardB, 5);
    expect(validPoints(even)).toBe(true);
    expect(even[0].speed).toBe(11600);
    expect(even.at(-1)!.speed).toBe(1006769);
    const ratios = even.slice(1).map((p, i) => p.speed / even[i].speed);
    ratios.forEach(r => expect(r).toBeCloseTo(ratios[0], 2));
  });
  it("adds points only between neighbours and up to eight, and keeps at least four", () => {
    const four = respacePoints(boardB, 4);
    const five = addPoint(four, 50000, 200);
    expect(five).toHaveLength(5);
    expect(validPoints(five)).toBe(true);
    expect(addPoint(boardB, 50000, 30)).toBe(boardB);
    expect(addPoint(four, 1000, 1)).toBe(four);
    expect(addPoint(four, four[1].speed + 50, 10)).toBe(four);
    expect(removePoint(five, 2)).toHaveLength(4);
    expect(removePoint(four, 1)).toBe(four);
  });
});
