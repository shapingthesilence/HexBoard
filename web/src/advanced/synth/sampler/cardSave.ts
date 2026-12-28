/**
 * Saving a prepared sound straight onto the HexBoard's SD card from the browser: the player picks
 * the card (or its sampler folder) once, and the file goes where the board looks for it,
 * /sampler/instruments/<folder>/<name>.hbs. The handles are the File System Access API's; they are
 * described here by the few members used, so the rules can be tested without a browser.
 */
export interface CardFile {createWritable(): Promise<{write(data: Uint8Array): Promise<void>; close(): Promise<void>}>}
export interface CardDirectory {
  name: string;
  getDirectoryHandle(name: string, options?: {create?: boolean}): Promise<CardDirectory>;
  getFileHandle(name: string, options?: {create?: boolean}): Promise<CardFile>;
  keys(): AsyncIterable<string>;
}

/** The board lists 32 folders of 32 sounds each. */
export const cardFolders = 32, cardSounds = 32;
/** Where a sound goes on the card, for telling the player. */
export const cardPath = (folder: string, filename: string) => `sampler/instruments/${folder}/${filename}`;
/** Where the board lists it: the card's folders follow the synth folders in Synth presets (seen on a board with firmware 1.0.12). */
export const boardMenuPath = (folder: string) => `Synth > Synth presets > ${folder}`;

const plain = (text: string) => !!text.length && text.length <= 64 && !/[^\x20-\x7e]|[\\/:*?"<>|]/.test(text) && !text.startsWith('.') && !/[. ]$/.test(text);
const exists = async (directory: CardDirectory, name: string, file = false) => {
  try { await (file ? directory.getFileHandle(name) : directory.getDirectoryHandle(name)); return true; } catch { return false; }
};
const names = async (directory: CardDirectory) => { const all: string[] = []; for await (const name of directory.keys()) all.push(name); return all; };

/** The card's instruments folder, whichever of the card, its sampler folder or that folder itself was picked. */
export async function instrumentsFolder(picked: CardDirectory): Promise<CardDirectory> {
  if (picked.name === 'instruments') return picked;
  const sampler = picked.name === 'sampler' ? picked : await picked.getDirectoryHandle('sampler', {create: true});
  return sampler.getDirectoryHandle('instruments', {create: true});
}

/**
 * Writes the sound. `replace` is asked before a sound of the same name is overwritten; a "no"
 * saves nothing and returns undefined. Refuses what the board would not list.
 */
export async function saveToCard(picked: CardDirectory, folder: string, filename: string, bytes: Uint8Array,
  replace: (name: string) => boolean | Promise<boolean>): Promise<{path: string; replaced: boolean} | undefined> {
  if (!plain(folder) || !plain(filename) || !/\.hbs$/i.test(filename)) throw Error('Use a plain sound name and folder name: letters, numbers and spaces.');
  const instruments = await instrumentsFolder(picked), known = await exists(instruments, folder);
  if (!known && (await names(instruments)).filter(name => !name.startsWith('.')).length >= cardFolders)
    throw Error(`The card already has ${cardFolders} sound folders. Save into one of them.`);
  const target = await instruments.getDirectoryHandle(folder, {create: true}), replaced = await exists(target, filename, true);
  if (replaced) { if (!await replace(filename.replace(/\.hbs$/i, ''))) return undefined; }
  else if ((await names(target)).filter(name => /\.hbs$/i.test(name) && !name.startsWith('.')).length >= cardSounds)
    throw Error(`“${folder}” already holds ${cardSounds} sounds, all the board lists in one folder. Choose another folder.`);
  const writer = await (await target.getFileHandle(filename, {create: true})).createWritable();
  await writer.write(bytes); await writer.close();
  return {path: cardPath(folder, filename), replaced};
}

type Picker = (options?: {mode?: 'readwrite'; id?: string}) => Promise<CardDirectory>;
/** The browser's folder chooser, where there is one (Chrome and Edge). */
export const cardPicker = (): Picker | undefined => (globalThis as {showDirectoryPicker?: Picker}).showDirectoryPicker;
