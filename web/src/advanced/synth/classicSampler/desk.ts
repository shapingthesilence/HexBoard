import { decodeHexSound, HEXSOUND_EXTENSION, hexSoundTitle } from "../../../catalogs/hexSound.ts";
import { decodeDeviceFolderPath } from "../../../catalogs/deviceFolder.ts";
import { PresetSyncRefusal } from "../../../midi/presetSyncClient.ts";
import { ErrorCode } from "../../../protocol/index.ts";
import { compactLimits, instrumentName, prepareCompactPatch, readCompactPatch } from "../sampler/compact.mjs";
import { instrumentNameFromHbc, instrumentPcmBytes } from "../sampler/classicClient.ts";
import type { Patch } from "../sampler/prepare.mjs";
import type { BoardPreset } from "../sampler/classic/board.mjs";
import { Cancelled, ClassicConverter, Replaced, WorkerStopped, type OpenedSource, type Priority } from "../sampler/classic/classicConverter.ts";
import type { Converted, Drum } from "../sampler/classic/convert.mjs";
import { isSoundFont, type SourceFile, type SourceSound } from "../sampler/classic/openFiles.ts";
import { applyFixes, neutral, shape } from "../sampler/classic/shape.mjs";
import { soundChecksum, sourceMatches, sourceStore, type SourceEntry } from "../sampler/classic/sourceStore.ts";
import type { SamplerBoard } from "./board.ts";
import { activeFixes, emptyHistory, isShaped, newEdit, remember, sameEdit, stepBack, type DetailedWork, type Edit, type Editable, type History } from "./edits.ts";
import { distinctDrums, drumsOf } from "./kit.ts";
import { folderLabel, folderName, planSend, soundName, uniqueName, type BoardSound, type PlannedSound, type SoundToSend } from "./sendPlan.ts";
import { boardPreset, freshObjectIdHex, objectIdOf, readSoundBody, soundFile, type SamplerSoundTarget, type SoundBody } from "./soundFile.ts";
import { boardProblem, count } from "./words.ts";

/** A sound as it can be played and sent. */
export interface Built { patch: Patch; bytes: Uint8Array }
/** How much of the HexBoard's memory for one sound it needs. */
export const sampleBytes = ({ bytes }: Pick<Built, "bytes">) => instrumentPcmBytes(bytes);
/** The sound in the HexBoard's library that this one updates, as it was sent or opened. */
export interface Link { objectIdHex: string; name: string; folder: string; checksum: string }
/** The settings saved around a sound's samples, such as Drive. They stay when the samples change. */
export interface Saved { settings: SoundBody; body: Uint8Array }

export interface Sound {
  id: number;
  /** Its name in the file. */
  title: string;
  drums: boolean;
  place?: SourceSound["place"];
  ticked: boolean;
  edit: Edit;
  history: History;
  /** Where it goes on the HexBoard, when that is not the folder of the whole file. */
  folder?: string;
  /** Detailed editing that is not finished. The sound's other parts do not have it yet. */
  detailed?: DetailedWork;
  /** The latest finished conversion, which may be for earlier settings. */
  fitted?: { key: string; result: Converted };
  fitting: boolean;
  /** Why it could not be converted. */
  problem?: string;
  link?: Link;
  saved?: Saved;
  /** What the HexBoard has, which plays until the original is converted. */
  stored?: Built;
  /** What it was when it was opened, sent or saved. Undefined: nothing that is still there. */
  clean?: Editable;
  /** Different from that. */
  unsent: boolean;
}

export interface Sending { done: number; total: number; name: string; part: number; stopping: boolean }
export interface DeskState {
  /** The open file. It has no files when only the HexBoard's version of a sound is here. */
  file?: { name: string; files?: readonly SourceFile[] };
  sounds: readonly Sound[];
  openId?: number;
  /** Where the sounds of the file go on the HexBoard, apart from those with a folder of their own. */
  folder: string;
  /** The file that is being read. */
  opening?: string;
  /** Whether this browser has the original of a sound that came from the HexBoard. */
  original: "here" | "opening" | "missing" | "changed";
  /** The open sound with all its settings. Undefined until its first conversion is done. */
  built?: Built;
  /** Why it cannot be built for the connected HexBoard. */
  buildProblem?: string;
  /** pool: sample bytes of one sound, known shortly after connecting. */
  board?: {
    pool?: number;
    library?: readonly BoardSound[];
    /** The sound it was sent to play last, by checksum. */
    playing?: string;
  };
  sending?: Sending;
  /** Sounds to send that have a name the HexBoard's folder already has. */
  question?: readonly BoardSound[];
  failures: readonly { id: number; name: string; reason: string }[];
  message?: { text: string; kind: "info" | "done" | "error" };
}

interface Converter extends Pick<ClassicConverter, "open" | "convert" | "cancel" | "dispose"> {}
type Board = Pick<SamplerBoard, "pool" | "library" | "settings" | "send">;
interface Tools {
  converter(): Converter;
  store: Pick<typeof sourceStore, "save" | "load" | "remove">;
  /** The pool of the HexBoard that was connected last, kept by this browser. */
  lastPool: { load(): number | undefined; save(pool: number): void };
  /** ms to wait for more changes before converting again. */
  patience: number;
}
const POOL_KEY = "hexboard-sampler-pool";
const browserTools: Tools = {
  converter: () => new ClassicConverter(), store: sourceStore, patience: 250,
  // Without storage it is remembered until the page is closed.
  lastPool: {
    load() { try { return Number(globalThis.localStorage.getItem(POOL_KEY)); } catch { return undefined; } },
    save(pool) { try { globalThis.localStorage.setItem(POOL_KEY, String(pool)); } catch { /* Not kept. */ } },
  },
};

