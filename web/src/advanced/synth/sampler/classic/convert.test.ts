import { describe, expect, it } from "vitest";
import { compactLimits, readCompactPatch } from "../compact.mjs";
import { mappedSoundFont } from "../import.mjs";
import type { Patch } from "../prepare.mjs";
import { BOARD_RATE, board } from "./audio.mjs";
import { BoardEngine, boardInstrument } from "./board.mjs";
import { convert, type Change, type ConvertOptions, type Converted } from "./convert.mjs";
import { centsBetween } from "./listen.mjs";
import { RATE, hzOf, noise, patchOf, recording, regionAt, tone, zone } from "./testAudio.ts";

const POOL = 81920;
const fit = (patch: Patch, options: Partial<ConvertOptions> = {}) => convert({ patch }, { pool: POOL, ...options });
const change = <Code extends Change["code"]>({ changes }: Converted, code: Code) =>
  changes.find((entry): entry is Extract<Change, { code: Code }> => entry.code === code);
const pcmBytes = (patch: Patch) => patch.assets.reduce((sum, a) => sum + a.channels[0].length * 2, 0);
const plays = (patch: Patch, key: number) => regionAt(patch, key) !== undefined;
/** A note of a converted patch as the board reads it, without its envelope. */
function bare(patch: Patch, key: number, seconds = 3) {
  const region = regionAt(patch, key)!, a = patch.assets[region.asset];
  const step = (a.rate / BOARD_RATE) * 2 ** (((key - a.rootMidi) * region.keyTrack!) / 12);
  return board(a.channels[0], a.mode ? [a.loopStart!, a.loopEnd!] : null, step, Math.round(seconds * BOARD_RATE));
}
const level = (x: Float32Array, from: number, to: number) => {
  const part = x.subarray(Math.round(from * BOARD_RATE), Math.round(to * BOARD_RATE));
  return 10 * Math.log10(part.reduce((sum, v) => sum + v * v, 0) / part.length + 1e-12);
};
/** Six four-second stereo recordings an octave apart, over twenty times more than a board holds. */
const large = () => {
  const roots = Array.from({ length: 6 }, (_, i) => 30 + 12 * i);
  const left = (key: number) => tone(hzOf(key), 4, { decay: 0.5 });
  const right = (key: number) => tone(hzOf(key + 7), 4, { decay: 0.8, level: 0.1 });
  return patchOf(roots.map((key) => recording([left(key), right(key)], key)),
    roots.map((key, i) => zone(i, i ? key - 6 : 0, i < 5 ? key + 5 : 127)));
};

