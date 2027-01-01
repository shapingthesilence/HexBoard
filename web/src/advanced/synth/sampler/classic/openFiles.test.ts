import { describe, expect, it } from "vitest";
import { mappedSoundFont } from "../import.mjs";
import type { Patch } from "../prepare.mjs";
import sf3Fixture from "../fixtures/synthetic-sf3.json";
import { convert } from "./convert.mjs";
import { openFiles } from "./openFiles.ts";
import { hzOf, noise, patchOf, recording, tone, wavFile, zone } from "./testAudio.ts";

const at = (path: string, file: File) => ({ path, file });
const mapOf = async (opened: Awaited<ReturnType<typeof openFiles>>) => (await opened.load(0) as { patch: Patch; drums?: boolean });

describe("Opening sound files", () => {
  it("lists the sounds of SoundFonts and DLS files, and converts one", async () => {
    const bank = mappedSoundFont(patchOf([recording(tone(220, 0.5), 57)], [zone(0, 40, 70)]));
    bank.presets[0].name = "Plain tone";
    const files = [at("Tones.sf2", new File([bank.writeSF2()], "Tones.sf2")), at("Tones.dls", new File([bank.writeDLS()], "Tones.dls"))];
    for (const file of files) {
      const opened = await openFiles([file]);
      expect(opened).toMatchObject({ name: "Tones", sounds: [{ id: 0, name: "Plain tone", drums: false }] });
      expect((await convert(await opened.load(0), { pool: 20000 })).silent).toBe(false);
    }
    const sf3 = Uint8Array.from(atob(sf3Fixture.base64), (c) => c.charCodeAt(0));
    const opened = await openFiles([at("Small.sf3", new File([sf3], "Small.sf3"))]);
    expect((await convert(await opened.load(0), { pool: 20000 })).silent).toBe(false);
  }, 30000);

  it("gives a sound without a name one, in the list and in the instrument", async () => {
    const bank = mappedSoundFont(patchOf([recording(tone(220, 0.3), 57)]));
    bank.presets[0].name = "";
    const opened = await openFiles([at("Tones.sf2", new File([bank.writeSF2()], "Tones.sf2"))]);
    expect(opened.sounds[0].name).toBe("Sound 1");
    expect((await convert(await opened.load(0), { pool: 20000 })).patch.name).toBe("Sound 1");
  }, 30000);

  it("leaves out empty recordings, and says so when there is nothing else", async () => {
    const empty = wavFile("b.wav", new Float32Array(2));
    const set = await openFiles([
      at("Set/Both.sfz", new File(["<region> sample=a.wav lokey=0 hikey=60 <region> sample=b.wav lokey=61 hikey=127"], "Both.sfz")),
      at("Set/Empty.sfz", new File(["<region> sample=b.wav"], "Empty.sfz")),
      at("Set/a.wav", wavFile("a.wav", tone(220, 0.1))), at("Set/b.wav", empty),
    ]);
    expect((await convert(await set.load(0), { pool: 20000 })).silent).toBe(false);
    await expect((async () => convert(await set.load(1), { pool: 20000 }))()).rejects.toThrow("no notes to play");
    const wavs = await openFiles([at("Flute C4.wav", wavFile("Flute C4.wav", tone(262, 0.3))), at("Flute C5.wav", empty)]);
    expect((await convert(await wavs.load(0), { pool: 20000 })).silent).toBe(false);
    await expect((async () => (await openFiles([at("b.wav", empty)])).load(0))()).rejects.toThrow("nothing recorded");
  }, 30000);

  it("says plainly which file it cannot read", async () => {
    const bad = new File([new Uint8Array(200)], "Broken.sf2");
    await expect(openFiles([at("Broken.sf2", bad)])).rejects.toThrow("“Broken.sf2” could not be read.");
    await expect(openFiles([at("Broken.dls", new File([new Uint8Array(200)], "Broken.dls"))])).rejects.toThrow("“Broken.dls” could not be read.");
    await expect(openFiles([at("Broken.wav", new File(["not audio"], "Broken.wav"))])).rejects.toThrow("“Broken.wav” could not be read.");
    await expect(openFiles([at("Song.mp3", new File([], "Song.mp3"))])).rejects.toThrow("WAV");
    await expect(openFiles([at("Notes.txt", new File([], "Notes.txt"))])).rejects.toThrow("Choose a SoundFont");
    await expect(openFiles([at("Alone.sfz", new File(["<region> sample=a.wav"], "Alone.sfz"))])).rejects.toThrow("whole folder");
  });

  it("reads an SFZ folder with its layers kept apart", async () => {
    const opened = await openFiles([
      at("Set/Both.sfz", new File(["<region> sample=a.wav key=60 <region> sample=b.wav key=60"], "Both.sfz")),
      at("Set/Missing.sfz", new File(["<region> sample=c.wav key=60"], "Missing.sfz")),
      at("Set/a.wav", wavFile("a.wav", tone(220, 0.1))), at("Set/b.wav", wavFile("b.wav", tone(330, 0.1))),
    ]);
    expect(opened).toMatchObject({ name: "Set", sounds: [{ id: 0, name: "Both" }, { id: 1, name: "Missing" }] });
    expect((await mapOf(opened)).patch.zones).toHaveLength(2);
    await expect(opened.load(1)).rejects.toThrow("“Missing” could not be read. Missing recording: Set/c.wav");
    expect((await mapOf(opened)).patch.assets).toHaveLength(2);
  });

  it("spreads recordings of notes over the keyboard, with several of one note as its strengths", async () => {
    const notes = [["Flute C4.wav", 60, 0.3], ["Flute C4 soft.wav", 60, 0.05], ["Flute C5.wav", 72, 0.3]] as const;
    const opened = await openFiles(notes.map(([name, key, level]) => at(name, wavFile(name, tone(hzOf(key), 0.5, { level })))));
    expect(opened).toMatchObject({ name: "Flute", sounds: [{ id: 0, name: "Flute", drums: false }] });
    const { patch } = await mapOf(opened);
    expect(patch.zones!.map(({ asset, lowMidi, highMidi, velocityLow, velocityHigh }) => [asset, lowMidi, highMidi, velocityLow, velocityHigh])).toEqual([
      [1, -0.5, 66.5, 1, 63], [0, -0.5, 66.5, 64, 127], [2, 66.5, 127.5, 1, 127],
    ]);
    expect(patch.assets.map((a) => Math.round(a.rootMidi))).toEqual([60, 60, 72]);
  });

  it("puts recordings without a pitch on one key each, as a kit", async () => {
    const names = ["Kick.wav", "Snare.wav", "Hat.wav"];
    const opened = await openFiles(names.map((name, i) => at(name, wavFile(name, noise(0.2, { decay: 20, seed: i + 1 })))));
    expect(opened).toMatchObject({ name: "Recordings", sounds: [{ drums: true }] });
    const { kit } = await convert(await opened.load(0), { pool: 20000 });
    expect(kit!.drums.map(({ key, name }) => [key, name])).toEqual([[36, "Kick"], [37, "Snare"], [38, "Hat"]]);
  }, 30000);
});
