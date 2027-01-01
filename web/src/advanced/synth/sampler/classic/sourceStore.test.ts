import { describe, expect, it } from "vitest";
import { encodeHexSound } from "../../../../catalogs/hexSound.ts";
import { prepareCompactPatch } from "../compact.mjs";
import { soundChecksum, soundsToDrop, sourceMatches, sourceStore, type StoredSource } from "./sourceStore.ts";

const sound = (id: string, savedAt: number, files: Record<string, number>): StoredSource => ({
  id, savedAt, soundId: 0, fit: {}, settings: {}, fixes: [], checksum: "",
  files: Object.entries(files).map(([content, size]) => ({ path: content, content, size }))
});

describe("Originals kept in the browser", () => {
  it("drops the sounds unused longest, only as many as needed", () => {
    const others = [sound("b", 2, { b: 40 }), sound("a", 1, { a: 40 }), sound("c", 3, { c: 40 })];
    expect(soundsToDrop(others, sound("d", 4, { d: 30 }), 150)).toEqual([]);
    expect(soundsToDrop(others, sound("d", 4, { d: 31 }), 150)).toEqual(["a"]);
    expect(soundsToDrop(others, sound("d", 4, { d: 100 }), 150)).toEqual(["b", "a"]);
  });
  it("counts a file shared by several sounds once, and keeps one that is still in use", () => {
    const bank = [sound("violin", 1, { bank: 100 }), sound("flute", 2, { bank: 100 })];
    expect(soundsToDrop(bank, sound("piano", 3, { bank: 100 }), 100)).toEqual([]);
    // The bank is old, but flute used it after horn was saved.
    expect(soundsToDrop([bank[0], sound("horn", 1.5, { horn: 20 }), bank[1]], sound("kit", 3, { kit: 20 }), 120)).toEqual(["horn"]);
    // Both sounds of the bank have to go for it to be freed.
    expect(soundsToDrop(bank, sound("kit", 3, { kit: 20 }), 110)).toEqual(["violin", "flute"]);
  });
  it("does not clear the others for a file that could never fit", () => {
    expect(soundsToDrop([sound("a", 1, { a: 10 })], sound("b", 2, { b: 60, c: 60 }), 100)).toBeUndefined();
  });
  it("recognizes the sent samples whatever the sound's settings", async () => {
    const instrument = async (peak: number) => (await prepareCompactPatch({ name: "Generated", assets: [{ channels: [Float32Array.from({ length: 200 }, (_, n) => peak * Math.sin(n / 5))], rate: 22050, rootMidi: 60 }], zones: [{ asset: 0 }] })).bytes;
    const sent = encodeHexSound(Uint8Array.of(1, 2, 3), await instrument(.5)), checksum = soundChecksum(sent);
    expect(checksum).toMatch(/^[0-9a-f]{16}$/);
    expect(sourceMatches({ checksum }, encodeHexSound(Uint8Array.of(9, 9), await instrument(.5)))).toBe(true);
    expect(sourceMatches({ checksum }, encodeHexSound(Uint8Array.of(1, 2, 3), await instrument(.4)))).toBe(false);
    expect(sourceMatches({ checksum }, new Uint8Array(4))).toBe(false);
  });
  it("reports instead of failing where the browser stores nothing", async () => {
    const file = new File([Uint8Array.of(1, 2)], "generated.wav");
    await expect(sourceStore.save("00", { files: [{ path: "generated.wav", file }], soundId: 0, fit: {}, settings: {}, fixes: [], checksum: "" })).resolves.toBe(false);
    await expect(sourceStore.load("00")).resolves.toBeUndefined();
    await expect(sourceStore.remove("00")).resolves.toBeUndefined();
  });
});
