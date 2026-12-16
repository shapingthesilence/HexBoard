import type { CurvePoint, PressurePoint } from "./model.ts";

/** A fresh board's settings, as the firmware sets them (`velocity defaults`):
 * board B's calibration on 2026-12-15. The curves are the handles Sync draws;
 * the board plays them as `denseCurve` and `densePressure` give them. */
const curve = (n: number[]): CurvePoint[] => Array.from({ length: n.length / 3 }, (_, i) => ({ speed: n[3 * i], velocity: n[3 * i + 1], bend: n[3 * i + 2] }));
const pressure = (n: number[]): PressurePoint[] => Array.from({ length: n.length / 3 }, (_, i) => ({ input: n[3 * i], output: n[3 * i + 1], bend: n[3 * i + 2] }));

export const DEFAULT_CURVES: Record<"on" | "off", CurvePoint[]> = {
  on: curve([11600, 1, 0, 115340, 48, 21, 245875, 89, 0, 992860, 127, -21]),
  off: curve([22189, 1, 0, 86948, 35, 8, 168622, 64, 5, 350028, 127, 12])
};
/** Each engine's own: thresholds, pressure mode and range, pressure curve. */
export const DEFAULT_ENGINES = {
  threshold: { thresholds: [7864, 45875, 3277], pressure: [2, 57343, 59801, 65535], pressureCurve: pressure([0, 0, 0, 65535, 65535, 28]) },
  fixed: { thresholds: [1250, 1758, 744], pressure: [1, 57343, 60609, 65535],
    pressureCurve: pressure([0, 0, 0, 16384, 2191, 0, 32768, 7967, 0, 49151, 24789, 11, 65535, 65535, 8]) }
};
