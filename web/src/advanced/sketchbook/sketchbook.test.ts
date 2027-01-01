import { describe, expect, it } from "vitest";
import { MessageType, decodePresetSyncFrame, encodeDefaultPresetSyncFrame, pack8To7 } from "../../protocol/index.ts";
import type { MidiMessageListener, MidiTransport } from "../../midi/types.ts";
import { ideaToMidi, midiFileName } from "./midiExport.ts";
import {
  SketchOp, SketchbookClient, SketchbookError, decodeEvent, decodeEvents, decodeList, decodeStatus, decodeWords, encodeEvent, wordChunks,
  type SketchEvent
} from "./protocol.ts";
import { DEFAULT_ADJECTIVES, DEFAULT_NOUNS, addWords, sampleNames, validName } from "./words.ts";
import { formatDuration, rgb565 } from "./SketchbookView.tsx";

const n = (v: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (v >> 7 * (bytes - 1 - i)) & 127);
const t = (s: string) => [s.length, ...[...s].map(c => c.charCodeAt(0))];
const events: SketchEvent[] = [
  { timeMs: 0, kind: "on", tone: 0, key: 40, velocity: 100, value: 60 * 512 },
  { timeMs: 0, kind: "on", tone: 1, key: 40, velocity: 100, value: 64.5 * 512 },
  { timeMs: 250, kind: "pressure", tone: 0, key: 40, velocity: 0, value: 65535 },
  { timeMs: 500, kind: "off", tone: 0, key: 40, velocity: 30, value: 0 },
  { timeMs: 600, kind: "on", tone: 0, key: 41, velocity: 64, value: 67 * 512 }
];

// A board that answers like web_control.cpp's sketchRequest.
class FakeBoard implements MidiTransport {
  readonly label = "fake";
  readonly connected = true;
  private listeners = new Set<MidiMessageListener>();
  ideas = [{ id: 7, name: "Misty Heron", pending: true }, { id: 3, name: "Calm Fox", pending: false }];
  words: string[][] = [[...DEFAULT_ADJECTIVES], [...DEFAULT_NOUNS]];
  staged: string[][] = [[], []];
  requests: number[][] = [];
  busy = false;
  revision?: number;
  subscribe(listener: MidiMessageListener) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  async send(bytes: ArrayLike<number>) {
    const frame = decodePresetSyncFrame(bytes);
    const p = frame.payload;
    this.requests.push(p);
    const reply = (payload: number[]) => queueMicrotask(() => {
      const out = Uint8Array.from(encodeDefaultPresetSyncFrame(MessageType.SketchbookResponse, frame.transactionId, payload));
      for (const listener of this.listeners) listener(out);
    });
    const nack = (code: number) => queueMicrotask(() => {
      const out = Uint8Array.from(encodeDefaultPresetSyncFrame(MessageType.Nack, frame.transactionId, [MessageType.SketchbookRequest, code, 0, 0, 0, 0]));
      for (const listener of this.listeners) listener(out);
    });
    switch (p[0]) {
      case SketchOp.Status:
        if (p.length === 2 && this.revision === undefined) return nack(3);
        return reply([0, this.ideas.length, 64, 1 | 8, ...n(0, 3), ...n(this.words[0].length, 2), ...n(this.words[1].length, 2), ...n(1500, 3), ...n(0, 4),
          ...(p.length === 2 ? n(this.revision!, 4) : [])]);
      case SketchOp.ListWithRoll:
      case SketchOp.List: {
        const withRoll = p[0] === SketchOp.ListWithRoll;
        if (withRoll && p.slice(2).some((value, i) => value !== n(this.revision ?? 0, 4)[i])) return nack(8);
        const page = this.ideas.slice(p[1], p[1] + (withRoll ? 1 : 4));
        return reply([p[0], this.ideas.length, p[1], page.length, ...page.flatMap(i => [...n(i.id, 3), ...n(i.id * 10, 4), ...n(4200, 4), ...n(events.length, 2), 4, i.pending ? 1 : 0, ...t(i.name), ...t("Warm Pad"), ...t("12-EDO"),
          ...(withRoll ? [1, ...pack8To7(Uint8Array.of(0, 255, 128, 200))] : [])])]);
      }
      case SketchOp.Events: {
        const first = (p[4] << 7) | p[5], page = events.slice(first, first + Math.min(p[6], 2));
        const raw = new Uint8Array(page.length * 8);
        page.forEach((e, i) => raw.set(encodeEvent(e), i * 8));
        return reply([2, ...p.slice(1, 4), ...n(first, 2), ...n(events.length, 2), page.length, ...pack8To7(raw)]);
      }
      case SketchOp.Delete: return this.busy ? nack(8) : reply([4, ...p.slice(1, 4)]);
      case SketchOp.Words: {
        const list = this.words[p[1]], first = (p[2] << 7) | p[3], page = list.slice(first, first + 40).join(" ");
        return reply([7, p[1], ...n(list.length, 2), ...n(first, 2), page ? page.split(" ").length : 0, ...n(page.length, 2), ...[...page].map(c => c.charCodeAt(0))]);
      }
      case SketchOp.BeginWords: this.staged = [[], []]; return reply([8]);
      case SketchOp.AddWords: this.staged[p[1]].push(...String.fromCharCode(...p.slice(2)).split(" ")); return reply([9, p[1]]);
      case SketchOp.CommitWords: this.words = this.staged; return reply([10, ...n(this.words[0].length, 2), ...n(this.words[1].length, 2)]);
      default: return nack(2);
    }
  }
}

