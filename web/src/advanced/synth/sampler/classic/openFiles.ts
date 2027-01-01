import { BasicSoundBank, SoundBankLoader } from "spessasynth_core";
import type { ConvertSource } from "./convert.mjs";
import type { Patch, Recording, Zone } from "../prepare.mjs";
import { analyzePitch, midiForHz, sourcePitchWindow } from "../analysis.ts";
import { importSFZ, normalizePath, openSoundFont } from "../import.mjs";
import { noteFromName } from "../naming.ts";
import { wav } from "../prepare.mjs";

/** A file with its place in the folder it came from, which an SFZ needs to find its recordings. */
export interface SourceFile { path: string; file: File }
export interface SourceSound {
  id: number;
  name: string;
  drums: boolean;
  /** Where a SoundFont has the sound, for a player of the original file. */
  place?: { bank: number; program: number };
}
export interface OpenedFiles {
  name: string;
  sounds: SourceSound[];
  load(id: number): Promise<ConvertSource>;
}

export const isSoundFont = (path: string) => /\.(sf[23]|dls)$/i.test(path);
const isSfz = (path: string) => /\.sfz$/i.test(path);
const isWav = (path: string) => /\.wav$/i.test(path);
const isOtherAudio = (path: string) => /\.(flac|ogg|mp3|aiff?|m4a)$/i.test(path);
const titleOf = (path: string) => path.split("/").at(-1)!.replace(/\.[^.]+$/, "");

/** Opens a SoundFont or DLS, a folder with SFZ files, or recordings. Every error message is meant for the person who chose them.
 *  keepLayers: leave recordings of an SFZ that sound together apart, as the conversion wants them. */
export async function openFiles(files: readonly SourceFile[], { keepLayers = true } = {}): Promise<OpenedFiles> {
  const soundFont = files.find(({ path }) => isSoundFont(path));
  if (soundFont) return openBank(soundFont);
  if (files.some(({ path }) => isSfz(path))) return openSfzFolder(files, keepLayers);
  const recordings = files.filter(({ path }) => isWav(path));
  if (recordings.length) return openRecordings(recordings);
  if (files.some(({ path }) => isOtherAudio(path))) throw Error("Sync reads WAV recordings only. Save these as WAV and open them again.");
  throw Error("Choose a SoundFont (SF2, SF3 or DLS), a folder with an SFZ file, or WAV recordings.");
}

async function openBank({ path, file }: SourceFile): Promise<OpenedFiles> {
  const bytes = await file.arrayBuffer();
  const unreadable = () => Error(`“${file.name}” could not be read. It may be damaged or only partly downloaded.`);
  const bank = await (async () => {
    try {
      await BasicSoundBank.ready; // the decoder for SF3
      return /\.dls$/i.test(path) ? SoundBankLoader.fromArrayBuffer(bytes) : (await openSoundFont(bytes)).bank;
    } catch { throw unreadable(); }
  })();
  if (!bank.presets.length) throw Error(`“${file.name}” has no sounds in it.`);
  bank.presets.forEach((preset, id) => { if (!preset.name.trim()) preset.name = `Sound ${id + 1}`; });
  return {
    name: titleOf(path),
    sounds: bank.presets.map((preset, id) => ({ id, name: preset.name.trim(), drums: preset.isDrum,
      place: { bank: preset.bankMSB * 128 + preset.bankLSB, program: preset.program } })),
    load: async (presetId) => ({ bank, presetId }),
  };
}

function openSfzFolder(files: readonly SourceFile[], keepLayers: boolean): OpenedFiles {
  const byPath = new Map(files.map(({ path, file }) => [normalizePath(path).toLowerCase(), file]));
  const sfzs = files.map(({ path }) => normalizePath(path)).filter(isSfz);
  if (!files.some(({ path }) => isWav(path))) {
    throw Error(files.some(({ path }) => isOtherAudio(path))
      ? "This SFZ uses recordings that are not WAV files. Save them as WAV and open the folder again."
      : "An SFZ file needs its recordings. Open the whole folder it came in.");
  }
  // Only the last sound's recordings stay in memory.
  let last: { id: number; patch: Patch } | undefined;
  return {
    name: sfzs.length > 1 && sfzs[0].includes("/") ? sfzs[0].split("/")[0] : titleOf(sfzs[0]),
    sounds: sfzs.map((path, id) => ({ id, name: titleOf(path), drums: false })),
    async load(id) {
      if (last?.id !== id) {
        last = undefined;
        try { last = { id, patch: await importSFZ(sfzs[id], byPath, undefined, { keepLayers }) }; }
        catch (error) { throw Error(`“${titleOf(sfzs[id])}” could not be read. ${(error as Error).message}`); }
      }
      return { patch: last.patch };
    },
  };
}

