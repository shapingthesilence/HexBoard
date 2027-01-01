import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MockMidiTransport } from "../midi/mockTransport.ts";
import { PresetSyncClient } from "../midi/presetSyncClient.ts";
import { ErrorCode, MessageType, decodePresetSyncFrame, encodeDefaultPresetSyncFrame } from "../protocol/index.ts";
import type { PhysicalSynthClient } from "../advanced/synth/client.ts";
import { factoryWavetableSounds } from "../advanced/synth/assets/factorySounds.ts";
import { FactorySoundsDialog, FactorySoundsPrompt, namesInShort, type FactorySounds } from "./FactorySounds.tsx";
import { missingSounds } from "./install.ts";
import { factorySoundSets, soundsSince, type FactorySoundName } from "./sets.ts";

describe("sets of factory sounds", () => {
  it("lists every sound in the factory pack once, so a new one is always offered", () => {
    const listed = factorySoundSets.flat().map(name => name.join("/"));
    expect(new Set(listed).size).toBe(listed.length);
    // Failing here after adding sounds to the pack? List them in sets.ts as a new set.
    expect(factoryWavetableSounds.map(row => `${row.folder}/${row.sound.name}`).filter(name => !listed.includes(name))).toEqual([]);
    expect(factorySoundSets.length).toBeLessThan(128);
  });
  it("offers a board only the sets that came out since", () => {
    const sets: FactorySoundName[][] = [[["PADS", "Old"]], [["PADS", "Second"]], [["BELLS", "Third"]]];
    expect(soundsSince(0, sets)).toEqual([["PADS", "Second"], ["BELLS", "Third"]]);
    expect(soundsSince(1, sets)).toEqual(soundsSince(0, sets));
    expect(soundsSince(2, sets)).toEqual([["BELLS", "Third"]]);
    for (const offered of [3, 9, null, undefined]) expect(soundsSince(offered, sets)).toEqual([]);
  });
});

describe("the board's count", () => {
  async function ask(reply: (transaction: number) => number[], set?: number) {
    const transport = new MockMidiTransport();
    const answer = new PresetSyncClient(transport).factorySoundSet(set, 50);
    const sent = decodePresetSyncFrame(transport.sentMessages[0]);
    expect(sent.message).toBe(MessageType.FactorySoundsRequest);
    expect([...sent.payload]).toEqual(set === undefined ? [] : [set]);
    transport.emit(reply(sent.transactionId));
    return answer;
  }
  it("is read and set, and missing from older firmware", async () => {
    const says = (set: number) => (transaction: number) => encodeDefaultPresetSyncFrame(MessageType.FactorySoundsResponse, transaction, [set]);
    await expect(ask(says(0))).resolves.toBe(0);
    await expect(ask(says(2), 2)).resolves.toBe(2);
    await expect(ask(transaction => encodeDefaultPresetSyncFrame(MessageType.Nack, transaction,
      [MessageType.FactorySoundsRequest, ErrorCode.UnknownMessage, 0, 0, 0, 0]))).resolves.toBeNull();
  });
});

describe("adding sounds", () => {
  const board = (folders: { name: string; sounds: string[] }[]) => ({
    presetFolders: async () => folders.map(({ name, sounds }, index) => ({ index, name, mask: 2 ** sounds.length - 1 })),
    browsePresetFolder: async (slot: number, _medium: number, _progress: unknown, names: (rows: unknown[]) => void) => {
      const index = (slot - 3 * 1024) / 32, folder = folders[index];
      if (!folder) throw Error("Empty");
      names(folder.sounds.map((name, at) => ({ id: slot + at, label: { name, folder: folder.name } })));
    }
  }) as unknown as PhysicalSynthClient;
  const wanted = factoryWavetableSounds.filter(row => row.folder === "PADS"), names = wanted.map(row => row.sound.name);

  it("keeps a sound the board has under that name, and adds the rest", async () => {
    const missing = await missingSounds(board([{ name: "BASSES", sounds: ["Mine"] }, { name: "PADS", sounds: [names[0].toUpperCase()] }]), wanted);
    expect(missing.map(row => row.sound.name)).toEqual(names.slice(1));
    await expect(missingSounds(board([]), wanted)).resolves.toHaveLength(wanted.length);
  });
  it("stops before writing anything when a folder is full", async () => {
    await expect(missingSounds(board([{ name: "PADS", sounds: Array.from({ length: 31 }, (_, index) => `Mine ${index}`) }]), wanted)).rejects.toThrow("a folder holds 32");
  });
});

describe("the offer", () => {
  const idle = () => {};
  const names: FactorySoundName[] = [["PADS", "A"], ["PADS", "B"], ["BELLS", "C"], ["BELLS", "D"], ["BELLS", "E"]];
  const sounds: FactorySounds = { names, prompting: true, job: null, open: idle, close: idle, later: idle, install: idle, decline: idle };
  it("names a few sounds and counts the rest", () => {
    expect(namesInShort(names)).toBe("A, B, C and 2 more");
    expect(namesInShort(names.slice(0, 1))).toBe("A");
    expect(renderToStaticMarkup(<FactorySoundsPrompt sounds={sounds} />)).toContain("5 new sounds for your HexBoard");
    expect(renderToStaticMarkup(<FactorySoundsPrompt sounds={{ ...sounds, prompting: false }} />)).toBe("");
  });
  it("cannot be closed halfway through, and says what went wrong", () => {
    const working = renderToStaticMarkup(<FactorySoundsDialog sounds={sounds} job={{ names, state: "working", progress: { label: "Adding A", done: 1, total: 5 } }} />);
    expect(working).toContain("Adding A…");
    expect(working).not.toContain("<button");
    const failed = renderToStaticMarkup(<FactorySoundsDialog sounds={sounds} job={{ names, state: "failed", problem: "It is full." }} />);
    expect(failed).toContain("It is full.");
    expect(failed).toContain("Try again");
  });
});
