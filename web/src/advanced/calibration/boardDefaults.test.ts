import { describe, expect, it } from "vitest";
import { DEFAULT_CURVES, DEFAULT_ENGINES } from "./boardDefaults.ts";
import { denseCurve, densePressure, validPoints, validPressure } from "./model.ts";

// The points a fresh board plays (threshold_strike.cpp: restoreDefaults and
// kDefaultPressure). If Sync's drawing changes, regenerate those tables: a fresh
// board must play what Sync draws.
describe("a fresh board's settings", () => {
  it("plays the velocity curves Sync draws", () => {
    expect(validPoints(DEFAULT_CURVES.on) && validPoints(DEFAULT_CURVES.off)).toBe(true);
    expect(denseCurve(DEFAULT_CURVES.on).map(p => [p.speed, p.velocity])).toEqual([
      [11600, 1], [23993, 9], [42224, 18], [115340, 48], [142704, 60], [176560, 71], [208355, 80], [245875, 89],
      [270490, 95], [286427, 97], [333668, 104], [396189, 110], [494084, 116], [700397, 122], [992860, 127]]);
    expect(denseCurve(DEFAULT_CURVES.off).map(p => [p.speed, p.velocity])).toEqual([
      [22189, 1], [35864, 11], [47838, 17], [62130, 24], [86948, 35], [121084, 48], [168622, 64], [266169, 96], [350028, 127]]);
  });
  it("plays each engine's pressure curve Sync draws", () => {
    const { threshold, fixed } = DEFAULT_ENGINES;
    expect(validPressure(threshold.pressureCurve) && validPressure(fixed.pressureCurve)).toBe(true);
    expect(densePressure(threshold.pressureCurve).map(p => [p.input, p.output])).toEqual([
      [0, 0], [6480, 2265], [12959, 4878], [23039, 9850], [28079, 12879], [33119, 16385], [37039, 19516], [40959, 23084],
      [44847, 27150], [48735, 31867], [51759, 36093], [54783, 40920], [57807, 46488], [60831, 52979], [63183, 58824], [65535, 65535]]);
    expect(densePressure(fixed.pressureCurve).map(p => [p.input, p.output])).toEqual([
      [0, 0], [16384, 2191], [32768, 7967], [37376, 11353], [41983, 15586], [45567, 19691], [49151, 24789], [51455, 29116],
      [53759, 33805], [56063, 38902], [58367, 44463], [60159, 49151], [61951, 54196], [63743, 59641], [65535, 65535]]);
  });
});