describe("Classic sampler conversion", () => {
  it("fits a map far over the board's memory instead of refusing it, and says what it gave up", async () => {
    const source = large();
    for (const pool of [POOL, compactLimits.pcmBytes, 4096]) {
      const result = await fit(source, { pool }), { patch } = result;
      expect(pcmBytes(patch)).toBeLessThanOrEqual(pool);
      expect(pcmBytes(patch)).toBeGreaterThan(pool / 2);
      expect(patch.assets.length).toBeLessThanOrEqual(compactLimits.assets);
      expect(patch.zones!.length).toBeLessThanOrEqual(compactLimits.zones);
      for (let key = 0; key < 128; key++) expect(plays(patch, key)).toBe(true);
      expect(patch).toEqual(readCompactPatch(result.bytes));
      expect(result).toMatchObject({ silent: false, kit: null });
      if (patch.assets.length < 6) expect(change(result, "recordings")).toEqual({ code: "recordings", from: 6, to: patch.assets.length });
      if (pool === 4096) expect(patch.assets.length).toBeLessThan(6);
      expect(change(result, "stereoToMono")).toBeDefined();
      const shortened = change(result, "shortened")!;
      expect(shortened.seconds).toBeLessThan(shortened.original);
      expect(shortened.original).toBeGreaterThan(3);
    }
  }, 60000);

  it("gives the same bytes every time, whatever it converted before", async () => {
    const source = patchOf([recording(tone(220, 1.5, { decay: 2 }), 57)]);
    const first = await fit(source);
    await fit(patchOf([recording(noise(1), 60)]));
    expect((await fit(source)).bytes).toEqual(first.bytes);
  }, 30000);

  it("keeps a looped tone in tune, without a jump where the loop joins", async () => {
    // A loop far too long for the board.
    const hz = hzOf(57.3), cycles = Math.round(hz * 5), frames = Math.round((cycles * RATE) / hz);
    const source = patchOf([recording(tone((cycles * RATE) / frames, 5.2), 57.3, { mode: 1, loopStart: 2000, loopEnd: 2000 + frames })]);
    const { patch, changes } = await fit(source, { pool: 30000 });
    expect(patch.assets.every((a) => a.mode === 1)).toBe(true);
    for (const key of [48, 57, 66]) {
      const want = tone((hzOf(key) * RATE) / BOARD_RATE, 3.2), got = bare(patch, key, 3.2);
      expect(Math.abs(centsBetween([want, want], [got, got], BOARD_RATE))).toBeLessThan(4);
    }
    for (const { channels: [x], loopStart, loopEnd } of patch.assets) {
      const bend = (before: number, here: number, after: number) => Math.abs(x[after] - 2 * x[here] + x[before]);
      let usual = 0;
      for (let i = loopStart! + 1; i < loopEnd! - 1; i++) usual = Math.max(usual, bend(i - 1, i, i + 1));
      expect(bend(loopEnd! - 2, loopEnd! - 1, loopStart!)).toBeLessThan(usual * 1.1);
    }
    expect(changes.map((c) => c.code)).not.toContain("endsOnItsOwn");
  }, 30000);

  it("listens most closely to the keys that matter most, and ignores a range without notes", async () => {
    // Noise below middle C and a tone above it.
    const source = patchOf([recording(noise(1), 48), recording(tone(hzOf(72), 1), 72)], [zone(0, 30, 59), zone(1, 60, 96)]);
    const whole = await fit(source), high = await fit(source, { keys: [72, 90] });
    const assetAt = (patch: Patch, key: number) => regionAt(patch, key)?.asset;
    expect(assetAt(whole.patch, 40)).not.toBe(assetAt(whole.patch, 80));
    expect(assetAt(high.patch, 40)).toBe(assetAt(high.patch, 80));
    expect((await fit(source, { keys: [0, 5] })).bytes).toEqual(whole.bytes);
  }, 60000);

  it("keeps held notes sounding when asked", async () => {
    const source = patchOf([recording(tone(220, 2, { decay: 1.5 }), 57)]);
    const ending = await fit(source), lasting = await fit(source, { sustain: true });
    expect(level(bare(ending.patch, 57, 8), 7, 7.9)).toBeLessThan(-60);
    const x = bare(lasting.patch, 57, 8);
    expect(Math.abs(level(x, 7, 7.9) - level(x, 2, 2.9))).toBeLessThan(1);
    for (const z of lasting.patch.zones!) expect(z).toMatchObject({ hold: 0, decay: 0, sustain: 1 });
    expect(change(ending, "endsOnItsOwn")).toMatchObject({ recordings: 1, total: 1, early: false });
    expect(change(lasting, "endsOnItsOwn")).toBeUndefined();
    expect(change(lasting, "steadyTone")).toBeDefined();
  }, 30000);

  it("says when a long recording had to end early", async () => {
    const wandering = Float32Array.from(tone(330, 9), (v, i) => v * (1 + 0.8 * Math.sin((i / RATE) * 1.7)) + 0.05 * Math.sin((i / RATE) ** 2 * 900));
    const result = await fit(patchOf([recording(wandering, 64)]), { pool: 20000 });
    const [{ channels, rate, mode }] = result.patch.assets;
    expect(change(result, "shortened")!.original).toBeCloseTo(9, 0);
    if (mode) expect(change(result, "steadyTone")!.after).toBeLessThan(channels[0].length / rate);
    else expect(change(result, "endsOnItsOwn")).toMatchObject({ early: true });
  }, 30000);

  it("goes on sounding when the original does, however slowly that falls", async () => {
    const cycles = 220, frames = Math.round((cycles * RATE) / hzOf(57));
    const looped = recording(tone((cycles * RATE) / frames, 1.2), 57, { mode: 1, loopStart: 2000, loopEnd: 2000 + frames });
    const lasting = await fit(patchOf([looped], [zone(0, 0, 127, { decay: 20000, sustain: 0.1 })]));
    expect(regionAt(lasting.patch, 57)!.sustain).toBeGreaterThan(0.02);
    const ending = await fit(patchOf([looped], [zone(0, 0, 127, { decay: 1500, sustain: 0 })]));
    expect(change(ending, "steadyTone")).toBeUndefined();
    expect(change(ending, "outlasts")).toBeUndefined();
  }, 30000);

  it("does not let one strong recording make the whole sound quiet", async () => {
    const roots = [36, 48, 60, 72, 84];
    const set = (strong: number) => patchOf(roots.map((key) => recording(tone(hzOf(key), 1, { level: key === 84 ? strong : 0.03 }), key)),
      roots.map((key, i) => zone(i, i ? key - 6 : 0, i < 4 ? key + 5 : 127)));
    const loudness = ({ patch }: Converted) => level(bare(patch, 60, 1), 0.1, 0.9) + 20 * Math.log10(regionAt(patch, 60)!.gain!);
    expect(Math.abs(loudness(await fit(set(0.3))) - loudness(await fit(set(0.03))))).toBeLessThan(4);
  }, 60000);

  it("says at which level the original is as loud as the HexBoard", async () => {
    const sides = [tone(220, 1.5, { level: 0.05 }), tone(221, 1.5, { level: 0.05 })];
    const { patch, sourceGain } = await fit(patchOf([recording(sides, 57)], [zone(0, 0, 127, { gain: 0.5 })]));
    const engine = new BoardEngine();
    engine.load(boardInstrument(patch));
    engine.noteOn(57);
    const played = Float32Array.from({ length: BOARD_RATE }, () => engine.next() / 512);
    const original = level(sides[0], 0.1, 0.9) + 20 * Math.log10(0.5 * sourceGain);
    expect(Math.abs(level(played, 0.1, 0.9) - original)).toBeLessThan(1);
  }, 30000);

  it("reports silence, and raises a quiet recording to the usual level", async () => {
    const silent = await fit(patchOf([recording(new Float32Array(9000), 60)]));
    expect(silent).toMatchObject({ silent: true, changes: [] });
    expect(readCompactPatch(silent.bytes).assets).toHaveLength(1);
    const loud = await fit(patchOf([recording(tone(220, 2), 57)])), quiet = await fit(patchOf([recording(tone(220, 2, { level: 0.0003 }), 57)]));
    expect(quiet.silent).toBe(false);
    expect(regionAt(quiet.patch, 57)!.gain).toBeCloseTo(regionAt(loud.patch, 57)!.gain!, 1);
  }, 30000);

  it("says which recordings were blended or left out", async () => {
    const layers = await fit(patchOf([recording(tone(220, 1), 57), recording(tone(331, 1), 57)], [zone(0), zone(1)]));
    expect(change(layers, "layersBlended")).toMatchObject({ layers: 2 });
    const strengths = await fit(patchOf([recording(tone(220, 1), 57), recording(noise(1), 57)],
      [zone(0, 0, 127, { velocityHigh: 80 }), zone(1, 0, 127, { velocityLow: 81 })]));
    expect(change(strengths, "strengths")).toMatchObject({ layers: 2, hardest: true });
    expect(change(strengths, "layersBlended")).toBeUndefined();
    const hardest = await fit(patchOf([recording(tone(220, 1), 57), recording(noise(1), 57)],
      [zone(0, 0, 127, { velocityHigh: 110 }), zone(1, 0, 127, { velocityLow: 111 })]));
    expect(change(hardest, "strengths")).toMatchObject({ layers: 2, hardest: false });
  }, 30000);

  it("never leaves a sound without a name, which the HexBoard takes for one without samples", async () => {
    const named = async (name: string) => readCompactPatch((await fit({ ...patchOf([recording(tone(220, 0.3), 57)]), name })).bytes).name;
    expect([await named(""), await named("  "), await named("Flöte")]).toEqual(["Instrument", "Instrument", "Fl_te"]);
  }, 30000);

  it("converts keys that rise faster than the board can follow, or lie far above their recording", async () => {
    const steep = await fit(patchOf([recording(tone(220, 0.5), 60)], [zone(0, 48, 72, { keyTrack: 3 })]));
    for (let key = 48; key <= 72; key++) expect(plays(steep.patch, key)).toBe(true);
    const far = await fit(patchOf([recording(tone(220, 0.5), 0)]));
    for (let key = 0; key < 128; key++) expect(plays(far.patch, key)).toBe(true);
  }, 30000);

  it("tells of the same highs in the original whatever was kept of them", async () => {
    // Dull in the bass, bright around middle C.
    const source = patchOf([recording(tone(hzOf(30), 1.5), 30), recording(noise(1.5), 60), recording(noise(1.5, { seed: 7 }), 90)],
      [zone(0, 0, 44), zone(1, 45, 75), zone(2, 76, 127)]);
    const highs: NonNullable<ReturnType<typeof change<"highsReduced">>>[] = [];
    for (const pool of [4096, 8000]) highs.push(change(await fit(source, { pool }), "highsReduced")!);
    for (const { kept, original } of highs) {
      expect(original).toBe(highs[0].original);
      expect(kept).toBeLessThan(original);
    }
    expect(highs[0].original).toBeGreaterThan(10000);
  }, 60000);

  it("says when a filter or vibrato became part of the recording", async () => {
    const source = patchOf([recording(tone(220, 1), 57)], [zone(0, 0, 127, { cutoff: 1500, motion: { vibratoDepth: 40, filter: 2400, decay: 500 } })]);
    const result = await fit(source);
    expect(change(result, "filterBaked")).toBeDefined();
    expect(change(result, "motionBaked") ?? change(result, "motionDropped")).toBeDefined();
    const still = await fit(patchOf([recording(tone(220, 1), 57)], [zone(0, 0, 127, { cutoff: 1500 })]));
    expect(change(still, "filterBaked")).toBeUndefined(); // It never moved.
    expect((await fit(patchOf([recording(tone(220, 1), 57)]))).changes.map((c) => c.code)).toEqual(["endsOnItsOwn"]);
  }, 30000);
});