const isOwnFile = (path: string) => path.toLowerCase().endsWith(HEXSOUND_EXTENSION);
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const nothing = { sounds: [], openId: undefined, file: undefined, built: undefined, buildProblem: undefined, original: "here", failures: [] } as const;

/** The open sound. */
export const openSound = (state: DeskState) => state.sounds.find((sound) => sound.id === state.openId);
/** Whether the conversion controls work: they need the original, and not a sound that was edited by hand. */
export const canRefit = (state: DeskState, sound: Sound) => Boolean(state.file?.files) && !sound.edit.hand;
/** The drums of a kit, as far as they are known. */
export function drumsIn(sound: Sound): readonly Drum[] | undefined {
  const drums = sound.fitted ? sound.fitted.result.kit?.drums : sound.stored && drumsOf(sound.stored.patch);
  return drums && distinctDrums(drums);
}
export const isKit = (sound: Sound) => Boolean(sound.drums || drumsIn(sound));
/** The sound of the HexBoard's library that sending this one updates. */
export const updatedSound = (state: DeskState, sound: Sound) =>
  sound.link && state.board?.library?.find(({ objectIdHex }) => objectIdHex === sound.link!.objectIdHex);
/** Where a sound goes on the HexBoard. */
export const folderOf = (state: DeskState, sound: Sound) => sound.folder ?? state.folder;
const sendName = (sound: Sound) => soundName(sound.edit.name) || soundName(sound.title) || "Sound";
const toSend = (state: DeskState, sound: Sound): SoundToSend =>
  ({ id: sound.id, name: sendName(sound), folder: folderOf(state, sound), updates: sound.link?.objectIdHex });
/** Where the ticked sounds go, as far as that is known before they are sent, and why they do not fit. */
export function tickedPlan(state: DeskState): { folders: string[]; problem?: string } {
  const plan = planSend(state.sounds.filter(({ ticked }) => ticked).map((sound) => toSend(state, sound)), state.board?.library ?? [], "ask");
  return { folders: [...new Set(plan.sounds.map(({ folder }) => folder))], problem: plan.problem };
}
/** Whether a sound has changes that are only here. */
export const isUnsent = ({ unsent, detailed }: Sound) => unsent || Boolean(detailed && detailed.patch !== detailed.opened);
/** Amp envelope stages of a sound that the player handed to the controls. */
const handedBack = ({ saved, edit }: Sound) => (saved?.settings.envelopeOverride ?? 0) & ~edit.envelopeOverride;

/**
 * The work of the Classic sampler screen, apart from how it looks: an open file
 * with its sounds, what was done to each of them, their conversion, and sending
 * them. It outlives the screen, so leaving the screen or connecting a board loses
 * nothing.
 */
export class SamplerDesk {
  private state: DeskState = { ...nothing, folder: "Sampler" };
  private readonly listeners = new Set<() => void>();
  private readonly tools: Tools;
  private board?: Board;
  private converter?: Converter;
  /** Resolves when the converter has read the open file. */
  private ready?: Promise<OpenedSource>;
  /** The original of the open HexBoard sound as this browser kept it, also when the sound has changed since. */
  private kept?: SourceEntry;
  /** Counts what was put on the desk, and what was read for it. Work that began under an older number has no place to go. */
  private opened = 0;
  private reads = 0;
  private reading?: Promise<OpenedSource>;
  private sendingEnds?: Promise<void>;
  private waitingToOpen = 0;
  private lastSent?: string;
  private builtFrom: unknown[] = [];
  private refitTimer?: ReturnType<typeof setTimeout>;
  private answer?: (choice: "replace" | "keep" | undefined) => void;
  private readonly fits = new Map<number, { key: string; priority: Priority; result: Promise<Converted> }>();

  constructor(tools: Partial<Tools> = {}) {
    this.tools = { ...browserTools, ...tools };
    const pool = this.tools.lastPool.load();
    if (pool && pool >= compactLimits.pcmBytes && pool <= compactLimits.maxPcmBytes) this.lastPool = pool;
  }

