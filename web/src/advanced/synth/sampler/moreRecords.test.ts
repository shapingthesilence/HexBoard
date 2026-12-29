import { describe, expect, it } from "vitest";
import { preparePatch } from "./prepare.mjs";
import { readBank } from "./bank.mjs";
import { moreFlag, moreSection, readMoreSection, needsGroups } from "./moreRecords.mjs";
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
});
