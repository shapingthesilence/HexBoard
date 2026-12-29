import { describe, expect, it } from "vitest";
import { preparePatch } from "./prepare.mjs";
import { readBank } from "./bank.mjs";
import { moreFlag, moreSection, readMoreSection, needsFalls, needsGroups } from "./moreRecords.mjs";
import { curvedTimes } from "./soundFontEnvelope.mjs";
import { changeRegionEnvelope, straightenRegions } from "./RegionEnvelope.tsx";
import { soundSize } from "./size.mjs";
import type { Patch } from "./prepare.mjs";

const tone = Float32Array.from({ length: 4410 }, (_, i) => 0.4 * Math.sin(i * 0.03));
const kit = (zones: Patch["zones"], more?: Patch["more"]): Patch => ({
  name: "Kit",
  storage: "streaming",
  assets: [{ name: "Hit", rate: 44100, rootMidi: 60, channels: [tone], mode: 2 }],
  zones,
  ...(more ? { more } : {}),
});
const flags = (bytes: Uint8Array) => new DataView(bytes.buffer).getUint16(18, true);
const groups = (p: { zones?: Patch["zones"] }) => p.zones!.map((z) => [z.choke ?? 0, z.cutBy]);

describe("further records in a sound file", () => {
  it("lays out a section the firmware can step through by label", () => {
    const section = moreSection([
      { label: "G", version: 1, flags: 0, body: Uint8Array.of(1, 2, 3) },
      { label: "q", version: 7, flags: 1, body: new Uint8Array(0) },
    ]);
    // 'X', version 1, two records, 28 bytes; then 'G' v1 with three bytes padded to four; then 'q' v7, required, empty.
    expect(Array.from(section)).toEqual([0x58, 1, 2, 0, 28, 0, 0, 0, 0x47, 1, 0, 0, 3, 0, 0, 0, 1, 2, 3, 0, 0x71, 7, 1, 0, 0, 0, 0, 0]);
    expect(readMoreSection(section)).toEqual({
      length: 28,
      records: [
        { label: "G", version: 1, flags: 0, body: Uint8Array.of(1, 2, 3) },
        { label: "q", version: 7, flags: 1, body: new Uint8Array(0) },
      ],
    });
    expect(moreSection([])).toHaveLength(0);
    const cut = section.slice();
    cut[4] = 24;
    expect(() => readMoreSection(cut)).toThrow();
  });

  it("leaves the section out while every group only silences itself, so the file plays on earlier firmware", async () => {
    const zones = [
      { asset: 0, lowMidi: 35.5, highMidi: 36.5, choke: 3 },
      { asset: 0, lowMidi: 36.5, highMidi: 37.5, choke: 16 },
      { asset: 0, lowMidi: 37.5, highMidi: 38.5 },
    ];
    expect(needsGroups(zones)).toBe(false);
    const { bytes } = await preparePatch(kit(zones));
    expect(flags(bytes) & moreFlag).toBe(0);
    expect(groups(readBank(bytes))).toEqual([[3, undefined], [16, undefined], [0, undefined]]);
  });

  it("writes who silences whom when a region is cut by another group, or there are more than sixteen", async () => {
    // A closed hi-hat that nothing cuts, the open one it cuts, and a group past the sixteenth.
    const zones = [
      { asset: 0, lowMidi: 41.5, highMidi: 42.5, choke: 1, cutBy: 0 },
      { asset: 0, lowMidi: 45.5, highMidi: 46.5, choke: 2, cutBy: 1 },
      { asset: 0, lowMidi: 48.5, highMidi: 49.5, choke: 200 },
      { asset: 0, lowMidi: 50.5, highMidi: 51.5 },
    ];
    const patch = kit(zones), { bytes } = await preparePatch(patch);
    expect(flags(bytes) & moreFlag).toBe(moreFlag);
    const read = readBank(bytes);
    expect(groups(read)).toEqual([[1, 0], [2, 1], [200, undefined], [0, undefined]]);
    expect(read.more).toBeUndefined();
    // The region records leave their one number at zero: the record says it all.
    const view = new DataView(bytes.buffer), first = 128 + 48 + 16;
    expect(zones.map((_, i) => bytes[first + i * 48 + 14])).toEqual([0, 0, 0, 0]);
    expect(view.getUint32(20, true)).toBe(bytes.length);
    expect(soundSize(patch).bytes).toBe(bytes.length);
    // And the same sound comes back out of the file it was read from.
    expect(Array.from((await preparePatch({ ...read, storage: "streaming" })).bytes)).toEqual(Array.from(bytes));
    await expect(preparePatch(kit([{ asset: 0, choke: 256 }]))).rejects.toThrow();
    await expect(preparePatch(kit([{ asset: 0, cutBy: -1 }]))).rejects.toThrow();
  });

  it("keeps records it does not know and writes them back", async () => {
    const unknown = { label: "z", version: 3, flags: 0, body: Uint8Array.of(9, 8, 7, 6, 5) };
    const { bytes } = await preparePatch(kit([{ asset: 0 }], [unknown]));
    expect(flags(bytes) & moreFlag).toBe(moreFlag);
    const read = readBank(bytes);
    expect(read.more).toEqual([unknown]);
    expect(readBank((await preparePatch({ ...read, storage: "streaming" })).bytes).more).toEqual([unknown]);
  });
  it("writes a straight region's falls in a record, and the nearest curved stages where earlier firmware reads", async () => {
    const settings = { decayShape: -0.74, releaseShape: -0.74 };
    const zones = [
      { asset: 0, lowMidi: 35.5, highMidi: 36.5, straight: true, decay: 18000, sustain: 0.00001, release: 500 },
      { asset: 0, lowMidi: 36.5, highMidi: 37.5, decay: 300, sustain: 0.5, release: 200 },
      { asset: 0, lowMidi: 37.5, highMidi: 38.5, straight: true, decay: 0, sustain: 1, release: 45000 },
    ];
    expect(needsFalls(zones)).toBe(true);
    expect(needsFalls([zones[1]])).toBe(false);
    const patch = { ...kit(zones), settings }, { bytes } = await preparePatch(patch);
    expect(flags(bytes) & moreFlag).toBe(moreFlag);
    // The record: decay then release, in ms for 100 dB; zero leaves a stage as the region has it.
    const view = new DataView(bytes.buffer), meta = view.getUint32(20, true) === bytes.length ? view.getUint32(28, true) : 0;
    const at = [...bytes.subarray(0, meta || bytes.length)].findIndex((b, i) => b === 0x58 && bytes[i + 1] === 1 && bytes[i + 8] === 0x46);
    expect(at).toBeGreaterThan(0);
    const { records } = readMoreSection(bytes.subarray(at));
    expect(records.map((r) => [r.label, r.version, r.flags])).toEqual([["F", 1, 0]]);
    const body = new DataView(records[0].body.buffer);
    expect([0, 2, 4, 6, 8, 10].map((o) => body.getUint16(o, true))).toEqual([18000, 500, 0, 0, 0, 45000]);
    // The region records: what a board that skips the record plays.
    const first = 128 + 48 + 16, curved = curvedTimes(zones[0], settings);
    expect(view.getUint16(first + 32, true)).toBe(Math.round(curved.decay));
    expect(view.getUint16(first + 27, true)).toBe(Math.round(curved.release));
    expect(curved.decay).toBeLessThan(18000 * 0.6);
    expect(view.getUint16(first + 48 + 32, true)).toBe(300);
    expect(view.getUint16(first + 96 + 27, true)).toBe(20000);   // A fall longer than a curved stage may last.
    // Read back, the regions have the SoundFont's times again.
    const read = readBank(bytes);
    expect(read.zones!.map((z) => [z.straight, z.decay, z.release])).toEqual([[true, 18000, 500], [undefined, 300, 200], [true, 0, 45000]]);
    expect(read.more).toBeUndefined();
    expect(soundSize(patch).bytes).toBe(bytes.length);
    expect(Array.from((await preparePatch({ ...read, storage: "streaming" })).bytes)).toEqual(Array.from(bytes));
    await expect(preparePatch(kit([{ asset: 0, straight: true, decay: 60001, release: 100 }]))).rejects.toThrow();
  });

  it("turns a region's stages straight and back with the nearest times of the other kind", () => {
    const settings = { decayShape: -0.74, releaseShape: -0.74 };
    const zones = [{ asset: 0, decay: 5300, sustain: 0, release: 530 }, { asset: 0, decay: 100, sustain: 0.5, release: 100 }];
    const straight = straightenRegions(zones, 0, true, false, settings);
    expect(straight[0].straight).toBe(true); expect(straight[1]).toBe(zones[1]);
    expect(straight[0].decay).toBeGreaterThan(9000); expect(straight[0].release).toBeGreaterThan(900);
    const back = straightenRegions(straight, 0, false, false, settings);
    expect(back[0].straight).toBeUndefined();
    expect(Math.abs(back[0].decay! - 5300)).toBeLessThan(3); expect(Math.abs(back[0].release! - 530)).toBeLessThan(2);
    // Copying one region's envelope to all takes its kind of fall with it.
    const copied = changeRegionEnvelope(straight, 0, { decay: 7000, straight: true }, true);
    expect(copied.map((z) => [z.decay, z.straight])).toEqual([[7000, true], [7000, true]]);
    expect(changeRegionEnvelope(copied, 0, { straight: false }, true).some((z) => "straight" in z && z.straight)).toBe(false);
  });
});
