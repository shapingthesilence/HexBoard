import { envelopeCurve } from "../synth/envelopeCurve.ts";

// Speeds are integer micrometers/second (1000 = 1 mm/s).
/** A curve point. Handles (the 4-8 points the player draws) carry a bend,
 * -100..100, shaping the stretch that ends at them as the synth curves do. */
export interface CurvePoint { speed: number; velocity: number; bend?: number }
export interface Strike {
  key: number; velocity: number; travel: number; frame: number; kind: "on" | "off";
  us: number | null; speed: number | null; engine?: number; measurement?: number; flags?: number;
}
export interface PressureSample {
  key: number; frame: number; time: number; raw: number; travel: number;
  pressure: number; valid: boolean; mode: number; start: number; fullEnd: number; damperEnd: number; firmTravel?: number;
}
export interface CapturePoint { frame: number; t: number; raw: number; time: number; mm: number; delta: number }
export interface Capture {
  count: number; channelCount: number; trigger: number; result: number; gaps: number;
  thresholds: number[];
  channels: Array<{ key: number; baseline: number; polarity: number; valid: boolean; rest: number; points: CapturePoint[] }>;
}
export interface LabConfig {
  capabilities: string[]; thresholds: number[]; engine: number[];
  minimum: number; maximum: number; pressure: number[]; pressureCurve: number[];
  /** Sensor smoothing time constant (µs) and change threshold (0–65535 of linear pressure). */
  pressureSmoothing: number[];
  /** The handles the player edits. */
  curves: Record<"on" | "off", CurvePoint[]>;
  /** What the board plays: up to 32 points joined by straight lines in speed. */
  played: Record<"on" | "off", CurvePoint[]>;
  customCurves: Record<"on" | "off", boolean>;
}
export const defaultConfig = (): LabConfig => ({
  capabilities: [], thresholds: [7864, 45875, 3277],
  engine: [0, 3, 64, 0, 492, 8028, 328, 16384, 1638, 49151, 3277, 30000],
  minimum: 1, maximum: 127, pressure: [2, 55705, 65535, 65535],
  pressureCurve: [16384, 32768, 49151], pressureSmoothing: [12000, 192],
  curves: { on: [], off: [] }, played: { on: [], off: [] }, customCurves: { on: false, off: false }
});
export function fields(line: string): Record<string, string> {
  return Object.fromEntries(line.split(",").slice(1).filter(part => part.includes("=")).map(part => {
    const i = part.indexOf("="); return [part.slice(0, i), part.slice(i + 1)];
  }));
}
export const DENSE_POINTS = 32;
/** 4-8 handles (or, with `max`, up to that many points) rising in speed, velocity never falling. */
export function validPoints(points: CurvePoint[], max = 8) {
  return points.length >= 4 && points.length <= max && points.every((p, i) =>
    (p?.bend === undefined || (Number.isInteger(p.bend) && p.bend >= -100 && p.bend <= 100)) &&
    Boolean(p) && Number.isInteger(p.speed) && p.speed >= 1 && p.speed <= 4000000 &&
    Number.isInteger(p.velocity) && p.velocity >= 1 && p.velocity <= 127 &&
    (!i || (Boolean(points[i-1]) && p.speed >= points[i-1].speed+100 && p.velocity >= points[i-1].velocity)));
}
/** The curve's velocity before the board rounds it to a whole number. */
export function curveValue(points: CurvePoint[], speed: number): number {
  if (!points.length) return 0;
  if (speed <= points[0].speed) return points[0].velocity;
  for (let i=1; i<points.length; i++) if (speed <= points[i].speed)
    return points[i-1].velocity + (speed-points[i-1].speed) *
      (points[i].velocity-points[i-1].velocity)/(points[i].speed-points[i-1].speed);
  return points.at(-1)!.velocity;
}
/** The velocity the board plays for a speed: straight lines between points, in speed. */
export const curveVelocity = (points: CurvePoint[], speed: number) => Math.round(curveValue(points, speed));
/** The drawn curve between handles: straight on the logarithmic speed axis, or bent. */
export function shapeValue(handles: CurvePoint[], speed: number): number {
  if (!handles.length) return 0;
  if (speed <= handles[0].speed) return handles[0].velocity;
  for (let i = 1; i < handles.length; i++) if (speed <= handles[i].speed) {
    const a = handles[i - 1], b = handles[i], t = Math.log(speed / a.speed) / Math.log(b.speed / a.speed);
    return a.velocity + (b.velocity - a.velocity) * envelopeCurve(t, (b.bend ?? 0) / 100);
  }
  return handles.at(-1)!.velocity;
}
/** The points the board plays for these handles: every handle, then up to 32
 * points in all, each added where the straight pieces (in speed, as the board
 * joins them) stray furthest from the drawn curve, until none strays by more
 * than rounding to whole velocities allows (0.6 of a step). The board never computes a logarithm. */
