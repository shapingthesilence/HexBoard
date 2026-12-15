import { describe, expect, it } from "vitest";
import { parsePressure, pressurePercent } from "./pressure.mjs";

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
  // The firmware's hallPressureCurve16 (src/scanner/pressure_mapping.h).
  const board = (input: number, curve: number[]) => {
    if (curve[0] === 16384 && curve[1] === 32768 && curve[2] === 49151) return input;
    const knots = [0, 16384, 32768, 49151, 65535], i = input < 16384 ? 0 : input < 32768 ? 1 : input < 49151 ? 2 : 3;
    const low = i ? curve[i - 1] : 0, high = i < 3 ? curve[i] : 65535, span = knots[i + 1] - knots[i];
    return low + Math.floor(((input - knots[i]) * (high - low) + Math.floor(span / 2)) / span);
  };
  it("draws what the board sends, within a hundredth of a percent", async () => {
    const { pressureOut } = await import("./Pressure.tsx");
    for (const curve of [[1997, 15507, 33990], [16384, 32768, 49151], [4096, 16384, 36864], [28672, 49152, 61440]])
      for (let input = 0; input <= 65535; input += 257)
        expect(Math.abs(pressureOut(curve, input / 65535 * 100) - board(input, curve))).toBeLessThan(7);
  });
});
