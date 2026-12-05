import type { MidiTransport } from "../../midi/types.ts";
import {
  ErrorCode,
  MessageType,
  decodeNackPayload,
  decodePresetSyncFrame,
  encodeDefaultPresetSyncFrame,
  encodeU14,
  encodeU21,
  encodeU28,
  unpack8To7
} from "../../protocol/index.ts";

// Sketchbook requests (HexBoard Advanced docs/web-control-protocol.md#sketchbook).
// Numbers are big-endian groups of seven bits; ids are three bytes.
export const SketchOp = {
  Status: 0, List: 1, Events: 2, Rename: 3, Delete: 4, Play: 5, Stop: 6,
  Words: 7, BeginWords: 8, AddWords: 9, CommitWords: 10, ListWithRoll: 11
} as const;
export const SKETCH_LIST_PAGE = 4;
export const SKETCH_EVENTS_PAGE = 32;
export const SKETCH_WORDS_PAGE = 40;
/** Text bytes per AddWords request; the board accepts frames up to 416 bytes. */
export const SKETCH_WORDS_CHUNK = 240;

export interface SketchStatus {
  count: number; max: number; ready: boolean; playing: boolean; looping: boolean; writable: boolean;
  playingId: number; adjectives: number; nouns: number; freeKiB: number; positionMs: number; revision?: number;
}
export interface SketchRollNote { x0: number; x1: number; y: number; level: number }
export interface SketchIdea {
  id: number; serial: number; durationMs: number; events: number; instrument: number; pending: boolean;
  name: string; sound: string; tuning: string; roll?: SketchRollNote[];
}
export type SketchEventKind = "on" | "off" | "pressure";
export interface SketchEvent {
  timeMs: number; kind: SketchEventKind; tone: number; key: number; velocity: number;
  /** On: pitch in Q7.9 MIDI notes; pressure: 0-65535; off: 0. */
  value: number;
}
export interface SketchListPage { total: number; first: number; ideas: SketchIdea[] }
export interface SketchEventsPage { id: number; first: number; total: number; events: SketchEvent[] }
export interface SketchWordsPage { list: 0 | 1; total: number; first: number; words: string[] }

function num(p: ArrayLike<number>, at: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i += 1) v = v * 128 + (p[at + i] & 127);
  return v;
}
function text(p: ArrayLike<number>, at: number): [string, number] {
  const n = p[at];
  let s = "";
  for (let i = 0; i < n; i += 1) s += String.fromCharCode(p[at + 1 + i]);
  return [s, at + 1 + n];
}
function ascii(value: string): number[] {
  const out: number[] = [];
  for (const c of value) {
    const code = c.charCodeAt(0);
    if (code < 32 || code > 126) throw new Error("Use letters, digits and spaces only.");
    out.push(code);
  }
  return out;
}

