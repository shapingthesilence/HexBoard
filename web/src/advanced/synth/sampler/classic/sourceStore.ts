import { decodeHexSound } from "../../../../catalogs/hexSound.ts";
import type { ConvertOptions } from "./convert.mjs";
import type { Fix, ShapeSettings } from "./shape.mjs";

/**
 * The files that sent Classic sampler sounds were made from, kept in this
 * browser only. The board stores a reduced copy; with the original here, a sound
 * can be opened again later with its knobs where they were. Losing an entry costs
 * that and nothing else, so no function here ever throws.
 */
export interface SourceEntry {
  /** The files as they were opened. path finds the samples of an SFZ. */
  files: { path: string; file: File }[];
  /** Which sound of the file, as the converter numbers them. */
  soundId: number | string;
  /** What the conversion was asked for. */
  fit: Omit<ConvertOptions, "pool">;
  /** The sound's knobs and note fixes, applied after the conversion. */
  settings: Partial<ShapeSettings>;
  fixes: Fix[];
  /** The sound was changed by hand after the conversion, so only the copy on the board has all of it. */
  handEdited?: boolean;
  /** soundChecksum() of the sound as it was sent. */
  checksum: string;
}

/** Room for originals in this browser. Past it, the ones unused longest go first. */
export const sourceLimitBytes = 200 * 1024 * 1024;

/**
 * Identifies the samples inside a `.hexsound`. Settings saved around them, such
 * as Drive, do not count: the board can change those without touching the samples.
 */
export function soundChecksum(hexSound: Uint8Array): string {
  // HBC1 holds the checksums of its samples and of its own header at 16 to 23.
  return Array.from(decodeHexSound(hexSound).instrument.subarray(16, 24), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** True when the board's sound still holds the samples this original was sent as. */
export function sourceMatches(entry: Pick<SourceEntry, "checksum">, hexSound: Uint8Array): boolean {
  try { return entry.checksum === soundChecksum(hexSound); }
  catch { return false; }
}

/** What is stored per sound. The files themselves are stored once, by content. */
export interface StoredSource extends Omit<SourceEntry, "files"> {
  id: string;
  files: { path: string; content: string; size: number }[];
  savedAt: number;
}

/**
 * Which of the other sounds to drop so that the files of the rest and of the
 * added one fit, or undefined when the added one alone is too large. Sounds made
 * from the same file share it, so dropping only one of them frees nothing: the
 * file unused longest goes, with every sound that needs it.
 */
export function soundsToDrop(others: readonly StoredSource[], added: StoredSource, limit = sourceLimitBytes): string[] | undefined {
  let kept = [...others];
  for (;;) {
    const files = new Map<string, { size: number; lastUsed: number }>();
    for (const sound of [...kept, added]) for (const { content, size } of sound.files) {
      files.set(content, { size, lastUsed: Math.max(sound.savedAt, files.get(content)?.lastUsed ?? 0) });
    }
    let total = 0;
    for (const { size } of files.values()) total += size;
    if (total <= limit) return others.filter(sound => !kept.includes(sound)).map(sound => sound.id);
    for (const { content } of added.files) files.delete(content);
    if (!files.size) return undefined;
    const [oldest] = [...files].reduce((a, b) => b[1].lastUsed < a[1].lastUsed ? b : a);
    kept = kept.filter(sound => !sound.files.some(file => file.content === oldest));
  }
}

let database: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("hexboard-sampler-sources", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("sounds", { keyPath: "id" });
      request.result.createObjectStore("files");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = undefined; };
      resolve(request.result);
    };
    request.onerror = () => { database = undefined; reject(request.error); };
    request.onblocked = () => { database = undefined; reject(new Error("Another tab holds the sampler sources.")); };
  });
  return database;
}

