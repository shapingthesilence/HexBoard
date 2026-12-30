import type {PhysicalSynthClient} from '../client.ts';
import {cardFolders, cardSounds} from './cardSave.ts';

/**
 * Sending a prepared sound over USB to where saving to the card would put it,
 * /sampler/instruments/<folder>/<name>.hbs, under the same rules: the player's folder and name,
 * and a question before another sound is replaced.
 */
type Board = Pick<PhysicalSynthClient, 'samplerLibrary' | 'uploadSamplerNamed' | 'renameSampler' | 'removeSampler'>;
export interface Place {folder: string; filename: string; replaces: boolean}

// The board lists the first 32 characters of a name; its files know no difference between capitals and small letters.
const listed = (name: string) => name.slice(0, 32).toLowerCase(), base = (filename: string) => filename.replace(/\.hbs$/i, '');
const folderList = 32;

/** Where the sound will go, and whether one is there already. Refuses what the board would not list. */
export async function boardPlace(board: Board, folder: string, filename: string): Promise<Place> {
  const folders = await board.samplerLibrary(true, folderList), known = folders.find(item => listed(item.name) === listed(folder));
  if (!known) {
    if (folders.length >= cardFolders) throw Error(`The HexBoard already has ${cardFolders} sound folders. Send into one of them.`);
    return {folder, filename, replaces: false};
  }
  const sounds = await board.samplerLibrary(true, known.id), replaces = sounds.some(item => listed(item.name) === listed(base(filename)));
  if (!replaces && sounds.length >= cardSounds) throw Error(`“${folder}” already holds ${cardSounds} sounds, all the board lists in one folder. Choose another folder.`);
  return {folder, filename, replaces};
}

/**
 * Sends the sound and returns the number the board lists it under. A replaced sound stays whole
 * until the new one has arrived and been checked, so a send that fails or is cancelled loses nothing.
 */
export async function saveToBoard(board: Board, {folder, filename, replaces}: Place, bytes: Uint8Array,
  progress?: (received: number, total: number) => void, pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms))): Promise<number> {
  if (!replaces) await board.uploadSamplerNamed(bytes, folder, filename, progress);
  else {
    const arriving = `${base(filename).slice(0, 55)} ~new.hbs`;
    let begun = false;
    const upload = () => board.uploadSamplerNamed(bytes, folder, arriving, (received, total) => { begun = true; progress?.(received, total); });
    try { await upload(); }
    catch (error) {
      // Refused before it began: a send that was cut off left this name behind. Only after such a
      // request does the board remove files, once a synth has played.
      if (begun || !await board.removeSampler(folder, arriving)) throw error;
      await upload();
    }
    // The board refuses both steps while one of its keys is held: give the player time to let go.
    let named = false;
    for (let attempt = 0; attempt < 20 && !named; ++attempt) {
      if (attempt > 1) await pause(500);
      named = await board.renameSampler(folder, arriving, filename);
      if (!named) await board.removeSampler(folder, filename);
    }
    if (!named) throw Error(`The sound arrived, but is stored as “${base(arriving)}” in ${folder}. Let go of the HexBoard’s keys, then send it again.`);
  }
  const home = (await board.samplerLibrary(true, folderList)).find(item => listed(item.name) === listed(folder));
  const matches = home ? (await board.samplerLibrary(true, home.id)).filter(item => listed(item.name) === listed(base(filename))) : [];
  const stored = matches.find(item => item.bytes === bytes.length) ?? matches[0];
  if (!stored) throw Error(`The sound was sent, but the HexBoard doesn’t list it in ${folder}.`);
  return stored.id;
}
