import { describe, expect, it } from "vitest";
import { parseSpeed, speedAt, speedPosition, speedRange, speedText, speedTicks, travelTime } from "./speedAxis.ts";
import { addPoint, bendPoint, curveValue, curveVelocity, defaultConfig, denseCurve, handlesFor, parseConfig, removePoint, respacePoints, shapeValue, validPoints, type CurvePoint } from "./model.ts";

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

describe("curves drawn on the log axis, played as straight pieces", () => {
  const worst = (handles: CurvePoint[]) => {
    const played = denseCurve(handles);
    let most = 0;
    for (let i = 0; i <= 2000; i++) {
      const speed = handles[0].speed * Math.pow(handles.at(-1)!.speed / handles[0].speed, i / 2000);
      most = Math.max(most, Math.abs(curveValue(played, speed) - shapeValue(handles, speed)));
    }
    return { played, most };
  };
  it("follows board B's straight lines to within rounding, in 32 points or fewer", () => {
    const { played, most } = worst(boardB);
    expect(played.length).toBeLessThanOrEqual(32);
    expect(validPoints(played, 32)).toBe(true);
    // Every handle is played exactly, so corners stay where they were drawn.
    for (const h of boardB) expect(played).toContainEqual({ speed: h.speed, velocity: h.velocity });
    expect(most).toBeLessThan(.6);
    // Between two handles, the log-axis midpoint is the halfway velocity, not the bowed one straight in speed would give.
    expect(shapeValue(boardB, Math.round(Math.sqrt(13572 * 77550)))).toBeCloseTo(21, 0);
    expect(curveValue(boardB, Math.round(Math.sqrt(13572 * 77550)))).toBeLessThan(15);
    expect(curveVelocity(played, Math.round(Math.sqrt(13572 * 77550)))).toBe(21);
  });
  it("gives the points the firmware's defaults play (threshold_strike.cpp restoreDefaults)", () => {
    // If this changes, regenerate those tables: a fresh board must play what Sync draws.
    expect(denseCurve(boardB).map(p => p.speed)).toEqual([11600,13572,17881,23558,36176,52966,77550,102075,134356,171213,218182,318119,384254,464139,570454,701121,1006769]);
    expect(denseCurve(boardB).map(p => p.velocity)).toEqual([1,4,9,15,23,31,38,49,60,69,79,93,101,110,116,122,127]);
    const release = [[18376, 1], [22289, 6], [72510, 43], [80718, 50], [114991, 67], [172841, 86], [305132, 113], [458637, 127]].map(([speed, velocity]) => ({ speed, velocity }));
    expect(denseCurve(release).map(p => p.speed)).toEqual([18376,22289,27425,31058,35173,43278,57855,72510,80718,96342,114991,140979,172841,206435,229650,255476,305132,374092,458637]);
    expect(denseCurve(release).map(p => p.velocity)).toEqual([1,6,13,16,20,27,36,43,50,58,67,76,86,94,99,105,113,120,127]);
  });
  it("bends a stretch like the synth curves and still plays it closely", () => {
    const bent = bendPoint(boardB, 2, -80);
    expect(bent[2].bend).toBe(-80);
    expect(bendPoint(boardB, 0, 50)[0].bend).toBeUndefined();  // The first point shapes nothing.
    expect(bendPoint(boardB, 3, 400)[3].bend).toBe(100);
    const middle = Math.round(Math.sqrt(13572 * 77550));
    expect(shapeValue(bent, middle)).toBeGreaterThan(shapeValue(boardB, middle) + 10);  // Negative rises fast.
    const { played, most } = worst(bent);
    expect(validPoints(played, 32)).toBe(true);
    expect(most).toBeLessThan(.7);
  });
  it("spends no points it cannot space, and keeps a four-point curve valid", () => {
    const tight = [{ speed: 10000, velocity: 1 }, { speed: 10300, velocity: 60 }, { speed: 10600, velocity: 90 }, { speed: 10900, velocity: 127 }];
    const played = denseCurve(tight);
    expect(validPoints(played, 32)).toBe(true);
    expect(played.length).toBeLessThanOrEqual(10);
    expect(validPoints(denseCurve(respacePoints(boardB, 4)), 32)).toBe(true);
  });
  it("reads handles back from the board, or makes them from a curve without any", () => {
    const lines = (handles: string[], played: CurvePoint[]) => ["tr,c,7864,45875,3277", "tr,p,1288889,58000,2,1,1,127,8",
      "tr,cap,curve_speed,curve_dense,engine_settings,pressure_dense,pressure_ends,pressure_curve", `tr,engine,${defaultConfig().engine.join(",")}`, "tr,pressure,2,57343,59801,65535",
      "tr,pressure_curve,2", "tr,pxy,0,0,0", "tr,pxy,1,65535,65535", ...(["on", "off"] as const).flatMap(kind => [`tr,curve,${kind},${played.length}`,
        ...played.map((p, i) => `tr,xy,${kind},${i},${p.speed},${p.velocity}`), ...handles.map(h => h.replace("KIND", kind))]), "tr,config_end"];
    const drawn = bendPoint(boardB, 4, 30), played = denseCurve(drawn);
    const config = parseConfig(lines(drawn.map((p, i) => `tr,handle,KIND,${i},${p.speed},${p.velocity},${p.bend ?? 0}`), played));
    expect(config.curves.on.map(p => p.bend ?? 0)).toEqual(drawn.map(p => p.bend ?? 0));
    expect(config.played.on).toEqual(played);
    // Without handles, a long curve is represented by eight of its own points.
    const bare = parseConfig(lines([], played));
    expect(bare.curves.on).toEqual(handlesFor(played));
    expect(bare.curves.on).toHaveLength(8);
    expect(bare.curves.on[0].speed).toBe(played[0].speed);
    expect(bare.curves.on.at(-1)!.speed).toBe(played.at(-1)!.speed);
  });
  it("adds and moves points without losing bends", () => {
    const bent = bendPoint(boardB, 5, -50);
    expect(addPoint(respacePoints(bent, 6), 20000, 3).find(p => p.speed === 20000)?.bend).toBe(0);
    expect(respacePoints(bent, 8).every(p => p.bend === 0)).toBe(true);
  });
});