export function decodeStatus(p: ArrayLike<number>): SketchStatus {
  if ((p.length !== 18 && p.length !== 22) || p[0] !== SketchOp.Status) throw new Error("Invalid Sketchbook status");
  const flags = p[3];
  return {
    count: p[1], max: p[2], ready: !!(flags & 1), playing: !!(flags & 2), looping: !!(flags & 4), writable: !!(flags & 8),
    playingId: num(p, 4, 3), adjectives: num(p, 7, 2), nouns: num(p, 9, 2), freeKiB: num(p, 11, 3), positionMs: num(p, 14, 4),
    ...(p.length === 22 ? { revision: num(p, 18, 4) } : {})
  };
}
export function decodeList(p: ArrayLike<number>): SketchListPage {
  const withRoll = p[0] === SketchOp.ListWithRoll;
  if (p.length < 4 || (!withRoll && p[0] !== SketchOp.List)) throw new Error("Invalid Sketchbook list");
  const ideas: SketchIdea[] = [];
  let at = 4;
  for (let i = 0; i < p[3]; i += 1) {
    if (at + 15 > p.length) throw new Error("Truncated Sketchbook list");
    const id = num(p, at, 3), serial = num(p, at + 3, 4), durationMs = num(p, at + 7, 4), events = num(p, at + 11, 2);
    const instrument = p[at + 13], pending = p[at + 14] === 1;
    let name: string, sound: string, tuning: string;
    [name, at] = text(p, at + 15);
    [sound, at] = text(p, at);
    [tuning, at] = text(p, at);
    const idea: SketchIdea = { id, serial, durationMs, events, instrument, pending, name, sound, tuning };
    if (withRoll) {
      const count = p[at++];
      const size = count * 4;
      const packedSize = size + Math.ceil(size / 7);
      if (count === undefined || count > 32 || at + packedSize > p.length) throw new Error("Invalid Sketchbook thumbnail");
      const raw = unpack8To7(Array.from(p).slice(at, at + packedSize), size);
      idea.roll = Array.from({ length: count }, (_, i) => ({
        x0: raw[i * 4], x1: raw[i * 4 + 1], y: raw[i * 4 + 2], level: raw[i * 4 + 3],
      }));
      at += packedSize;
    }
    ideas.push(idea);
  }
  if (at !== p.length) throw new Error("Invalid Sketchbook list length");
  return { total: p[1], first: p[2], ideas };
}
export function decodeEvent(raw: Uint8Array, at: number): SketchEvent {
  const word = (raw[at] | raw[at + 1] << 8 | raw[at + 2] << 16 | raw[at + 3] << 24) >>> 0;
  const kind = (word >>> 28) & 3;
  if (!kind) throw new Error("Invalid Sketchbook event");
  return {
    timeMs: word & 0x0fffffff, kind: kind === 1 ? "on" : kind === 2 ? "off" : "pressure", tone: word >>> 30,
    key: raw[at + 4], velocity: raw[at + 5], value: raw[at + 6] | raw[at + 7] << 8
  };
}
export function encodeEvent(e: SketchEvent): Uint8Array {
  const word = ((e.timeMs & 0x0fffffff) | (e.kind === "on" ? 1 : e.kind === "off" ? 2 : 3) << 28 | (e.tone & 3) << 30) >>> 0;
  return Uint8Array.of(word & 255, word >>> 8 & 255, word >>> 16 & 255, word >>> 24, e.key, e.velocity, e.value & 255, e.value >>> 8 & 255);
}
export function decodeEvents(p: ArrayLike<number>): SketchEventsPage {
  if (p.length < 9 || p[0] !== SketchOp.Events) throw new Error("Invalid Sketchbook events");
  const count = p[8];
  const raw = unpack8To7(Array.from(p).slice(9), count * 8);
  const events: SketchEvent[] = [];
  for (let i = 0; i < count; i += 1) events.push(decodeEvent(raw, i * 8));
  return { id: num(p, 1, 3), first: num(p, 4, 2), total: num(p, 6, 2), events };
}
export function decodeWords(p: ArrayLike<number>): SketchWordsPage {
  if (p.length < 9 || p[0] !== SketchOp.Words || p[1] > 1) throw new Error("Invalid Sketchbook words");
  const length = num(p, 7, 2);
  if (p.length !== 9 + length) throw new Error("Invalid Sketchbook words length");
  let s = "";
  for (let i = 0; i < length; i += 1) s += String.fromCharCode(p[9 + i]);
  const words = s ? s.split(" ") : [];
  if (words.length !== p[6]) throw new Error("Invalid Sketchbook word count");
  return { list: p[1] as 0 | 1, total: num(p, 2, 2), first: num(p, 4, 2), words };
}
/** Word-list text in requests of at most `limit` bytes, split between words. */
export function wordChunks(words: readonly string[], limit = SKETCH_WORDS_CHUNK): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const word of words) {
    if (current && current.length + 1 + word.length > limit) { chunks.push(current); current = ""; }
    current = current ? `${current} ${word}` : word;
  }
  if (current) chunks.push(current);
  return chunks;
}

export class SketchbookError extends Error {
  constructor(message: string, readonly code: number) { super(message); }
}
const errorText: Record<number, string> = {
  [ErrorCode.Busy]: "The HexBoard is busy with other storage work. Try again in a moment.",
  [ErrorCode.ObjectMissing]: "That idea is no longer on the HexBoard.",
  [ErrorCode.StorageFull]: "The HexBoard is out of memory for this change.",
  [ErrorCode.ValidationFailed]: "The HexBoard refused this change.",
  [ErrorCode.UnknownMessage]: "This HexBoard firmware has no Sketchbook. Update it to use this tab."
};

let nextTransaction = 9000;
/** One request at a time; each answer carries the request's operation. */
export class SketchbookClient {
  private queue: Promise<unknown> = Promise.resolve();
  private legacyStatus = false;
  constructor(private readonly transport: MidiTransport) {}

