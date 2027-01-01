import { beforeAll, describe, expect, it } from "vitest";
import { prepareCompactPatch, readCompactPatch } from "../compact.mjs";
import type { Patch } from "../prepare.mjs";
import { convert } from "./convert.mjs";
import { bandHz, spectrumAt } from "./listen.mjs";
import { applyFixes, fadeInMs, keysFixedWith, neutral, ranges, ringMs, shape } from "./shape.mjs";
import { RATE, hzOf, noise, patchOf, recording, regionAt, shiftAt, tone, zone } from "./testAudio.ts";

const POOL = 81920;
const save = async (patch: Patch) => (await prepareCompactPatch(patch, undefined, POOL)).bytes;
const db = (ratio: number) => 20 * Math.log10(ratio);
/** Share of a recording's power above 2 kHz. */
function brightness({ channels: [x], rate }: Patch["assets"][number]) {
  const bands = spectrumAt(x, x.length / rate / 2, rate);
  return bands.reduce((sum, v, b) => sum + (bandHz(b) > 2000 ? v : 0), 0) / bands.reduce((a, b) => a + b);
}

describe("Whole-instrument controls", () => {
  let fitted: Patch;
  let bytes: Uint8Array;
  beforeAll(async () => {
    // A looped tone below middle C, a plucked one above it.
    const cycles = Math.round(hzOf(48) * 2), frames = Math.round((cycles * RATE) / hzOf(48));
    const source = patchOf([
      recording(tone((cycles * RATE) / frames, 2.2), 48, { mode: 1, loopStart: 4000, loopEnd: 4000 + frames }),
      recording(tone(hzOf(72), 1, { decay: 4 }), 72),
    ], [zone(0, 24, 59), zone(1, 60, 96)]);
    ({ bytes, patch: fitted } = await convert({ patch: source }, { pool: POOL }));
  }, 30000);

  it("changes nothing at neutral", async () => {
    expect(await save(shape(fitted, neutral))).toEqual(bytes);
    expect(await save(shape(applyFixes(fitted, []), {}))).toEqual(bytes);
    // Settings come back to the same sound, because they always start from the converted patch.
    shape(fitted, { tone: 80, volume: -6, octave: 1 });
    expect(await save(shape(fitted, neutral))).toEqual(bytes);
  });

  it("sets the volume exactly", () => {
    for (const volume of ranges.volume) {
      shape(fitted, { volume }).zones!.forEach((z, i) => expect(db(z.gain! / fitted.zones![i].gain!)).toBeCloseTo(volume, 6));
    }
    expect(shape(fitted, { volume: 20 })).toEqual(shape(fitted, { volume: 3 }));
  });

  it("makes the tone brighter and darker in order, and keeps loops smooth and levels close", () => {
    const settings = [-100, -50, 0, 50, 100], made = settings.map((tone) => shape(fitted, { tone }));
    fitted.assets.forEach((original, i) => {
      const order = made.map((patch) => brightness(patch.assets[i]));
      for (let k = 1; k < order.length; k++) expect(order[k]).toBeGreaterThan(order[k - 1]);
      expect(original.channels[0].length).toBe(made[0].assets[i].channels[0].length);
    });
    for (const patch of made) for (const { mode, channels: [x], loopStart = 0, loopEnd = 0 } of patch.assets) {
      if (!mode) continue;
      const bend = (a: number, b: number, c: number) => Math.abs(x[c] - 2 * x[b] + x[a]);
      let usual = 0;
      for (let n = loopStart + 1; n < loopEnd - 1; n++) usual = Math.max(usual, bend(n - 1, n, n + 1));
      expect(bend(loopEnd - 2, loopEnd - 1, loopStart)).toBeLessThan(usual * 1.1);
    }
  });

  it("keeps a sound as loud when Tone changes, and within what Volume can reach", () => {
    // Full of highs, where a brighter tone raises the peaks most.
    const saw = Float32Array.from({ length: RATE }, (_, i) => 0.9 * (((i * 220) / RATE) % 1) - 0.45);
    const source = patchOf([recording(saw, 57)], [zone(0, 0, 127, { gain: 0.56 })]);
    const loudness = (patch: Patch) => {
      const [x] = patch.assets[0].channels;
      return db(patch.zones![0].gain! * Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length));
    };
    for (const tone of [-100, -50, 50, 100]) expect(Math.abs(loudness(shape(source, { tone })) - loudness(shape(source, {})))).toBeLessThan(2);
    for (const tone of [0, 100]) {
      const loudest = Math.max(...shape(fitted, { tone, volume: 3 }).zones!.map((z) => z.gain!));
      expect(db(loudest)).toBeLessThan(2.41); // 3 dB over the loudest conversion
    }
  });

  it("tunes every note by the same amount, also where a region follows the keys at another pace", () => {
    const uneven = { ...fitted, zones: fitted.zones!.map((z, i) => (i ? z : { ...z, keyTrack: 0.5 })) };
    for (const cents of ranges.cents) {
      const patch = shape(uneven, { cents });
      for (const key of [30, 48, 72, 90]) expect(100 * (shiftAt(patch, key) - shiftAt(uneven, key))).toBeCloseTo(cents, 5);
    }
  });

  it("moves by octaves without leaving a key silent", async () => {
    for (const octave of [-2, -1, 1, 2]) {
      const patch = readCompactPatch(await save(shape(fitted, { octave })));
      for (let key = 0; key < 128; key++) expect(regionAt(patch, key)).toBeDefined();
      for (let key = 24; key <= 96; key++) {
        const from = key + 12 * octave;
        if (from >= 24 && from <= 96) expect(shiftAt(patch, key)).toBeCloseTo(shiftAt(fitted, from), 2);
      }
    }
    // Also when all its regions leave the keyboard, or a root would leave the format.
    const edge = patchOf([recording(tone(440, 0.2), 127)], [zone(0, 120, 127)]);
    for (const octave of [-2, 2]) {
      const patch = readCompactPatch(await save(shape(edge, { octave })));
      for (let key = 0; key < 128; key++) expect(regionAt(patch, key)).toBeDefined();
      // An octave is twelve semitones whatever the root had to become.
      const moved = shiftAt(patch, 100) - (12 * Math.log2(RATE) + 100 - 127);
      expect(moved).toBeCloseTo(12 * octave, 2);
    }
  });

  it("moves by octaves wherever a region begins", async () => {
    const short = [60, 84].map((key) => recording(tone(hzOf(key), 0.01), key));
    for (let split = 1; split < 128; split++) for (const octave of [-2, -1, 1, 2]) {
      // As read from a file, where the limits are rounded.
      const source = readCompactPatch(await save(patchOf(short, [zone(0, 0, split - 1), zone(1, split, 127)])));
      const patch = readCompactPatch(await save(shape(source, { octave })));
      for (const key of [0, 1, 126, 127]) expect(regionAt(patch, key)).toBeDefined();
    }
  }, 30000);

  it("fades in, rings longer or shorter, and fades away to silence", () => {
    expect([fadeInMs(0), fadeInMs(100)]).toEqual([0, 2000]);
    for (const z of shape(fitted, { attack: 100 }).zones!) expect(z.attack).toBe(2000);
    shape(fitted, { attack: 1 }).zones!.forEach((z, i) => expect(z.attack).toBeGreaterThanOrEqual(fitted.zones![i].attack!));
    expect(ringMs(200, 0)).toBe(200);
    expect(ringMs(200, 100)).toBe(6400);
    expect(ringMs(200, -100)).toBe(12.5);
    expect([ringMs(15000, 100), ringMs(4, -100)]).toEqual([20000, 4]);
    for (const z of shape(fitted, { fade: 2 }).zones!) expect(z).toMatchObject({ hold: 0, decay: 2000, sustain: 0 });
  });

  it("stays within the board's limits at every extreme", async () => {
    for (const end of [0, 1] as const) {
      const extreme = Object.fromEntries(Object.entries(ranges).map(([name, range]) => [name, range[end]]));
      const fixes = [{ key: 48, gainDb: end ? 40 : -40, cents: end ? 300 : -300 }];
      const patch = readCompactPatch(await save(shape(applyFixes(fitted, fixes), extreme)));
      expect(patch.zones!.length).toBeGreaterThan(0);
    }
  });
});