const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Runs work in one transaction: all of it is stored, or none. */
async function transaction<T>(mode: IDBTransactionMode, work: (sounds: IDBObjectStore, files: IDBObjectStore) => Promise<T>): Promise<T> {
  const tx = (await open()).transaction(["sounds", "files"], mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("Sampler source storage failed."));
  });
  done.catch(() => {}); // Reported below, after work's own error.
  try {
    const value = await work(tx.objectStore("sounds"), tx.objectStore("files"));
    await done;
    return value;
  } catch (error) {
    try { tx.abort(); } catch { /* Already finished. */ }
    throw error;
  }
}

/** Deletes the files no sound needs. Returns the contents already stored. */
async function deleteUnusedFiles(sounds: readonly StoredSource[], files: IDBObjectStore): Promise<Set<string>> {
  const used = new Set(sounds.flatMap(sound => sound.files.map(file => file.content)));
  const stored = new Set((await result(files.getAllKeys())).map(String));
  for (const content of stored) if (!used.has(content)) files.delete(content);
  return stored;
}

// Reading a large sound font takes a moment, and sending several of its sounds
// stores the same one again and again.
const contents = new WeakMap<Blob, Promise<string>>();
function contentOf(file: Blob): Promise<string> {
  let content = contents.get(file);
  if (!content) {
    content = file.arrayBuffer().then(bytes => crypto.subtle.digest("SHA-256", bytes))
      .then(hash => Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join(""));
    contents.set(file, content);
  }
  return content;
}

async function put(objectId: string, entry: SourceEntry): Promise<boolean> {
  try {
    if (entry.files.reduce((total, { file }) => total + file.size, 0) > sourceLimitBytes) return false; // Before reading it all.
    const { files: originals, ...rest } = entry;
    const files: StoredSource["files"] = [];
    for (const { path, file } of originals) files.push({ path, content: await contentOf(file), size: file.size });
    const stored: StoredSource = { ...rest, id: objectId, files, savedAt: Date.now() };
    return await transaction("readwrite", async (soundStore, fileStore) => {
      const others = (await result<StoredSource[]>(soundStore.getAll())).filter(sound => sound.id !== objectId);
      const drop = soundsToDrop(others, stored);
      if (!drop) return false;
      for (const id of drop) soundStore.delete(id);
      soundStore.put(stored);
      const present = await deleteUnusedFiles([...others.filter(sound => !drop.includes(sound.id)), stored], fileStore);
      originals.forEach(({ file }, i) => { if (!present.has(files[i].content)) fileStore.put(file, files[i].content); });
      return true;
    });
  } catch { return false; }
}

export const sourceStore = {
  /** Keeps the original of a sound that was sent, by its object id in hex. False when this browser could not. Then it also
   *  forgets what it had for that sound, which is not its original any more. */
  async save(objectId: string, entry: SourceEntry): Promise<boolean> {
    const kept = await put(objectId, entry);
    if (!kept) await this.remove(objectId);
    return kept;
  },

  /** The original of a sound, or undefined when this browser does not have it. */
  async load(objectId: string): Promise<SourceEntry | undefined> {
    try {
      return await transaction("readonly", async (soundStore, fileStore) => {
        const stored = await result<StoredSource | undefined>(soundStore.get(objectId));
        if (!stored) return undefined;
        const { id: _, savedAt: __, files, ...rest } = stored;
        const found = await Promise.all(files.map(({ content }) => result<File | undefined>(fileStore.get(content))));
        if (found.some(file => !file)) return undefined;
        return { ...rest, files: files.map(({ path }, i) => ({ path, file: found[i]! })) };
      });
    } catch { return undefined; }
  },

  /** Forgets the original of a deleted sound. */
  async remove(objectId: string): Promise<void> {
    try {
      await transaction("readwrite", async (soundStore, fileStore) => {
        soundStore.delete(objectId);
        await deleteUnusedFiles(await result<StoredSource[]>(soundStore.getAll()), fileStore);
      });
    } catch { /* The storage limit clears it later. */ }
  }
};
