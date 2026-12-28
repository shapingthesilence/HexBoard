import { describe, expect, it } from "vitest";
import { defaultFx, fxInputUnity, fxSourceIds, fxTargetIds, fxRouteCount } from "../schema.ts";
import { fromPhysical } from "../modulation.ts";
import { preparePatch } from "./prepare.mjs";
import { readBank } from "./bank.mjs";
import { decodeRackRecord, rackConnectionLimit, rackRecord, rackRecordBytes, rackUsed } from "./rackRecord.mjs";
import type { Patch } from "./prepare.mjs";

const tone = Float32Array.from({ length: 4410 }, (_, i) => 0.4 * Math.sin(i * 0.03));
const sound = (rack?: ReturnType<typeof defaultFx>): Patch => ({ name: "Rack", assets: [{ name: "Tone", rate: 44100, rootMidi: 57, channels: [tone] }], zones: [{ asset: 0, lowMidi: 50, highMidi: 60 }], playback: { voices: 12, tails: 4 }, rack } as Patch);
const reverbAndEq = () => { const rack = defaultFx(); rack.order = [7, 2]; rack.values[1][0] = 41000; rack.steps[3] = 1234; rack.routes![0] = 6000; rack.routes![fxRouteCount - 1] = -4000; return rack; };

describe("a sampler sound's effects rack in its file", () => {
  it("writes the record the firmware reads", () => {
    const bytes = rackRecord(reverbAndEq()), view = new DataView(bytes.buffer);
    expect(bytes).toHaveLength(rackRecordBytes);
    expect(Array.from(bytes.subarray(0, 12))).toEqual([0x52, 1, 2, 0, 7, 2, 0, 0, 0, 0, 0, 0]);
    expect(view.getUint16(12 + 2 * 4, true)).toBe(41000);        // Row 1 (Reverb), first value.
    expect(view.getUint16(140 + 2 * 3, true)).toBe(1234);
    // Connections by the ids a synth sound file uses: the control, then the modulation source.
    expect([bytes[172], bytes[173], view.getInt32(176, true)]).toEqual([fxTargetIds[0], fromPhysical(fxSourceIds[0]), 6000]);
    expect([bytes[180], bytes[181], view.getInt32(184, true)]).toEqual([fxTargetIds.at(-1), fromPhysical(fxSourceIds.at(-1)!), -4000]);
    expect(decodeRackRecord(bytes)).toEqual(reverbAndEq());
  });
  it("names every control and source as the rack's own tables do", () => {
    // One connection at each end of every row and column comes back where it was put.
    for (const cell of [0, fxSourceIds.length - 1, fxRouteCount - fxSourceIds.length, fxRouteCount - 1, 31]) {
      const rack = defaultFx(); rack.order = [1]; rack.routes![cell] = 500;
      expect(decodeRackRecord(rackRecord(rack)).routes).toEqual(rack.routes);
    }
  });
  it("travels in the sound file only when it changes the sound", async () => {
    const plain = await preparePatch(sound(defaultFx()));
    expect(new DataView(plain.bytes.buffer).getUint16(18, true) & 16).toBe(0);
    expect(readBank(plain.bytes).rack).toBeUndefined();
    expect(rackUsed(defaultFx())).toBe(false);
    const quiet = defaultFx(); quiet.values[11][2] = 30000;      // Output gain away from unity is a change too.
    expect(defaultFx().values[11][2]).toBe(fxInputUnity); expect(rackUsed(quiet)).toBe(true);
    const made = await preparePatch(sound(reverbAndEq()));
    expect(new DataView(made.bytes.buffer).getUint16(18, true) & 16).toBe(16);
    expect(readBank(made.bytes).rack).toEqual(reverbAndEq());
    expect(made.bytes.length).toBe(plain.bytes.length);          // The record sits in the page the file already had.
  });
  it("is not written for a sound that asks for more held voices than its effects leave", async () => {
    const heavy = defaultFx(); heavy.order = [1, 2, 3, 4, 5, 6, 7, 8];
    // A short sound is held in memory, where all eight effects leave 16 held voices.
    const asking = { ...sound(heavy), playback: { voices: 20, tails: 4 } } as Patch;
    await expect(preparePatch(asking)).rejects.toThrow(/leave room for 16 held voices, and the sound asks for 20/);
    const fitted = { ...sound(heavy), playback: { voices: 16, tails: 4 } } as Patch;
    expect(readBank((await preparePatch(fitted)).bytes).rack?.order).toEqual(heavy.order);
  });
  it("refuses what the sampler cannot play", () => {
    const delay = defaultFx(); delay.order = [9];
    expect(() => rackRecord(delay)).toThrow(/no Delay yet/);
    const busy = defaultFx(); busy.order = [1]; for (let i = 0; i <= rackConnectionLimit; i++) busy.routes![i * fxSourceIds.length] = 100;
    expect(() => rackRecord(busy)).toThrow(/up to 9 effect connections/);
    const damaged = rackRecord(reverbAndEq()); damaged[20] ^= 1;
    expect(() => decodeRackRecord(damaged)).toThrow(/Invalid effects/);
  });
});