  // Bound, for useSyncExternalStore.
  readonly getState = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private set(change: Partial<DeskState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
  private setSound(id: number, change: Partial<Sound>) {
    this.set({ sounds: this.state.sounds.map((sound) => (sound.id === id ? { ...sound, ...change } : sound)) });
  }
  private sound(id: number) { return this.state.sounds.find((sound) => sound.id === id); }
  say(text: string, kind: "info" | "done" | "error" = "info") { this.set({ message: { text, kind } }); }
  clearMessage() { this.set({ message: undefined }); }
  /** Good news is old news once the player goes on. */
  private moveOn() { if (this.state.message && this.state.message.kind !== "error") this.clearMessage(); }
  get hasUnsent() { return this.state.sounds.some(isUnsent); }

  // ---- The HexBoard ----

  /** Follows the connected HexBoard, or none. */
  connect(board: Board | undefined) {
    this.board = board;
    this.set({ board: board && {} });
    if (!board) { this.follow(); return; }
    void (async () => {
      const current = () => this.board === board;
      for (let pool; current() && !pool;) {
        try { pool = await board.pool(); }
        catch { await new Promise((resolve) => setTimeout(resolve, 1000)); continue; }
        if (!current()) return;
        this.lastPool = pool;
        this.tools.lastPool.save(pool);
        this.set({ board: { ...this.state.board, pool } });
        this.follow();
      }
      await this.lookAtLibrary();
    })();
  }
  /** Shows what the HexBoard has now. */
  private async lookAtLibrary() {
    const { board } = this;
    if (!board) return;
    try {
      const library = await this.readLibrary(board);
      if (this.board === board && !this.state.sending) this.followNames(library);
    } catch { /* Read again before sending. */ }
  }
  /** Takes over the names and folders that sent sounds were given in the Library. */
  private followNames(library: readonly BoardSound[]) {
    for (const sound of this.state.sounds) {
      const there = library.find(({ objectIdHex }) => objectIdHex === sound.link?.objectIdHex);
      if (there && (there.name !== sound.link!.name || there.folder !== sound.link!.folder)) this.setSound(sound.id, this.renamed(sound, there));
    }
  }
  /** A sound that has another name or folder on the HexBoard now. One that the player chose here stays. */
  private renamed(sound: Sound, { name, folder }: Pick<BoardSound, "name" | "folder">) {
    const was = sound.link!;
    const follow = <Named extends { name: string }>(named: Named): Named => (named.name === was.name ? { ...named, name } : named);
    const place = folderOf(this.state, sound);
    return {
      link: { ...was, name, folder }, edit: follow(sound.edit), folder: place === was.folder ? folder : place,
      clean: sound.clean && follow({ ...sound.clean, folder: sound.clean.folder === was.folder ? folder : sound.clean.folder }),
    };
  }
  private async readLibrary(board: Board): Promise<readonly BoardSound[]> {
    const library = await board.library();
    if (this.board === board) this.set({ board: { ...this.state.board, library } });
    return library;
  }
  /** Sample bytes to fit sounds into; undefined while a connected HexBoard has not said yet. */
  get pool(): number | undefined { return this.state.board ? this.state.board.pool : this.lastPool; }
  /** Without a HexBoard, sounds are made for the one that was connected last, or to fit any. */
  private lastPool: number = compactLimits.pcmBytes;

  // ---- Files ----

  /** An empty desk, or the file that is open. */
  async startNew() {
    if (this.holds()) {
      this.set({ failures: [], message: undefined });
      return this.lookAtLibrary();
    }
    if (!this.state.sending || await this.afterSending()) this.reset({});
  }
  /** Waits until nothing is being sent, because a sent sound is written back to its place on the desk. false: something else
   *  is to be opened by now. */
  private async afterSending(): Promise<boolean> {
    const turn = ++this.waitingToOpen;
    await this.sendingEnds;
    return turn === this.waitingToOpen;
  }
  private reset(change: Partial<DeskState>): number {
    clearTimeout(this.refitTimer);
    this.answer?.(undefined);
    this.fits.clear();
    this.kept = undefined;
    this.reads++;
    this.set({ ...nothing, opening: undefined, message: undefined, ...change });
    return ++this.opened;
  }

  /** Opens files the player chose. What was open stays until they have been read. */
  async openFiles(chosen: readonly SourceFile[]) {
    if (!chosen.length || this.state.sending) return;
    const own = chosen.filter(({ path }) => isOwnFile(path)), soundFonts = chosen.filter(({ path }) => isSoundFont(path));
    const files = soundFonts.length ? soundFonts.slice(0, 1) : chosen;
    if (own.length) await this.openSoundFile(own[0].file);
    else {
      const opened = await this.read(files);
      if (!opened) return;
      this.reset(this.fileState(opened, files));
      this.open(opened.sounds[0].id);
    }
    const others = (own.length || soundFonts.length) - 1;
    if (others > 0 && this.state.message?.kind !== "error") {
      this.say(`Opened “${this.state.file!.name}”. Open the other ${own.length ? count(others, "sound file") : count(others, "SoundFont")} one at a time.`);
    }
  }
  /** Has the converter read files. undefined: it could not, and the player knows, or something else was opened meanwhile. */
  private async read(files: readonly SourceFile[]): Promise<OpenedSource | undefined> {
    const turn = ++this.reads;
    const first = files[0].path.split("/")[0];
    this.set({ opening: files.length > 1 && !files[0].path.includes("/") ? `${files.length} files` : first, message: undefined });
    this.converter ??= this.tools.converter();
    const reading = this.reading = this.converter.open(files);
    try {
      const opened = await reading;
      if (turn !== this.reads) return undefined;
      this.ready = reading;
      this.set({ opening: undefined });
      return opened;
    } catch (error) {
      if (turn !== this.reads) return undefined;
      this.set({ opening: undefined });
      if (error instanceof Cancelled) return undefined;
      this.say(errorText(error), "error");
      this.follow(); // The file that was open still is.
      return undefined;
    } finally { if (this.reading === reading) this.reading = undefined; }
  }
  private fileState(opened: OpenedSource, files: readonly SourceFile[]): Partial<DeskState> {
    const recordings = files.every(({ path }) => /\.wav$/i.test(path));
    const folder = recordings ? "Sampler" : folderName(opened.name);
    return {
      file: { name: opened.name, files },
      folder,
      original: "here",
      sounds: opened.sounds.map(({ id, name, drums, place }) => {
        const edit = newEdit(soundName(name) || `Sound ${id + 1}`);
        return { id, title: name, drums, place, ticked: false, edit, history: emptyHistory, fitting: false, clean: { ...edit, folder }, unsent: false };
      }),
    };
  }

  /** Opens a `.hexsound` file as a new sound. */
  private async openSoundFile(file: File) {
    try {
      const { presetBody, instrument } = decodeHexSound(new Uint8Array(await file.arrayBuffer()));
      const { name, folderPath } = hexSoundTitle(presetBody);
      const sound = this.storedSound({ name, folderPath: decodeDeviceFolderPath(folderPath), presetBody, instrument });
      this.reset({ file: { name: file.name }, folder: decodeDeviceFolderPath(folderPath), sounds: [{ ...sound, link: undefined }], openId: 0, original: "missing" }); // It keeps its settings, not its identity.
      this.follow();
    } catch (error) { this.say(`“${file.name}” could not be read. ${errorText(error)}.`, "error"); }
  }
  private storedSound({ name, folderPath, presetBody, instrument }: SamplerSoundTarget): Sound {
    const settings = readSoundBody(presetBody);
    this.lastPool = Math.max(this.lastPool, instrumentPcmBytes(instrument)); // It came from a HexBoard with room for it.
    const stored = { bytes: instrument, patch: readCompactPatch(instrument) };
    const edit = { ...newEdit(name), envelopeOverride: settings.envelopeOverride };
    return {
      id: 0, title: instrumentNameFromHbc(instrument) || name, drums: false, ticked: false, fitting: false, unsent: false, history: emptyHistory, stored,
      edit, clean: { ...edit, folder: folderPath }, folder: folderPath, saved: { settings, body: presetBody },
      link: { objectIdHex: settings.objectIdHex, name, folder: folderPath, checksum: checksumOf(instrument) },
    };
  }

  private sameSound(objectIdHex: string, checksum: string) {
    return this.state.sounds.find(({ link }) => link?.objectIdHex === objectIdHex && link.checksum === checksum);
  }
  /** Whether a sound of the library is on the desk, as it was sent from here. Without one: whether a file to make new
   *  sounds from is. Opening it then takes nothing off the desk. */
  holds(target?: SamplerSoundTarget): boolean {
    if (!target) return Boolean(this.state.file?.files);
    try { return Boolean(this.sameSound(readSoundBody(target.presetBody).objectIdHex, checksumOf(target.instrument))); }
    catch { return false; }
  }
  /** Opens a sound of the HexBoard for editing, with its original when this browser kept it. */
  async openTarget(target: SamplerSoundTarget) {
    if (this.state.sending && !await this.afterSending()) return;
    let sound: Sound;
    try { sound = this.storedSound(target); }
    catch (error) { this.reset({}); this.say(`“${target.name}” could not be opened. ${errorText(error)}.`, "error"); return; }
    const link = sound.link!;
    const here = this.sameSound(link.objectIdHex, link.checksum);
    // Left and come back: everything done to it is still here. Without its original there may be one to find by now.
    if (here && (this.state.file?.files || isUnsent(here))) {
      const { envelopeOverride } = sound.edit;
      const now = this.renamed(here, link);
      this.setSound(here.id, {
        ...now, saved: sound.saved,
        edit: { ...now.edit, envelopeOverride: envelopeOverride & ~handedBack(here) },
        clean: now.clean && { ...now.clean, envelopeOverride },
      });
      this.open(here.id);
      return;
    }
    const turn = this.reset({ file: { name: target.name }, folder: target.folderPath, sounds: [sound], openId: 0, original: "opening" });
    this.follow();
    const entry = await this.tools.store.load(link.objectIdHex);
    if (turn !== this.opened) return;
    this.kept = entry;
    if (!entry) return this.set({ original: "missing" });
    if (!sourceMatches(entry, soundFile({ instrument: target.instrument, name: target.name, folder: target.folderPath }))) return this.set({ original: "changed" });
    const opened = await this.read(entry.files);
    if (turn !== this.opened) return;
    if (!opened?.sounds.some(({ id }) => id === entry.soundId)) return this.set({ original: "missing" });
    const now = this.sound(sound.id)!; // Its name and folder may have been changed by now.
    const edit: Edit = entry.handEdited
      ? { ...now.edit, fit: entry.fit, hand: sound.stored!.patch }
      : { ...now.edit, fit: entry.fit, settings: { ...neutral, ...entry.settings }, fixes: entry.fixes };
    this.relink(opened, entry.files, Number(entry.soundId), { ...now, edit, clean: { ...edit, name: link.name, folder: link.folder } });
  }
  /** Puts a HexBoard sound in its place among the sounds of its original. */
  private relink(opened: OpenedSource, files: readonly SourceFile[], id: number, sound: Sound) {
    const state = this.fileState(opened, files);
    const { edit, history, link, saved, stored, clean, unsent } = sound;
    const folder = folderOf(this.state, sound);
    this.reset({
      ...state, folder,
      sounds: state.sounds!.map((other) => (other.id === id ? { ...other, edit, history, link, saved, stored, clean, unsent, folder } : other)),
    });
    this.open(id);
  }
  /** The original that this browser kept for a sound that was changed elsewhere since. */
  get keptFiles() { return this.kept?.files; }
  /** Opens the original of the open HexBoard sound, which stays the sound that is updated. */
  async openOriginal(files: readonly SourceFile[]) {
    const kept = this.kept;
    if (!openSound(this.state) || !files.length || this.state.sending) return;
    const opened = await this.read(files);
    const sound = openSound(this.state);
    if (!opened || !sound) return;
    // The HexBoard has the name that the sound had in its file, as far as its format can hold it.
    const title = (name: string) => instrumentName(name).trim().toLowerCase();
    const named = opened.sounds.filter(({ name }) => title(name) === title(sound.title));
    const match = (files === kept?.files && opened.sounds.find(({ id }) => id === kept.soundId))
      || (named.length === 1 ? named[0] : undefined)
      || (opened.sounds.length === 1 ? opened.sounds[0] : undefined);
    if (match) {
      // The HexBoard's recordings already have the changes, and the original does not.
      const edit = { ...newEdit(sound.edit.name), envelopeOverride: sound.edit.envelopeOverride };
      const clean = sound.unsent ? undefined : { ...edit, folder: folderOf(this.state, sound) };
      this.relink(opened, files, match.id, { ...sound, stored: undefined, history: emptyHistory, edit, clean });
      this.say(`Opened the original of “${sound.edit.name}”. Its controls start fresh.`);
      return;
    }
    this.reset(this.fileState(opened, files));
    this.open(opened.sounds[0].id);
    this.say(`This file has ${named.length ? "more than one" : "no"} sound called “${sound.title}”. Choose one; it will be sent as a new sound.`);
  }

  /** Frees the converter's memory while the screen is closed. It reads the file again when needed. */
  rest() {
    clearTimeout(this.refitTimer);
    this.answer?.(undefined);
    this.converter?.dispose();
    this.converter = undefined;
    this.ready = undefined;
    this.fits.clear();
  }

  // ---- Sounds ----

  open(id: number) {
    if (!this.sound(id)) return;
    this.moveOn();
    this.set({ openId: id, ...(id === this.state.openId ? {} : { built: undefined, buildProblem: undefined }) });
    this.follow();
  }
  tick(ids: readonly number[], ticked: boolean) {
    this.set({ sounds: this.state.sounds.map((sound) => (ids.includes(sound.id) ? { ...sound, ticked } : sound)) });
    for (const id of ids) {
      if (ticked) void this.fit(id, "ticked").catch(() => {}); // Ready sooner when it is sent.
      else if (id !== this.state.openId && !this.state.sending) this.cancel(id);
    }
  }
  private cancel(id: number) {
    this.fits.delete(id);
    this.converter?.cancel(id);
  }

  /** Changes the open sound. tag: what is being changed, for Undo. */
  change(change: Partial<Editable>, tag: string) {
    const sound = openSound(this.state);
    if (!sound) return;
    this.moveOn();
    const { folder, ...edit } = change;
    this.setSound(sound.id, {
      edit: { ...sound.edit, ...edit },
      history: remember(sound.history, { ...sound.edit, folder: folderOf(this.state, sound) }, change, tag, Date.now()),
    });
    if (folder !== undefined) this.setFolder(sound, folder);
    this.compare(sound.id);
    this.follow();
  }
  /** Notes whether a sound has changes that are only here. */
  private compare(id: number) {
    const sound = this.sound(id)!;
    this.setSound(id, { unsent: !sound.clean || !sameEdit(sound.clean, { ...sound.edit, folder: folderOf(this.state, sound) }) });
  }
  /** A sound that is on the HexBoard has a folder of its own. The others share one. */
  private setFolder({ id, folder: own }: Sound, folder: string) {
    if (own === undefined) this.set({ folder }); else this.setSound(id, { folder });
  }
  step(direction: "undo" | "redo") {
    const sound = openSound(this.state);
    const step = sound && stepBack(sound.history, { ...sound.edit, folder: folderOf(this.state, sound) }, direction);
    if (!step) return;
    const { folder, ...edit } = step.values;
    this.setSound(sound.id, { edit: { ...sound.edit, ...edit }, history: step.history });
    if (folder !== undefined) this.setFolder(sound, folder);
    this.compare(sound.id);
    this.follow();
  }
  resetControls() { this.change({ settings: neutral, fixes: [], fit: {} }, "reset"); }
  /** Opens Detailed editing on the sound as it is now, with its controls applied. */
  async openDetailed() {
    const open = openSound(this.state);
    if (!open) return;
    try {
      const { sound, built } = await this.finished(open.id);
      const patch = { ...built.patch, name: sound.edit.name };
      this.setSound(open.id, { detailed: { opened: patch, patch, history: [], redo: [] } });
    } catch (error) { if (!(error instanceof Cancelled)) this.say(errorText(error), "error"); }
  }
  /** Remembers detailed edits as they are made, so that leaving the screen does not lose them. */
  keepDetailed(id: number, detailed: DetailedWork) { if (this.sound(id)?.detailed) this.setSound(id, { detailed }); }
  /** Ends Detailed editing of the open sound. hand: what it made, if anything changed. */
  closeDetailed(hand?: Patch) {
    const sound = openSound(this.state);
    if (sound) this.setSound(sound.id, { detailed: undefined });
    if (hand) this.takeHandEdits(hand);
  }
  takeHandEdits(hand: Patch) { this.change({ hand, settings: neutral, fixes: [] }, "detailed editing"); }
  startOver() { this.change({ hand: undefined, settings: neutral, fixes: [] }, "start over"); }

  // ---- Conversion ----

  private fitKey({ edit }: Sound) { return JSON.stringify([this.pool, edit.fit]); }
  /** Keeps the conversion and the playable version of the open sound up to date with its settings. */
  private follow() {
    clearTimeout(this.refitTimer);
    const sound = openSound(this.state);
    if (!sound) return;
    void this.rebuild();
    if (!canRefit(this.state, sound) || sound.fitted?.key === this.fitKey(sound) || !this.pool) return;
    const convert = () => { void this.fit(sound.id, "open").catch(() => {}); };
    if (sound.fitted) this.refitTimer = setTimeout(convert, this.tools.patience);
    else convert();
  }
  /** Converts a sound for its present settings, once. */
  private async fit(id: number, priority: Priority): Promise<Converted> {
    for (;;) {
      const sound = this.sound(id);
      const pool = this.pool;
      const files = this.state.file?.files;
      if (!sound || !files) throw new Cancelled();
      if (!pool) throw Error("Waiting for your HexBoard.");
      const key = this.fitKey(sound);
      if (sound.fitted?.key === key) {
        if (sound.fitting) this.setSound(id, { fitting: false }); // A change was taken back while it was converted.
        return sound.fitted.result;
      }
      const turn = this.opened;
      let running = this.fits.get(id);
      if (running?.key !== key || (priority === "open" && running.priority !== "open")) {
        running = { key, priority, result: this.convert(id, { pool, ...sound.edit.fit }, files, priority) };
        this.fits.set(id, running);
        this.setSound(id, { fitting: true, problem: undefined });
      }
      try {
        const result = await running.result;
        if (turn !== this.opened) throw new Cancelled();
        const now = this.sound(id);
        if (!now) throw new Cancelled();
        if (this.fits.get(id) === running) this.fits.delete(id);
        if (this.fitKey(now) !== key) continue; // Changed meanwhile.
        if (now.fitted?.key !== key || now.fitting) this.setSound(id, { fitted: { key, result }, fitting: false });
        if (id === this.state.openId) void this.rebuild();
        return result;
      } catch (error) {
        if (this.fits.get(id) === running) this.fits.delete(id);
        if (error instanceof Replaced && turn === this.opened) continue; // The newer request may be the one wanted now.
        if (turn === this.opened && !this.fits.has(id)) {
          this.setSound(id, { fitting: false, ...(error instanceof Cancelled ? {} : { problem: errorText(error) }) });
        }
        if (error instanceof WorkerStopped) this.ready = undefined;
        throw error;
      }
    }
  }
  private async convert(id: number, options: Parameters<Converter["convert"]>[1], files: readonly SourceFile[], priority: Priority) {
    const turn = this.opened;
    // To read this file again now would stop the one that is being read.
    if (!this.ready) await this.reading?.catch(() => {});
    if (turn !== this.opened) throw new Cancelled();
    this.converter ??= this.tools.converter();
    const ready = this.ready ??= this.converter.open(files);
    try { await ready; }
    catch (error) { if (this.ready === ready) this.ready = undefined; throw error; }
    return this.converter.convert(id, options, { priority });
  }

  /** What a sound is now: its conversion, or the HexBoard's version, with the controls and fixes applied. */
  private async build(sound: Sound): Promise<Built | undefined> {
    const { edit, fitted, stored, title } = sound;
    const base = edit.hand ? { patch: edit.hand, bytes: undefined } : fitted?.result ?? stored;
    const { pool } = this;
    if (!base) return undefined;
    // Until the original is converted the HexBoard's version plays as it is: it already has the changes.
    const finished = base === stored && Boolean(this.state.file?.files);
    const asItIs = base.bytes && (finished || !isShaped(edit));
    if (!pool && !asItIs) return undefined; // What was built before is closer than a sound without the changes.
    if (asItIs && (!pool || instrumentPcmBytes(base.bytes) <= pool)) return { patch: base.patch, bytes: base.bytes };
    const patch = finished ? base.patch : shape(applyFixes(base.patch, activeFixes(base.patch, edit.fixes)), edit.settings);
    try {
      const prepared = await prepareCompactPatch({ ...patch, name: base.patch.name || title }, undefined, pool);
      return { patch: prepared.auditionPatch!, bytes: prepared.bytes };
    } catch {
      // Conversions always fit. What does not was made for a HexBoard with more memory.
      if (!edit.hand) throw Error("This sound is too large for this HexBoard. Open its original file, and Sync makes it fit.");
      throw Error(`Your detailed edits are too large for this HexBoard. ${this.state.file?.files ? "Start over from the original" : "Undo them"}, or connect the other HexBoard.`);
    }
  }
  /** A sound with its last changes converted and applied, ready to leave the desk. */
  private async finished(id: number): Promise<{ sound: Sound; built: Built }> {
    const before = this.sound(id);
    if (!this.pool) throw Error("Waiting for your HexBoard."); // Nothing leaves without the changes.
    if (before && canRefit(this.state, before)) {
      const { silent } = await this.fit(id, id === this.state.openId ? "open" : "ticked");
      if (silent) throw Error("It has no audible recording.");
    }
    const sound = this.sound(id);
    const built = sound && await this.build(sound);
    if (!sound || !built) throw new Cancelled();
    return { sound, built };
  }
  /** Builds the open sound again when something changed that can be heard. */
  private async rebuild() {
    const sound = openSound(this.state);
    if (!sound) return;
    const { edit, fitted, stored } = sound;
    const parts = [this.pool, this.state.file?.files, stored, fitted, edit.hand, edit.settings, edit.fixes];
    if (this.state.built && parts.every((part, i) => part === this.builtFrom[i])) return;
    this.builtFrom = parts;
    const current = () => this.builtFrom === parts && this.state.openId === sound.id;
    try {
      const built = await this.build(sound);
      if (!current() || !built) return;
      if (built.bytes !== this.state.built?.bytes || this.state.buildProblem) this.set({ built, buildProblem: undefined });
    } catch (error) { if (current()) this.set({ built: undefined, buildProblem: errorText(error) }); }
  }
  /** What the sound's own settings on the HexBoard do to it, for the preview. */
  presetOf({ saved, edit, title }: Sound): BoardPreset | undefined { return saved && boardPreset(saved.settings, edit.envelopeOverride, title); }

  // ---- Sending ----

  /** Sends the open sound. asNew: as another sound, next to the one it would update. */
  async sendOpen({ asNew = false } = {}) {
    const sound = openSound(this.state);
    if (!sound) return;
    await this.send([sound.id], asNew);
  }
  sendTicked() { return this.send(this.state.sounds.filter((sound) => sound.ticked).map(({ id }) => id)); }
  stop() { if (this.state.sending) this.set({ sending: { ...this.state.sending, stopping: true } }); }
  /** Answers the question about names the HexBoard already has. undefined: send nothing. */
  choose(choice: "replace" | "keep" | undefined) { this.answer?.(choice); }

  private async send(ids: readonly number[], asNew = false) {
    const { board, state } = this;
    // A file that is being read is about to take the place of these sounds.
    if (!board || !ids.length || state.sending || state.opening !== undefined || state.original === "opening") return;
    await (this.sendingEnds = this.sendAll(board, ids, asNew));
  }
  private async sendAll(board: Board, ids: readonly number[], asNew: boolean) {
    this.set({ sending: { done: 0, total: ids.length, name: sendName(this.sound(ids[0])!), part: 0, stopping: false }, failures: [], message: undefined });
    try {
      // The HexBoard itself can save and delete sounds, so its library is read every time.
      const library = await this.readLibrary(board);
      this.followNames(library);
      // What the player calls them from here on is for the next time.
      const named = new Map(ids.map((id) => {
        const sound = this.sound(id)!;
        return [id, { name: sound.edit.name, folder: folderOf(this.state, sound) }];
      }));
      const plan = await this.plan(ids, library, asNew);
      if (plan) await this.sendPlanned(board, plan, named, asNew);
    } catch (error) { this.say(boardProblem(error), "error"); }
    finally { this.set({ sending: undefined }); }
  }
  /** Settles names and places with the player. undefined: nothing is to be sent. */
  private async plan(ids: readonly number[], library: readonly BoardSound[], asNew: boolean): Promise<PlannedSound[] | undefined> {
    const sounds = ids.map((id) => {
      const sound = this.sound(id)!;
      const wanted = toSend(this.state, sound);
      if (!asNew) return wanted;
      const taken = library.filter(({ folder }) => folder.toLowerCase() === wanted.folder.toLowerCase()).map(({ name }) => name);
      return { ...wanted, name: uniqueName(wanted.name, [...taken, ...(sound.link ? [sound.link.name] : [])]), updates: undefined };
    });
    let plan = planSend(sounds, library, "ask");
    if (!plan.problem && plan.sameNames.length) {
      const choice = await new Promise<"replace" | "keep" | undefined>((resolve) => {
        this.answer = resolve;
        this.set({ question: plan.sameNames });
      });
      this.answer = undefined;
      this.set({ question: undefined });
      if (!choice) return undefined;
      plan = planSend(sounds, library, choice);
    }
    if (!plan.problem) return plan.sounds;
    this.say(`Nothing was sent. ${plan.problem}`, "error");
    return undefined;
  }

  /** named: what the player called each sound when the places were planned. */
  private async sendPlanned(board: Board, plan: readonly PlannedSound[], named: ReadonlyMap<number, { name: string; folder: string }>, asNew: boolean) {
    const failures: DeskState["failures"][number][] = [];
    let done = 0;
    let kept = true;
    let unanswered = 0;
    let full = false;
    for (const { id } of plan) void this.fit(id, "ticked").catch(() => {});
    for (const [i, place] of plan.entries()) {
      if (this.state.sending!.stopping || this.board !== board || unanswered > 1) break;
      const part = (value: number) => this.set({ sending: { ...this.state.sending!, done: i, name: place.name, part: value } });
      part(0);
      try {
        kept = await this.sendOne(board, place, named.get(place.id)!, { asNew, play: i === plan.length - 1, progress: part }) && kept;
        done++;
        unanswered = 0;
      } catch (error) {
        if (error instanceof Cancelled) break; // The screen was closed.
        if (plan.length > 1 && error instanceof PresetSyncRefusal && error.errorCode === ErrorCode.StorageFull) {
          full = true; // It would refuse the others too, after receiving each of them whole.
          break;
        }
        if (/timed out/i.test(errorText(error))) unanswered++;
        failures.push({ id: place.id, name: place.name, reason: this.board === board ? boardProblem(error) : "The HexBoard was disconnected." });
      }
    }
    this.set({ failures });
    const folders = [...new Set(plan.map(({ folder }) => folder))].map(folderLabel);
    const left = plan.length - done;
    if (!left) {
      const text = plan.length === 1 ? `“${plan[0].name}” is on your HexBoard and ready to play.`
        : `${done} sounds are on your HexBoard, in ${folders.join(" and ")}.`;
      this.say(kept ? text : `${text} This browser could not keep the original, so later you can only edit the HexBoard's version.`, "done");
    } else if (full) this.say(`Your HexBoard is full. ${done} of ${plan.length} sounds were sent. Delete some in the Library, then send the rest. They are still ticked.`, "error");
    else if (plan.length === 1) this.say(failures.length ? `“${plan[0].name}” was not sent. ${failures[0].reason}` : "Nothing was sent.", failures.length ? "error" : "info");
    else {
      this.say(`${done} of ${plan.length} sounds were sent. ${left === 1 ? "The other one is" : `The other ${left} are`} still ticked.`, failures.length || this.board !== board ? "error" : "info");
    }
  }

  /** Sends one sound. false: this browser could not keep its original. */
  private async sendOne(board: Board, place: PlannedSound, named: { name: string; folder: string }, { asNew, play, progress }: { asNew: boolean; play: boolean; progress(part: number): void }): Promise<boolean> {
    const files = this.state.file?.files;
    const { sound, built } = await this.finished(place.id);
    const { edit, link } = sound;
    const file = this.fileFor(sound, built, place, asNew, await this.settingsNow(board, sound));
    await board.send(file, { play, progress });

    const { presetBody: body } = decodeHexSound(file);
    const settings = readSoundBody(body);
    const { objectIdHex } = settings;
    const library = (this.state.board?.library ?? []).filter((other) => other.objectIdHex !== objectIdHex);
    const checksum = soundChecksum(file);
    if (this.board === board) {
      const onBoard: BoardSound = { objectIdHex, name: place.name, folder: place.folder };
      this.set({ board: { ...this.state.board, library: [...library, onBoard], ...(play ? { playing: checksum } : {}) } });
    }
    this.lastSent = objectIdHex;
    // A sound whose place this one took is not on the HexBoard any more.
    for (const other of this.state.sounds) {
      if (other.id !== place.id && other.link?.objectIdHex === objectIdHex) this.setSound(other.id, { link: undefined, clean: undefined, unsent: true });
    }
    const now = this.sound(place.id)!;
    const folderNow = folderOf(this.state, now);
    this.setSound(place.id, {
      ticked: false, link: { objectIdHex, name: place.name, folder: place.folder, checksum }, saved: { settings, body },
      clean: { ...edit, name: place.name, folder: place.folder },
      // The name and folder it got on the HexBoard, unless the player chose others meanwhile.
      folder: folderNow === named.folder ? place.folder : folderNow,
      edit: now.edit.name === named.name ? { ...now.edit, name: place.name } : now.edit,
    });
    this.compare(place.id);
    if (!files) {
      // An original that could not be opened now stays. One of a sound whose place this one took does not belong to it.
      if (link?.objectIdHex !== objectIdHex) void this.tools.store.remove(objectIdHex);
      return true;
    }
    return this.tools.store.save(objectIdHex, {
      files: [...files], soundId: place.id, fit: edit.fit, settings: edit.settings, fixes: edit.fixes, checksum, ...(edit.hand ? { handEdited: true } : {}),
    });
  }
  /** The sound of the HexBoard that was sent last since this was asked before. */
  takeLastSent(): string | undefined {
    const sent = this.lastSent;
    this.lastSent = undefined;
    return sent;
  }

  /** The settings that a sound keeps when its samples change, such as Drive, as they are on the HexBoard now. */
  private async settingsNow(board: Board, { link, saved }: Sound): Promise<Uint8Array | undefined> {
    if (link) {
      // A handle is a place in the library, and a sound that is sent or deleted moves those behind it. So it is looked up
      // right before it is used, and what comes back has to say that it is this sound.
      const handle = (await this.readLibrary(board)).find(({ objectIdHex }) => objectIdHex === link.objectIdHex)?.handle;
      const body = handle === undefined ? undefined : await board.settings(handle);
      if (body && readSoundBody(body).objectIdHex === link.objectIdHex) return body;
    }
    return saved?.body;
  }
  private fileFor(sound: Sound, built: Built, { name, folder, replaces }: Omit<PlannedSound, "id">, asNew: boolean, body?: Uint8Array): Uint8Array {
    const { link } = sound;
    const usedElsewhere = (id: string) => !replaces && Boolean(this.state.board?.library?.some(({ objectIdHex }) => objectIdHex === id));
    // Stages the player handed back to the controls here stay with them, also when the HexBoard's settings changed since.
    const envelopeOverride = body ? readSoundBody(body).envelopeOverride & ~handedBack(sound) : 0;
    const make = (objectIdHex?: string) => soundFile({ instrument: built.bytes, name, folder, objectIdHex, body, envelopeOverride });
    // Settings from elsewhere bring an identity along, which belongs to the sound they came from.
    const own = link && !asNew ? link.objectIdHex : body && freshObjectIdHex();
    const file = make(replaces?.objectIdHex ?? own);
    return usedElsewhere(objectIdOf(file)) ? make(freshObjectIdHex()) : file;
  }

  /** The open sound as a `.hexsound` file. */
  async saveFile(): Promise<{ name: string; bytes: Uint8Array } | undefined> {
    const open = openSound(this.state);
    if (!open) return undefined;
    try {
      const { sound, built } = await this.finished(open.id);
      const name = sendName(sound), folder = folderOf(this.state, sound);
      const bytes = this.fileFor(sound, built, { name, folder }, false, sound.saved?.body);
      if (this.sound(open.id) === sound) this.setSound(open.id, { clean: { ...sound.edit, folder }, unsent: false });
      return { name: `${name.replace(/[^\p{L}\p{N} ._-]/gu, "_")}${HEXSOUND_EXTENSION}`, bytes };
    } catch (error) {
      if (!(error instanceof Cancelled)) this.say(`“${sendName(open)}” was not saved. ${errorText(error)}`, "error");
      return undefined;
    }
  }
}

/** Identifies what a sound holds, as the store of originals does. */
export const checksumOf = (instrument: Uint8Array) => soundChecksum(soundFile({ instrument, name: "Sound", folder: "/" }));
/** The patch that the controls start from. */
export const basePatch = ({ edit, fitted, stored }: Sound): Patch | undefined => edit.hand ?? fitted?.result.patch ?? stored?.patch;