export function denseCurve(handles: CurvePoint[]): CurvePoint[] {
  const points = handles.map(({ speed, velocity }) => ({ speed, velocity }));
  while (points.length < DENSE_POINTS) {
    let best: { error: number; at: number; point: CurvePoint } | undefined;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      // Whole velocities: a stretch rising by one step or less cannot get closer.
      if (b.speed - a.speed < 200 || b.velocity - a.velocity <= 1) continue;
      for (let k = 1; k < 16; k++) {
        const speed = Math.max(a.speed + 100, Math.min(b.speed - 100, Math.round(a.speed * Math.pow(b.speed / a.speed, k / 16))));
        const want = shapeValue(handles, speed), straight = a.velocity + (speed - a.speed) * (b.velocity - a.velocity) / (b.speed - a.speed);
        const error = Math.abs(straight - want);
        if (error > (best?.error ?? .6))
          best = { error, at: i, point: { speed, velocity: Math.max(a.velocity, Math.min(b.velocity, Math.round(want))) } };
      }
    }
    if (!best) break;
    points.splice(best.at, 0, best.point);
  }
  return points;
}
/** Up to 8 handles for a curve the board holds without them (an older or guided
 * curve): itself when short enough, otherwise points chosen evenly along it. */
export function handlesFor(played: CurvePoint[]): CurvePoint[] {
  if (played.length <= 8) return played.map(({ speed, velocity }) => ({ speed, velocity, bend: 0 }));
  return Array.from({ length: 8 }, (_, i) => played[Math.round(i * (played.length - 1) / 7)]).map(({ speed, velocity }) => ({ speed, velocity, bend: 0 }));
}
export function movePoint(points: CurvePoint[], index: number, speed: number, velocity: number) {
  return points.map((p, i) => i !== index ? p : ({
    ...(p.bend === undefined ? {} : { bend: p.bend }),
    speed: Math.max(index ? points[index-1].speed+100 : 1,
      Math.min(index === points.length-1 ? 4000000 : points[index+1].speed-100, Math.round(speed))),
    velocity: Math.max(index ? points[index-1].velocity : 1,
      Math.min(index === points.length-1 ? 127 : points[index+1].velocity, Math.round(velocity)))
  }));
}
/** Spread `count` points evenly by ratio between the first and last speeds, on the drawn curve, unbent. */
export function respacePoints(points: CurvePoint[], count: number) {
  if (!points.length) return [];
  const soft = Math.max(1, Math.min(points[0].speed, 4000000-(count-1)*100));
  const hard = Math.max(points.at(-1)!.speed, soft+(count-1)*100);
  return Array.from({ length: count }, (_, i) => {
    const speed = Math.max(soft+i*100, Math.min(hard-(count-1-i)*100, Math.round(soft*Math.pow(hard/soft, i/(count-1)))));
    return { speed, velocity: Math.round(shapeValue(points, speed)), bend: 0 };
  });
}
/** Insert a point where the curve allows one (at most 8, 0.1 mm/s from its neighbours); otherwise unchanged. */
export function addPoint(points: CurvePoint[], speed: number, velocity: number) {
  const at = points.findIndex(p => p.speed > speed);
  if (points.length >= 8 || at <= 0) return points;
  const before = points[at-1], after = points[at], s = Math.round(speed);
  if (s < before.speed+100 || s > after.speed-100) return points;
  const v = Math.max(before.velocity, Math.min(after.velocity, Math.round(velocity)));
  return [...points.slice(0, at), { speed: s, velocity: v, bend: 0 }, ...points.slice(at)];
}
/** Bend the stretch that ends at handle `index`, -100..100. */
export const bendPoint = (points: CurvePoint[], index: number, bend: number) =>
  points.map((p, i) => i !== index || i === 0 ? p : { ...p, bend: Math.max(-100, Math.min(100, Math.round(bend))) });
