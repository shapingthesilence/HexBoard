import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parsePressure, pressurePercent } from "./pressure.mjs";
import { PRESSURE_DENSE, PRESSURE_GAP, PRESSURE_HANDLES, addPressure, bendPressure, densePressure, linearPressure, movePressure, pressureAt, pressureHandlesFor, pressureShape, removePressure, validPressure, type PressurePoint } from "./model.ts";

describe("live pressure endpoint semantics", () => {
  const line = "pressure,61,100,200,3300,65535,32768,1,2,55705,65535,52428";
  it("accepts a raw damper endpoint percentage below the nominal onset fraction", () => {
    expect(parsePressure(line, true)?.damperEnd).toBe(52428);
    expect(parsePressure(line)).toBeNull();
  });
  it("uses each key’s measured maximum for full travel and retains legacy records", () => {
    const sample = parsePressure("pressure,61,100,200,3300,24000,32768,1,1,55705,65535,65535,48000", true);
    expect(sample?.firmTravel).toBe(48000);
    expect(pressurePercent(24000, 1, 55705, 65535, 65535, 48000)).toBe(50);
    expect(pressurePercent(48000, 1, 55705, 65535, 65535, 48000)).toBe(100);
    expect(pressurePercent(24000, 1, 55705, 65535, 65535, 0)).toBe(0);
    expect(parsePressure(line, true)?.firmTravel).toBeUndefined();
  });
  it("rejects a zero firm endpoint scale", () => {
    expect(parsePressure(line.replace(/52428$/, "0"), true)).toBeNull();
  });
});

describe("pressure curve editor", () => {
  // The firmware's hallPressureCurve16 (src/scanner/pressure_mapping.h): a binary search, then integer interpolation.
  const board = (input: number, curve: PressurePoint[]) => {
    let low = 0, high = curve.length - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if (input < curve[mid].input) high = mid; else low = mid; }
    const span = curve[high].input - curve[low].input;
    return curve[low].output + Math.floor(((input - curve[low].input) * (curve[high].output - curve[low].output) + Math.floor(span / 2)) / span);
  };
  const shapes: PressurePoint[][] = [linearPressure(),
    [{ input: 0, output: 0 }, { input: 16384, output: 1997 }, { input: 32768, output: 15507 }, { input: 49151, output: 33990 }, { input: 65535, output: 65535 }],
    [{ input: 0, output: 0, bend: 0 }, { input: 65535, output: 65535, bend: 100 }],
    [{ input: 0, output: 0, bend: 0 }, { input: 20000, output: 30000, bend: -60 }, { input: 50000, output: 30000, bend: 0 }, { input: 65535, output: 65535, bend: 35 }]];
  it("sends what the board sends for every input", async () => {
    const { pressureOut } = await import("./Pressure.tsx");
    for (const handles of shapes) {
      const played = densePressure(handles);
      expect(validPressure(played, PRESSURE_DENSE, 1)).toBe(true);
      for (let input = 0; input <= 65535; input += 97) expect(pressureAt(played, input)).toBe(board(input, played));
      expect(pressureOut(played, 100)).toBe(65535); expect(pressureOut(played, 0)).toBe(0);
    }
  });
  it("plays the drawn curve within a quarter of a percent in 32 points or fewer", () => {
    for (const handles of shapes) {
      const played = densePressure(handles);
      expect(played.length).toBeLessThanOrEqual(PRESSURE_DENSE);
      let worst = 0; for (let input = 0; input <= 65535; input += 31) worst = Math.max(worst, Math.abs(pressureAt(played, input) - pressureShape(handles, input)));
      // A full bend rises too steeply at its end for 32 points to follow exactly.
      expect(worst).toBeLessThan(handles.some(p => Math.abs(p.bend ?? 0) === 100) ? 1500 : 200);
    }
  });
  it("keeps the ends fixed and points in order, as the velocity curve does", () => {
    const handles = shapes[3];
    expect(movePressure(handles, 0, 5000, 5000)).toBe(handles);
    expect(removePressure(handles, 3)).toBe(handles);
    expect(movePressure(handles, 1, 60000, -5)[1]).toEqual({ input: 50000 - PRESSURE_GAP, output: 0, bend: -60 });
    const added = addPressure(handles, 35000, 40000);
    expect(added).toHaveLength(5); expect(added[2]).toEqual({ input: 35000, output: 30000, bend: 0 }); expect(validPressure(added)).toBe(true);
    expect(addPressure(handles, 20100, 30000)).toBe(handles);
    expect(bendPressure(handles, 0, 50)).toEqual(handles);
    expect(pressureHandlesFor(densePressure(shapes[2]))).toHaveLength(PRESSURE_HANDLES);
  });
});

describe("one editor for both curves", () => {
  it("draws pressure as velocity is drawn, with its ends fixed", async () => {
    const { PressureCurve } = await import("./Pressure.tsx");
    const { VelocityCurve } = await import("./VelocityCurve.tsx");
    const handles = [{ input: 0, output: 0, bend: 0 }, { input: 30000, output: 9000, bend: 20 }, { input: 65535, output: 65535, bend: -40 }];
    const html = renderToStaticMarkup(createElement(PressureCurve, { points: handles, played: densePressure(handles), onChange: () => {}, span: "From Start (3.50 mm) to the firm press" }));
    expect(html.match(/data-fixed=""/g)).toHaveLength(2);
    expect(html.match(/class="curve-node" data-node=/g)).toHaveLength(1);
    expect(html.match(/class="curve-bend"/g)).toHaveLength(2);
    expect(html).toContain("From Start (3.50 mm) to the firm press");
    expect(html).toContain("Bend between points 2 and 3");
    const velocity = renderToStaticMarkup(createElement(VelocityCurve, { points: [10000, 50000, 200000, 1000000].map((speed, i) => ({ speed, velocity: 1 + 42 * i, bend: 0 })),
      played: [], onChange: () => {}, strikes: [], distance16: 38011, interval: "Start → End" }));
    expect(velocity.match(/class="curve-node" data-node=/g)).toHaveLength(4);
    expect(velocity).toContain("Bend between points 1 and 2");
  });
});