describe("Sketchbook protocol", () => {
  it("round-trips raw events in the board's little-endian layout", () => {
    for (const e of events) expect(decodeEvent(encodeEvent(e), 0)).toEqual(e);
    expect([...encodeEvent(events[2])]).toEqual([250, 0, 0, 0x30, 40, 0, 255, 255]);
  });
  it("decodes status, list, events and word pages", () => {
    expect(decodeStatus([0, 2, 64, 15, ...n(7, 3), ...n(64, 2), ...n(3, 2), ...n(1200, 3), ...n(1234, 4)]))
      .toEqual({ count: 2, max: 64, ready: true, playing: true, looping: true, writable: true, playingId: 7, adjectives: 64, nouns: 3, freeKiB: 1200, positionMs: 1234 });
    expect(decodeList([1, 1, 0, 1, ...n(3, 3), ...n(99, 4), ...n(4200, 4), ...n(5, 2), 7, 0, ...t("Calm Fox"), ...t("Glass"), ...t("31-EDO")]).ideas[0])
      .toEqual({ id: 3, serial: 99, durationMs: 4200, events: 5, instrument: 7, pending: false, name: "Calm Fox", sound: "Glass", tuning: "31-EDO" });
    expect(() => decodeList([1, 1, 0, 1, 0])).toThrow();
    const raw = new Uint8Array(16); raw.set(encodeEvent(events[0])); raw.set(encodeEvent(events[3]), 8);
    expect(decodeEvents([2, ...n(3, 3), 0, 0, 0, 5, 2, ...pack8To7(raw)]).events).toEqual([events[0], events[3]]);
    expect(decodeWords([7, 1, 0, 3, 0, 0, 3, ...n(12, 2), ...[..."Fox Owl Lynx"].map(c => c.charCodeAt(0))]).words).toEqual(["Fox", "Owl", "Lynx"]);
  });
  it("splits word lists into requests between words", () => {
    const chunks = wordChunks(DEFAULT_ADJECTIVES, 60);
    expect(chunks.every(c => c.length <= 60)).toBe(true);
    expect(chunks.join(" ").split(" ")).toEqual(DEFAULT_ADJECTIVES);
  });
  it("lists thumbnails without events and refuses a stale revision", async () => {
    const board = new FakeBoard();
    board.revision = 12;
    const client = new SketchbookClient(board);
    const first = await client.status();
    expect(first.revision).toBe(12);
    const list = await client.ideas(first.revision);
    expect(list.map(i => i.roll)).toEqual(Array(2).fill([{ x0: 0, x1: 255, y: 128, level: 200 }]));
    expect(board.requests.some(request => request[0] === SketchOp.Events)).toBe(false);
    board.ideas[0].name = "A new name";
    board.revision++;
    await expect(client.ideas(first.revision)).rejects.toBeInstanceOf(SketchbookError);
    expect((await client.ideas((await client.status()).revision))[0].name).toBe("A new name");
  });
  it("talks to a board: pages, events, word lists and refusals", async () => {
    const board = new FakeBoard();
    const client = new SketchbookClient(board);
    expect((await client.status()).count).toBe(2);
    expect((await client.ideas()).map(i => i.name)).toEqual(["Misty Heron", "Calm Fox"]);
    expect(await client.events(3)).toEqual(events);
    expect(await client.words(0)).toEqual(DEFAULT_ADJECTIVES);
    await client.saveWords(["Calm", "Wild"], ["Fox", "Owl", "Lynx"]);
    expect(board.words).toEqual([["Calm", "Wild"], ["Fox", "Owl", "Lynx"]]);
    expect(board.requests.at(-1)).toEqual([SketchOp.CommitWords]);
    board.busy = true;
    await expect(client.remove(3)).rejects.toBeInstanceOf(SketchbookError);
    await expect(client.remove(3)).rejects.toThrow(/busy with other storage work/);
    board.busy = false;
    await client.remove(3);
    expect(board.requests.at(-1)).toEqual([SketchOp.Delete, 0, 0, 3]);
  });
});