describe("Fixes for one note", () => {
  // Two regions share the first recording.
  const patch = patchOf([recording(tone(220, 0.3), 57), recording(noise(0.3), 72)],
    [zone(0, 40, 50, { gain: 0.5 }), zone(0, 51, 60, { gain: 0.25 }), zone(1, 61, 80, { gain: 0.5 })]);

  it("changes the level of one region, and the pitch of every key that shares its recording", () => {
    const fixed = applyFixes(patch, [{ key: 45, gainDb: 2, cents: 10 }]);
    expect(db(fixed.zones![0].gain! / 0.5)).toBeCloseTo(2, 6);
    expect(fixed.zones!.slice(1)).toEqual(patch.zones!.slice(1));
    const { level, pitch } = keysFixedWith(patch, 45);
    expect([level[0], level.at(-1), pitch[0], pitch.at(-1)]).toEqual([40, 50, 40, 60]);
    for (let key = 40; key <= 80; key++) {
      expect(100 * (shiftAt(fixed, key) - shiftAt(patch, key))).toBeCloseTo(pitch.includes(key) ? 10 : 0, 5);
    }
    expect(patch.zones![0].gain).toBe(0.5);
  });

  it("leaves room for a fix that Volume turns down again", () => {
    const loud = { ...patch, zones: [{ ...patch.zones![0], gain: 1.5 }] };
    const fixed = shape(applyFixes(loud, [{ key: 45, gainDb: 6, cents: 0 }]), { volume: -12 });
    expect(db(fixed.zones![0].gain! / 1.5)).toBeCloseTo(-6, 6);
  });

  it("adds up fixes for the same region, and counts keys beyond the map as its nearest end", () => {
    const fixed = applyFixes(patch, [{ key: 70, gainDb: 1, cents: 5 }, { key: 75, gainDb: 1, cents: 5 }, { key: 110, gainDb: 1, cents: 5 }]);
    expect(db(fixed.zones![2].gain! / 0.5)).toBeCloseTo(3, 6);
    expect(100 * (shiftAt(fixed, 70) - shiftAt(patch, 70))).toBeCloseTo(15, 5);
    expect(keysFixedWith(patch, 5).level[0]).toBe(40);
  });
});
