import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardPreview, type BoardMessage } from "./BoardPreview.ts";
import { boardRate } from "./board.mjs";
import type { Patch } from "../prepare.mjs";

const patch: Patch = { name: "Generated", assets: [{ channels: [new Float32Array(100).fill(.5)], rate: 22050, rootMidi: 60 }], zones: [{ asset: 0, lowMidi: 0, highMidi: 127 }] };
const contexts: FakeContext[] = [];
let received: BoardMessage[] = [], refusedRate = false, loadModule: () => Promise<void> = async () => {};

class FakeContext {
  state = "suspended"; currentTime = 0; destination = {};
  audioWorklet = { addModule: () => loadModule() };
  constructor(readonly options: AudioContextOptions) {
    if (refusedRate && options.sampleRate) throw new Error("Unsupported rate");
    contexts.push(this);
  }
  async resume() { this.state = "running"; }
  async close() { this.state = "closed"; }
}
class FakeNode {
  port = { postMessage: (message: BoardMessage) => { received.push(message); } };
  gain = { setTargetAtTime: vi.fn() };
  connect(next: unknown) { return next; }
  disconnect() {}
}
beforeEach(() => {
  contexts.length = 0; received = []; refusedRate = false; loadModule = async () => {};
  vi.stubGlobal("AudioContext", FakeContext); vi.stubGlobal("AudioWorkletNode", FakeNode); vi.stubGlobal("GainNode", FakeNode);
});
afterEach(() => { vi.unstubAllGlobals(); });
const summary = () => received.map(message => "key" in message ? `${message.type} ${message.key}` : message.type);

describe("Classic preview", () => {
  it("opens at the board's rate and plays keys pressed meanwhile, in order", async () => {
    const preview = new BoardPreview();
    preview.load(patch);
    const first = preview.noteOn(60); preview.noteOff(60); void preview.noteOn(64);
    expect(received).toEqual([]);
    await first;
    expect(summary()).toEqual(["load", "noteOn 60", "noteOff 60", "noteOn 64"]);
    expect(contexts.map(context => context.options.sampleRate)).toEqual([boardRate]);
    expect(contexts[0].state).toBe("running");
  });
  it("uses the browser's rate when it refuses the board's", async () => {
    refusedRate = true;
    const preview = new BoardPreview(); preview.load(patch); await preview.noteOn(60);
    expect(contexts.map(context => context.options.sampleRate)).toEqual([undefined]);
    expect(summary()).toEqual(["load", "noteOn 60"]);
  });
  it("plays nothing after closing while it opens, and can open again", async () => {
    const preview = new BoardPreview(); preview.load(patch);
    const note = preview.noteOn(60); preview.close(); await note;
    expect(received).toEqual([]); expect(contexts[0].state).toBe("closed");
    await preview.noteOn(62);
    expect(summary()).toEqual(["load", "noteOn 62"]);
  });
  it("reports audio that cannot open, then tries again with the next key", async () => {
    loadModule = async () => { throw new Error("No module"); };
    const preview = new BoardPreview(); preview.load(patch);
    await expect(preview.noteOn(60)).rejects.toThrow("No module");
    loadModule = async () => {};
    await preview.noteOn(62);
    expect(summary()).toEqual(["load", "noteOn 62"]);
  });
  it("says so when the browser has no audio worklets", async () => {
    vi.stubGlobal("AudioWorkletNode", undefined);
    const preview = new BoardPreview(); preview.load(patch);
    await expect(preview.noteOn(60)).rejects.toThrow(/can't play the preview/);
  });
});
