import { clampUtf8Bytes, decodeDeviceFolderPath, deviceFolderMaxBytes, encodeDeviceFolderPath, rootFolderPath } from "../../../catalogs/deviceFolder.ts";
import { HEXBOARD_PRESET_FOLDER_MAX_PRESETS, HEXBOARD_PRESET_NAME_MAX_BYTES, hexboardPresetCapacityProblem } from "../../../catalogs/hexboardPresetCapacity.ts";

/** A sound in the HexBoard's library. */
export interface BoardSound { objectIdHex: string; name: string; folder: string; handle?: number }

/** Sampler sounds a HexBoard holds, each with its own recordings. */
const SOUNDS_MAX = 128;

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** A name as the HexBoard can store it. */
export const soundName = (text: string) => clampUtf8Bytes(text.replace(/[\u0000-\u001f\u007f]/g, " ").trim(), HEXBOARD_PRESET_NAME_MAX_BYTES);
/** A folder as the HexBoard can store it; "/" is none. */
export const folderName = (text: string) => decodeDeviceFolderPath(encodeDeviceFolderPath(text.replace(/[\u0000-\u001f\u007f]/g, " ")));
export const folderLabel = (folder: string) => folder === rootFolderPath ? "No folder" : folder;

/** `text 2`, with the text cut so that it all fits. */
function numbered(text: string, number: number, fits: (text: string) => boolean): string {
  const ending = ` ${number}`;
  let start = text;
  while (start.length > 1 && !fits(start + ending)) start = [...start].slice(0, -1).join("").trimEnd();
  return start + ending;
}
const nameFits = (text: string) => new TextEncoder().encode(text).length <= HEXBOARD_PRESET_NAME_MAX_BYTES;
// The escapes of a folder name count too.
const folderFits = (text: string) =>
  new TextEncoder().encode(text.replace(/[%/\\]/g, "%00")).length <= deviceFolderMaxBytes;

/** The name itself, or with the lowest number that none of the others has. */
export function uniqueName(name: string, others: Iterable<string>): string {
  const taken = new Set([...others].map((other) => other.toLocaleLowerCase()));
  let unique = name;
  for (let number = 2; taken.has(unique.toLocaleLowerCase()); number++) unique = numbered(name, number, nameFits);
  return unique;
}

/** Where a folder continues when it is full: itself, then “… 2”, “… 3”. */
const folderPart = (folder: string, part: number) =>
  part === 1 ? folder : numbered(folder === rootFolderPath ? "Sampler" : folder, part, folderFits);

export const soundAt = (library: readonly BoardSound[], name: string, folder: string) =>
  library.find((sound) => same(sound.name, name) && same(sound.folder, folder));

export interface SoundToSend {
  id: number;
  name: string;
  folder: string;
  /** The sound of the HexBoard this one updates. */
  updates?: string;
}
export interface PlannedSound {
  id: number;
  name: string;
  folder: string;
  /** The sound of the HexBoard it takes the place of. */
  replaces?: BoardSound;
}
export interface SendPlan {
  sounds: PlannedSound[];
  /** Sounds of the HexBoard with the same name in the same folder, which need the player's decision. */
  sameNames: BoardSound[];
  /** Why the HexBoard has no room for them. */
  problem?: string;
}

/**
 * Where a number of sounds go. Two sounds of one folder never get the same name,
 * because on the HexBoard the second would replace the first. A folder that is
 * full continues in another.
 */
export function planSend(sounds: readonly SoundToSend[], library: readonly BoardSound[], onSameName: "ask" | "replace" | "keep"): SendPlan {
  const planned = new Map<number, PlannedSound>();
  const sameNames: BoardSound[] = [];
  const updated = new Map(sounds.flatMap(({ id, updates }) => {
    const sound = library.find(({ objectIdHex }) => objectIdHex === updates);
    return sound ? [[id, sound] as const] : [];
  }));
  const replaced = new Set([...updated.values()].map(({ objectIdHex }) => objectIdHex));

  /** What a folder holds after the sending: the sounds that stay, and those already given a place. */
  const stayingIn = (folder: string) => library.filter((sound) => same(sound.folder, folder) && !replaced.has(sound.objectIdHex));
  const plannedIn = (folder: string) => [...planned.values()].filter((sound) => same(sound.folder, folder));
  const place = ({ id, name: wanted }: SoundToSend, folder: string, replaces?: BoardSound): PlannedSound => {
    const others = [...plannedIn(folder), ...(onSameName === "keep" ? stayingIn(folder) : [])].map((other) => other.name);
    const name = uniqueName(wanted, others);
    const sameName = soundAt(stayingIn(folder), name, folder);
    if (!sameName) return { id, name, folder, ...(replaces ? { replaces } : {}) };
    sameNames.push(sameName);
    replaced.add(sameName.objectIdHex);
    return { id, name, folder, replaces: sameName };
  };

  for (const sound of sounds) {
    const target = updated.get(sound.id);
    if (target) planned.set(sound.id, place(sound, sound.folder, target));
  }
  for (const sound of sounds) {
    for (let part = 1; !planned.has(sound.id); part++) {
      const folder = folderPart(sound.folder, part);
      const room = stayingIn(folder).length + plannedIn(folder).length < HEXBOARD_PRESET_FOLDER_MAX_PRESETS;
      if (room || soundAt(stayingIn(folder), sound.name, folder)) planned.set(sound.id, place(sound, folder));
    }
  }
  const ordered = sounds.map(({ id }) => planned.get(id)!);
  const problem = sounds.length > SOUNDS_MAX ? `Your HexBoard holds at most ${SOUNDS_MAX} sampler sounds. Tick fewer.` : hexboardPresetCapacityProblem(
    library.map(({ objectIdHex, folder }) => ({ objectIdHex, folderPath: folder })),
    ordered.map(({ replaces, folder }, i) => ({ objectIdHex: replaces?.objectIdHex ?? `new ${i}`, folderPath: folder })),
  );
  return { sounds: ordered, sameNames, ...(problem ? { problem } : {}) };
}
