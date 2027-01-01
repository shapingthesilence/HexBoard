import { beforeAll, describe, expect, it } from "vitest";
import { prepareCompactPatch, readCompactPatch } from "../compact.mjs";
import { crc32, type Patch, type Prepared } from "../prepare.mjs";
import { BoardEngine, BoardResampler, boardInstrument, boardRate, type BoardPreset } from "./board.mjs";

// scenes:start
// A triangle wave with a slow beat, from whole numbers so that it is the same everywhere.
const wave = (length: number, period: number, peak: number) => Float32Array.from({ length }, (_, n) => {
  const triangle = Math.abs(n % period * 4 - 2 * period) - period, beat = 8 + n % 97 % 9;
  return Math.round(triangle * peak * beat / (16 * period)) / 32767;
});
const recordings: Patch["assets"] = [
  { channels: [wave(900, 50, 32000)], rate: 22050, rootMidi: 40, mode: 0 },
  { channels: [wave(1200, 64, 30000)], rate: 32000, rootMidi: 52, mode: 1, loopStart: 301, loopEnd: 1069 },
  { channels: [wave(2500, 33, 32767)], rate: 44100, rootMidi: 64, mode: 2 },
  { channels: [wave(1500, 40, 24000)], rate: 16000, rootMidi: 76, mode: 3, loopStart: 200, loopEnd: 603 }
];
const instrument: Patch = {
  name: "Generated", assets: recordings, zones: [
    { asset: 0, lowMidi: 30.5, highMidi: 45.5, gain: 1, attack: 0, decay: 0, sustain: 1, release: 20 },
    { asset: 1, lowMidi: 45.5, highMidi: 59.5, gain: 1.4, attack: 6, hold: 5, decay: 30, sustain: .35, release: 25 },
    { asset: 2, lowMidi: 59.5, highMidi: 70.5, gain: 1.9, keyTrack: .5, attack: 0, decay: 0, sustain: 1, release: 0, delay: 3 },
    { asset: 3, lowMidi: 70.5, highMidi: 90.5, gain: .8, attack: 1, decay: 60, sustain: .5, release: 90 }
  ]
};
interface Scene { name: string; preset: BoardPreset; total: number; notes: [at: number, on: 0 | 1, key: number][] }
const chord: Scene["notes"] = [33, 48, 50, 52, 72, 74, 76, 78].map((key, i) => [i * 40, 1, key]);
const scenes: Scene[] = [
  { name: "plays a recording to its end", preset: {}, total: 3000, notes: [[0, 1, 38], [2500, 0, 38]] },
  { name: "loops while fading after release", preset: {}, total: 6000, notes: [[0, 1, 55.25], [4000, 0, 55.25]] },
  { name: "ignores release in a one-shot recording", preset: {}, total: 3000, notes: [[0, 1, 67], [200, 0, 67]] },
  { name: "plays the ending after the key is released", preset: {}, total: 7000, notes: [[0, 1, 79], [3000, 0, 79]] },
  { name: "takes voices from the repeated, released and oldest notes", preset: {}, total: 4000,
    notes: [...chord, [600, 0, 74], [650, 0, 50], [700, 1, 50], [800, 1, 83], [900, 1, 85], [1000, 1, 87], [1010, 0, 87], [1500, 0, 33], [1600, 0, 48]] },
  { name: "clips and distorts with the sound's Drive", preset: { values: { SynthDrive: 3 } }, total: 2000, notes: chord },
  { name: "uses the Amp Env stages the sound overrides", total: 6000, notes: [[0, 1, 38], [0, 1, 48], [3000, 0, 48], [3100, 0, 38]],
    preset: { values: { SynthDrive: 1, EnvelopeAttackIndex: 2, EnvelopeHoldIndex: 1, EnvelopeDecayIndex: 4, EnvelopeSustainLevel: 90, EnvelopeReleaseIndex: 5 }, sampler: { name: "Generated", envelopeOverride: 0b11101 } } }
];
// scenes:end

// What the firmware's own functions, compiled for a computer, put out for these
// scenes: the levels at five moments, and a checksum of every level.
const firmware: Record<string, { levels: number[]; checksum: number }> = {
  "plays a recording to its end": { levels: [85, 27, 147, 0, 0], checksum: 1057876665 },
  "loops while fading after release": { levels: [-51, 37, 94, -8, 0], checksum: 2887469389 },
  "ignores release in a one-shot recording": { levels: [0, 221, 180, 51, 0], checksum: 4017101455 },
  "plays the ending after the key is released": { levels: [-54, -15, -23, 19, 0], checksum: 1601066749 },
  "takes voices from the repeated, released and oldest notes": { levels: [63, -73, 34, -27, 20], checksum: 688899065 },
  "clips and distorts with the sound's Drive": { levels: [-324, -475, -297, -291, 328], checksum: 1664638762 },
  "uses the Amp Env stages the sound overrides": { levels: [-3, -125, -103, 6, 0], checksum: 1360960767 }
};
const moments = (total: number) => [.03, .2, .45, .7, .9].map(part => Math.floor(total * part));