describe("Sketchbook words and names", () => {
  it("capitalises and refuses words with the board's rules", () => {
    const result = addWords(["Calm"], "mossy, calm; ice-cold Crimsons  wren", "Adjectives");
    expect(result.added).toEqual(["Mossy", "Wren"]);
    expect(result.refused).toEqual(["calm", "ice-cold", "Crimsons"]);
    expect(result.errors).toHaveLength(3);
    expect(addWords(Array.from({ length: 256 }, (_, i) => `W${String.fromCharCode(97 + i % 26)}${String.fromCharCode(97 + (i / 26 | 0))}`), "Extra", "Nouns").errors[0]).toMatch(/full/);
    expect(DEFAULT_ADJECTIVES).toHaveLength(64);
    expect(DEFAULT_NOUNS).toHaveLength(64);
  });
  it("validates names like the board", () => {
    for (const name of ["Crimson Balloon", "Calm Fox 2", "Bassline"]) expect(validName(name)).toBe(true);
    for (const name of [" Calm", "Calm  Fox", "Calm Fox ", "", "9 Lives", "A".repeat(20)]) expect(validName(name)).toBe(false);
  });
  it("suggests names without repeating a word", () => {
    let seed = 1;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const names = sampleNames(DEFAULT_ADJECTIVES, DEFAULT_NOUNS, 4, random);
    expect(names).toHaveLength(4);
    expect(new Set(names.map(n => n.split(" ")[0])).size).toBe(4);
    expect(sampleNames([], DEFAULT_NOUNS, 4)).toEqual([]);
  });
});

describe("Sketchbook MIDI export and roll", () => {
  it("writes format 0 with a channel and bend per note and poly aftertouch", () => {
    const file = ideaToMidi(events, "Misty Heron", 1000);
    expect(String.fromCharCode(...file.slice(0, 4))).toBe("MThd");
    expect([...file.slice(8, 14)]).toEqual([0, 0, 0, 1, 1, 224]);
    const track = [...file.slice(22)];
    const find = (seq: number[]) => track.findIndex((_, i) => seq.every((b, k) => track[i + k] === b));
    expect(find([0xb1, 101, 0, 0, 0xb1, 100, 0, 0, 0xb1, 6, 2, 0, 0xb1, 38, 0])).toBeGreaterThan(0); // Every event has its delta.
    expect(find([0x91, 60, 100])).toBeGreaterThan(0);
    expect(find([0xe2, 0, 48])).toBeGreaterThan(0); // 64.5: note 65 bent down a quarter of the range, 8192-2048.
    expect(find([0x92, 65, 100])).toBeGreaterThan(0);
    expect(find([0xa1, 60, 127])).toBeGreaterThan(0);
    expect(find([0x81, 60, 30])).toBeGreaterThan(0);
    expect(find([0x83, 67, 0])).toBeGreaterThan(0); // Held at the end: closed.
    expect(track.slice(-3)).toEqual([0xff, 0x2f, 0]);
    expect(midiFileName("Misty Heron")).toBe("Misty-Heron.mid");
  });
  it("uses unbent channel 1 for overflow and closes duplicate fallback pitches once", () => {
    const chord: SketchEvent[] = Array.from({ length: 17 }, (_, key) => ({
      kind: "on", timeMs: 0, tone: 0, key, velocity: 100, value: (key < 15 ? key + 40 : 70.125) * 512,
    }));
    chord.push({ kind: "off", timeMs: 100, tone: 0, key: 15, velocity: 20, value: 0 });
    chord.push({ kind: "off", timeMs: 200, tone: 0, key: 16, velocity: 21, value: 0 });
    let overflow = 0;
    const track = [...ideaToMidi(chord, "Chord", 220, count => { overflow = count; }).slice(22)];
    const count = (status: number, note: number, velocity: number) =>
      track.filter((byte, i) => byte === status && track[i + 1] === note && track[i + 2] === velocity).length;
    expect(overflow).toBe(2);
    expect(count(0x90, 70, 100)).toBe(1);
    expect(count(0x80, 70, 20)).toBe(0);
    expect(count(0x80, 70, 21)).toBe(1);
  });
  it("formats the roll duration and colors", () => {
    expect(formatDuration(4200)).toBe("0:04");
    expect(formatDuration(65000)).toBe("1:05");
    expect(rgb565(0xffff)).toBe("rgb(255, 255, 255)");
  });
});