describe("Classic drum kits", () => {
  const drums = (count: number, first = 36) => patchOf(
    Array.from({ length: count }, (_, i) => recording(i % 2 ? noise(0.3, { decay: 20, seed: i + 1 }) : tone(80 + 40 * i, 0.3, { decay: 15 }), first + i, { name: `Drum ${i + 1}` })),
    Array.from({ length: count }, (_, i) => zone(i, first + i, first + i)),
  );

  it("recognizes forty one-key drums as a kit and keeps every key sounding", async () => {
    const { kit, patch, changes } = await fit(drums(40));
    expect(kit!.drums).toHaveLength(40);
    expect(kit!.drums[0]).toEqual({ key: 36, name: "Drum 1", kept: true });
    for (let key = 36; key < 76; key++) expect(plays(patch, key)).toBe(true);
    expect(patch.assets.length).toBeLessThanOrEqual(16);
    // Every drum that shares a recording says whose, and that drum plays its own.
    const borrowers = kit!.drums.filter((drum) => drum.borrows !== undefined);
    expect(borrowers.length).toBe(40 - patch.assets.length);
    for (const { key, borrows } of borrowers) {
      expect(regionAt(patch, key)!.asset).toBe(regionAt(patch, borrows!)!.asset);
      expect(kit!.drums.find((drum) => drum.key === borrows)!.borrows).toBeUndefined();
    }
    expect(changes).toContainEqual({ code: "sharedDrums", drums: borrowers.length });
  }, 60000);

  it("keeps drums beyond the ends of a piano", async () => {
    const { kit, patch } = await convert({ patch: drums(10, 105), drums: true }, { pool: POOL });
    expect(kit!.drums.map(({ key }) => key)).toEqual(Array.from({ length: 10 }, (_, i) => 105 + i));
    for (let key = 105; key < 115; key++) expect(plays(patch, key)).toBe(true);
  }, 30000);

  it("covers every key of a kit whose sounds have nothing in common", async () => {
    const swell = (hz: number) => tone(hz, 3.2).map((v, i) => v * Math.min(1, (i / 130000) ** 2));
    const sounds = [swell(50), noise(0.006), tone(85, 3.2), swell(141), noise(0.006, { seed: 5 }), tone(240, 3.2)];
    const keys = Array.from({ length: 128 }, (_, key) => key);
    const source = patchOf(sounds.map((x) => recording(x, 60)), keys.map((key) => zone((key * key * 3 + key) % 6, key, key, { keyTrack: 0 })));
    const { patch } = await convert({ patch: source, drums: true }, { pool: POOL });
    for (const key of keys) expect(plays(patch, key)).toBe(true);
  }, 60000);

  it("keeps a long and a short drum apart when they share a recording", async () => {
    const source = drums(10);
    source.assets.push(recording(noise(2, { decay: 3, seed: 99 }), 50));
    source.zones!.push(zone(10, 50, 50, { decay: 60, sustain: 0 }), zone(10, 51, 51));
    const { patch } = await fit(source), [short, long] = [50, 51].map((key) => regionAt(patch, key)!);
    expect(short.asset).toBe(long.asset);
    expect(short).not.toBe(long);
    const end = (z: typeof long) => z.attack! + z.hold! + z.decay!;
    expect(short.sustain).toBeLessThan(0.05);
    expect(end(short)).toBeLessThan(300);
    expect(long.sustain! > 0.3 || end(long) > 600).toBe(true);
    const { channels: [x], rate } = patch.assets[long.asset];
    expect(x.length / rate).toBeGreaterThan(0.5);
  }, 30000);

  it("keeps only the chosen drums, and leaves the others silent", async () => {
    // Keys 36 to 38 play one recording, so a single region would cover the drum between them.
    const source = drums(12);
    source.zones![1].asset = source.zones![2].asset = 0;
    const all = await fit(source), some = await fit(source, { drums: [36, 38, 42] });
    expect(all.kit!.drums.every((drum) => drum.kept)).toBe(true);
    expect(some.kit!.drums.filter((drum) => drum.kept).map((drum) => drum.key)).toEqual([36, 38, 42]);
    expect(some.changes).toContainEqual({ code: "drums", kept: 3, total: 12 });
    for (let key = 30; key < 55; key++) expect(plays(some.patch, key)).toBe([36, 38, 42].includes(key));
    expect((await fit(source, { drums: [100] })).bytes).toEqual(all.bytes);
  }, 30000);

  it("names the keys of a SoundFont kit after General MIDI, unless it has its own order", async () => {
    const kitFrom = async (first: number) => {
      const bank = mappedSoundFont(drums(9, first));
      bank.presets[0].isGMGSDrum = true;
      return (await convert({ bank, presetId: 0 }, { pool: POOL })).kit!.drums;
    };
    const standard = await kitFrom(34);
    expect(standard.slice(0, 5).map((drum) => drum.name)).toEqual(["Drum 1", "Bass drum 2", "Bass drum", "Side stick", "Snare"]);
    expect((await kitFrom(60))[0].name).toBe("Drum 1");
  }, 30000);

  it("gives each drum its own pitch", async () => {
    const pitches = Array.from({ length: 9 }, (_, i) => 150 + 70 * i);
    const { patch, kit } = await fit(patchOf(
      pitches.map((hz, i) => recording(tone(hz, 3.2, { decay: 0.5 }), 36 + i)), pitches.map((_, i) => zone(i, 36 + i, 36 + i))));
    expect(kit!.drums).toHaveLength(9);
    for (const { key, borrows } of kit!.drums) {
      if (borrows !== undefined) continue;
      const want = tone((pitches[key - 36] * RATE) / BOARD_RATE, 3.2), got = bare(patch, key, 3.2);
      expect(Math.abs(centsBetween([want, want], [got, got], BOARD_RATE))).toBeLessThan(12);
    }
  }, 30000);
});
