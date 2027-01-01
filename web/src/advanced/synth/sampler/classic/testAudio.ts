// Generated sounds for the tests of this folder.
import type { Patch, Recording, Zone } from "../prepare.mjs";

export const RATE = 44100;
/** An eight-partial tone. decay: how fast it dies, in 1/s. */
export const tone = (hz: number, seconds: number, { decay = 0, level = 0.3 } = {}) =>
  Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => {
    let sum = 0;
    for (let h = 1; h <= 8; h++) sum += Math.sin((2 * Math.PI * hz * h * i) / RATE) / h;
    return level * sum * Math.exp((-decay * i) / RATE);
  });
/** Repeatable noise. */
export function noise(seconds: number, { decay = 0, level = 0.3, seed = 1 } = {}) {
  let q = seed;
  return Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => {
    q = (q * 48271) % 2147483647;
    return 2 * level * (q / 2147483647 - 0.5) * Math.exp((-decay * i) / RATE);
  });
}
export const hzOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export const recording = (x: Float32Array | Float32Array[], rootMidi: number, more: Partial<Recording> = {}): Recording => ({
  name: "Generated", channels: Array.isArray(x) ? x : [x], rate: RATE, rootMidi, mode: 0, loopStart: 0, loopEnd: 0, ...more,
});
export const zone = (asset: number, lowKey = 0, highKey = 127, more: Partial<Zone> = {}): Zone => ({
  asset, lowMidi: lowKey - 0.5, highMidi: highKey + 0.5, velocityLow: 1, velocityHigh: 127, gain: 1, keyTrack: 1,
  attack: 0, hold: 0, decay: 0, sustain: 1, release: 50, delay: 0, cutoff: 20000, ...more,
});
export const patchOf = (assets: Recording[], zones: Zone[] = [zone(0)]): Patch => ({ name: "Generated", assets, zones });

/** A mono 16-bit WAV file. */
export function wavFile(name: string, x: Float32Array): File {
  const bytes = new ArrayBuffer(44 + x.length * 2), v = new DataView(bytes), text = (at: number, s: string) =>
    new Uint8Array(bytes).set(new TextEncoder().encode(s), at);
  text(0, "RIFF"); v.setUint32(4, bytes.byteLength - 8, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, x.length * 2, true);
  x.forEach((sample, i) => v.setInt16(44 + i * 2, Math.round(sample * 32767), true));
  return new File([bytes], name);
}

/** The region a key plays in a converted patch. */
export const regionAt = (patch: Patch, key: number) => patch.zones!.find((z) => key >= z.lowMidi! && key < z.highMidi!);
/** Semitones from a recording's own pitch at which a key plays it, tuning included. */
export function shiftAt(patch: Patch, key: number) {
  const region = regionAt(patch, key)!, { rate, rootMidi } = patch.assets[region.asset];
  return 12 * Math.log2(rate) + (key - rootMidi) * region.keyTrack!;
}