  request(payload: number[], timeoutMs = 4000): Promise<number[]> {
    const run = () => this.exchange(payload, timeoutMs);
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
  async status(): Promise<SketchStatus> {
    if (!this.legacyStatus) {
      try { return decodeStatus(await this.request([SketchOp.Status, 1])); }
      catch (error) {
        if (!(error instanceof SketchbookError) || error.code !== ErrorCode.BadLength) throw error;
        this.legacyStatus = true;
      }
    }
    return decodeStatus(await this.request([SketchOp.Status]));
  }
  async ideas(revision?: number): Promise<SketchIdea[]> {
    const ideas: SketchIdea[] = [];
    for (let first = 0; ;) {
      const request = revision === undefined ? [SketchOp.List, first] : [SketchOp.ListWithRoll, first, ...encodeU28(revision)];
      const page = decodeList(await this.request(request));
      if (page.first !== first) throw new Error("Unexpected Sketchbook list page");
      ideas.push(...page.ideas);
      first += page.ideas.length;
      if (!page.ideas.length || first >= page.total) return ideas;
    }
  }
  async events(id: number): Promise<SketchEvent[]> {
    const events: SketchEvent[] = [];
    for (let first = 0; ;) {
      const page = decodeEvents(await this.request([SketchOp.Events, ...encodeU21(id), ...encodeU14(first), SKETCH_EVENTS_PAGE]));
      events.push(...page.events);
      first += page.events.length;
      if (!page.events.length || first >= page.total) return events;
    }
  }
  async rename(id: number, name: string): Promise<void> {
    const bytes = ascii(name);
    await this.request([SketchOp.Rename, ...encodeU21(id), bytes.length, ...bytes], 8000);
  }
  async remove(id: number): Promise<void> { await this.request([SketchOp.Delete, ...encodeU21(id)], 8000); }
  async play(id: number, loop = false): Promise<void> { await this.request([SketchOp.Play, ...encodeU21(id), loop ? 1 : 0]); }
  async stop(): Promise<void> { await this.request([SketchOp.Stop]); }
  async words(list: 0 | 1): Promise<string[]> {
    const words: string[] = [];
    for (let first = 0; ;) {
      const page = decodeWords(await this.request([SketchOp.Words, list, ...encodeU14(first)]));
      words.push(...page.words);
      first += page.words.length;
      if (!page.words.length || first >= page.total) return words;
    }
  }
  /** Replaces both lists; the board keeps its old lists if anything fails. */
  async saveWords(adjectives: readonly string[], nouns: readonly string[]): Promise<void> {
    await this.request([SketchOp.BeginWords]);
    for (const [list, words] of [[0, adjectives], [1, nouns]] as const)
      for (const chunk of wordChunks(words)) await this.request([SketchOp.AddWords, list, ...ascii(chunk)]);
    await this.request([SketchOp.CommitWords], 8000);
  }

  private exchange(payload: number[], timeoutMs: number): Promise<number[]> {
    const transaction = nextTransaction++ % 16383 + 1;
    return new Promise((resolve, reject) => {
      let unsubscribe = () => {};
      const timer = setTimeout(() => { unsubscribe(); reject(new Error("The HexBoard did not answer. Check the connection and try again.")); }, timeoutMs);
      const finish = (error?: Error, value?: number[]) => { clearTimeout(timer); unsubscribe(); if (error) reject(error); else resolve(value ?? []); };
      unsubscribe = this.transport.subscribe(bytes => {
        if (bytes[0] !== 0xf0 || bytes[1] !== 0x7d || bytes[2] !== 0x10) return;
        let frame;
        try { frame = decodePresetSyncFrame(bytes); } catch { return; }
        if (frame.transactionId !== transaction) return;
        if (frame.message === MessageType.Nack) {
          const nack = decodeNackPayload(frame.payload);
          if (nack.message !== MessageType.SketchbookRequest) return;
          finish(new SketchbookError(errorText[nack.errorCode] ?? `The HexBoard refused this request (error ${nack.errorCode}).`, nack.errorCode));
        } else if (frame.message === MessageType.SketchbookResponse && frame.payload[0] === payload[0]) finish(undefined, frame.payload);
      });
      this.transport.send(encodeDefaultPresetSyncFrame(MessageType.SketchbookRequest, transaction, payload)).catch(error => finish(error as Error));
    });
  }
}