/** One or more recordings as one sound: spread over the keyboard by pitch, or a kit when they have none. */
async function openRecordings(files: SourceFile[]): Promise<OpenedFiles> {
  let recordings: NotedRecording[] = [];
  for (const { file } of files) {
    try { recordings.push(readRecording(titleOf(file.name), await file.arrayBuffer())); }
    catch { throw Error(`“${file.name}” could not be read. Save it as an uncompressed WAV file, mono or stereo, and open it again.`); }
  }
  recordings = recordings.filter(({ channels }) => channels[0].length >= 4); // The others are empty.
  if (!recordings.length) throw Error("There is nothing recorded in this file.");
  const drums = areDrums(recordings);
  const name = sharedName(recordings.map((recording) => recording.name));
  const patch: Patch = { name, ...(drums ? drumMap(recordings) : pitchedMap(recordings)) };
  return { name, sounds: [{ id: 0, name, drums }], load: async () => ({ patch, drums }) };
}

interface NotedRecording extends Recording {
  name: string;
  /** Whether the note it was played at is known. */
  pitched: boolean;
}
function readRecording(name: string, bytes: ArrayBuffer): NotedRecording {
  const { channels, rate, rootMidi, loopStart = 0, loopEnd = 0 } = wav(bytes);
  const source = { channels, rate, rootMidi: 60 };
  const pitch = analyzePitch(source, ...sourcePitchWindow(source), 4);
  const heard = pitch.hz && pitch.confidence >= 0.85 && pitch.spread <= 25 ? midiForHz(pitch.hz) : undefined;
  const namedMidi = noteFromName(name);
  // Note 0 is what programs write when nobody set one.
  const root = rootMidi || heard || namedMidi;
  const looped = loopEnd <= channels[0].length && loopEnd - loopStart >= 4;
  return {
    name, channels, rate, namedMidi,
    rootMidi: root ?? 60,
    pitched: root !== undefined,
    ...(looped ? { mode: 1, loopStart, loopEnd } : { mode: 0 }),
  };
}

const rootKey = (recording: Recording) => Math.round(recording.rootMidi);
/** Whether several recordings are separate drums rather than notes of one instrument. */
function areDrums(recordings: NotedRecording[]): boolean {
  const most = recordings.length / 2;
  if (recordings.length < 2 || recordings.filter((recording) => recording.namedMidi !== undefined).length > most) return false;
  return recordings.filter((recording) => !recording.pitched).length > most || new Set(recordings.map(rootKey)).size < most;
}

// As recorded: no envelope and no filter.
const plain = { attack: 0, hold: 0, decay: 0, sustain: 1, cutoff: 20000, resonance: Math.SQRT1_2 };
/** One key each, from the key where kits begin. */
function drumMap(recordings: Recording[]) {
  const first = Math.max(0, Math.min(36, 128 - recordings.length));
  const assets = recordings.slice(0, 128).map((recording, i) => ({ ...recording, rootMidi: first + i }));
  const zones = assets.map(({ rootMidi }, asset): Zone =>
    ({ ...plain, asset, lowMidi: rootMidi - 0.5, highMidi: rootMidi + 0.5, release: 5000 }));
  return { assets, zones };
}
/** Every recording around its own note. Several of one note are taken as its strengths, quietest first. */
function pitchedMap(recordings: Recording[]) {
  const roots = [...new Set(recordings.map(rootKey))].sort((a, b) => a - b);
  const loudness = recordings.map(({ channels: [x] }) => x.reduce((sum, v) => sum + v * v, 0) / x.length);
  const zones = roots.flatMap((root, i): Zone[] => {
    const layers = recordings.map((_, asset) => asset).filter((asset) => rootKey(recordings[asset]) === root);
    layers.sort((a, b) => loudness[a] - loudness[b]);
    const lowMidi = i ? Math.floor((roots[i - 1] + root) / 2) + 0.5 : -0.5;
    const highMidi = i < roots.length - 1 ? Math.floor((root + roots[i + 1]) / 2) + 0.5 : 127.5;
    return layers.map((asset, layer) => ({
      ...plain, asset, lowMidi, highMidi, release: 300,
      velocityLow: Math.floor((layer * 127) / layers.length) + 1,
      velocityHigh: Math.floor(((layer + 1) * 127) / layers.length),
    }));
  });
  return { assets: recordings, zones };
}

/** What the names have in common: “Flute” for “Flute C4” and “Flute E4”. */
function sharedName(names: string[]): string {
  if (names.length === 1) return names[0];
  let length = 0;
  while (length < names[0].length && names.every((name) => name[length] === names[0][length])) length++;
  const shared = names[0].slice(0, length).replace(/[\s_\-.]+[A-G]?$/i, "").trim();
  return shared.length > 1 ? shared : "Recordings";
}
