import { reverbImpulse } from "./reverb.mjs";
import { boardCurve, fitStage } from "./soundFontEnvelope.mjs";
import { mixLayers } from "./soundFontLayers.mjs";
import sf3Fixture from "./fixtures/synthetic-sf3.json";
import { describe, it, expect } from "vitest";
import {
  BasicSoundBank,
  BasicSample,
  BasicInstrument,
  BasicPreset,
  Modulator,
  GeneratorTypes as G,
} from "spessasynth_core";
import {
  directSoundFont,
  openSoundFont,
  validateRIFF,
  bakeSoundFont,
  sfzRegions,
  sfzNote,
  expandSFZ,
  importSFZ,
} from "./import.mjs";
import { readBank } from "./bank.mjs";
import { preparePatch } from "./prepare.mjs";
import {
  defaultPerformance,
  performanceRecord,
  decodePerformance,
} from "./encode.mjs";
import { releaseSeconds } from "./preview.ts";
function fixture(layered = false) {
  const bank = new BasicSoundBank(),
    sample = new BasicSample("Odd game loop", 22050, 60, 7, 1, 3, 103);
  sample.setAudioData(
    Float32Array.from(
      { length: 111 },
      (_, i) => 0.4 * Math.sin((i * 2 * Math.PI) / 25),
    ),
    22050,
  );
  const inst = new BasicInstrument();
  inst.name = "Fixture";
  const z = inst.createZone(sample);
  z.setGenerator(G.sampleModes, 3);
  z.keyRange.min = 60;
  z.keyRange.max = 64;
  z.velRange.min = 20;
  z.velRange.max = 100;
  z.setGenerator(G.scaleTuning, 50);
  inst.globalZone.setGenerator(G.attackVolEnv, -1200);
  const p = new BasicPreset(bank);
  p.name = "Synthetic orchestra";
  p.program = 7;
  p.createZone(inst);
  if (layered) p.createZone(inst);
  bank.addSamples(sample);
  bank.addInstruments(inst);
  bank.addPresets(p);
  return bank;
}
/** A preset of one instrument whose regions are the given parts, each with its own sample. */
function layers(
  parts: {
    data: Float32Array;
    rate?: number;
    root?: number;
    keys?: [number, number];
    velocities?: [number, number];
    loop?: [number, number];
    set?: [number, number][];
  }[],
) {
  const bank = new BasicSoundBank(),
    inst = new BasicInstrument();
  inst.name = "Layers";
  parts.forEach((part, i) => {
    const sample = new BasicSample(`Part ${i + 1}`, part.rate ?? 44100, part.root ?? 60, 0, 1, part.loop?.[0] ?? 0, part.loop?.[1] ?? 0);
    sample.setAudioData(part.data, part.rate ?? 44100);
    const z = inst.createZone(sample);
    if (part.keys) [z.keyRange.min, z.keyRange.max] = part.keys;
    if (part.velocities) [z.velRange.min, z.velRange.max] = part.velocities;
    if (part.loop) z.setGenerator(G.sampleModes, 1);
    for (const [generator, value] of part.set ?? []) z.setGenerator(generator as Parameters<typeof z.setGenerator>[0], value);
    bank.addSamples(sample);
  });
  const p = new BasicPreset(bank);
  p.name = "Layers";
  p.createZone(inst);
  bank.addInstruments(inst);
  bank.addPresets(p);
  return bank;
}
const tone = (length: number, period: number, level = 0.4) => Float32Array.from({ length }, (_, i) => level * Math.sin((i * 2 * Math.PI) / period));
function wave() {
  const b = new ArrayBuffer(44 + 128 * 2),
    v = new DataView(b),
    u = new Uint8Array(b);
  for (const [at, s] of [
    [0, "RIFF"],
    [8, "WAVE"],
    [12, "fmt "],
    [36, "data"],
  ] as const)
    u.set(new TextEncoder().encode(s), at);
  v.setUint32(4, b.byteLength - 8, true);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 22050, true);
  v.setUint32(28, 44100, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  v.setUint32(40, 256, true);
  return b;
}
describe("Sampler source conversion", () => {
  it('preserves inherited SF2 motion generators, Q and fixed velocity',()=>{const bank=fixture(),zone=bank.instruments[0].globalZone;zone.setGenerator(G.vibLfoToPitch,40);zone.setGenerator(G.modEnvToFilterFc,2400);zone.setGenerator(G.attackModEnv,-1200);zone.setGenerator(G.initialFilterQ,60);zone.setGenerator(G.velocity,90);const result=directSoundFont(bank,0),z=result.patch.zones![0];expect(z.motion?.vibratoDepth).toBe(40);expect(z.motion?.shape).toBe(1);expect(z.motion?.filter).toBe(2400);expect(z.motion?.attack).toBe(500);expect(z.resonance).toBeCloseTo(10**.3);expect(z.fixedVelocity).toBe(90);expect(result.bakeRequired).toBe(false);});

  it("builds a finite stereo room tail and softer default lift response", () => {
    const impulse = reverbImpulse();
    let first = 0,
      last = 0,
      difference = 0;
    for (let i = 0; i < impulse[0].length; i++) {
      expect(Number.isFinite(impulse[0][i])).toBe(true);
      if (i < 44100) first += impulse[0][i] ** 2 + impulse[1][i] ** 2;
      if (i > 132300) last += impulse[0][i] ** 2 + impulse[1][i] ** 2;
      difference += Math.abs(impulse[0][i] - impulse[1][i]);
    }
    expect(first).toBeGreaterThan(0.01);
    expect(last).toBeLessThan(first * 0.01);
    expect(difference).toBeGreaterThan(0.1);
    expect(
      releaseSeconds({ release: 1000 }, { asset: 0 }, 127),
    ).toBeGreaterThan(0.12);
  });

  it("lists presets before conversion and rejects damaged RIFF bounds", async () => {
    const bytes = fixture().writeSF2(),
      parsed = await openSoundFont(bytes);
    expect(parsed.presets).toHaveLength(1);
    expect(parsed.presets[0].name).toBe("Synthetic orchestra");
    const damaged = bytes.slice(0);
    new DataView(damaged).setUint32(16, 0xffffffff, true);
    expect(() => validateRIFF(damaged)).toThrow(/chunk/);
  });
  it("decodes SF3 Vorbis samples before exposing the selected map", async () => {
    const b = Uint8Array.from(atob(sf3Fixture.base64), (c) => c.charCodeAt(0));
    const opened = await openSoundFont(b.buffer);
    const result = directSoundFont(opened.bank, 0);
    expect(result.patch.assets[0].channels[0].length).toBeGreaterThan(2000);
    expect(
      result.patch.assets[0].channels[0].some((x) => Math.abs(x) > 0.1),
    ).toBe(true);
  });
  it("fits a fall in decibels closely when it is shallow, and to within a few when it reaches silence", () => {
    expect(fitStage(0)).toMatchObject({ scale: 1, bend: 0 });
    expect(fitStage(6).scale).toBeCloseTo(0.06); expect(Math.sqrt(fitStage(6).error)).toBeLessThan(0.1);
    expect(Math.sqrt(fitStage(20).error)).toBeLessThan(0.5);
    expect(fitStage(100).scale).toBeLessThan(0.6); expect(Math.sqrt(fitStage(100).error)).toBeLessThan(3.5);
    // A copied time with a straight stage, as imports were: far off.
    expect(Math.sqrt(fitStage(100, 0).error)).toBeGreaterThan(Math.sqrt(fitStage(100).error) * 2);
  });
  it("merges inherited generators, tuning, ranges and sustain-loop endpoints", () => {
    const r = directSoundFont(fixture(), 0);
    expect(r.complex).toBe(false);
    expect(r.patch.assets[0].loopStart).toBe(3);
    expect(r.patch.assets[0].loopEnd).toBe(103);
    expect(r.patch.assets[0].rate).toBeCloseTo(22050 * 2 ** (7 / 1200));
    expect(r.patch.zones![0]).toMatchObject({
      lowMidi: 59.5,
      highMidi: 64.5,
      velocityLow: 20,
      velocityHigh: 100,
      keyTrack: 0.5,
      attack: 500,
    });
  });
  it("reports simultaneous layers and renders an audible adapted patch", async () => {
    const b = fixture(true);
    // The second layer swells in more slowly: two envelopes, which one voice cannot play.
    b.presets[0].zones[1].setGenerator(G.attackVolEnv, 1200);
    expect(directSoundFont(b, 0).complex).toBe(true);
    const p = await bakeSoundFont(b, 0, () => {}, { layers: 1, seconds: 0.1 });
    expect(p.report.join(" ")).toContain("layers");
    expect(p.assets.length).toBeGreaterThan(0);
    expect(b.presets).toHaveLength(1);
    expect(directSoundFont(b, 0).patch.assets.length).toBeGreaterThan(0);
    expect(
      p.assets.some((a) => a.channels[0].some((x) => Math.abs(x) > 0.0001)),
    ).toBe(true);
  }, 30000);
  it("mixes layers one voice can play into a single recording, each at its own level and position", () => {
    const a = tone(300, 25), b = tone(200, 40, 0.3);
    // The board's own positions: a side is lowered only as a region moves away from it.
    const bank = layers([{ data: a, set: [[G.pan, -250]] }, { data: b, set: [[G.pan, 500], [G.initialAttenuation, 100]] }]);
    const r = directSoundFont(bank, 0), z = r.patch.zones![0], mixed = r.patch.assets[z.asset];
    expect(r.complex).toBe(false);
    expect(r.report.join(" ")).toContain("mixed into one recording");
    expect(r.patch.zones).toHaveLength(1); expect(r.patch.assets).toHaveLength(1);
    expect(z).toMatchObject({ lowMidi: -0.5, highMidi: 127.5, velocityLow: 1, velocityHigh: 127, pan: 0 });
    expect(mixed.channels).toHaveLength(2); expect(mixed.channels[0]).toHaveLength(300);
    expect(z.gain).toBeLessThan(2);
    const quieter = 10 ** (-0.4 * 100 / 200);
    for (let n = 0; n < 300; n++) {
      expect(z.gain! * mixed.channels[0][n]).toBeCloseTo(a[n], 5);
      expect(z.gain! * mixed.channels[1][n]).toBeCloseTo(0.5 * a[n] + quieter * (b[n] ?? 0), 5);
    }
    // One sound placed hard left and hard right is the same on both sides: one channel, in the middle.
    const sides = directSoundFont(layers([{ data: a, set: [[G.pan, -500]] }, { data: a, set: [[G.pan, 500]] }]), 0);
    expect(sides.patch.assets[0].channels).toHaveLength(1);
    expect(sides.patch.assets[0].channels[0]).toEqual(a);
    expect(sides.patch.zones![0]).toMatchObject({ gain: 1, pan: 0 });
    // Two centred layers stay one channel, and the same layer twice is its sample at twice the level.
    const twice = directSoundFont(fixture(true), 0), both = twice.patch.zones![0];
    expect(twice.complex).toBe(false); expect(twice.patch.zones).toHaveLength(1);
    expect(twice.patch.assets[both.asset]).toMatchObject({ mode: 3, loopStart: 3, loopEnd: 103 });
    expect(twice.patch.assets[both.asset].channels).toHaveLength(1);
    expect(both.gain! * twice.patch.assets[both.asset].channels[0][10]).toBeCloseTo(0.8 * Math.sin((10 * 2 * Math.PI) / 25), 5);
    expect(both).toMatchObject({ lowMidi: 59.5, highMidi: 64.5, velocityLow: 20, velocityHigh: 100, keyTrack: 0.5 });
  });
  it("cuts partly overlapping layers into regions and joins the pieces that play the same", () => {
    const a = tone(300, 25), b = tone(300, 40);
    const r = directSoundFont(layers([{ data: a, keys: [40, 60] }, { data: b, keys: [55, 70] }]), 0), zones = r.patch.zones!;
    expect(r.complex).toBe(false);
    expect(zones.map((z) => [z.lowMidi, z.highMidi])).toEqual([[39.5, 54.5], [54.5, 60.5], [60.5, 70.5]]);
    expect(r.patch.assets).toHaveLength(3);
    expect(r.patch.assets[zones[0].asset].channels[0]).toEqual(a);
    expect(r.patch.assets[zones[2].asset].channels[0]).toEqual(b);
    expect(zones[1].gain! * r.patch.assets[zones[1].asset].channels[0][7]).toBeCloseTo(a[7] + b[7], 5);
    // A layer for hard strikes on one octave: the rest of the keyboard stays one region either side,
    // and the soft half under the layer is the lower recording alone.
    const split = directSoundFont(layers([{ data: a }, { data: b, keys: [60, 72], velocities: [64, 127] }]), 0);
    expect(split.patch.zones!.map((z) => [z.lowMidi, z.highMidi, z.velocityLow, z.velocityHigh])).toEqual([[-0.5, 59.5, 1, 127], [59.5, 72.5, 1, 63], [59.5, 72.5, 64, 127], [72.5, 127.5, 1, 127]]);
    expect(split.patch.assets).toHaveLength(2);
    expect(new Set(split.patch.zones!.filter((z) => z.velocityLow === 1).map((z) => z.asset)).size).toBe(1);
  });
  it("leaves layers to be rendered when one voice cannot play them together", () => {
    const a = tone(300, 25), b = tone(300, 40);
    // Two envelopes.
    const envelopes = directSoundFont(layers([{ data: a }, { data: b, set: [[G.releaseVolEnv, 1200]] }]), 0);
    expect(envelopes.bakeRequired).toBe(true);
    expect(envelopes.patch.zones).toHaveLength(2);
    expect(envelopes.report.join(" ")).toContain("Simultaneous source layers");
    expect(envelopes.report.join(" ")).not.toContain("mixed into one recording");
    // Two filters.
    expect(directSoundFont(layers([{ data: a }, { data: b, set: [[G.initialFilterFc, 9000]] }]), 0).bakeRequired).toBe(true);
    // Loops that turn at different frames drift against each other.
    expect(directSoundFont(layers([{ data: a, loop: [50, 250] }, { data: b, loop: [40, 280] }]), 0).bakeRequired).toBe(true);
    expect(directSoundFont(layers([{ data: a, loop: [50, 250] }, { data: b }]), 0).bakeRequired).toBe(true);
    // The same loop: one recording, still looped, the shorter part silent past its end.
    const looped = directSoundFont(layers([{ data: a, loop: [50, 250] }, { data: b.subarray(0, 260), loop: [50, 250] }]), 0);
    expect(looped.complex).toBe(false);
    expect(looped.patch.assets[0]).toMatchObject({ mode: 1, loopStart: 50, loopEnd: 250 });
    expect(looped.patch.assets[0].channels[0]).toHaveLength(300);
    // A sum that needs a region louder than the board allows, and a map too large for a sound.
    const full = Float32Array.from({ length: 64 }, () => 1), pair = layers([{ data: full }, { data: full }]);
    expect(directSoundFont(pair, 0).bakeRequired).toBe(true);
    const two = directSoundFont(layers([{ data: a, keys: [40, 60] }, { data: b, keys: [70, 80] }]), 0).patch;
    const stacked = [{ ...two.zones![0], asset: 0 }, { ...two.zones![0], asset: 1 }];
    expect(mixLayers(two.assets, stacked).mixed).toBe(1);
    expect(mixLayers(two.assets, stacked, { recordings: 0, zones: 8 })).toMatchObject({ mixed: 0, zones: stacked, blocked: expect.stringContaining("recordings") });
    expect(mixLayers(two.assets, stacked, { recordings: 8, zones: 0 })).toMatchObject({ mixed: 0, zones: stacked });
  });
  it("brings unlooped layers of different pitch and rate into step before mixing them", () => {
    // Smooth bursts, so the layers have nothing above half of either rate.
    const burst = (length: number, cycles: number) => (x: number) => (x < 0 || x > length ? 0 : 0.4 * Math.sin((x * 2 * Math.PI * cycles) / length) * Math.sin((x * Math.PI) / length) ** 2);
    const high = burst(4000, 160), low = burst(2500, 90);
    const bank = layers([{ data: Float32Array.from({ length: 2500 }, (_, i) => low(i)), rate: 32000, root: 57 }, { data: Float32Array.from({ length: 4000 }, (_, i) => high(i)), rate: 44100, root: 60 }]);
    const r = directSoundFont(bank, 0), z = r.patch.zones![0], mixed = r.patch.assets[z.asset];
    expect(r.complex).toBe(false);
    expect(r.patch.zones).toHaveLength(1);
    // The faster recording sets the pace, so the slower one is not thinned out.
    expect(mixed).toMatchObject({ rate: 44100, rootMidi: 60, mode: 0 });
    // Played at E4, each source runs at its own step; the mix runs at the pace-setter's.
    const step = (a: { rate: number; rootMidi: number }, note: number) => 2 ** (((note - a.rootMidi) * z.keyTrack!) / 12) * (a.rate / 44100);
    const mine = step(mixed, 64), slow = step({ rate: 32000, rootMidi: 57 }, 64), fast = step({ rate: 44100, rootMidi: 60 }, 64);
    expect(mixed.channels[0].length).toBeGreaterThanOrEqual(Math.ceil((2500 / slow) * mine));
    let cross = 0, mixedPower = 0, directPower = 0, worst = 0;
    for (let n = 0; n < mixed.channels[0].length; n++) {
      const time = n / mine, direct = low(time * slow) + high(time * fast), heard = z.gain! * mixed.channels[0][n];
      cross += direct * heard; mixedPower += heard * heard; directPower += direct * direct;
      worst = Math.max(worst, Math.abs(direct - heard));
    }
    expect(cross / Math.sqrt(mixedPower * directPower)).toBeGreaterThan(0.99999);
    expect(worst).toBeLessThan(0.002);
  });
  it("lets an adapted layer's loudness follow the strike instead of stepping", async () => {
    const p = await bakeSoundFont(fixture(true), 0, () => {}, { seconds: 0.1 });
    const zones = p.zones!.filter((z) => z.lowMidi === 59.5).sort((a, b) => a.velocityLow! - b.velocityLow!);
    // The source plays velocities 20-100, and so does every part of the adapted map.
    expect(zones.map((z) => [z.velocityLow, z.velocityHigh])).toEqual([[20, 31], [32, 63], [64, 95], [96, 100]]);
    const level = (z: (typeof zones)[number], velocity: number) => {
      const curve = z.velocityCurve!;
      expect(curve).toBeGreaterThanOrEqual(3);
      expect(curve).toBeLessThanOrEqual(103);
      const data = p.assets[z.asset].channels[0];
      return 20 * Math.log10(Math.hypot(...data) / Math.sqrt(data.length) * (velocity / 127) ** ((curve - 3) * 0.02));
    };
    // Neighbouring layers meet: no jump where one recording hands over to the next.
    for (let i = 1; i < zones.length; i++)
      expect(Math.abs(level(zones[i], zones[i].velocityLow!) - level(zones[i - 1], zones[i - 1].velocityHigh!))).toBeLessThan(1.5);
    // A SoundFont's level follows velocity squared unless it says otherwise.
    expect(level(zones[3], 100) - level(zones[0], 20)).toBeCloseTo(40 * Math.log10(100 / 20), 0);
    expect(level(zones[0], 31) - level(zones[0], 20)).toBeCloseTo(40 * Math.log10(31 / 20), 0);
  }, 30000);
  it("gives a kept region the SoundFont's falls: straight in decibels, a decay that stops at the sustain", () => {
    const bank = fixture(), zone = bank.instruments[0].globalZone;
    zone.setGenerator(G.decayVolEnv, 2400);     // 4 s for a fall of 100 dB,
    zone.setGenerator(G.sustainVolEnv, 200);    // stopped 20 dB down: 0.8 s.
    zone.setGenerator(G.releaseVolEnv, 1200);   // 2 s for 100 dB from wherever the note is.
    zone.setGenerator(G.initialAttenuation, 100);
    const r = directSoundFont(bank, 0), z = r.patch.zones![0], s = r.patch.settings!;
    expect(z.sustain).toBeCloseTo(0.1);
    expect(z.decay).toBeGreaterThan(600); expect(z.decay).toBeLessThan(1000);
    expect(z.release).toBeGreaterThan(800); expect(z.release).toBeLessThan(1300);
    expect(s.decayShape).toBeLessThan(-0.1); expect(s.releaseShape).toBeLessThan(-0.5);
    // Half way to the sustain in time, the SoundFont is 10 dB down; the fitted stage is within a decibel of it.
    const level = 1 + (z.sustain! - 1) * boardCurve(400 / z.decay!, s.decayShape!);
    expect(Math.abs(20 * Math.log10(level) + 10)).toBeLessThan(1);
    // 0.6 s into the release it is 30 dB down.
    expect(Math.abs(20 * Math.log10(1 - boardCurve(600 / z.release!, s.releaseShape!)) + 30)).toBeLessThan(4);
    // Four tenths of the written attenuation, as SoundFont players apply it.
    expect(20 * Math.log10(z.gain!)).toBeCloseTo(-4);
  });
  it("plays a file's velocity modulators with the board's own controls instead of rendering", () => {
    const from = (index: number, isCC = false, isNegative = true) => { const m = new Modulator(); Object.assign(m.primarySource, { index, isCC, isNegative, isBipolar: false }); return m; };
    const add = (bank: ReturnType<typeof fixture>, m: Modulator, destination: number, amount: number) => { m.destination = destination as typeof m.destination; m.transformAmount = amount; bank.instruments[0].globalZone.modulators.push(m); };
    const bank = fixture();
    add(bank, from(2), G.initialAttenuation, 480);   // Half the default: velocity to the first power.
    add(bank, from(2), G.initialFilterFc, -2400);    // Two octaves closed at the softest strike.
    add(bank, from(2), G.initialFilterFc, 0);        // A default switched off.
    add(bank, from(91, true, false), G.reverbEffectsSend, 200);
    const kept = directSoundFont(bank, 0);
    expect(kept.complex).toBe(false);
    expect(kept.patch.zones![0].velocityCurve).toBe(53);          // Power 1.00.
    expect(kept.patch.settings!.velocityCutoff).toBe(2400);
    const flat = fixture(); add(flat, from(2), G.initialAttenuation, 0);
    expect(directSoundFont(flat, 0).patch.zones![0].velocityCurve).toBe(2);   // One level however it is struck.
    // A modulator the board has no control for is still rendered.
    const other = fixture(); add(other, from(2), G.attackVolEnv, -1200);
    expect(directSoundFont(other, 0).complex).toBe(true);
    // A controller at rest adds nothing; the report says it is left out.
    const wheel = fixture(); add(wheel, from(1, true, false), G.initialFilterFc, 1200);
    const rest = directSoundFont(wheel, 0);
    expect(rest.complex).toBe(false); expect(rest.report.join(" ")).toMatch(/controller modulation is omitted/);
  });
  it("does not loop a rendered note that died before its recording ended", async () => {
    const bank = fixture(true), zone = bank.instruments[0].globalZone;
    // The hardest strike fades out between five and six seconds.
    zone.setGenerator(G.decayVolEnv, 3250);
    zone.setGenerator(G.sustainVolEnv, 1440);
    const p = await bakeSoundFont(bank, 0, () => {});
    const lengths = p.assets.map((a) => a.channels[0].length / 44100);
    expect(lengths.some((seconds) => seconds > 5 && seconds < 6)).toBe(true);
    for (const a of p.assets) expect(a.mode ? a.loopEnd : 0).toBeLessThanOrEqual(a.channels[0].length);
  }, 30000);
  it("renders a region that starts partway through its loop", () => {
    const bank = fixture();
    bank.instruments[0].zones[0].setGenerator(G.startAddrsOffset, 50);
    const result = directSoundFont(bank, 0);
    expect(result.bakeRequired).toBe(true);
    expect(result.report.join(" ")).toContain("partway through its loop");
    expect(result.patch.assets[0]).toMatchObject({ loopStart: 0, loopEnd: 53 });
    bank.instruments[0].zones[0].setGenerator(G.endloopAddrsOffset, 20);
    expect(() => directSoundFont(bank, 0)).toThrow(/loop exceeds/);
  });
  it("parses SFZ section inheritance and note spellings", () => {
    expect(sfzNote("Db4")).toBe(61);
    expect(
      sfzRegions(
        "<control> default_path=Samples/\n<global> ampeg_release=1\n<group> lovel=20\n<region> sample=Cello soft.wav key=C4\n<region> sample=Other.wav key=D4",
      ),
    ).toEqual([
      {
        default_path: "Samples/",
        ampeg_release: "1",
        lovel: "20",
        sample: "Cello soft.wav",
        key: "C4",
      },
      {
        default_path: "Samples/",
        ampeg_release: "1",
        lovel: "20",
        sample: "Other.wav",
        key: "D4",
      },
    ]);
  });
  it("resolves includes/macros and case-insensitive paths; errors name missing files", async () => {
    const files = new Map([
      [
        "bank/main.sfz",
        new File(['#define $S Samples/\n#include "map.sfz"'], "main.sfz"),
      ],
      [
        "bank/map.sfz",
        new File(
          [
            "<control> default_path=$S\n<region> sample=cellO.wav key=C4 loop_mode=loop_sustain loop_start=5 loop_end=100 ampeg_release=0.8",
          ],
          "map.sfz",
        ),
      ],
      ["bank/samples/cello.wav", new File([wave()], "Cello.wav")],
    ]);
    const patch = await importSFZ("bank/main.sfz", files);
    expect(patch.assets[0]).toMatchObject({
      mode: 3,
      loopStart: 5,
      loopEnd: 101,
    });
    expect(patch.zones![0].release).toBe(800);
    files.delete("bank/samples/cello.wav");
    await expect(importSFZ("bank/main.sfz", files)).rejects.toThrow(
      /Missing recording/,
    );
    files.set("bank/map.sfz", new File(['#include "main.sfz"'], "map.sfz"));
    await expect(expandSFZ("bank/main.sfz", files)).rejects.toThrow(
      /Recursive/,
    );
  });
  it("round trips v3 response/arp and source loop settings", async () => {
    const perf = defaultPerformance();
    perf.values[0] = 1;
    perf.steps[2].ratchets = 3;
    const p = await preparePatch({
      name: "Round trip",
      assets: [
        {
          name: "a",
          channels: [new Float32Array(1024)],
          rate: 44100,
          rootMidi: 60,
          mode: 3,
          loopStart: 128,
          loopEnd: 640,
        },
      ],
      zones: [
        {
          asset: 0,
          lowMidi: 50,
          highMidi: 70,
          attack: 123,
          decay: 450,
          sustain: 0.6,
          delay: 25,
          hold: 80,
          keyTrack: 0.5,
        },
      ],
      velocityEngine: 1,
      performance: perf,
      dynamicJi: { movement: 2, drift: 0, leader: 1, purity: 80, glideMs: null, purityRoutes: [0, 0, 0, -500], glideRoutes: [250, 0, 0, 0], shareComma: true },
      settings: { pressureGain: 0.75, fastRelease: 60, pedalRelease: 140 },
    });
    const decoded = readBank(p.bytes);
    expect(decoded.dynamicJi).toEqual({ movement: 2, drift: 0, leader: 1, purity: 80, glideMs: null, purityRoutes: [0, 0, 0, -500], glideRoutes: [250, 0, 0, 0], shareComma: true });
    expect(new DataView(p.bytes.buffer).getUint16(4, true)).toBe(3);
    expect(decoded.velocityEngine).toBe(1);
    expect(decoded.performance).toEqual(perf);
    expect(decoded.settings!.pressureGain).toBeCloseTo(0.75, 4);
    expect(decoded.assets[0].mode).toBe(3);
    expect(decoded.zones![0]).toMatchObject({
      attack: 123,
      decay: 450,
      delay: 25,
      hold: 80,
      keyTrack: 0.5,
    });
    const damaged = performanceRecord(1, perf);
    damaged[5] ^= 1;
    expect(() => decodePerformance(damaged)).toThrow(/checksum/);
  });
  it("keeps very short interior loops exportable at wide stretches", async () => {
    const p = await preparePatch({
      storage: "streaming",
      zones: [{ asset: 0, lowMidi: 0, highMidi: 117.5 }],
      assets: [
        {
          channels: [new Float32Array(256)],
          rate: 44100,
          rootMidi: 60,
          mode: 1,
          loopStart: 240,
          loopEnd: 256,
        },
      ],
    });
    const parsed = readBank(p.bytes);
    expect(
      parsed.assets.some((a) => (a.loopEnd ?? 0) - (a.loopStart ?? 0) < 4),
    ).toBe(true);
    expect(parsed.assets.every((a) => a.channels[0].length >= 4)).toBe(true);
  });
  it("rejects silently overlapping raw regions", async () => {
    await expect(
      preparePatch({
        assets: [
          { channels: [new Float32Array(32)], rate: 44100, rootMidi: 60 },
        ],
        zones: [{ asset: 0 }, { asset: 0 }],
      }),
    ).rejects.toThrow(/overlap/);
  });
  it("renders simultaneous SFZ layers with a change report", async () => {
    const files = new Map([
      [
        "layers.sfz",
        new File(
          [
            "<group> key=C4 loop_mode=no_loop <region> sample=a.wav <region> sample=a.wav volume=-6",
          ],
          "layers.sfz",
        ),
      ],
      ["a.wav", new File([wave()], "a.wav")],
    ]);
    const p = await importSFZ("layers.sfz", files);
    expect(p.report.join(" ")).toContain("Simultaneous SFZ");
    expect(p.zones![0].lowMidi).toBe(59.5);
    expect(p.zones![0].highMidi).toBe(60.5);
  }, 30000);
  it("uses release velocity and separate sustain-pedal damping", () => {
    expect(
      releaseSeconds(
        { release: 1000, fastRelease: 60, releaseResponse: 1 },
        { asset: 0 },
        0,
      ),
    ).toBeCloseTo(1);
    expect(
      releaseSeconds(
        { release: 1000, fastRelease: 60, releaseResponse: 1 },
        { asset: 0 },
        127,
      ),
    ).toBeCloseTo(0.06);
    expect(
      releaseSeconds(
        { release: 1000, pedalRelease: 140 },
        { asset: 0 },
        0,
        true,
      ),
    ).toBeCloseTo(0.14);
    expect(
      releaseSeconds({ release: 1000, releaseResponse: 0 }, { asset: 0 }, 127),
    ).toBeCloseTo(1);
  });
  it("protects a single wide sample with continuous region boundaries and reports character mode", async () => {
    const asset = {
      channels: [
        Float32Array.from({ length: 441 }, (_, i) => 0.2 * Math.sin(i * 0.2)),
      ],
      rate: 44100,
      rootMidi: 60,
      mode: 1 as const,
    };
    for (const quality of ["balanced", "clean", "character"] as const) {
      const p = await preparePatch({
        assets: [asset],
        zones: [{ asset: 0, lowMidi: 0, highMidi: 108 }],
        storage: "streaming",
        pitchQuality: quality,
      });
      const b = readBank(p.bytes),
        zs = b.zones!;
      expect(zs[0].lowMidi).toBeCloseTo(0);
      expect(zs.at(-1)!.highMidi).toBeCloseTo(108);
      for (let i = 1; i < zs.length; i++)
        expect(zs[i].lowMidi).toBeCloseTo(zs[i - 1].highMidi!, 5);
      expect(p.warnings.join(" ").includes("Character")).toBe(
        quality === "character",
      );
    }
  }, 30000);
});
