import { DENSE_POINTS, PRESSURE_DENSE, engineCommand, validPoints, validPressure, type CurvePoint, type LabConfig, type PressurePoint } from "./model.ts";
import { SMOOTHING_MAX_US, THRESHOLD_MAX } from "./smoothing.ts";

export const RAM_EDIT_DELAY_MS = 400;
export type RamSyncStatus = "synced" | "pending" | "applying" | "held" | "invalid" | "error";
/** One edit: its commands in order, acknowledged once the last succeeds. */
export interface RamUpdate { commands: string[]; acknowledge: (previous: LabConfig) => LabConfig }
/** A curve too long for one command (191 characters): begin, its handles, its points eight at a time, commit. */
export function curveCommands(kind: "on" | "off", handles: CurvePoint[], played: CurvePoint[]) {
  const chunks: string[] = [];
  for (let i = 0; i < played.length; i += 8)
    chunks.push(`velocity curve_add ${kind} ${played.slice(i, i + 8).flatMap(p => [p.speed, p.velocity]).join(" ")}`);
  return [`velocity curve_begin ${kind} ${played.length}`,
    `velocity curve_handles ${kind} ${handles.length} ${handles.flatMap(p => [p.speed, p.velocity, p.bend ?? 0]).join(" ")}`,
    ...chunks, `velocity curve_commit ${kind}`];
}
/** The pressure curve, the same way: begin, its handles, its points eight at a time, commit. */
export function pressureCurveCommands(handles: PressurePoint[], played: PressurePoint[]) {
  const chunks: string[] = [];
  for (let i = 0; i < played.length; i += 8)
    chunks.push(`velocity pressure_curve_add ${played.slice(i, i + 8).flatMap(p => [p.input, p.output]).join(" ")}`);
  return [`velocity pressure_curve_begin ${played.length}`,
    `velocity pressure_curve_handles ${handles.length} ${handles.flatMap(p => [p.input, p.output, p.bend ?? 0]).join(" ")}`,
    ...chunks, "velocity pressure_curve_commit"];
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Validate the complete edit batch before sending any commands. Acknowledged
// groups advance independently, so a later failure never conceals partial work.
export function ramUpdates(draft: LabConfig, applied: LabConfig): RamUpdate[] {
  const updates: RamUpdate[] = [];
  // First, so it still applies live when another group waits for released keys.
  if (!equal(draft.pressureSmoothing, applied.pressureSmoothing)) {
    const [time, threshold] = draft.pressureSmoothing;
    if (!draft.capabilities.includes("pressure_smoothing") || ![time, threshold].every(Number.isInteger) ||
        time < 0 || time > SMOOTHING_MAX_US || threshold < 0 || threshold > THRESHOLD_MAX)
      throw Error("Use 0–100 ms of smoothing and a change threshold from 0% to 10%.");
    updates.push({ commands: [`velocity pressure_smoothing ${time} ${threshold}`],
      acknowledge: previous => ({ ...previous, pressureSmoothing: draft.pressureSmoothing }) });
  }
  const model = (c: LabConfig) => [c.engine, c.thresholds, c.minimum, c.maximum];
  if (!equal(model(draft), model(applied))) updates.push({ commands: [engineCommand(draft)], acknowledge: previous => ({
    ...previous, engine: draft.engine, thresholds: draft.thresholds, minimum: draft.minimum, maximum: draft.maximum
  }) });
  for (const kind of ["on", "off"] as const) {
    if (equal(draft.curves[kind], applied.curves[kind]) && equal(draft.played[kind], applied.played[kind]) &&
        draft.customCurves[kind] === applied.customCurves[kind]) continue;
    if (!draft.capabilities.includes("curve_dense") || !validPoints(draft.curves[kind]) || !validPoints(draft.played[kind], DENSE_POINTS))
      throw Error("Use 4–8 curve points with increasing speeds and velocities, and at least 0.1 mm/s between speeds.");
    updates.push({ commands: curveCommands(kind, draft.curves[kind], draft.played[kind]),
      acknowledge: previous => ({ ...previous, curves: { ...previous.curves, [kind]: draft.curves[kind] },
        played: { ...previous.played, [kind]: draft.played[kind] }, customCurves: { ...previous.customCurves, [kind]: true } }) });
  }
  if (!equal(draft.pressure, applied.pressure)) {
    const [mode, start, fullEnd, damperEnd] = draft.pressure;
    if (!draft.capabilities.includes("pressure_ends") || mode < 0 || mode > 2 ||
        ![mode, start, fullEnd, damperEnd].every(Number.isInteger) || start < 0 || fullEnd < 1 || (draft.capabilities.includes("raw_damper") ? damperEnd < 1 : damperEnd <= start) ||
        Math.max(start, fullEnd, damperEnd) > 65535) throw Error("Check pressure range and endpoint scale.");
    updates.push({ commands: [`velocity pressure_config ${["off", "full", "damper"][mode]} ${start} ${fullEnd} ${damperEnd}`],
      acknowledge: previous => ({ ...previous, pressure: draft.pressure }) });
  }
  if (!equal(draft.pressureCurve, applied.pressureCurve) || !equal(draft.pressurePlayed, applied.pressurePlayed)) {
    if (!draft.capabilities.includes("pressure_dense") || !validPressure(draft.pressureCurve) || !validPressure(draft.pressurePlayed, PRESSURE_DENSE, 1))
      throw Error("Pressure curve points must rise from no pressure at the start of the range to full pressure at its end.");
    updates.push({ commands: pressureCurveCommands(draft.pressureCurve, draft.pressurePlayed),
      acknowledge: previous => ({ ...previous, pressureCurve: draft.pressureCurve, pressurePlayed: draft.pressurePlayed }) });
  }
  return updates;
}

// Owns debounce, retries and acknowledgment independently of React. The caller
// serializes run() with capture/profile operations on the same MIDI connection.
// This controller never saves, erases, calibrates Hall keys, or changes scan timing.
export class RamSettingsSync {
  private desired?: LabConfig;
  private applied?: LabConfig;
  private timer?: ReturnType<typeof setTimeout>;
  private paused = true;
  private running = false;
  private active = true;
  private generation = 0;
  private editedAt = 0;
  constructor(private run: (action: (send: (command: string) => Promise<unknown>) => Promise<void>) => Promise<void>,
    private acknowledge: (config: LabConfig) => void,
    private status: (status: RamSyncStatus, detail?: string) => void) {}
  reset(config: LabConfig) {
    this.clear(); this.generation++; this.active = true;
    this.desired = this.applied = config; this.status("synced"); this.acknowledge(config);
  }
  update(config: LabConfig) {
    this.desired = config; this.editedAt = Date.now(); this.clear();
    if (this.applied && !equal(config, this.applied)) { this.status("pending"); this.schedule(RAM_EDIT_DELAY_MS); }
    else this.status("synced");
  }
  setPaused(value: boolean) {
    if (this.paused === value) return;
    this.paused = value;
    if (value) this.clear(); else this.schedule(Math.max(0, this.editedAt + RAM_EDIT_DELAY_MS - Date.now()));
  }
  pendingUpdates(): RamUpdate[] {
    if (!this.desired || !this.applied) return [];
    try { return ramUpdates(this.desired, this.applied); } catch { return []; }
  }
  stop() { this.active = false; this.generation++; this.clear(); }
  private clear() { if (this.timer) clearTimeout(this.timer); this.timer = undefined; }
  private schedule(ms: number) {
    if (!this.active || this.paused || this.running || !this.applied || equal(this.desired, this.applied)) return;
    this.clear(); this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, ms);
  }
  private async flush() {
    if (!this.active || this.paused || this.running || !this.desired || !this.applied) return;
    let updates: RamUpdate[];
    try { updates = ramUpdates(this.desired, this.applied); }
    catch (error) { this.status("invalid", error instanceof Error ? error.message : "Check your settings."); return; }
    if (!updates.length) { this.status("synced"); return; }
    const generation = this.generation;
    this.running = true; this.status("applying");
    let retry = false;
    try {
      await this.run(async send => {
        for (const update of updates) {
          if (!this.active || this.paused || this.generation !== generation) return;
          for (const command of update.commands) await send(command);
          if (!this.active || this.generation !== generation) return;
          this.applied = update.acknowledge(this.applied!); this.acknowledge(this.applied);
        }
      });
      if (this.active && this.generation === generation) {
        retry = !equal(this.desired, this.applied);
        this.status(retry ? "pending" : "synced");
      }
    } catch (error) {
      if (this.active && this.generation === generation) {
        const message = error instanceof Error ? error.message : "Could not apply settings.";
        retry = /release keys first/i.test(message);
        this.status(retry ? "held" : "error", retry ? "Release keys to apply pending edits." : message);
      }
    } finally {
      this.running = false;
      if (retry) this.schedule(Math.max(400, this.editedAt + RAM_EDIT_DELAY_MS - Date.now()));
    }
  }
}
