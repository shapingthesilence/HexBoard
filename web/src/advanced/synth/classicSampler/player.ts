import { BoardPreview } from "../sampler/classic/BoardPreview.ts";
import type { BoardPreset } from "../sampler/classic/board.mjs";
import type { Patch } from "../sampler/prepare.mjs";
import { isSoundFont, type SourceFile, type SourceSound } from "../sampler/classic/openFiles.ts";

/** How loud PatchPreview plays a recording: at half its level, and its limiter adds a decibel. */
const PREVIEW_LEVEL = 0.57;

/** What plays a key: the HexBoard's version of the sound, or the original file. */
interface Voice {
  noteOn(key: number): Promise<void>;
  noteOff(key: number): void;
  allNotesOff(): void;
  setVolume(volume: number): void;
  close(): void;
}

/** The untouched file, played by the players that the sampler already has. Each loads when it is first needed. */
class OriginalVoice implements Voice {
  private volume = 0.6;
  private player?: Promise<Voice>;
  private open?: Voice;
  /** velocity: the strength that the conversion listened to. gain: what makes it as loud as the HexBoard's version. */
  constructor(private readonly files: readonly SourceFile[], private readonly sound: Pick<SourceSound, "id" | "name" | "drums" | "place">,
    private readonly velocity: number, private readonly gain: number) {}

  async noteOn(key: number) {
    this.player ??= this.sound.place ? this.soundFont() : this.recordings();
    try { this.open = await this.player; }
    catch (error) { this.player = undefined; throw error; }
    this.open.setVolume(this.volume);
    await this.open.noteOn(key);
  }
  noteOff(key: number) { this.open?.noteOff(key); }
  allNotesOff() { this.open?.allNotesOff(); }
  setVolume(volume: number) { this.volume = volume; this.open?.setVolume(volume); }
  close() { void this.player?.then((player) => player.close(), () => {}); }

  private async soundFont(): Promise<Voice> {
    const { SourceAudition } = await import("../sampler/sourceAudition.ts");
    const audition = new SourceAudition();
    const { id, name, drums, place } = this.sound;
    const preset = { id, name, drums, ...place! };
    await audition.load(await this.files.find(({ path }) => isSoundFont(path))!.file.arrayBuffer());
    let last: number | undefined; // It plays one note at a time.
    return {
      noteOn: (key) => { last = key; return audition.on(preset, key, this.velocity); },
      noteOff: (key) => { if (key === last) audition.off(); },
      allNotesOff: () => audition.off(),
      setVolume: (volume) => audition.setGain(volume * this.gain),
      close: () => audition.close(),
    };
  }
  private async recordings(): Promise<Voice> {
    const [{ openFiles }, { PatchPreview }] = await Promise.all([import("../sampler/classic/openFiles.ts"), import("../sampler/preview.ts")]);
    const source = await (await openFiles(this.files, { keepLayers: false })).load(this.sound.id);
    if (!("patch" in source)) throw Error("The original can't be played.");
    const preview = new PatchPreview();
    // Its volume ends at 1, which is too little for a faint recording.
    preview.setPatch({ ...source.patch, zones: source.patch.zones?.map((zone) => ({ ...zone, gain: (zone.gain ?? 1) * this.gain / PREVIEW_LEVEL })) });
    return {
      noteOn: (key) => preview.on(`key ${key}`, key, this.velocity),
      noteOff: (key) => preview.off(`key ${key}`),
      allNotesOff: () => preview.clear(),
      setVolume: (volume) => preview.setVolume(volume),
      close: () => preview.close(),
    };
  }
}

/** Plays keys from the screen, the computer keyboard and the HexBoard, which can hold the same one at the same time. */
export class SamplerPlayer {
  private readonly board = new BoardPreview();
  private original?: Voice;
  private voice: Voice = this.board;
  private volume = 0.6;
  /** Who holds which key. */
  private readonly held = new Map<string, number>();
  private auditionTimer?: ReturnType<typeof setTimeout>;
  constructor(private readonly onProblem: (error: unknown) => void) {}

  load(patch: Patch, preset?: BoardPreset) { this.board.load(patch, preset); }
  setOriginal(files: readonly SourceFile[], sound: ConstructorParameters<typeof OriginalVoice>[1], velocity: number, gain: number) {
    this.stop();
    this.original?.close();
    this.original = new OriginalVoice(files, sound, velocity, gain);
    this.original.setVolume(this.volume);
  }
  /** Chooses what the keys play. */
  use(original: boolean) {
    this.stop();
    this.voice = (original && this.original) || this.board;
  }
  setVolume(volume: number) {
    this.volume = volume;
    this.board.setVolume(volume);
    this.original?.setVolume(volume);
  }

  press(holder: string, key: number) {
    this.release(holder);
    this.held.set(holder, key);
    const { voice } = this;
    voice.noteOn(key).then(
      // The player may still have been loading when the key was let go.
      () => { if (voice === this.voice && !this.holds(key)) voice.noteOff(key); },
      (error) => { this.release(holder); this.onProblem(error); });
  }
  release(holder: string) {
    const key = this.held.get(holder);
    if (key === undefined) return;
    this.held.delete(holder);
    if (!this.holds(key)) this.voice.noteOff(key);
  }
  /** Plays a key for a moment, or until the player does something else. */
  audition(key: number, ms: number) {
    this.endAudition();
    this.press("audition", key);
    this.auditionTimer = setTimeout(() => this.release("audition"), ms);
  }
  endAudition() {
    clearTimeout(this.auditionTimer);
    this.release("audition");
  }
  stop() {
    clearTimeout(this.auditionTimer);
    this.held.clear();
    this.voice.allNotesOff();
  }
  close() {
    this.stop();
    this.board.close();
    this.original?.close();
  }
  private holds(key: number) { return [...this.held.values()].includes(key); }
}
