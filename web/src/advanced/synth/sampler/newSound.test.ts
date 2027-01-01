import { describe, expect, it } from "vitest";
import { fadesAway, looksLikeKit, soundNameFor } from "./newSound.ts";
import type { Recording } from "./prepare.d.mts";

const wave = new Float32Array(8);
const recording = (name: string, pitchSource: Recording["pitchSource"] = "analysis"): Recording => ({ name, rate: 44100, rootMidi: 60, channels: [wave], pitchSource });

describe("what a new sound's files make it", () => {
  it("takes several recordings with no pitch for a kit", () => {
    expect(looksLikeKit(["Kick", "Snare", "Closed Hat"].map(n => recording(n, "fallback")))).toBe(true);
    // One hit alone can still be played across the keys, and one pitched recording among them means an instrument.
    expect(looksLikeKit([recording("Kick", "fallback")])).toBe(false);
    expect(looksLikeKit([recording("Kick", "fallback"), recording("Bass C2", "name")])).toBe(false);
    expect(looksLikeKit([recording("Piano C3"), recording("Piano C4")])).toBe(false);
  });
  it("names the sound after its files", () => {
    expect(soundNameFor([recording("Pluck")], false)).toBe("Pluck");
    expect(soundNameFor([recording("Organ C4")], false)).toBe("Organ");
    expect(soundNameFor([recording("Rhodes_F#3")], false)).toBe("Rhodes");
    expect(soundNameFor([recording("C4")], false)).toBe("C4");
    expect(soundNameFor([recording("Grand Piano C3"), recording("Grand Piano G3"), recording("grand piano C4")], false)).toBe("Grand Piano");
    expect(soundNameFor(["Kick", "Snare", "Clap"].map(n => recording(n, "fallback")), true)).toBe("Drum kit");
    expect(soundNameFor([recording("Flute A4"), recording("Oboe A4")], false)).toBeUndefined();
    expect(soundNameFor([], false)).toBeUndefined();
  });
  it("tells a recording that dies away from one that holds", () => {
    const tone = (level: (t: number) => number) => ({ ...recording("Tone"), channels: [Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i / 20) * level(i / 44100))] });
    expect(fadesAway(tone(t => Math.exp(-6 * t)))).toBe(true);
    expect(fadesAway(tone(() => 0.5))).toBe(false);
    // A held note that is faded out over its last few milliseconds still holds.
    expect(fadesAway(tone(t => Math.min(1, (1 - t) * 50)))).toBe(false);
  });
});
