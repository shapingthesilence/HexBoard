import type { MidiMessageListener, MidiTransport } from "../../midi/types.ts";
import { decodePresetSyncFrame, encodeDefaultPresetSyncFrame, encodeU14 } from "../../protocol/index.ts";
import { DEFAULT_CURVES, DEFAULT_ENGINES } from "./boardDefaults.ts";
import { curveVelocity, denseCurve, densePressure, type CurvePoint, type PressurePoint } from "./model.ts";
import { pressureOut } from "./Pressure.tsx";
import { rawAt } from "./protocol.mjs";

/** A simulated board for `calibration-preview.html`: it answers Calibration's
 * requests the way the firmware does and plays a soft-to-hard strike every
 * second or so, scored through the curve it was last sent. */
const xy = (n: number[]) => Array.from({ length: n.length / 2 }, (_, i) => ({ speed: n[2 * i], velocity: n[2 * i + 1] }));
type PressureCurve = { handles: PressurePoint[]; played: PressurePoint[] };
const pressureCurve = (handles: PressurePoint[]): PressureCurve => ({ handles, played: densePressure(handles).map(({ input, output }) => ({ input, output })) });
/** One engine's settings on a fresh board. */
const fresh = (engine: "threshold" | "fixed") => {
  const { thresholds, pressure, pressureCurve: curve } = DEFAULT_ENGINES[engine];
  return { thresholds: [...thresholds], pressure: [...pressure], pressureCurve: pressureCurve(curve) };
};
const freshCurves = (): Record<"on" | "off", CurvePoint[]> => ({ on: DEFAULT_CURVES.on.map(p => ({ ...p })), off: DEFAULT_CURVES.off.map(p => ({ ...p })) });
export class PreviewBoard implements MidiTransport {
  label = "Preview board";
  readonly connected = true;
  private listeners = new Set<MidiMessageListener>();
  // A fresh board's curves, played as Sync draws them. A legacy board plays the
  // attack's 8 points alone.
  private handles = freshCurves();
  private curves: Record<"on" | "off", CurvePoint[]> = { on: denseCurve(this.handles.on), off: denseCurve(this.handles.off) };
  private staged: Record<"on" | "off", { count: number; points: CurvePoint[]; handles: CurvePoint[] } | null> = { on: null, off: null };
  /** `?legacy` plays 8 points straight in speed, as a board updated from version 8 does. */
  constructor(legacy = false) {
    if (!legacy) return;
    this.handles.on = xy([11600, 1, 13572, 4, 77550, 38, 134356, 60, 318119, 93, 464139, 110, 701121, 122, 1006769, 127]);
    this.curves.on = this.handles.on.map(({ speed, velocity }) => ({ speed, velocity }));
  }
  private thresholds = fresh("threshold").thresholds;
  private engine = [0, 3, 64, 0, 492, 8028, 328, 16384, 1638, 49151, 3277, 30000];
  private pressure = fresh("threshold").pressure;
  private pressureCurve = fresh("threshold").pressureCurve;
  private stagedPressure: { count: number; played: PressurePoint[]; handles: PressurePoint[] } | null = null;
  // The engine not in use keeps its own thresholds and pressure, as the board does.
  private waiting = fresh("fixed");
  // Who chooses the engine (255: each sound), and the loaded sound's engine.
  private choice = 255;
  private soundEngine = 0;
  private saved = true;
  private nextStrike = performance.now() + 800;
  private frame = 1000;
  subscribe(fn: MidiMessageListener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  async send(bytes: ArrayLike<number>) {
    const request = decodePresetSyncFrame(bytes), operation = request.payload[5];
    const text = operation === 1 ? this.command(String.fromCharCode(...request.payload.slice(6)))
      : operation === 3 ? this.live((request.payload[6] << 7) | request.payload[7]) : operation === 4 ? "lab,closed" : "lab,ready";
    const reply = text + "\n";
    setTimeout(() => {
      for (let offset = 0; offset < reply.length; offset += 128) {
        const data = [...reply.slice(offset, offset + 128)].map(c => c.charCodeAt(0));
        const frame = encodeDefaultPresetSyncFrame(0x33, request.transactionId, [1, offset + data.length === reply.length ? 1 : 0,
          ...encodeU14(offset), ...encodeU14(reply.length), ...data]);
        this.listeners.forEach(fn => fn(Uint8Array.from(frame)));
      }
    }, 4);
  }
  private command(command: string): string {
    const words = command.split(" ");
    if (command === "capture config") return [
      `tr,c,${this.thresholds.join(",")}`, "tr,p,1288889,58000,2,0,1,127,0",
      "tr,cap,curve_speed,curve_dense,engine_settings,pressure_dense,release_velocity,pressure_watch,pressure_ends,pressure_curve,engines,raw_damper,cal_peaks,cal_live,cal_peak_edit,cal_keys,pressure_smoothing",
      `tr,pressure,${this.pressure.join(",")}`, `tr,pressure_curve,${this.pressureCurve.played.length}`,
      ...this.pressureCurve.played.map((p, i) => `tr,pxy,${i},${p.input},${p.output}`),
      ...this.pressureCurve.handles.map((p, i) => `tr,phandle,${i},${p.input},${p.output},${p.bend ?? 0}`), "tr,pressure_smoothing,12000,192,893,8000",
      `tr,engine_choice,${this.choice},${this.soundEngine}`, `tr,engine,${this.engine.join(",")}`,
      ...(["on", "off"] as const).flatMap(kind => [`tr,curve,${kind},${this.curves[kind].length}`,
        ...this.curves[kind].map((p, i) => `tr,xy,${kind},${i},${p.speed},${p.velocity}`),
        ...this.handles[kind].map((p, i) => `tr,handle,${kind},${i},${p.speed},${p.velocity},${p.bend ?? 0}`)]),
      "tr,config_end"].join("\n");
    if (words[0] === "cal") return this.hall(words);
    if (command === "velocity status") return `velocity,status,profile=1,manual_saved=${this.saved ? 1 : 0},manual_status=idle`;
    if (words[0] === "velocity" && ["save", "load"].includes(words[1])) { this.saved = true; return `velocity,${words[1]},ok`; }
    // Every other change to the board's settings leaves them unsaved.
    if (words[0] === "velocity" && !["status", "pressure_trace", "use"].includes(words[1])) this.saved = false;
    if (words[0] === "velocity" && words[1] === "pressure_config") {
      this.pressure = [["off", "full", "damper"].indexOf(words[2]), ...words.slice(3).map(Number)];
      return "velocity,pressure_config";
    }
    if (words[0] === "velocity" && words[1]?.startsWith("pressure_curve_")) {
      const n = words.slice(2).map(Number);
      if (words[1] === "pressure_curve_begin") this.stagedPressure = { count: n[0], played: [], handles: [] };
      else if (!this.stagedPressure) return "error,pressure_curve_points";
      else if (words[1] === "pressure_curve_add") for (let i = 0; i < n.length; i += 2) this.stagedPressure.played.push({ input: n[i], output: n[i + 1] });
      else if (words[1] === "pressure_curve_handles") this.stagedPressure.handles = Array.from({ length: n[0] }, (_, i) => ({ input: n[1 + 3 * i], output: n[2 + 3 * i], bend: n[3 + 3 * i] }));
      else if (words[1] === "pressure_curve_commit") {
        const staged = this.stagedPressure; this.stagedPressure = null;
        if (staged.played.length !== staged.count) return "error,pressure_curve_points";
        this.pressureCurve = { handles: staged.handles, played: staged.played };
      }
      return `velocity,${words[1]}`;
    }
    if (words[0] === "velocity" && words[1] === "curve_speed_xy") {
      const kind = words[2] as "on" | "off", n = words.slice(4).map(Number);
      this.curves[kind] = Array.from({ length: Number(words[3]) }, (_, i) => ({ speed: n[2 * i], velocity: n[2 * i + 1] }));
      return "velocity,curve_speed_xy";
    }
    if (words[0] === "velocity" && words[1]?.startsWith("curve_")) {
      const kind = words[2] as "on" | "off", n = words.slice(3).map(Number);
      if (words[1] === "curve_begin") this.staged[kind] = { count: n[0], points: [], handles: [] };
      else if (!this.staged[kind]) return "error,velocity_curve_points";
      else if (words[1] === "curve_add") for (let i = 0; i < n.length; i += 2) this.staged[kind]!.points.push({ speed: n[i], velocity: n[i + 1] });
      else if (words[1] === "curve_handles") this.staged[kind]!.handles = Array.from({ length: n[0] }, (_, i) => ({ speed: n[1 + 3 * i], velocity: n[2 + 3 * i], bend: n[3 + 3 * i] }));
      else if (words[1] === "curve_commit") {
        const staged = this.staged[kind]!; this.staged[kind] = null;
        if (staged.points.length !== staged.count) return "error,velocity_curve_points";
        this.curves[kind] = staged.points; this.handles[kind] = staged.handles;
      }
      return `velocity,${words[1]}`;
    }
    if (words[0] === "velocity" && words[1] === "use") {
      this.choice = words[2] === "sound" ? 255 : words[2] === "fixed" ? 4 : 0;
      this.play(this.choice === 255 ? this.soundEngine : this.choice);
      return "velocity,use";
    }
    if (words[0] === "velocity" && words[1] === "defaults") {
      // Only that engine's settings (Threshold Strike's include the curves); the engine that plays stays.
      const fixed = words[2] === "fixed", playing = this.engine[0];
      this.play(fixed ? 4 : 0);
      this.engine = [fixed ? 4 : 0, 3, fixed ? 64 : this.engine[2], 0, 492, 8028, 328, 16384, 1638, 49151, 3277, 30000];
      ({ thresholds: this.thresholds, pressure: this.pressure, pressureCurve: this.pressureCurve } = fresh(fixed ? "fixed" : "threshold"));
      if (!fixed) {
        this.handles = freshCurves();
        this.curves = { on: denseCurve(this.handles.on), off: denseCurve(this.handles.off) };
      }
      this.play(playing);
      return "velocity,defaults";
    }
    if (words[0] === "velocity" && words[1] === "engine") {
      const n = words.slice(2).map(Number); this.engine = n.slice(0, 12); this.thresholds = n.slice(12, 15);
      return "velocity,engine";
    }
    return "ok";
  }
  // Hall calibration: key 40 is weak and key 7 drifted since the factory copy. A
  // sweep presses its keys by itself once rest is measured.
  private factory = Array.from({ length: 133 }, (_, key) => 1190 + (key * 37) % 97 + (key % 11) * 4);
  private peaks = this.factory.map((v, key) => key === 40 ? 1062 : key === 7 ? v - 130 : v);
  private sweep: { keys: number[]; at: number } | null = null;
  private measured = "loaded";
  private pressed(key: number) { return key === 40 ? 1070 : 1200 + (key * 53) % 120; }
  private hall(words: string[]): string {
    const keys = words[2] ? [...words[2]].flatMap((digit, i) => [0, 1, 2, 3].filter(bit => parseInt(digit, 16) >> bit & 1).map(bit => i * 4 + bit)) : this.peaks.map((_, key) => key);
    const since = this.sweep ? performance.now() - this.sweep.at - 400 : 0;
    const now = this.sweep ? this.peaks.map((v, key) => { const i = this.sweep!.keys.indexOf(key); return i < 0 ? v : since > i * 60 ? this.pressed(key) : 0; }) : this.peaks;
    const status = () => `cal,status=${this.sweep ? since < 0 ? "rest" : "running" : this.measured},source=flash,valid=${this.sweep ? 0 : 133},protected=factory`;
    switch (words[1]) {
      case "start": this.sweep = { keys, at: performance.now() }; return "cal,start,rest_ms=250";
      case "finish": this.peaks = now; this.sweep = null; this.measured = "done"; return status();
      case "restore": keys.forEach(key => { this.peaks[key] = this.factory[key]; }); this.measured = "done"; return status();
      case "peak": this.peaks[Number(words[2])] = Number(words[3]); this.measured = "done"; return "cal,peak,applied";
      case "save": this.measured = "saved"; return "cal,save";
      case "protected": return `cal,protected_peaks,${this.factory.join(",")}\ncal,protected,copy=factory`;
      case "live": return `cal,raw,${this.peaks.map((_, key) => 2150 + (key * 29) % 90).join(",")}`;
      case "progress": return [`cal,peaks,${now.join(",")}`, `cal,rests,${this.peaks.map((_, key) => 2150 + (key * 29) % 90).join(",")}`,
        `cal,limits,${this.peaks.map(() => this.sweep ? 0 : 1800).join(",")}`, "cal,peak_edit,min=23,weak=1145"].join("\n");
      default: return status();
    }
  }
  /** Play an engine with its own thresholds and pressure; the other's wait. */
  private play(kind: number) {
    if (kind === this.engine[0]) return;
    const now = { thresholds: this.thresholds, pressure: this.pressure, pressureCurve: this.pressureCurve };
    ({ thresholds: this.thresholds, pressure: this.pressure, pressureCurve: this.pressureCurve } = this.waiting);
    this.waiting = now; this.engine = [kind, ...this.engine.slice(1)];
  }
  private live(monitored: number): string {
    const now = performance.now();
    // The monitored key rises and falls slowly, so the travel strip has a live depth to show.
    // It presses past the damper start, as a player leaning into a held note does.
    const travel = Math.round(33000 + 32000 * Math.sin(now / 1400)), [mode, start, fullEnd, damperEnd] = this.pressure;
    const channel = { key: 0, baseline: 0, polarity: 1, valid: true, rest: 0, points: [] }, firm = 1319;
    const delta = Math.round(rawAt(travel * 4 / 65535, channel)), from = rawAt(start * 4 / 65535, channel), to = firm * damperEnd / 65535;
    const input = mode === 1 ? Math.min(1, travel / fullEnd) : mode === 2 ? Math.max(0, Math.min(1, (delta - from) / (to - from))) : 0;
    const pressure = mode ? Math.round(pressureOut(this.pressureCurve.played, input * 100)) : 0;
    const held = `pressure,${monitored},${this.frame},${Math.round(now * 1000) >>> 0},${2000 + delta},${travel},${pressure},1,${this.pressure.join(",")}\n` +
      `pressure_raw,key=${monitored},start=${Math.round(from)},end=${Math.round(to)},firm=${firm},baseline=2000,polarity=1,ready=1`;
    if (now < this.nextStrike) return held;
    this.nextStrike = now + 700 + Math.random() * 900;
    // Log-uniform speeds, as soft-to-hard playing spreads them.
    const speed = Math.round(12000 * Math.pow(90, Math.random())), off = Math.random() < .3;
    const kind = off ? "off" : "on", velocity = Math.max(1, curveVelocity(this.curves[kind], speed));
    const key = 40 + Math.floor(Math.random() * 40), us = Math.round(2.32e9 / speed), frame = this.frame += 1000;
    return held + "\n" + (off ? `velocity_off,${key},${frame},${this.thresholds[2]},${velocity},${us},0,0,0,${speed}`
      : `velocity,${key},${velocity},${us},0,0,${this.thresholds[1]},${frame},0,${speed}`);
  }
}
