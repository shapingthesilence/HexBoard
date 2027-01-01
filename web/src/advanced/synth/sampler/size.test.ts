import {describe, expect, it} from 'vitest';
import {preparePatch} from './prepare.mjs';
import {memoryPages, sizeNote, soundSize} from './size.mjs';
import type {Patch} from './prepare.mjs';

const tone = (frames: number, hz = 220, rate = 44100) => Float32Array.from({length: frames}, (_, i) => .4 * Math.sin(2 * Math.PI * hz * i / rate));
const recording = (seconds: number, extra: object = {}) => ({name: 'Tone', rate: 44100, rootMidi: 57, channels: [tone(Math.round(seconds * 44100))], ...extra});
const sizes = async (patch: Patch) => ({estimate: soundSize(patch), prepared: await preparePatch(patch)});

describe('the size of a sound before it is prepared', () => {
  it('is the prepared file’s size for one recording across the keyboard', async () => {
    const {estimate, prepared} = await sizes({name: 'One', assets: [recording(1)]} as Patch);
    expect(estimate.bytes).toBe(prepared.bytes.length);
    expect(estimate.copies).toBeGreaterThan(0); // Keys far above the recording's pitch play shorter copies.
  });
  it('follows a narrow map, a trim, stereo and another sample rate', async () => {
    const stereo = recording(.5, {channels: [tone(22050), tone(22050, 330)]});
    const patch = {name: 'Mapped', assets: [recording(2, {start: 4410, end: 44100}), stereo, recording(.25, {rate: 48000, channels: [tone(12000, 220, 48000)]})],
      zones: [{asset: 0, lowMidi: 47.5, highMidi: 59.5}, {asset: 1, lowMidi: 59.5, highMidi: 64.5}, {asset: 2, lowMidi: 64.5, highMidi: 90.5}]} as Patch;
    const {estimate, prepared} = await sizes(patch);
    expect(Math.abs(estimate.bytes - prepared.bytes.length)).toBeLessThanOrEqual(4096);
    expect(estimate.stereo).toBe(true);
  });
  it('follows a looped recording', async () => {
    const frames = 44100, patch = {name: 'Loop', assets: [recording(1, {mode: 1, loopStart: 20000, loopEnd: 40000, crossfade: 0})],
      zones: [{asset: 0, lowMidi: 40.5, highMidi: 80.5}]} as Patch;
    expect(frames).toBe(patch.assets[0].channels[0].length);
    const {estimate, prepared} = await sizes(patch);
    expect(Math.abs(estimate.bytes - prepared.bytes.length)).toBeLessThanOrEqual(4096);
  });
  it('leaves out a recording no region plays', () => {
    const one = soundSize({name: 'A', assets: [recording(1)], zones: [{asset: 0, lowMidi: 50, highMidi: 60}]} as Patch);
    const two = soundSize({name: 'A', assets: [recording(1), recording(3)], zones: [{asset: 0, lowMidi: 50, highMidi: 60}]} as Patch);
    expect(two.audio).toBe(one.audio);
  });
  it('keeps the start of each recording as the board does', () => {
    // One mono recording played only near its pitch: a quarter second and the rate margin, in 4 KiB pages.
    const near = soundSize({name: 'A', assets: [recording(2)], zones: [{asset: 0, lowMidi: 50, highMidi: 57}]} as Patch);
    expect(near.starts).toBe(7);
    // Played nine or more semitones up, the board keeps twice the frames: its eleven-page ceiling.
    expect(soundSize({name: 'A', assets: [recording(2)], zones: [{asset: 0, lowMidi: 50, highMidi: 66.5}]} as Patch).starts).toBe(11);
    // A recording shorter than its start is kept whole.
    expect(soundSize({name: 'A', assets: [recording(.05)], zones: [{asset: 0, lowMidi: 50, highMidi: 57}]} as Patch).starts).toBe(2);
    expect(near.reserve).toBe(512);
  });
  it('says whether a sound is held in memory, plays from the card, or has too many recordings to load', () => {
    const one = {asset: 0, lowMidi: 50, highMidi: 57};
    const small = soundSize({name: 'A', assets: [recording(2)], zones: [one]} as Patch);
    expect(small.fit).toBe('memory');expect(sizeNote(small).label).toBe('184 KB · in memory');
    const long = recording(100), large = soundSize({name: 'A', assets: [long], zones: [one]} as Patch);
    expect(large.pages).toBeGreaterThan(memoryPages);expect(large.fit).toBe('card');
    expect(sizeNote(large).label).toBe('8.8 MB · plays from card');
    // Two hundred long recordings: their starts alone leave no room to read ahead.
    const many = soundSize({name: 'A', assets: Array(200).fill(recording(3)), zones: Array.from({length: 200}, (_, asset) => ({asset, lowMidi: 50, highMidi: 57}))} as Patch);
    expect(many.starts).toBe(1400);expect(many.fit).toBe('crowded');
    expect(sizeNote(many).detail).toMatch(/200 recordings leave too little room/);
  });
});
