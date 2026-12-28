import {describe, expect, it} from 'vitest';
import {boardMenuPath, instrumentsFolder, saveToCard, type CardDirectory} from './cardSave.ts';

/** A card in memory. */
class Folder implements CardDirectory {
  folders = new Map<string, Folder>(); files = new Map<string, Uint8Array>();
  constructor(public name: string) {}
  async getDirectoryHandle(name: string, options?: {create?: boolean}) {
    if (!this.folders.has(name)) { if (!options?.create) throw Error('NotFound'); this.folders.set(name, new Folder(name)); }
    return this.folders.get(name)!;
  }
  async getFileHandle(name: string, options?: {create?: boolean}) {
    if (!this.files.has(name) && !options?.create) throw Error('NotFound');
    return {createWritable: async () => ({write: async (data: Uint8Array) => { this.files.set(name, data); }, close: async () => {}})};
  }
  async *keys() { yield* this.folders.keys(); yield* this.files.keys(); }
  at(path: string): Folder { return path.split('/').reduce<Folder>((folder, part) => folder.folders.get(part)!, this); }
}
const sound = Uint8Array.of(1, 2, 3), yes = () => true;

describe('saving a sound to the SD card', () => {
  it('puts it where the board looks, creating the folders on a new card', async () => {
    const card = new Folder('HEXBOARD');
    expect(await saveToCard(card, 'My sounds', 'Tape.hbs', sound, yes)).toEqual({path: 'sampler/instruments/My sounds/Tape.hbs', replaced: false});
    expect(card.at('sampler/instruments/My sounds').files.get('Tape.hbs')).toBe(sound);
    expect(boardMenuPath('My sounds')).toBe('Synth > Synth presets > EmberTape > My sounds');
  });
  it('lands in the same place when the sampler or instruments folder is picked instead of the card', async () => {
    const card = new Folder('HEXBOARD'), instruments = await instrumentsFolder(card);
    await saveToCard(card.at('sampler'), 'A', 'One.hbs', sound, yes);
    await saveToCard(instruments, 'A', 'Two.hbs', sound, yes);
    expect([...card.at('sampler/instruments/A').files.keys()]).toEqual(['One.hbs', 'Two.hbs']);
    expect(card.at('sampler').folders.size).toBe(1);
  });
  it('asks before replacing a sound, and leaves it when told no', async () => {
    const card = new Folder('HEXBOARD'), newer = Uint8Array.of(9);
    await saveToCard(card, 'A', 'One.hbs', sound, yes);
    let asked = '';
    expect(await saveToCard(card, 'A', 'One.hbs', newer, name => { asked = name; return false; })).toBeUndefined();
    expect(asked).toBe('One'); expect(card.at('sampler/instruments/A').files.get('One.hbs')).toBe(sound);
    expect(await saveToCard(card, 'A', 'One.hbs', newer, yes)).toEqual({path: 'sampler/instruments/A/One.hbs', replaced: true});
    expect(card.at('sampler/instruments/A').files.get('One.hbs')).toBe(newer);
  });
  it('refuses what the board would not list', async () => {
    const card = new Folder('HEXBOARD');
    for (let i = 0; i < 32; ++i) await saveToCard(card, 'Full', `Sound ${i}.hbs`, sound, yes);
    await expect(saveToCard(card, 'Full', 'One more.hbs', sound, yes)).rejects.toThrow(/already holds 32 sounds/);
    await saveToCard(card, 'Full', 'Sound 3.hbs', sound, yes); // Replacing one of the 32 is fine.
    for (let i = 1; i < 32; ++i) await saveToCard(card, `Folder ${i}`, 'A.hbs', sound, yes);
    await expect(saveToCard(card, 'Folder 33', 'A.hbs', sound, yes)).rejects.toThrow(/already has 32 sound folders/);
    await expect(saveToCard(card, 'A/B', 'A.hbs', sound, yes)).rejects.toThrow(/plain/);
    await expect(saveToCard(card, 'A', 'A.wav', sound, yes)).rejects.toThrow(/plain/);
  });
});