/** Remove a point, keeping at least four. */
export const removePoint = (points: CurvePoint[], index: number) =>
  points.length > 4 ? points.filter((_, i) => i !== index) : points;
export function movePressurePoint(curve: number[], i: number, value: number) {
  return curve.map((p, j) => j !== i ? p : Math.max(i ? curve[i - 1] : 0,
    Math.min(i < 2 ? curve[i + 1] : 65535, Math.round(value))));
}
// Reject incomplete config responses instead of replacing a usable draft with defaults.
export function parseConfig(lines: string[]): LabConfig {
  const result = defaultConfig();
  let threshold = false, settings = false, completed = false;
  const manual: number[] = [];
  const handles: Record<"on" | "off", CurvePoint[]> = { on: [], off: [] };
  for (const line of lines) {
    const p = line.split(","), n = p.slice(2).map(Number);
    if (p[0] !== "tr") continue;
    switch (p[1]) {
      case "cap": result.capabilities = p.slice(2); break;
      case "c": result.thresholds = n; threshold = true; break;
      case "p": result.minimum = n[4]; result.maximum = n[5]; settings = true; break;
      case "engine": result.engine = n; break;
      case "pressure": result.pressure = n; break;
      case "pressure_curve": result.pressureCurve = n; break;
      case "pressure_smoothing": result.pressureSmoothing = n.slice(0, 2); break;
      case "v": manual[n[0]] = n[1]; break;
      case "curve": if (p[2] === "on" || p[2] === "off") { result.played[p[2]] = []; result.customCurves[p[2]] = Number(p[3]) > 0; } break;
      case "xy": if (p[2] === "on" || p[2] === "off") result.played[p[2]][Number(p[3])] = { speed: Number(p[4]), velocity: Number(p[5]) }; break;
      case "handle": if (p[2] === "on" || p[2] === "off") handles[p[2]][Number(p[3])] = { speed: Number(p[4]), velocity: Number(p[5]), bend: Number(p[6]) }; break;
      case "config_end": completed = true; break;
    }
  }
  if (!completed || !threshold || !settings || result.thresholds.length !== 3 ||
      result.engine.length !== 12 || result.pressure.length !== 4 || result.pressureCurve.length !== 3 || result.pressureSmoothing.length !== 2 ||
      [...result.thresholds, ...result.engine, ...result.pressure, ...result.pressureCurve, ...result.pressureSmoothing, result.minimum, result.maximum].some(n => !Number.isInteger(n) || n < 0))
    throw Error("The board returned incomplete calibration settings. Refresh or reconnect.");
  if (!["curve_speed", "curve_dense", "engine_settings"].every(c => result.capabilities.includes(c)))
    throw Error("Update the board firmware to edit velocity curves.");
  const complete = (points: CurvePoint[]) => Object.keys(points).length === points.length;
  for (const kind of ["on", "off"] as const) {
    // A curve the board plays without one of its own (guided calibration's) follows its strength levels.
    if (!result.played[kind].length) result.played[kind] = manual.map((speed, i) => ({ speed,
      velocity: Math.round(result.minimum + (result.maximum - result.minimum) * i / (manual.length - 1)) }));
    if (!validPoints(result.played[kind], DENSE_POINTS) || !complete(result.played[kind]))
      throw Error("The board returned an invalid velocity curve.");
    result.curves[kind] = handles[kind].length && complete(handles[kind]) && validPoints(handles[kind]) ? handles[kind] : handlesFor(result.played[kind]);
  }
  return result;
}
export function engineCommand(config: LabConfig) {
  const args = [...config.engine, ...config.thresholds, config.minimum, config.maximum];
  const [start, end, release] = config.thresholds;
  if (args.some(n => !Number.isInteger(n) || n < 0) || !(release < start && start < end) ||
      config.minimum < 1 || config.maximum > 127 || config.minimum > config.maximum ||
      config.engine[5] <= config.engine[4] || config.engine[7] <= config.engine[6] || config.engine[9] <= config.engine[8])
    throw Error(!(release < start && start < end)
      ? "Release must be below Arm/Start, and Arm/Start must be below Trigger/End. For Fixed Velocity try Release 0.04 mm, Re-arm 0.06 mm, Trigger 0.10 mm."
      : "Use whole-number velocity limits from 1 to 127, minimum no greater than maximum, and Hard measurements greater than Soft.");
  return `velocity engine ${args.join(" ")}`;
}
