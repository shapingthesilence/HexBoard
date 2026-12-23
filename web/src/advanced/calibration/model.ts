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
/** The player's engine choice that lets each sound play its own. */
export const EACH_SOUND = 255;
export interface LabConfig {
  capabilities: string[]; thresholds: number[]; engine: number[];
  /** Who chooses the engine: EACH_SOUND, or the engine every sound plays. Not in a profile. */
  engineChoice: number;
  /** The engine the sound that is loaded names. */
  soundEngine: number;
  minimum: number; maximum: number; pressure: number[];
  /** The pressure curve's handles, which the player edits. */
  pressureCurve: PressurePoint[];
  /** What the board plays for pressure: up to 32 points joined by straight lines. */
  pressurePlayed: PressurePoint[];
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
  engine: [0, 3, 64, 0, 492, 8028, 328, 16384, 1638, 49151, 3277, 30000], engineChoice: EACH_SOUND, soundEngine: 0,
  minimum: 1, maximum: 127, pressure: [2, 55705, 65535, 65535],
  pressureCurve: linearPressure(), pressurePlayed: linearPressure().map(({ input, output }) => ({ input, output })), pressureSmoothing: [12000, 192],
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
// ---- Pressure curves: how far into the pressure range (input) to the pressure sent (output), 0…65535. ----
/** A pressure curve point. Handles (the 2-8 points the player draws) carry a bend,
 * -100..100, shaping the stretch that ends at them as the velocity curves do. */
export interface PressurePoint { input: number; output: number; bend?: number }
export const PRESSURE_FULL = 65535, PRESSURE_HANDLES = 8, PRESSURE_DENSE = 32;
/** The least room between two handles: 1% of the range. */
export const PRESSURE_GAP = 655;
export const linearPressure = (): PressurePoint[] => [{ input: 0, output: 0, bend: 0 }, { input: PRESSURE_FULL, output: PRESSURE_FULL, bend: 0 }];
/** 2 to `max` points from no pressure at the start of the range to full at its end,
 * `gap` apart, never falling. */
export function validPressure(points: PressurePoint[], max = PRESSURE_HANDLES, gap = PRESSURE_GAP) {
  const n = points.length;
  return n >= 2 && n <= max && points.every((p, i) => Boolean(p) && Number.isInteger(p.input) && Number.isInteger(p.output) &&
      p.input >= 0 && p.input <= PRESSURE_FULL && p.output >= 0 && p.output <= PRESSURE_FULL &&
      (p.bend === undefined || (Number.isInteger(p.bend) && p.bend >= -100 && p.bend <= 100)) &&
      (!i || (Boolean(points[i - 1]) && p.input >= points[i - 1].input + gap && p.output >= points[i - 1].output))) &&
    points[0].input === 0 && points[0].output === 0 && points[n - 1].input === PRESSURE_FULL && points[n - 1].output === PRESSURE_FULL;
}
/** The pressure the board sends for an input: straight lines between points,
 * rounded as the board rounds (src/scanner/pressure_mapping.h). */
export function pressureAt(points: PressurePoint[], input: number) {
  if (points.length < 2) return input;
  const x = Math.max(0, Math.min(PRESSURE_FULL, Math.round(input)));
  let i = 1; while (i < points.length - 1 && x >= points[i].input) ++i;
  const a = points[i - 1], b = points[i], span = b.input - a.input;
  return a.output + Math.floor(((x - a.input) * (b.output - a.output) + Math.floor(span / 2)) / span);
}
/** The drawn pressure curve between handles: straight, or bent. */
export function pressureShape(handles: PressurePoint[], input: number): number {
  for (let i = 1; i < handles.length; i++) if (input <= handles[i].input) {
    const a = handles[i - 1], b = handles[i], t = Math.max(0, (input - a.input) / (b.input - a.input));
    return a.output + (b.output - a.output) * envelopeCurve(t, (b.bend ?? 0) / 100);
  }
  return handles.at(-1)?.output ?? input;
}
/** The points the board plays for these handles: every handle, then up to 32 in
 * all, each added where the straight pieces stray furthest from the drawn curve,
 * until none strays by more than a quarter of a percent. */
export function densePressure(handles: PressurePoint[]): PressurePoint[] {
  const points = handles.map(({ input, output }) => ({ input, output }));
  while (points.length < PRESSURE_DENSE) {
    let best: { error: number; at: number; point: PressurePoint } | undefined;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (b.input - a.input < 2 || b.output - a.output < 2) continue;
      for (let k = 1; k < 16; k++) {
        const input = Math.max(a.input + 1, Math.min(b.input - 1, Math.round(a.input + (b.input - a.input) * k / 16)));
        const want = pressureShape(handles, input), straight = a.output + (input - a.input) * (b.output - a.output) / (b.input - a.input);
        const error = Math.abs(straight - want);
        if (error > (best?.error ?? PRESSURE_FULL / 400))
          best = { error, at: i, point: { input, output: Math.max(a.output, Math.min(b.output, Math.round(want))) } };
      }
    }
    if (!best) break;
    points.splice(best.at, 0, best.point);
  }
  return points;
}
/** Up to 8 handles for a pressure curve the board holds without them: itself when
 * short enough, otherwise points chosen evenly along it. */
