import { describe, expect, it } from "vitest";
import { defaultConfig, densePressure, parseConfig } from "./model.ts";
import { ramUpdates } from "./ramSync.ts";
import { appendTrace, noiseRatio, parseTrace, riseMs, smoothingAlpha, traceStats, type TraceFrame } from "./smoothing.ts";

const config = ["tr,c,7864,45875,3277", "tr,p,1288889,58000,2,0,1,127,4", "tr,v,0,1000", "tr,v,1,2000", "tr,v,2,3000", "tr,v,3,4000",
  "tr,cap,curve_speed,curve_dense,engine_settings,pressure_dense,pressure_ends,pressure_curve,pressure_smoothing", "tr,pressure,2,55705,65535,65535", "tr,pressure_curve,2", "tr,pxy,0,0,0", "tr,pxy,1,65535,65535",
  "tr,engine,0,3,64,0,492,8028,328,16384,1638,49151,3277,30000", "tr,curve,on,0", "tr,curve,off,0"];

describe("pressure smoothing settings", () => {
  it("reads the board's smoothing and keeps the default for older firmware", () => {
    const read = parseConfig([...config, "tr,pressure_smoothing,12000,256,893,8000", "tr,config_end"]);
    expect(read.pressureSmoothing).toEqual([12000, 256]);
    expect(parseConfig([...config, "tr,config_end"]).pressureSmoothing).toEqual(defaultConfig().pressureSmoothing);
    expect(() => parseConfig([...config, "tr,pressure_smoothing,12000", "tr,config_end"])).toThrow(/incomplete/);
  });
  it("sends smoothing first, so it applies while a key is held", () => {
    const applied = { ...defaultConfig(), capabilities: ["pressure_smoothing", "pressure_dense"] };
    const curve = [{ input: 0, output: 0, bend: 0 }, { input: 65535, output: 65535, bend: 30 }];
    const draft = { ...applied, pressureSmoothing: [5000, 100], pressureCurve: curve, pressurePlayed: densePressure(curve) };
    const updates = ramUpdates(draft, applied);
    expect(updates.map(u => u.commands[0])).toEqual(["velocity pressure_smoothing 5000 100", `velocity pressure_curve_begin ${draft.pressurePlayed.length}`]);
    expect(updates[0].acknowledge(applied).pressureSmoothing).toEqual([5000, 100]);
    expect(() => ramUpdates({ ...draft, pressureSmoothing: [200000, 100] }, applied)).toThrow(/0–100 ms/);
    expect(() => ramUpdates({ ...draft, pressureSmoothing: [5000, 7000] }, applied)).toThrow(/0–100 ms/);
    expect(() => ramUpdates({ ...draft, capabilities: ["pressure_smoothing"] }, applied)).toThrow();
  });
});

describe("pressure trace", () => {
  it("decodes each frame's unsmoothed, smoothed and sent pressure", () => {
    const { frames, dropped } = parseTrace(["pressure,61,1", "psent,61,100,4660", "ptrace,61,100,200100202101", "ptrace,62,5,200100",
      "ptrace,61,103,?oo7oo", "psent,61,104,4661", "ptrace,61,104,?oo7oo", "ptrace,61,105,2", "ptrace_dropped,2"], 61, 7);
    expect(dropped).toBe(2);
    expect(frames).toEqual([
      { frame: 100, input: 0x2000, smoothed: 0x1000, sent: 0x1234 },
      { frame: 101, input: 0x2002, smoothed: 0x1001, sent: 0x1234 },
      { frame: 103, input: 0xffff, smoothed: 0x7fff, sent: 0x1234 },
      { frame: 104, input: 0xffff, smoothed: 0x7fff, sent: 0x1235 }]);
    expect(parseTrace(["ptrace,61,1,000000"], 61, 99).frames[0].sent).toBe(99);
  });
  it("keeps a bounded window and restarts when the board's frames go back", () => {
    const frame = (n: number): TraceFrame => ({ frame: n, input: 0, smoothed: 0, sent: 0 });
    let kept = appendTrace([], [1, 2, 3].map(frame), 4);
    kept = appendTrace(kept, [4, 5].map(frame), 4);
    expect(kept.map(f => f.frame)).toEqual([2, 3, 4, 5]);
    expect(appendTrace(kept, [1].map(frame), 4).map(f => f.frame)).toEqual([1]);
  });
  it("matches the board's coefficient and reports delay and noise reduction", () => {
    expect(Math.round(smoothingAlpha(10000) * 65536)).toBe(5599);
    expect(smoothingAlpha(0)).toBe(1);
    expect(riseMs(0)).toBe(0);
    expect(riseMs(8000)).toBeCloseTo(18.75, 1);
    expect(noiseRatio(0)).toBe(1);
    expect(noiseRatio(10000)).toBeCloseTo(.208, 2);
  });
  it("measures white sensor noise from frame differences and counts sent updates", () => {
    let seed = 1;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const frames: TraceFrame[] = Array.from({ length: 1120 }, (_, i) => {
      const noise = (random() + random() + random() + random() - 2) * Math.sqrt(3) * 655.35;  // σ ≈ 1%
      return { frame: i, input: Math.round(30000 + i * 2 + noise), smoothed: 30000, sent: 30000 + Math.floor(i / 112) };
    });
    const stats = traceStats(frames, 8000);
    expect(stats.held).toBe(true);
    expect(stats.noise).toBeGreaterThan(.9); expect(stats.noise).toBeLessThan(1.1);
    expect(stats.residual).toBeCloseTo(stats.noise * noiseRatio(8000), 6);
    expect(stats.sendsPerSecond).toBeCloseTo(9 / (1120 * 893e-6), 3);
    expect(traceStats(frames.map(f => ({ ...f, input: 0 })), 8000).held).toBe(false);
  });
});
