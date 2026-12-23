import type { SketchEvent } from "./protocol.ts";

// Standard MIDI File, format 0. 480 ticks per quarter at 120 BPM puts 0.96 ticks
// in a millisecond. Channels 2-16 carry independently bent notes. Overflow
// uses unbent channel 1. Pressure becomes polyphonic aftertouch.
export const TICKS_PER_QUARTER = 480;
const MICROSECONDS_PER_QUARTER = 500000;
const BEND_RANGE = 2;

interface Timed { tick: number; order: number; bytes: number[] }
function vlq(value: number): number[] {
  const out = [value & 0x7f];
  for (value >>>= 7; value; value >>>= 7) out.unshift((value & 0x7f) | 0x80);
  return out;
}
function u32(v: number): number[] { return [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255]; }
function ticks(ms: number): number { return Math.round(ms * TICKS_PER_QUARTER * 1000 / MICROSECONDS_PER_QUARTER); }

export function ideaToMidi(events: readonly SketchEvent[], name: string, durationMs?: number, onOverflow?: (count: number) => void): Uint8Array<ArrayBuffer> {
  const out: Timed[] = [];
  let order = 0;
  const at = (tick: number, bytes: number[]) => out.push({ tick, order: order++, bytes });
  const title = [...name].map(c => c.charCodeAt(0) & 0x7f);
  at(0, [0xff, 0x03, ...vlq(title.length), ...title]);
  at(0, [0xff, 0x51, 0x03, MICROSECONDS_PER_QUARTER >>> 16 & 255, MICROSECONDS_PER_QUARTER >>> 8 & 255, MICROSECONDS_PER_QUARTER & 255]);
  for (let channel = 1; channel < 16; channel += 1)
    for (const [controller, value] of [[101, 0], [100, 0], [6, BEND_RANGE], [38, 0]]) at(0, [0xb0 | channel, controller, value]);
  // Sounding notes by key: each key's tones share its release and pressure.
  const sounding = new Map<number, Array<{ channel: number; note: number }>>();
  const busy = new Set<number>();
  const fallback = new Uint16Array(128);
  let nextChannel = 1, last = 0, overflow = 0;
  const release = (tick: number, channel: number, note: number, velocity: number) => {
    if (channel === 0 && --fallback[note] > 0) return;
    at(tick, [0x80 | channel, note, velocity]);
    busy.delete(channel);
  };
  for (const e of events) {
    const tick = ticks(e.timeMs);
    last = Math.max(last, tick);
    if (e.kind === "on") {
      const pitch = e.value / 512;
      const note = Math.max(0, Math.min(127, Math.round(pitch)));
      let channel = nextChannel;
      for (let i = 0; i < 15 && busy.has(channel); i += 1) channel = channel % 15 + 1;
      if (busy.has(channel)) {
        channel = 0;
        overflow += 1;
      } else {
        nextChannel = channel % 15 + 1;
        busy.add(channel);
        const bend = Math.max(0, Math.min(16383, Math.round(8192 + (pitch - note) / BEND_RANGE * 8192)));
        at(tick, [0xe0 | channel, bend & 0x7f, bend >> 7]);
      }
      if (channel !== 0 || fallback[note]++ === 0)
        at(tick, [0x90 | channel, note, Math.max(1, Math.min(127, e.velocity))]);
      const notes = sounding.get(e.key) ?? [];
      notes.push({ channel, note });
      sounding.set(e.key, notes);
    } else if (e.kind === "off") {
      for (const { channel, note } of sounding.get(e.key) ?? []) release(tick, channel, note, Math.min(127, e.velocity));
      sounding.delete(e.key);
    } else {
      const amount = Math.min(127, Math.round(e.value * 127 / 65535));
      for (const { channel, note } of sounding.get(e.key) ?? []) at(tick, [0xa0 | channel, note, amount]);
    }
  }
  const end = Math.max(last, durationMs === undefined ? 0 : ticks(durationMs));
  for (const notes of sounding.values()) for (const { channel, note } of notes) release(end, channel, note, 0);
  if (overflow) onOverflow?.(overflow);
  at(end, [0xff, 0x2f, 0x00]);
  out.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const track: number[] = [];
  let previous = 0;
  for (const e of out) {
    track.push(...vlq(e.tick - previous), ...e.bytes);
    previous = e.tick;
  }
  return Uint8Array.from([
    0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, TICKS_PER_QUARTER >> 8, TICKS_PER_QUARTER & 255,
    0x4d, 0x54, 0x72, 0x6b, ...u32(track.length), ...track
  ]);
}
export function midiFileName(name: string): string {
  return `${name.trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "idea"}.mid`;
}