export function pressureHandlesFor(played: PressurePoint[]): PressurePoint[] {
  if (!validPressure(played, PRESSURE_DENSE, 1)) return linearPressure();
  const chosen = played.length <= PRESSURE_HANDLES ? played : Array.from({ length: PRESSURE_HANDLES }, (_, i) => played[Math.round(i * (played.length - 1) / (PRESSURE_HANDLES - 1))]);
  return chosen.map(({ input, output }) => ({ input, output, bend: 0 }));
}
const pinned = (points: PressurePoint[], i: number) => i === 0 || i === points.length - 1;
/** Move a handle between its neighbours; the ends stay where they are. */
export function movePressure(points: PressurePoint[], i: number, input: number, output: number) {
  if (pinned(points, i)) return points;
  return points.map((p, j) => j !== i ? p : { ...p,
    input: Math.max(points[i - 1].input + PRESSURE_GAP, Math.min(points[i + 1].input - PRESSURE_GAP, Math.round(input))),
    output: Math.max(points[i - 1].output, Math.min(points[i + 1].output, Math.round(output))) });
}
/** Insert a handle where there is room (at most 8, 1% from its neighbours); otherwise unchanged. */
export function addPressure(points: PressurePoint[], input: number, output: number) {
  const at = points.findIndex(p => p.input > input), x = Math.round(input);
  if (points.length >= PRESSURE_HANDLES || at <= 0) return points;
  const before = points[at - 1], after = points[at];
  if (x < before.input + PRESSURE_GAP || x > after.input - PRESSURE_GAP) return points;
  return [...points.slice(0, at), { input: x, output: Math.max(before.output, Math.min(after.output, Math.round(output))), bend: 0 }, ...points.slice(at)];
}
/** Remove a handle, never an end. */
export const removePressure = (points: PressurePoint[], i: number) => pinned(points, i) ? points : points.filter((_, j) => j !== i);
/** Bend the stretch that ends at handle `i`, -100..100. */
export const bendPressure = (points: PressurePoint[], i: number, bend: number) =>
  points.map((p, j) => j !== i || j === 0 ? p : { ...p, bend: Math.max(-100, Math.min(100, Math.round(bend))) });
// Reject incomplete config responses instead of replacing a usable draft with defaults.
export function parseConfig(lines: string[]): LabConfig {
  const result = defaultConfig();
  let threshold = false, settings = false, completed = false;
  const manual: number[] = [];
  const handles: Record<"on" | "off", CurvePoint[]> = { on: [], off: [] };
  const pressurePlayed: PressurePoint[] = [], pressureHandles: PressurePoint[] = [];
  let pressureCount = -1;
  for (const line of lines) {
    const p = line.split(","), n = p.slice(2).map(Number);
    if (p[0] !== "tr") continue;
    switch (p[1]) {
      case "cap": result.capabilities = p.slice(2); break;
      case "c": result.thresholds = n; threshold = true; break;
      case "p": result.minimum = n[4]; result.maximum = n[5]; settings = true; break;
      case "engine": result.engine = n; break;
      case "engine_choice": result.engineChoice = n[0]; result.soundEngine = n[1]; break;
      case "pressure": result.pressure = n; break;
      case "pressure_curve": pressureCount = n[0]; break;
      case "pxy": pressurePlayed[n[0]] = { input: n[1], output: n[2] }; break;
      case "phandle": pressureHandles[n[0]] = { input: n[1], output: n[2], bend: n[3] }; break;
      case "pressure_smoothing": result.pressureSmoothing = n.slice(0, 2); break;
      case "v": manual[n[0]] = n[1]; break;
      case "curve": if (p[2] === "on" || p[2] === "off") { result.played[p[2]] = []; result.customCurves[p[2]] = Number(p[3]) > 0; } break;
      case "xy": if (p[2] === "on" || p[2] === "off") result.played[p[2]][Number(p[3])] = { speed: Number(p[4]), velocity: Number(p[5]) }; break;
      case "handle": if (p[2] === "on" || p[2] === "off") handles[p[2]][Number(p[3])] = { speed: Number(p[4]), velocity: Number(p[5]), bend: Number(p[6]) }; break;
      case "config_end": completed = true; break;
    }
  }
  if (!completed || !threshold || !settings || result.thresholds.length !== 3 ||
      result.engine.length !== 12 || result.pressure.length !== 4 || result.pressureSmoothing.length !== 2 ||
      [...result.thresholds, ...result.engine, ...result.pressure, ...result.pressureSmoothing, result.minimum, result.maximum].some(n => !Number.isInteger(n) || n < 0))
    throw Error("The board returned incomplete calibration settings. Refresh or reconnect.");
  if (!["curve_speed", "curve_dense", "engine_settings", "pressure_dense"].every(c => result.capabilities.includes(c)))
    throw Error("Update the board firmware to edit velocity and pressure curves.");
  const complete = (points: unknown[]) => Object.keys(points).length === points.length;
  if (pressureCount !== pressurePlayed.length || !complete(pressurePlayed) || !validPressure(pressurePlayed, PRESSURE_DENSE, 1))
    throw Error("The board returned an invalid pressure curve.");
  result.pressurePlayed = pressurePlayed;
  result.pressureCurve = pressureHandles.length && complete(pressureHandles) && validPressure(pressureHandles) ? pressureHandles : pressureHandlesFor(pressurePlayed);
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
