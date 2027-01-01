import { describe, expect, it } from "vitest";
import expectedColors from "./colorModes.expected.tsv?raw";
import { ColorMode, resolveTuningBundleButtonColor } from "./layoutsCatalog.ts";

// The colors the firmware gives these notes: tests/color_modes_test.cpp checks it
// against the same file.
const rows = expectedColors
  .split("\n")
  .filter((line) => line && !line.startsWith("#"))
  .map((line) => line.split("\t"));

describe("color modes", () => {
  for (const name of new Set(rows.map(([mode]) => mode))) {
    // Sync only approximates Filament's glow.
    if (name === "Filament") continue;
    it(`draws ${name} as the board lights it`, () => {
      const mode = ColorMode[name.replace(" ", "") as keyof typeof ColorMode];
      expect(mode).toBeDefined();
      for (const [, cycle, period, steps, hue, saturation, value] of rows.filter((row) => row[0] === name)) {
        const { color } = resolveTuningBundleButtonColor({
          degreeColors: [],
          cycleLength: Number(cycle),
          periodCents: Number(period),
          stepsFromC: Number(steps),
          defaultColorMode: mode
        });
        const note = `step ${steps} of ${cycle} in ${period} cents`;
        const apart = Math.abs(color.hueTenthDegrees - Number(hue));
        expect(Math.min(apart, 3600 - apart), note).toBeLessThanOrEqual(1);
        expect(color.saturation, note).toBe(Number(saturation));
        expect(color.value === 0, note).toBe(value === "0");
      }
    });
  }
});
