import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig, denseCurve, densePressure, type LabConfig } from "./model.ts";
import { RAM_EDIT_DELAY_MS, RamSettingsSync, curveCommands, pressureCurveCommands, ramUpdates } from "./ramSync.ts";

function configuration(): LabConfig {
  const handles = [10000, 50000, 200000, 1000000].map((speed, i) => ({ speed, velocity: 1 + 42 * i, bend: 0 }));
  return { ...defaultConfig(), capabilities: ["curve_speed", "curve_dense", "pressure_dense", "pressure_ends", "pressure_curve", "engines"],
    curves: { on: handles, off: handles }, played: { on: denseCurve(handles), off: denseCurve(handles) } };
}
/** A pressure curve bent through one point at the middle of the range. */
const bent = (output: number) => { const handles = [{ input: 0, output: 0, bend: 0 }, { input: 32768, output, bend: 0 }, { input: 65535, output: 65535, bend: 40 }];
  return { pressureCurve: handles, pressurePlayed: densePressure(handles) }; };
/** A pressure range starting at `start`: one command. */
const range = (start: number) => ({ pressure: [2, start, 65535, 65535] });
function harness(send = vi.fn(async (_command: string) => {})) {
  const acknowledged: LabConfig[] = [], statuses: string[] = [];
  const sync = new RamSettingsSync(action => action(send), next => acknowledged.push(next), status => statuses.push(status));
  const initial = configuration(); sync.reset(initial); sync.setPaused(false);
  return { sync, initial, send, acknowledged, statuses };
}
describe("automatic calibration RAM updates", () => {
  it("previews and acknowledges model settings for Threshold Strike and Fixed Velocity", () => {
    const initial=configuration();
    for(const kind of [0,4]) {
      const draft={...initial,engine:initial.engine.map((v,i)=>i===0?kind:i===2?91:v),thresholds:[983,1638,655]};
      const edits=ramUpdates(draft,initial);
      expect(edits[0].commands[0]).toMatch(/^velocity engine /);
      const acknowledged=edits.reduce((previous,edit)=>edit.acknowledge(previous),initial);
      expect(acknowledged.engine).toEqual(draft.engine);
      expect(acknowledged.thresholds).toEqual(draft.thresholds);
      expect(ramUpdates(draft,acknowledged)).toEqual([]);
      expect(()=>ramUpdates({...draft,thresholds:[1638,983,655]},initial)).toThrow(/Release must be below/);
    }
  });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("coalesces edits after inactivity and never sends a flash or scanner command", async () => {
    const h = harness();
    h.sync.update({ ...h.initial, ...bent(10000) });
    await vi.advanceTimersByTimeAsync(300);
    h.sync.update({ ...h.initial, ...bent(12000) });
    await vi.advanceTimersByTimeAsync(RAM_EDIT_DELAY_MS - 1);
    expect(h.send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const sent = pressureCurveCommands(bent(12000).pressureCurve, bent(12000).pressurePlayed);
    expect(h.send.mock.calls).toEqual(sent.map(c => [c]));
    expect(sent[1]).toBe("velocity pressure_curve_handles 3 0 0 0 32768 12000 0 65535 65535 40");
    expect(sent.every(c => c.length <= 191)).toBe(true);
    expect(h.acknowledged.at(-1)!.pressureCurve[1].output).toBe(12000);
    expect(h.statuses.at(-1)).toBe("synced");
  });
  it("waits for released keys and then applies the latest edit", async () => {
    let held = true;
    const h = harness(vi.fn(async () => { if (held) throw Error("release keys first"); }));
    h.sync.update({ ...h.initial, engine: h.initial.engine.map((p, i) => i === 2 ? 80 : p) });
    await vi.advanceTimersByTimeAsync(400);
    expect(h.statuses.at(-1)).toBe("held"); expect(h.acknowledged).toHaveLength(1);
    held = false; await vi.advanceTimersByTimeAsync(400);
    expect(h.acknowledged.at(-1)!.engine[2]).toBe(80); expect(h.statuses.at(-1)).toBe("synced");
  });
  it("retains edits made during an in-flight acknowledgment", async () => {
    let finish!: () => void;
    const h = harness(vi.fn(() => new Promise<void>(resolve => { finish = resolve; })));
    h.sync.update({ ...h.initial, ...range(10000) });
    await vi.advanceTimersByTimeAsync(400);
    h.sync.update({ ...h.initial, ...range(12000) });
    finish(); await vi.advanceTimersByTimeAsync(0);
    expect(h.acknowledged.at(-1)!.pressure[1]).toBe(10000);
    await vi.advanceTimersByTimeAsync(400); finish(); await vi.advanceTimersByTimeAsync(0);
    expect(h.acknowledged.at(-1)!.pressure[1]).toBe(12000);
    expect(h.send).toHaveBeenCalledTimes(2);
  });
  it("pauses for capture and resumes pending work without applying stale edits after reset", async () => {
    const h = harness();
    h.sync.update({ ...h.initial, ...range(10000) }); h.sync.setPaused(true);
    await vi.advanceTimersByTimeAsync(1000); expect(h.send).not.toHaveBeenCalled();
    h.sync.setPaused(false); await vi.advanceTimersByTimeAsync(0); expect(h.send).toHaveBeenCalledTimes(1);
    h.sync.update({ ...h.initial, ...range(12000) }); h.sync.reset(h.initial);
    await vi.advanceTimersByTimeAsync(1000); expect(h.send).toHaveBeenCalledTimes(1);
  });
  it("validates the whole batch before changing RAM and preserves the last valid settings", async () => {
    const h = harness();
    h.sync.update({ ...h.initial, thresholds: [20000, 10000, 3277], ...bent(10000) });
    await vi.advanceTimersByTimeAsync(400);
    expect(h.statuses.at(-1)).toBe("invalid"); expect(h.send).not.toHaveBeenCalled(); expect(h.acknowledged.at(-1)).toBe(h.initial);
  });
  it("records only acknowledged groups on a partial failure, and stops on cleanup", async () => {
    const h = harness(vi.fn(async command => { if (command.includes("pressure_curve")) throw Error("USB lost"); }));
    h.sync.update({ ...h.initial, pressure: [2, 50000, 65535, 60000], ...bent(10000) });
    await vi.advanceTimersByTimeAsync(400);
    expect(h.acknowledged.at(-1)!.pressure[0]).toBe(2); expect(h.acknowledged.at(-1)!.pressureCurve).toEqual(h.initial.pressureCurve);
    expect(h.statuses.at(-1)).toBe("error");
    h.sync.update({ ...h.initial, ...bent(12000) }); h.sync.stop();
    await vi.advanceTimersByTimeAsync(1000); expect(h.send).toHaveBeenCalledTimes(2);
  });
  it("exposes only the latest valid RAM edits when navigating before debounce", () => {
    const h = harness();
    h.sync.update({ ...h.initial, ...bent(10000) });
    h.sync.update({ ...h.initial, ...bent(12000) });
    expect(h.sync.pendingUpdates().map(p => p.commands[1])).toEqual(["velocity pressure_curve_handles 3 0 0 0 32768 12000 0 65535 65535 40"]);
    // A curve that does not end at full pressure is never sent.
    const short = bent(12000); short.pressureCurve = short.pressureCurve.map((p, i) => i === 2 ? { ...p, output: 60000 } : p);
    h.sync.update({ ...h.initial, ...short });
    expect(h.sync.pendingUpdates()).toEqual([]);
  });
  it("enables an edited speed curve without changing a disabled curve merely on connect", () => {
    const initial = configuration();
    expect(ramUpdates(initial, initial)).toEqual([]);
    const changed = { ...initial, customCurves: { ...initial.customCurves, off: true } };
    const updates = ramUpdates(changed, initial);
    expect(updates).toHaveLength(1); expect(updates[0].commands[0]).toBe(`velocity curve_begin off ${initial.played.off.length}`);
  });
  it("sends a curve as begin, handles, points eight at a time and commit, each under the command limit", () => {
    const initial = configuration();
    const handles = initial.curves.on.map((p, i) => ({ ...p, bend: i === 2 ? -40 : 0 }));
    const draft = { ...initial, curves: { ...initial.curves, on: handles }, played: { ...initial.played, on: denseCurve(handles) }, customCurves: { on: true, off: false } };
    const [update] = ramUpdates(draft, initial);
    expect(update.commands).toEqual(curveCommands("on", handles, draft.played.on));
    expect(update.commands[0]).toBe(`velocity curve_begin on ${draft.played.on.length}`);
    expect(update.commands[1]).toBe("velocity curve_handles on 4 10000 1 0 50000 43 0 200000 85 -40 1000000 127 0");
    expect(update.commands.filter(c => c.startsWith("velocity curve_add on "))).toHaveLength(Math.ceil(draft.played.on.length / 8));
    expect(update.commands.at(-1)).toBe("velocity curve_commit on");
    const eight = Array.from({ length: 8 }, (_, i) => ({ speed: 1000000 + i * 400000, velocity: 1 + i * 18, bend: -100 }));
    for (const command of curveCommands("off", eight, denseCurve(eight))) expect(command.length).toBeLessThanOrEqual(191);
    // Acknowledged only once the whole curve is: the played points come with it.
    expect(update.acknowledge(initial).played.on).toEqual(draft.played.on);
    expect(ramUpdates(draft, update.acknowledge(initial))).toEqual([]);
  });
  it("plays an older curve as drawn only when asked", () => {
    const initial = configuration();
    const legacy = { ...initial, played: { ...initial.played, on: initial.curves.on.map(({ speed, velocity }) => ({ speed, velocity })) } };
    expect(ramUpdates(legacy, legacy)).toEqual([]);
    const redraw = { ...legacy, played: { ...legacy.played, on: denseCurve(legacy.curves.on) } };
    expect(ramUpdates(redraw, legacy)[0].commands[0]).toBe(`velocity curve_begin on ${redraw.played.on.length}`);
  });
});

// Raw damper endpoint scale is independent of nominal start depth.
describe("raw damper scale", () => {
  it("accepts a scale below the nominal start fraction, leaving per-key span validation to firmware", () => {
    const applied = defaultConfig(); applied.capabilities = ["pressure_ends", "raw_damper"];
    const draft = { ...applied, pressure: [2, 55705, 65535, 50000] };
    expect(ramUpdates(draft, applied)[0].commands[0]).toBe("velocity pressure_config damper 55705 65535 50000");
  });
});