let prepared: Prepared;
beforeAll(async () => { prepared = await prepareCompactPatch(instrument); });

function play({ preset, total, notes }: Omit<Scene, "name">) {
  const engine = new BoardEngine(), levels = new Int16Array(total);
  engine.load(boardInstrument(readCompactPatch(prepared.bytes), preset));
  for (let n = 0, next = 0; n < total; n++) {
    for (; next < notes.length && notes[next][0] === n; next++) engine[notes[next][1] ? "noteOn" : "noteOff"](notes[next][2]);
    levels[n] = engine.next();
  }
  return levels;
}

describe("Classic board model", () => {
  it.each(scenes)("$name, as the firmware does", scene => {
    const levels = play(scene), expected = firmware[scene.name];
    expect(moments(scene.total).map(at => levels[at])).toEqual(expected.levels);
    expect(crc32(new Uint8Array(levels.buffer))).toBe(expected.checksum);
  });
  it("reads the same sound from the file and from the encoder", () => {
    expect(boardInstrument(prepared.auditionPatch!)).toEqual(boardInstrument(readCompactPatch(prepared.bytes)));
  });
  it("refuses a sound that is not prepared for the board", () => {
    const channel = wave(100, 20, 1000);
    expect(() => boardInstrument({ name: "Stereo", assets: [{ channels: [channel, channel], rate: 22050, rootMidi: 60 }], zones: [{ asset: 0 }] })).toThrow(/not ready/);
  });
  it("keeps a sounding note on its own sound when another is loaded", () => {
    const sound = boardInstrument(readCompactPatch(prepared.bytes)), other = boardInstrument({ ...readCompactPatch(prepared.bytes), zones: [{ asset: 3, lowMidi: 0, highMidi: 127 }] });
    const changed = new BoardEngine(), unchanged = new BoardEngine();
    for (const engine of [changed, unchanged]) { engine.load(sound); engine.noteOn(52); }
    for (let n = 0; n < 1000; n++) expect(changed.next()).toBe(unchanged.next());
    changed.load(other);
    for (let n = 0; n < 1000; n++) expect(changed.next()).toBe(unchanged.next());
    changed.noteOff(52);
    for (let n = 0; n < boardRate * .03; n++) changed.next();
    expect(changed.silent).toBe(true);
    const fresh = new BoardEngine(); fresh.load(other);
    for (const engine of [changed, fresh]) engine.noteOn(52);
    for (let n = 0; n < 1000; n++) expect(changed.next()).toBe(fresh.next());
  });
  it("leaves no stuck note when a key is pressed twice, and silences all notes smoothly", () => {
    const engine = new BoardEngine(); engine.load(boardInstrument(readCompactPatch(prepared.bytes)));
    engine.noteOn(52); engine.next(); engine.noteOn(52); engine.next(); engine.noteOff(52);
    for (let n = 0; n < boardRate * .05; n++) engine.next();
    expect(engine.silent).toBe(true);
    for (const [, , key] of chord) engine.noteOn(key);
    for (let n = 0; n < 500; n++) engine.next();
    engine.allNotesOff(); engine.noteOn(50); // Waits for the first voice to fade.
    for (let n = 0; n < 600; n++) engine.next();
    engine.noteOff(50);
    for (let n = 0; n < boardRate * .05; n++) engine.next();
    expect(engine.silent).toBe(true);
    expect(engine.next()).toBe(0);
  });
  it.each([44100, 48000, 96000, 16000])("keeps level and pitch at %i Hz", rate => {
    // A full-scale 1 kHz sine in place of the engine.
    let n = 0;
    const sine = { silent: false, next: () => 400 * Math.sin(2 * Math.PI * 1000 * n++ / boardRate) } as unknown as BoardEngine;
    const resampler = new BoardResampler(sine, rate), output = new Float32Array(rate / 10), settled = rate / 100;
    for (let at = 0; at < output.length; at += 128) resampler.render(output.subarray(at, at + 128));
    let a = 0, b = 0, power = 0;
    for (let i = settled; i < output.length; i++) {
      const phase = 2 * Math.PI * 1000 * i / rate;
      a += output[i] * Math.sin(phase); b += output[i] * Math.cos(phase); power += output[i] ** 2;
    }
    const count = output.length - settled, tone = 2 * Math.hypot(a, b) / count;
    expect(tone).toBeCloseTo(400 / 512, 3);
    expect(power / count - tone ** 2 / 2).toBeLessThan(1e-6); // Nothing but the tone: below -55 dB.
  });
});
