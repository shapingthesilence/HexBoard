import {describe, expect, it} from 'vitest';
import {readBank} from './bank.mjs';
import {glideFromWord, glideOffParameter, glideParameter, glideToWord, validGlide, writeGlide} from './glide.mjs';
import {readLiveSettings} from './liveSettings.ts';
import {preparePatch} from './prepare.mjs';

const patch = {name: 'Slide', assets: [{channels: [Float32Array.from({length: 4096}, (_, i) => Math.sin(i * .05))], rate: 44100, rootMidi: 60}]};
describe('Sampler glide', () => {
  it('keeps its choices beside the voices and the piano flag', async () => {
    for (const glide of [{on: false, ms: 100, nearest: false, always: true, perOctave: false}, {on: true, ms: 5000, nearest: true, always: false, perOctave: true}, {on: false, ms: 321, nearest: true, always: true, perOctave: false}]) {
      const word = glideToWord(glide), off = Number(!glide.on);
      expect(glideFromWord(word, off)).toEqual(glide);
      const {bytes} = await preparePatch({...patch, playback: {voices: 5, tails: 1}, settings: {glide: word, glideOff: off, pianoDamper: 1}});
      const bank = readBank(bytes);
      expect(bank.settings?.glide).toBe(word);
      expect(bank.settings?.glideOff).toBe(off);
      expect(bank.settings?.pianoDamper).toBe(1);
      expect(bank.playback).toEqual({voices: 5, tails: 1});
      const live = readLiveSettings(bytes.slice(0, 128));
      expect(live.piano).toBe(true);
      expect(live.words.get(glideParameter)).toBe(word);
      expect(live.words.get(glideOffParameter)).toBe(off);
    }
  });
  it('starts off, and refuses a longer glide', async () => {
    expect(readBank((await preparePatch(patch)).bytes).settings?.glide).toBe(0);
    expect(validGlide(5001)).toBe(false);
    expect(() => writeGlide(new Uint8Array(128), 5001)).toThrow();
    await expect(preparePatch({...patch, settings: {glide: 5001}})).rejects.toThrow();
  });
});
