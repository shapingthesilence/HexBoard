import type { Patch } from "../prepare.mjs";
import { boardInstrument, boardRate, type BoardInstrument, type BoardPreset } from "./board.mjs";
// "worker" has Vite bundle the processor with board.mjs into one file, and "url"
// gives its address under the site's base path, for addModule to load.
import workletUrl from "./board.worklet.ts?worker&url";

export type BoardMessage =
  | { type: "load"; instrument: BoardInstrument }
  | { type: "noteOn" | "noteOff"; key: number }
  | { type: "allNotesOff" };

/**
 * Plays a Classic sampler sound in the browser as a HexBoard Classic plays it,
 * at the board's full volume.
 */
export class BoardPreview {
  private context?: AudioContext;
  private output?: GainNode;
  private node?: AudioWorkletNode;
  private opening?: Promise<void>;
  private instrument?: BoardInstrument;
  private waiting: BoardMessage[] = []; // Keys played while the audio opens.
  private volume = .6;

  /**
   * Later notes play this sound: a patch as the board stores it, from
   * readCompactPatch or prepareCompactPatch's auditionPatch. Notes already
   * sounding finish as they started, so a change never cuts them off. Call
   * allNotesOff() first when opening a different sound.
   */
  load(patch: Patch, preset?: BoardPreset): void {
    this.instrument = boardInstrument(patch, preset);
    this.node?.port.postMessage({ type: "load", instrument: this.instrument } satisfies BoardMessage);
    // Open the audio now so that the first key answers at once. If that fails,
    // noteOn() tries again and reports it.
    this.open().catch(() => {});
  }

  /** key: a MIDI note number, which may have a fraction. Call it from the click or key press itself. */
  async noteOn(key: number): Promise<void> {
    const opening = this.open();
    this.send({ type: "noteOn", key });
    // Browsers keep audio paused until the user does something on the page.
    if (this.context?.state !== "running") this.context?.resume().catch(() => {});
    await opening;
  }

  noteOff(key: number): void { this.send({ type: "noteOff", key }); }

  allNotesOff(): void {
    this.waiting = [];
    this.node?.port.postMessage({ type: "allNotesOff" } satisfies BoardMessage);
  }

  /** 0 to 1. At 1 the loudest chord reaches full scale, and a single full note about 0.37 of it. */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.context) this.output?.gain.setTargetAtTime(this.volume, this.context.currentTime, .01);
  }

  /** Stops the sound and frees the audio. Playing a note opens it again. */
  close(): void {
    const { context } = this;
    this.node?.disconnect();
    this.context = this.output = this.node = this.opening = undefined;
    this.waiting = [];
    context?.close().catch(() => {});
  }

  private send(message: BoardMessage): void {
    if (this.node) this.node.port.postMessage(message);
    else if (this.opening) this.waiting.push(message);
  }

  private open(): Promise<void> {
    if (this.opening) return this.opening;
    const opening = this.openAudio();
    this.opening = opening;
    opening.catch(() => { if (this.opening === opening) this.close(); });
    return opening;
  }

  private async openAudio(): Promise<void> {
    const context = openContext();
    this.context = context;
    try { await context.audioWorklet.addModule(workletUrl); }
    catch (error) { if (this.context === context) throw error; }
    if (this.context !== context) return; // Closed meanwhile.
    const node = new AudioWorkletNode(context, "hexboard-classic-sampler", { numberOfInputs: 0, outputChannelCount: [1] });
    const output = new GainNode(context, { gain: this.volume });
    node.connect(output).connect(context.destination);
    this.node = node;
    this.output = output;
    if (this.instrument) node.port.postMessage({ type: "load", instrument: this.instrument } satisfies BoardMessage);
    for (const message of this.waiting) node.port.postMessage(message);
    this.waiting = [];
  }
}

// At the board's own rate the browser converts to the loudspeaker's rate once,
// at the end. A browser that refuses this rate gets its usual one, and the
// processor converts instead.
function openContext(): AudioContext {
  if (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined") {
    throw new Error("This browser can't play the preview. Try a current Chrome, Edge, Firefox or Safari.");
  }
  try { return new AudioContext({ sampleRate: boardRate, latencyHint: "interactive" }); }
  catch { return new AudioContext({ latencyHint: "interactive" }); }
}
