import type { MidiMessageListener, MidiTransport } from "../../midi/types.ts";
import { decodePresetSyncFrame, encodeDefaultPresetSyncFrame, encodeU14 } from "../../protocol/index.ts";
import { curveVelocity, denseCurve, type CurvePoint } from "./model.ts";

/** A simulated board for `calibration-preview.html`: it answers Calibration's
 * requests the way the firmware does and plays a soft-to-hard strike every
 * second or so, scored through the curve it was last sent. */
const xy = (n: number[]) => Array.from({ length: n.length / 2 }, (_, i) => ({ speed: n[2 * i], velocity: n[2 * i + 1] }));
export class PreviewBoard implements MidiTransport {
  label = "Preview board";
  private listeners = new Set<MidiMessageListener>();
  // Board B's calibration on 2026-12-15, the firmware's defaults: its 8 points
  // as handles, played as Sync draws them. A legacy board plays the points alone.
  private handles: Record<"on" | "off", CurvePoint[]> = {
    on: xy([11600, 1, 13572, 4, 77550, 38, 134356, 60, 318119, 93, 464139, 110, 701121, 122, 1006769, 127]),
    off: xy([18376, 1, 22289, 6, 72510, 43, 80718, 50, 114991, 67, 172841, 86, 305132, 113, 458637, 127])
  };
  private curves: Record<"on" | "off", CurvePoint[]> = { on: denseCurve(this.handles.on), off: denseCurve(this.handles.off) };
  private staged: Record<"on" | "off", { count: number; points: CurvePoint[]; handles: CurvePoint[] } | null> = { on: null, off: null };
  /** `?legacy` plays the attack's 8 points straight in speed, as a board updated from version 8 does. */
  constructor(legacy = false) { if (legacy) this.curves.on = this.handles.on.map(({ speed, velocity }) => ({ speed, velocity })); }
  private thresholds = [7864, 45875, 3277];
  private engine = [0, 3, 64, 0, 492, 8028, 328, 16384, 1638, 49151, 3277, 30000];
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
      "tr,cap,curve_speed,curve_dense,release_velocity,pressure_watch,pressure_ends,pressure_curve,engines,raw_damper,cal_peaks,cal_live,cal_peak_edit,pressure_smoothing",
      "tr,pressure,2,57343,59801,65535", "tr,pressure_curve,2191,7967,24789", "tr,pressure_smoothing,12000,192,893,8000",
      `tr,engine,${this.engine.join(",")}`,
      ...(["on", "off"] as const).flatMap(kind => [`tr,curve,${kind},${this.curves[kind].length}`,
        ...this.curves[kind].map((p, i) => `tr,xy,${kind},${i},${p.speed},${p.velocity}`),
        ...this.handles[kind].map((p, i) => `tr,handle,${kind},${i},${p.speed},${p.velocity},${p.bend ?? 0}`)]),
      "tr,config_end"].join("\n");
    if (command === "cal status") return "cal,status=idle,valid=133";
    if (command === "velocity status") return "velocity,status,manual_status=idle";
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
    if (words[0] === "velocity" && words[1] === "defaults") {
      this.engine = [words[2] === "fixed" ? 4 : 0, 3, 64, 0, 492, 8028, 328, 16384, 1638, 49151, 3277, 30000];
      this.thresholds = words[2] === "fixed" ? [983, 1638, 655] : [7864, 45875, 3277];
      this.handles = { on: xy([11600, 1, 13572, 4, 77550, 38, 134356, 60, 318119, 93, 464139, 110, 701121, 122, 1006769, 127]),
        off: xy([18376, 1, 22289, 6, 72510, 43, 80718, 50, 114991, 67, 172841, 86, 305132, 113, 458637, 127]) };
      this.curves = { on: denseCurve(this.handles.on), off: denseCurve(this.handles.off) };
      return "velocity,defaults";
    }
    if (words[0] === "velocity" && words[1] === "engine") {
      const n = words.slice(2).map(Number); this.engine = n.slice(0, 12); this.thresholds = n.slice(12, 15);
      return "velocity,engine";
    }
    return "ok";
  }
  private live(monitored: number): string {
    const now = performance.now();
    // The monitored key rises and falls slowly, so the travel strip has a live depth to show.
    const travel = Math.round(30000 + 29000 * Math.sin(now / 1400)), pressure = Math.max(0, Math.round((travel - 57343) / 2458 * 65535));
    const held = `pressure,${monitored},${this.frame},${Math.round(now * 1000) >>> 0},2000,${travel},${Math.min(65535, pressure)},1,2,57343,59801,65535`;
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
