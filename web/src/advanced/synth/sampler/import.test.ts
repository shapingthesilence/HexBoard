import { reverbImpulse } from "./reverb.mjs";
import { boardCurve, curvedTimes, fallDepth, fitStage, straightTimes } from "./soundFontEnvelope.mjs";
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
  presetName,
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
describe("names for presets a SoundFont only numbers", () => {
  it("keeps a preset's own name", () => {
    expect(presetName({ name: " Grand Piano ", program: 0 })).toBe("Grand Piano");
    expect(presetName({ name: "TR-808", program: 25, isDrum: true })).toBe("TR-808");
  });
  it("gives a numbered or blank preset General MIDI's name for its program", () => {
    expect(presetName({ name: "000", program: 0 })).toBe("Acoustic Grand Piano");
    expect(presetName({ name: "", program: 40 })).toBe("Violin");
    expect(presetName({ name: "127", program: 127 })).toBe("Gunshot");
    expect(presetName({ name: "056", program: 56, bankMSB: 1 })).toBe("Trumpet · bank 128");
    expect(presetName({ name: "128", program: 0, isDrum: true })).toBe("Standard kit");
    expect(presetName({ name: "3", program: 3, isDrum: true })).toBe("Drum kit 3");
  });
  it("names the opened presets and the imported sound that way", async () => {
    const bank = fixture();
    bank.presets[0].name = "007";
    bank.presets[0].program = 73;
    const opened = await openSoundFont(bank.writeSF2());
    expect(opened.presets[0].name).toBe("Flute");
    expect(directSoundFont(opened.bank, 0).patch.name).toBe("Flute");
  });
});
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
    const p = await bakeSoundFont(fixture(true), 0, () => {}, { seconds: 0.1, layers: 4 });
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
    zone.setGenerator(G.decayVolEnv, 2400);     // 4 s for a fall of 96 dB, as SoundFont players count it,
    zone.setGenerator(G.sustainVolEnv, 200);    // stopped 20 dB down: 0.83 s.
    zone.setGenerator(G.releaseVolEnv, 1200);   // 2 s for 96 dB from wherever the note is.
    zone.setGenerator(G.initialAttenuation, 100);
    const r = directSoundFont(bank, 0), z = r.patch.zones![0], s = r.patch.settings!;
    expect(z.sustain).toBeCloseTo(0.1);
    // The region keeps the SoundFont's own rates, as the time 100 dB takes, and is marked as falling straight.
    expect(z.straight).toBe(true); expect(z.decay).toBeCloseTo(4000 * 100 / 96, 0); expect(z.release).toBeCloseTo(2000 * 100 / 96, 0);
    expect(fallDepth(z.sustain!)).toBeCloseTo(0.2);
    // For firmware that does not read falls: the board's nearest curved stages.
    const curved = curvedTimes(z, s);
    expect(curved.decay).toBeGreaterThan(600); expect(curved.decay).toBeLessThan(1000);
    expect(curved.release).toBeGreaterThan(800); expect(curved.release).toBeLessThan(1300);
    expect(s.decayShape).toBeLessThan(-0.1); expect(s.releaseShape).toBeLessThan(-0.5);
    // Half way to the sustain in time, the SoundFont is 10 dB down; the fitted stage is within a decibel of it.
    const level = 1 + (z.sustain! - 1) * boardCurve(400 / curved.decay, s.decayShape!);
    expect(Math.abs(20 * Math.log10(level) + 10)).toBeLessThan(1);
    // 0.6 s into the release it is 30 dB down.
    expect(Math.abs(20 * Math.log10(1 - boardCurve(600 / curved.release, s.releaseShape!)) + 30)).toBeLessThan(4);
    // And back: the straight falls nearest those curved stages are the SoundFont's again.
    const back = straightTimes({ ...z, ...curved }, s);
    expect(back.decay).toBeCloseTo(z.decay!, 0); expect(back.release).toBeCloseTo(z.release!, 0);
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
  it("leaves velocity's work on the filter to the recordings of a rendered sound", async () => {
    const bank = fixture(true), zone = bank.instruments[0].globalZone, m = new Modulator();
    Object.assign(m.primarySource, { index: 2, isCC: false, isNegative: true, isBipolar: false });
    m.destination = G.initialFilterFc; m.transformAmount = -2400; zone.modulators.push(m);
    zone.setGenerator(G.attackVolEnv, -1200);        // Layers that differ, so the preset is rendered.
    expect(directSoundFont(bank, 0, { mix: false }).patch.settings!.velocityCutoff).toBe(2400);
    const rendered = await bakeSoundFont(bank, 0, () => {}, { seconds: 0.5 });
    expect(rendered.settings!.velocityCutoff).toBe(0);
  }, 30000);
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
  it("ends a rendered recording after the first pass of the pattern it settles into, and loops that", async () => {
    // A held tone under a second layer that dies away inside a second. What is left is the tone's
    // own loop, twelve turns of 25 frames, which only repeats.
    const fading: [number, number][] = [[G.sustainVolEnv, 1440], [G.decayVolEnv, 0]];
    const held = { data: tone(300, 25), keys: [60, 60] as [number, number], loop: [0, 300] as [number, number] };
    const settled = await bakeSoundFont(layers([held, { data: tone(300, 40), keys: [60, 60], loop: [0, 280], set: fading }]), 0, () => {});
    expect(settled.assets).toHaveLength(1);
    const a = settled.assets[0], frames = a.channels[0].length;
    // Six seconds were rendered; less than one and a half is kept.
    expect(frames).toBeLessThan(1.5 * 44100);
    expect(a).toMatchObject({ mode: 1, loopEnd: frames, crossfade: 0 });
    expect((a.loopEnd! - a.loopStart!) % 25).toBe(0);
    // The loop is the tone: a turn of it later is the same again, to within 60 dB.
    const x = a.channels[0];
    let apart = 0, peak = 0;
    for (let t = a.loopStart!; t < frames - 25; t++) { apart = Math.max(apart, Math.abs(x[t] - x[t + 25])); peak = Math.max(peak, Math.abs(x[t])); }
    expect(apart / peak).toBeLessThan(0.002);
    expect(settled.report.join(" ")).toContain("up to 6 seconds per recording: 1 recording, all mono.");
    expect(settled.report.join(" ")).toContain("The sustained recording settles into a pattern that only repeats: it ends after the first pass of its pattern and loops it, since the rest of the note was the same again.");
    expect(settled.report.join(" ")).not.toContain("two-second loop");
    // The prepared sound is as much smaller, and holds that recording and that loop as they are:
    // the lowest keys' copy is the recording itself, a step of sixteen bits either way.
    const prepared = (await preparePatch(settled)).bytes, stored = readBank(prepared).assets[0];
    expect(prepared.length).toBeLessThan(200_000);
    expect(stored).toMatchObject({ mode: 1, loopStart: a.loopStart, loopEnd: a.loopEnd });
    expect(stored.channels[0]).toHaveLength(frames);
    const gain = stored.channels[0][a.loopStart! + 6] / x[a.loopStart! + 6];
    let off = 0;
    for (let t = 0; t < frames; t++) off = Math.max(off, Math.abs(stored.channels[0][t] - gain * x[t]));
    expect(off).toBeLessThanOrEqual(3 / 32768);
    // Two held layers seven cents apart beat against each other and never come round together:
    // the recording keeps all six seconds and loops the last two, or up to 46 ms less: the loop
    // starts where its end leads into it best, and the end is already blended into the start.
    const beating = await bakeSoundFont(layers([held, { data: tone(331, 41.375), keys: [60, 60], loop: [0, 331], set: [[G.fineTune, 7], [G.releaseVolEnv, 1200]] }]), 0, () => {});
    expect(beating.assets[0]).toMatchObject({ mode: 1, loopEnd: 6 * 44100, crossfade: 0 });
    expect(beating.assets[0].loopStart).toBeGreaterThanOrEqual(4 * 44100);
    expect(beating.assets[0].loopStart).toBeLessThan(4 * 44100 + 2048);
    expect(beating.assets[0].channels[0]).toHaveLength(6 * 44100);
    {
      // Where the loop turns there is no step, and the level holds through the blend.
      const { channels: [y], loopStart, loopEnd } = beating.assets[0] as { channels: Float32Array[]; loopStart: number; loopEnd: number };
      let peak = 0;
      for (const v of y.subarray(loopStart, loopEnd)) peak = Math.max(peak, Math.abs(v));
      expect(Math.abs(y[loopStart] - y[loopEnd - 1])).toBeLessThan(0.2 * peak);
      const level = (from: number, n: number) => Math.sqrt(y.subarray(from, from + n).reduce((s, v) => s + v * v, 0) / n);
      const blended = level(loopEnd - 1764, 1764), around = (level(loopEnd - 3 * 1764, 1764) + level(loopStart, 1764)) / 2;
      expect(20 * Math.log10(blended / around)).toBeGreaterThan(-2);
    }
    expect(beating.report.join(" ")).toContain("Sustained recordings use a crossfaded final two-second loop; long evolving tails and continuous modulation are approximated.");
    expect(beating.report.join(" ")).not.toContain("settle");
  }, 30000);
  it("stores a rendered recording once when both sides are the same, at the level it had", async () => {
    const a = tone(300, 25), b = tone(300, 40), slow: [number, number][] = [[G.releaseVolEnv, 1200]];
    // Two envelopes on centred layers: rendered, and the same on both sides.
    const centred = await bakeSoundFont(layers([{ data: a, keys: [60, 60] }, { data: b, keys: [60, 60], set: slow }]), 0, () => {}, { seconds: 0.1 });
    expect(centred.assets).toHaveLength(1);
    expect(centred.assets[0].channels).toHaveLength(1);
    expect(Math.max(...centred.assets[0].channels[0].map(Math.abs))).toBeGreaterThan(0.1);
    expect(centred.zones![0].pan ?? 0).toBe(0);
    expect(centred.report.join(" ")).toContain("1 recording, all mono");
    expect(centred.report.join(" ")).not.toContain("Stereo source layers");
    // The board plays one channel on both sides as loud as it plays each side of two. So the
    // prepared sound holds the audio, at the level, of either side of the same recording kept as two.
    const twin = { ...centred, assets: centred.assets.map((r) => ({ ...r, channels: [r.channels[0], r.channels[0]] })) };
    const mono = readBank((await preparePatch(centred)).bytes), stereo = readBank((await preparePatch(twin)).bytes);
    expect(mono.assets[0].channels).toHaveLength(1); expect(stereo.assets[0].channels).toHaveLength(2);
    expect(mono.zones![0]).toMatchObject({ gain: stereo.zones![0].gain, pan: 0 });
    let apart = 0;
    for (const side of stereo.assets[0].channels) side.forEach((x, n) => { apart = Math.max(apart, Math.abs(x - mono.assets[0].channels[0][n])); });
    // Each is dithered by itself, a step of sixteen bits either way.
    expect(apart).toBeLessThanOrEqual(2 / 32768);
    // The whole sound placed halfway to the left is the same on both sides but softer on the
    // right. It is one channel too, and its region leans left by as much: the board plays the
    // left in full and the right at the share the source gave it.
    const leaning = await bakeSoundFont(layers([{ data: a, keys: [60, 60], set: [[G.pan, -250]] }, { data: b, keys: [60, 60], set: [[G.pan, -250], ...slow] }]), 0, () => {}, { seconds: 0.1 });
    expect(leaning.assets[0].channels).toHaveLength(1);
    expect(1 + leaning.zones![0].pan!).toBeCloseTo(Math.tan(Math.PI / 8), 3);
    const [whole, middle] = [leaning, centred].map((p) => Math.hypot(...p.assets[0].channels[0]));
    expect(whole / middle).toBeCloseTo(Math.cos(Math.PI / 8) / Math.cos(Math.PI / 4), 3);
    // One layer placed to the side makes left and right different sounds: both channels are kept.
    const sided = await bakeSoundFont(layers([{ data: a, keys: [60, 60], set: [[G.pan, -250]] }, { data: b, keys: [60, 60], set: slow }]), 0, () => {}, { seconds: 0.1 });
    expect(sided.assets[0].channels).toHaveLength(2);
    expect(sided.assets[0].channels[0]).not.toEqual(sided.assets[0].channels[1]);
    expect(sided.report.join(" ")).toContain("1 recording, all stereo");
    expect(sided.report.join(" ")).toContain("Stereo source layers");
  }, 30000);
  it("renders one pitch for each range of keys the source plays alike, where it plays unstretched", async () => {
    const a = tone(300, 25), b = tone(300, 40), slow: [number, number][] = [[G.releaseVolEnv, 1200]];
    // Two samples an octave apart, each under a second layer. Only the samples change with the
    // key, as a recording does when the board plays it lower.
    const bank = layers([
      { data: a, root: 47, keys: [36, 47] }, { data: b, root: 47, keys: [36, 47], set: slow },
      { data: a, root: 59, keys: [48, 59] }, { data: b, root: 59, keys: [48, 59], set: slow },
    ]);
    const p = await bakeSoundFont(bank, 0, () => {}, { seconds: 0.1 });
    expect(p.assets.map((r) => r.rootMidi)).toEqual([47, 59]);
    expect(p.zones!.map((z) => [z.asset, z.lowMidi, z.highMidi])).toEqual([[0, 35.5, 47.5], [1, 47.5, 59.5]]);
    expect(p.report.join(" ")).toContain("Adapted by rendering 2 pitches with 1 velocity layer each, up to 0.1 seconds per recording: 2 recordings, all mono.");
    // A layer that fades by its envelope keeps its own time at every key, which a slowed
    // recording would not. Its recordings stay close: on a full keyboard no key is more than two
    // semitones below its recording or one above, and none plays across the source's change of samples.
    const fading: [number, number][] = [[G.sustainVolEnv, 200], [G.decayVolEnv, 0]];
    const wide = await bakeSoundFont(layers([
      { data: a, keys: [0, 59] }, { data: b, keys: [0, 59], set: fading },
      { data: a, root: 72, keys: [60, 127] }, { data: b, root: 72, keys: [60, 127], set: fading },
    ]), 0, () => {}, { seconds: 0.05 });
    // Keys below a piano's lowest A are not recorded where they only stretch the same samples:
    // the lowest recording plays them, slowed.
    expect(wide.assets).toHaveLength(27);
    const lowest = wide.zones!.find((z) => z.lowMidi === -0.5)!;
    expect(wide.assets[lowest.asset].rootMidi).toBeGreaterThanOrEqual(21);
    expect(wide.assets[lowest.asset].rootMidi).toBe(Math.min(...wide.assets.map((a) => a.rootMidi)));
    for (const z of wide.zones!) {
      const root = wide.assets[z.asset].rootMidi;
      if (z !== lowest) expect(root - (z.lowMidi! + 0.5)).toBeLessThanOrEqual(2);
      expect(z.highMidi! - 0.5 - root).toBeLessThanOrEqual(1);
      expect(z.lowMidi! < 59.5 && z.highMidi! > 59.5).toBe(false);
    }
    for (let key = 0; key < 128; key++) expect(wide.zones!.filter((z) => key >= z.lowMidi! && key < z.highMidi!)).toHaveLength(1);
    // Three such ranges, recorded from that A up, would take 28 recordings at four keys each, one
    // more than their keys' share. Each recording plays five keys instead, and still none crosses
    // into another range.
    const thirds = await bakeSoundFont(layers([[0, 41], [42, 84], [85, 127]].flatMap(([low, high]) => [{ data: a, root: low, keys: [low, high] as [number, number] }, { data: b, root: low, keys: [low, high] as [number, number], set: fading }])), 0, () => {}, { seconds: 0.05 });
    expect(thirds.assets).toHaveLength(23);
    for (const z of thirds.zones!) {
      const root = thirds.assets[z.asset].rootMidi;
      if (z.lowMidi !== -0.5) expect(Math.max(root - (z.lowMidi! + 0.5), z.highMidi! - 0.5 - root)).toBeLessThanOrEqual(3);
      for (const edge of [41.5, 84.5]) expect(z.lowMidi! < edge && z.highMidi! > edge).toBe(false);
    }
    // Different samples below that A are recorded as they are: a kit's low keys are their own drums.
    const low = await bakeSoundFont(layers([
      { data: a, root: 12, keys: [0, 17] }, { data: b, root: 12, keys: [0, 17], set: fading },
      { data: a, root: 60, keys: [18, 127] }, { data: b, root: 60, keys: [18, 127], set: fading },
    ]), 0, () => {}, { seconds: 0.05 });
    expect(Math.min(...low.assets.map((asset) => asset.rootMidi))).toBeLessThan(18);
    // Short sounds on single keys, as in a drum kit: every key keeps its own recording, however many.
    const single = (k: number, more: object) => [{ data: tone(200, 20 + k), root: 40 + k, keys: [40 + k, 40 + k] as [number, number], ...more }, { data: b, root: 40 + k, keys: [40 + k, 40 + k] as [number, number], set: fading }];
    const kit = await bakeSoundFont(layers(Array.from({ length: 40 }, (_, k) => single(k, {})).flat()), 0, () => {}, { seconds: 1 });
    expect(kit.assets.map((r) => r.rootMidi)).toEqual(Array.from({ length: 40 }, (_, k) => 40 + k));
    expect(kit.zones!.map((z) => z.highMidi! - z.lowMidi!)).toEqual(Array.from({ length: 40 }, () => 1));
    // Sustained sounds on more keys than a sound has room for share recordings between neighbours.
    const held = await bakeSoundFont(layers(Array.from({ length: 40 }, (_, k) => single(k, { loop: [20, 180] as [number, number] })).flat()), 0, () => {}, { seconds: 0.05 });
    expect(held.assets).toHaveLength(20);
    for (let key = 40; key < 80; key++) expect(held.zones!.filter((z) => key >= z.lowMidi! && key < z.highMidi!)).toHaveLength(1);
  }, 30000);
  it("renders one velocity layer where a strike changes only the loudness, and the source's layers where it has them", async () => {
    const at = (p: Awaited<ReturnType<typeof bakeSoundFont>>, key: number) => p.zones!.filter((z) => key >= z.lowMidi! && key < z.highMidi!).sort((x, y) => x.velocityLow! - y.velocityLow!);
    const level = (p: Awaited<ReturnType<typeof bakeSoundFont>>, velocity: number) => {
      const z = at(p, 60).find((z) => velocity >= z.velocityLow! && velocity <= z.velocityHigh!)!, data = p.assets[z.asset].channels[0];
      return 20 * Math.log10((Math.hypot(...data) / Math.sqrt(data.length)) * (velocity / 127) ** ((z.velocityCurve! - 3) * 0.02));
    };
    // Two layers that both follow velocity squared: one recording, played softer or louder.
    const plain = await bakeSoundFont(fixture(true), 0, () => {}, { seconds: 0.1 });
    expect(at(plain, 60).map((z) => [z.velocityLow, z.velocityHigh, z.velocityCurve])).toEqual([[20, 100, 103]]);
    expect(plain.report.join(" ")).toContain("with 1 velocity layer each");
    // It is as loud at every strike as four recorded layers are.
    const four = await bakeSoundFont(fixture(true), 0, () => {}, { seconds: 0.1, layers: 4 });
    expect(at(four, 60)).toHaveLength(4);
    for (const velocity of [20, 31, 48, 80, 100]) expect(Math.abs(level(plain, velocity) - level(four, velocity))).toBeLessThan(0.5);
    // A source with a soft and a hard recording keeps exactly those two layers.
    const soft = tone(300, 25), hard = tone(300, 40);
    const parts = () => layers([{ data: soft, keys: [60, 60], velocities: [1, 79] }, { data: hard, keys: [60, 60], velocities: [80, 127] }]);
    const split = await bakeSoundFont(parts(), 0, () => {}, { seconds: 0.1 });
    expect(at(split, 60).map((z) => [z.velocityLow, z.velocityHigh])).toEqual([[1, 79], [80, 127]]);
    expect(split.report.join(" ")).toContain("with 2 velocity layers each");
    // Velocity that also opens the filter changes the tone all the way up: four even layers.
    const bright = parts(), opens = new Modulator();
    Object.assign(opens.primarySource, { index: 2, isCC: false, isNegative: true, isBipolar: false });
    opens.destination = G.initialFilterFc; opens.transformAmount = -2400;
    bright.instruments[0].globalZone.modulators.push(opens);
    const toned = await bakeSoundFont(bright, 0, () => {}, { seconds: 0.1 });
    expect(at(toned, 60).map((z) => [z.velocityLow, z.velocityHigh])).toEqual([[1, 31], [32, 63], [64, 95], [96, 127]]);
    // Velocity that sets the level along a curve of the file's own changes nothing else, but no
    // single curve of the board's follows it: the source's two layers are kept and each halved.
    const curved = parts(), lifts = new Modulator();
    Object.assign(lifts.primarySource, { index: 2, isCC: false, isNegative: false, isBipolar: false, curveType: 1 });
    lifts.destination = G.initialAttenuation; lifts.transformAmount = 100;
    curved.instruments[0].globalZone.modulators.push(lifts);
    expect(at(await bakeSoundFont(curved, 0, () => {}, { seconds: 0.1 }), 60).map((z) => [z.velocityLow, z.velocityHigh])).toEqual([[1, 39], [40, 79], [80, 103], [104, 127]]);
    // Layers that follow velocity differently shift their balance with the strike: four layers
    // too, the source's own two each halved.
    const steady = { data: tone(300, 30), keys: [60, 60] as [number, number], set: [[G.velocity, 100]] as [number, number][] };
    const uneven = await bakeSoundFont(layers([{ data: soft, keys: [60, 60], velocities: [1, 79] }, { data: hard, keys: [60, 60], velocities: [80, 127] }, steady]), 0, () => {}, { seconds: 0.1 });
    expect(at(uneven, 60).map((z) => [z.velocityLow, z.velocityHigh])).toEqual([[1, 39], [40, 79], [80, 103], [104, 127]]);
    // With no layers of the source's own, they are four equal ones.
    const level4 = await bakeSoundFont(layers([{ data: soft, keys: [60, 60] }, steady]), 0, () => {}, { seconds: 0.1 });
    expect(at(level4, 60).map((z) => [z.velocityLow, z.velocityHigh])).toEqual([[1, 31], [32, 63], [64, 95], [96, 127]]);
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
  it("numbers a source's groups from 1 and keeps who silences whom", async () => {
    const hit = { data: tone(600, 30) };
    // Exclusive classes as a SoundFont numbers them: each silences itself, whatever its number.
    const classes = directSoundFont(layers([
      { ...hit, keys: [42, 42], set: [[G.exclusiveClass, 90]] },
      { ...hit, keys: [46, 46], set: [[G.exclusiveClass, 90]] },
      { ...hit, keys: [49, 49], set: [[G.exclusiveClass, 17]] },
      { ...hit, keys: [51, 51] },
    ]), 0).patch.zones!;
    expect(classes.map((z) => [Math.round(z.lowMidi! + 0.5), z.choke, z.cutBy]).sort((a, b) => a[0]! - b[0]!)).toEqual([[42, 2, undefined], [46, 2, undefined], [49, 1, undefined], [51, 0, undefined]]);
    // SFZ: the open hi-hat is cut by the closed one's group and the closed one by nothing;
    // a group that cuts nothing is not a group, and a group that cuts itself stays one.
    const files = new Map([
      ["kit.sfz", new File(["<group> loop_mode=one_shot <region> sample=a.wav key=42 group=1000 <region> sample=a.wav key=46 group=2000 off_by=1000 <region> sample=a.wav key=49 group=7 off_by=7 <region> sample=a.wav key=51 group=3000"], "kit.sfz")],
      ["a.wav", new File([wave()], "a.wav")],
    ]);
    const kit = await importSFZ("kit.sfz", files);
    expect(kit.zones!.map((z) => [z.choke, z.cutBy])).toEqual([[2, 0], [0, 2], [1, undefined], [0, undefined]]);
    expect(kit.report!.join(" ")).not.toContain("off_by");
  });
  it("keeps a rendered kit's groups", async () => {
    // Two layers on each key make the preset one that is rendered; each key's layers share a class.
    const hit = (key: number, cls: number) => [0, 1].map((n) => ({ data: tone(900, 30 + n * 7), keys: [key, key] as [number, number], set: cls ? [[G.exclusiveClass, cls] as [number, number]] : [] }));
    const baked = await bakeSoundFont(layers([...hit(42, 5), ...hit(46, 5), ...hit(49, 0)]), 0, () => {}, { seconds: 0.05 });
    const at = (key: number) => baked.zones!.find((z) => key > z.lowMidi! && key < z.highMidi!)!;
    expect([at(42).choke, at(46).choke, at(49).choke ?? 0]).toEqual([1, 1, 0]);
    expect([at(42).cutBy, at(46).cutBy]).toEqual([undefined, undefined]);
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
  it("keeps SFZ layers apart only when asked", async () => {
    const files = new Map([
      [
        "layers.sfz",
        new File(
          [
            "<group> key=C4 loop_mode=no_loop <region> sample=a.wav <region> sample=b.wav volume=-6 <region> key=D4 sample=a.wav",
          ],
          "layers.sfz",
        ),
      ],
      ["a.wav", new File([wave()], "a.wav")],
      ["b.wav", new File([wave()], "b.wav")],
    ]);
    const apart = await importSFZ("layers.sfz", files, undefined, { keepLayers: true });
    expect(apart.assets.map((a) => a.name)).toEqual(["a", "b", "a"]);
    expect(apart.zones!.map((z) => z.lowMidi)).toEqual([59.5, 59.5, 61.5]);
    expect(apart.zones![1].gain).toBeCloseTo(10 ** (-6 / 20));
    // The default, which Advanced uses, still renders them, and the option changes nothing else.
    const rendered = await importSFZ("layers.sfz", files);
    expect(rendered.report.join(" ")).toContain("Simultaneous SFZ");
    expect(await importSFZ("layers.sfz", files, undefined, {})).toEqual(rendered);
    files.set("layers.sfz", new File(["<region> sample=a.wav key=C4 <region> sample=b.wav key=D4"], "layers.sfz"));
    expect(await importSFZ("layers.sfz", files, undefined, { keepLayers: true })).toEqual(
      await importSFZ("layers.sfz", files),
    );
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
