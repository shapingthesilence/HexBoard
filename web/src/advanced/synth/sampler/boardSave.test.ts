import {describe, expect, it} from 'vitest';
import {boardPlace, saveToBoard} from './boardSave.ts';

/** The board's library: folders of files, listed by the first 32 characters of their names. */
class Board {
  disk = new Map<string, Map<string, number>>(); log: string[] = [];
  /** Renames and removals refused before one goes through, as while a key is held. */
  held = 0; failsAfter?: number;
  /** A synth has played: the board removes and renames nothing until a transfer has been asked for. */
  warm = true;
  constructor(files: Record<string, string[]> = {}) { for (const [folder, names] of Object.entries(files)) this.disk.set(folder, new Map(names.map(name => [name, 512]))); }
  async samplerLibrary(_refresh?: boolean, folder = 0) {
    if (folder === 32) return [...this.disk.keys()].map((name, id) => ({id, name: name.slice(0, 32), bytes: 512}));
    return [...[...this.disk.values()][folder]].map(([name, bytes], slot) => ({id: 2 + folder * 32 + slot, name: name.slice(0, -4).slice(0, 32), bytes}));
  }
  async uploadSamplerNamed(bytes: Uint8Array, folder: string, name: string) {
    this.log.push(`send ${folder}/${name}`); this.warm = false;
    if (this.failsAfter !== undefined) throw Error('The connection was lost.');
    const files = this.disk.get(folder) ?? new Map<string, number>(); this.disk.set(folder, files);
    if (files.has(name)) throw Error('The board rejected this synth operation.');
    files.set(name, bytes.length);
  }
  async renameSampler(folder: string, from: string, to: string) {
    const files = this.disk.get(folder)!; if (this.warm || this.held-- > 0 || !files.has(from) || files.has(to)) return false;
    files.set(to, files.get(from)!); files.delete(from); return true;
  }
  async removeSampler(folder: string, name: string) { return this.warm || this.held-- > 0 ? false : !!this.disk.get(folder)?.delete(name); }
  names(folder: string) { return [...this.disk.get(folder)?.keys() ?? []]; }
}
const send = async (board: Board, folder: string, file: string, bytes = new Uint8Array(1024)) => saveToBoard(board, await boardPlace(board, folder, file), bytes, undefined, async () => {});

describe('sending a sound to its folder on the board', () => {
  it('stores it under its folder and name, and says which sound that is', async () => {
    const board = new Board({Pianos: ['Grand.hbs']});
    expect(await send(board, 'My sounds', 'Tape.hbs')).toBe(2 + 32);
    expect(board.names('My sounds')).toEqual(['Tape.hbs']); expect(board.names('Pianos')).toEqual(['Grand.hbs']);
  });
  it('replaces a sound only once the new one has arrived', async () => {
    const board = new Board({'My sounds': ['Tape.hbs', 'Bell.hbs']});
    expect((await boardPlace(board, 'My sounds', 'tape.hbs')).replaces).toBe(true);
    const id = await send(board, 'My sounds', 'Tape.hbs');
    expect(board.log).toEqual(['send My sounds/Tape ~new.hbs']);
    expect(board.names('My sounds').sort()).toEqual(['Bell.hbs', 'Tape.hbs']); expect(board.disk.get('My sounds')!.get('Tape.hbs')).toBe(1024);
    expect((await board.samplerLibrary(true, 0)).find(item => item.id === id)?.name).toBe('Tape');
  });
  it('keeps the old sound when the send fails', async () => {
    const board = new Board({'My sounds': ['Tape.hbs']}); board.failsAfter = 1;
    await expect(send(board, 'My sounds', 'Tape.hbs')).rejects.toThrow('connection');
    expect(board.names('My sounds')).toEqual(['Tape.hbs']);
  });
  it('clears what an earlier send left when it was cut off', async () => {
    const board = new Board({'My sounds': ['Tape.hbs', 'Tape ~new.hbs']});
    await send(board, 'My sounds', 'Tape.hbs');
    expect(board.names('My sounds')).toEqual(['Tape.hbs']); expect(board.disk.get('My sounds')!.get('Tape.hbs')).toBe(1024);
  });
  it('waits for held keys, and says where the sound is if they stay down', async () => {
    const board = new Board({'My sounds': ['Tape.hbs']}); board.held = 9;
    await send(board, 'My sounds', 'Tape.hbs'); expect(board.names('My sounds')).toEqual(['Tape.hbs']);
    board.held = 1000;
    await expect(send(board, 'My sounds', 'Tape.hbs')).rejects.toThrow('stored as “Tape ~new” in My sounds');
    expect(board.names('My sounds')).toContain('Tape.hbs');
  });
  it('knows names longer than the board lists', async () => {
    const long = 'A very long name for one sampler sound', board = new Board({'My sounds': [`${long}.hbs`]});
    expect((await boardPlace(board, 'My sounds', `${long}.hbs`)).replaces).toBe(true);
    await send(board, 'My sounds', `${long}.hbs`); expect(board.names('My sounds')).toEqual([`${long}.hbs`]);
  });
  it('refuses what the board would not list', async () => {
    const full = Array.from({length: 32}, (_, i) => `Sound ${i}.hbs`), board = new Board({'My sounds': full});
    await expect(boardPlace(board, 'My sounds', 'Tape.hbs')).rejects.toThrow('already holds 32 sounds');
    expect((await boardPlace(board, 'My sounds', 'Sound 3.hbs')).replaces).toBe(true);
    await expect(boardPlace(new Board(Object.fromEntries(full.map(name => [name, []]))), 'New', 'Tape.hbs')).rejects.toThrow('32 sound folders');
  });
});
