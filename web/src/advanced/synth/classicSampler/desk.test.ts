import { beforeAll, describe, expect, it } from "vitest";
import { decodeHexSound, hexSoundTitle } from "../../../catalogs/hexSound.ts";
import { PresetSyncRefusal } from "../../../midi/presetSyncClient.ts";
import { ErrorCode } from "../../../protocol/index.ts";
import { convert, type Converted, type ConvertOptions } from "../sampler/classic/convert.mjs";
import type { SourceFile } from "../sampler/classic/openFiles.ts";
import type { SourceEntry } from "../sampler/classic/sourceStore.ts";
import { hzOf, patchOf, recording, tone } from "../sampler/classic/testAudio.ts";
import { Cancelled, Replaced } from "../sampler/classic/classicConverter.ts";
import { canRefit, folderOf, openSound, SamplerDesk, tickedPlan, updatedSound } from "./desk.ts";
import type { BoardSound } from "./sendPlan.ts";
import { readSoundBody, soundFile, type SamplerSoundTarget } from "./soundFile.ts";

const POOL = 20000;
let converted: Converted;
beforeAll(async () => {
  converted = await convert({ patch: { ...patchOf([recording(tone(hzOf(60), 0.5, { decay: 3 }), 60)]), name: "Generated" } }, { pool: POOL });
});

const files: SourceFile[] = [{ path: "Font.sf2", file: new File(["font"], "Font.sf2") }];
const settled = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve)); };

/** Converts at once, or when told to. */
class FakeConverter {
  asked: { id: number; options: ConvertOptions }[] = [];
  names = ["Violin", "Violin", "Cello"];
  broken = new Set<number>();
  hold?: Promise<void>;
  async open() { return { name: "Font", sounds: this.names.map((name, id) => ({ id, name, drums: false })) }; }
  async convert(id: number, options: ConvertOptions): Promise<Converted> {
    this.asked.push({ id, options });
    await this.hold;
    if (this.broken.has(id)) throw Error("This sound is damaged.");
    return { ...converted, changes: [{ code: "recordings" as const, from: this.asked.length, to: 1 }] };
  }
  cancel() {}
  dispose() {}
}
/** Keeps its library as the HexBoard does: a handle is the place of a sound among those of its folder, so it changes when
 *  an earlier one leaves. */
class FakeBoard {
  saved: { id: string; name: string; folder: string; body: Uint8Array }[] = [];
  put(file: Uint8Array) {
    const { presetBody: body } = decodeHexSound(file), { name, folderPath: folder } = hexSoundTitle(body), id = readSoundBody(body).objectIdHex;
    const at = this.saved.findIndex((sound) => sound.id === id);
    if (at >= 0 && this.saved[at].folder === folder) this.saved[at] = { id, name, folder, body };
    else this.saved = [...this.saved.filter((sound) => sound.id !== id), { id, name, folder, body }];
  }
  get sounds(): (BoardSound & { body: Uint8Array })[] {
    const folders = [...new Set(this.saved.map(({ folder }) => folder))].sort();
    return folders.flatMap((folder, i) => this.saved.filter((sound) => sound.folder === folder)
      .map(({ id, name, body }, position) => ({ objectIdHex: id, name, folder, body, handle: 64 * i + position })));
  }
  tried: string[] = [];
  sent: { name: string; folder: string; id: string; play: boolean; file: Uint8Array }[] = [];
  refuse = new Set<string>();
  size = POOL;
  onSend?: () => void;
  slow?: Promise<void>;
  async pool() { return this.size; }
  async library(): Promise<BoardSound[]> { return this.sounds.map(({ body: _, ...sound }) => sound); }
  async settings(handle: number) { return this.sounds.find((sound) => sound.handle === handle)!.body; }
  async send(file: Uint8Array, { play, progress }: { play: boolean; progress(part: number): void }) {
    const { presetBody } = decodeHexSound(file);
    const { name, folderPath } = hexSoundTitle(presetBody);
    progress(0.5);
    this.tried.push(name);
    if (this.refuse.has(name)) throw new PresetSyncRefusal("HexBoard rejected WriteCommit: StorageFull", ErrorCode.StorageFull);
    await this.slow;
    this.put(file);
    this.sent.push({ name, folder: folderPath, id: readSoundBody(presetBody).objectIdHex, play, file });
    this.onSend?.();
  }
}
class FakeStore {
  entries = new Map<string, SourceEntry>();
  works = true;
  async save(id: string, entry: SourceEntry) { if (this.works) this.entries.set(id, entry); return this.works; }
  async load(id: string) { return this.entries.get(id); }
  async remove(id: string) { this.entries.delete(id); }
}
/** What the browser remembers of the HexBoard. */
class FakeMemory {
  pool?: number;
  load() { return this.pool; }
  save(pool: number) { this.pool = pool; }
}
async function start({ connected = true } = {}) {
  const converter = new FakeConverter(), board = new FakeBoard(), store = new FakeStore(), lastPool = new FakeMemory();
  const make = () => new SamplerDesk({ converter: () => converter, store, lastPool, patience: 0 });
  const desk = make();
  if (connected) desk.connect(board);
  await settled();
  await desk.openFiles(files);
  await settled();
  const sound = () => openSound(desk.getState())!;
  return { converter, board, store, lastPool, desk, make, sound };
}
/** A promise, and what ends it. */
function pause() {
  let end = () => {};
  const until = new Promise<void>((resolve) => { end = resolve; });
  return { until, end };
}
/** Saves a sound with a setting of its own on the HexBoard, under another sound's samples if need be. */
const onBoard = (name: string, folder: string, { id, envelopeOverride }: { id?: string; envelopeOverride?: number } = {}) =>
  soundFile({ instrument: converted.bytes, name, folder, objectIdHex: id, envelopeOverride });
/** What the library hands over for a sound that was sent. */
const targetOf = (sent: FakeBoard["sent"][number]): SamplerSoundTarget =>
  ({ name: sent.name, folderPath: sent.folder, ...decodeHexSound(sent.file) });

describe("opening sounds", () => {
  it("converts the first sound by itself, for the memory of the connected HexBoard", async () => {
    const { desk, converter, sound } = await start();
    expect(converter.asked).toEqual([{ id: 0, options: { pool: POOL } }]);
    expect(desk.getState()).toMatchObject({ folder: "Font", openId: 0 });
    expect(desk.getState().built?.bytes).toBe(converted.bytes);
    expect(sound().edit.name).toBe("Violin");
  });
  it("works without a HexBoard, and converts again for the one that is connected", async () => {
    const { desk, converter, board } = await start({ connected: false });
    expect(converter.asked[0].options.pool).toBe(49152);
    desk.connect(board);
    await settled();
    expect(converter.asked[1].options.pool).toBe(POOL);
    // Its cable is pulled: the work goes on for the same HexBoard.
    desk.connect(undefined);
    await settled();
    expect(converter.asked).toHaveLength(2);
  });
  it("remembers after the page was closed how much memory the last HexBoard had", async () => {
    const { desk, board, make, lastPool } = await start({ connected: false });
    board.size = 81920;
    desk.connect(board);
    await settled();
    expect(make().pool).toBe(81920);
    lastPool.pool = 5;
    expect(make().pool).toBe(49152);
  });
  it("keeps every setting of a sound while another is open", async () => {
    const { desk, sound } = await start();
    desk.change({ settings: { ...sound().edit.settings, volume: -6 } }, "volume");
    desk.open(2);
    await settled();
    expect(sound().edit.settings.volume).toBe(0);
    desk.open(0);
    expect(sound().edit.settings.volume).toBe(-6);
  });
  it("keeps the open file when another cannot be read", async () => {
    const { desk, converter } = await start();
    converter.open = async () => { throw Error("“Bad.sf2” could not be read."); };
    await desk.openFiles([{ path: "Bad.sf2", file: new File([], "Bad.sf2") }]);
    expect(desk.getState()).toMatchObject({ file: { name: "Font" }, message: { kind: "error" } });
  });
});

describe("controls", () => {
  it("apply at once without converting again, and start from the converted sound every time", async () => {
    const { desk, converter, sound } = await start();
    const gain = () => desk.getState().built!.patch.zones![0].gain!;
    const original = gain();
    const volume = async (db: number) => { desk.change({ settings: { ...sound().edit.settings, volume: db } }, "volume"); await settled(); };
    await volume(-3); await volume(-6);
    expect(gain() / original).toBeCloseTo(10 ** (-6 / 20), 2);
    await volume(0);
    expect(desk.getState().built!.bytes).toBe(converted.bytes);
    expect(converter.asked).toHaveLength(1);
  });
  it("that convert again keep the controls and the old sound until the new one is ready", async () => {
    const { desk, converter, sound } = await start();
    desk.change({ settings: { ...sound().edit.settings, volume: -6 } }, "volume");
    await settled();
    const before = desk.getState().built;
    let finish = () => {};
    converter.hold = new Promise((resolve) => { finish = resolve; });
    desk.change({ fit: { sustain: true } }, "held");
    await settled();
    expect(converter.asked.at(-1)!.options).toEqual({ pool: POOL, sustain: true });
    expect(sound().fitting).toBe(true);
    expect(desk.getState().built).toBe(before);
    finish();
    await settled();
    expect(sound()).toMatchObject({ fitting: false, edit: { settings: { volume: -6 } } });
  });
  it("go back and forth with Undo and Redo, one step for one movement", async () => {
    const { desk, sound } = await start();
    for (const tone of [5, 10, 20]) desk.change({ settings: { ...sound().edit.settings, tone } }, "tone");
    desk.change({ name: "Fiddle" }, "name");
    desk.change({ folder: "Strings" }, "folder");
    desk.step("undo"); expect(desk.getState().folder).toBe("Font");
    desk.step("undo"); expect(sound().edit.name).toBe("Violin");
    desk.step("undo"); expect(sound().edit.settings.tone).toBe(0);
    desk.step("undo");
    desk.step("redo"); expect(sound().edit.settings.tone).toBe(20);
    desk.step("redo"); desk.step("redo");
    expect([sound().edit.name, desk.getState().folder]).toEqual(["Fiddle", "Strings"]);
  });
  it("count as changes only while something is different", async () => {
    const { desk, sound } = await start();
    desk.change({ name: "Fiddle" }, "name");
    desk.change({ settings: { ...sound().edit.settings, volume: -6 } }, "volume");
    desk.step("undo");
    expect(sound().unsent).toBe(true);
    desk.step("undo");
    expect(desk.hasUnsent).toBe(false);
    desk.change({ folder: "Strings" }, "folder");
    await desk.sendOpen();
    expect(desk.hasUnsent).toBe(false);
    desk.step("undo");
    expect(desk.hasUnsent).toBe(true);
  });
  it("stop converting after an edit by hand, until the player starts over", async () => {
    const { desk, converter, sound } = await start();
    const hand = { ...converted.patch, zones: converted.patch.zones!.map((zone) => ({ ...zone, gain: 0.25 })) };
    desk.takeHandEdits(hand);
    await settled();
    expect(canRefit(desk.getState(), sound())).toBe(false);
    expect(desk.getState().built!.patch.zones![0].gain).toBeCloseTo(0.25, 2);
    desk.change({ fit: { sustain: true } }, "held");
    await settled();
    expect(converter.asked).toHaveLength(1);
    desk.startOver();
    await settled();
    expect(canRefit(desk.getState(), sound())).toBe(true);
    expect(converter.asked).toHaveLength(2);
  });
});

describe("sending", () => {
  it("gives the sound its name and folder, and then updates that sound", async () => {
    const { desk, board, store, sound } = await start();
    await desk.sendOpen();
    expect(board.sent).toMatchObject([{ name: "Violin", folder: "Font", play: true }]);
    expect(sound().unsent).toBe(false);
    expect(store.entries.get(board.sent[0].id)).toMatchObject({ files, soundId: 0 });
    desk.change({ name: "Fiddle" }, "name");
    expect(updatedSound(desk.getState(), sound())?.name).toBe("Violin");
    await desk.sendOpen();
    expect(board.sent[1]).toMatchObject({ name: "Fiddle", id: board.sent[0].id });
    await desk.sendOpen({ asNew: true });
    expect(board.sent[2].name).toBe("Fiddle 2");
    expect(board.sent[2].id).not.toBe(board.sent[0].id);
  });
  it("never carries the name or the target of one sound over to another", async () => {
    const { desk, board, sound } = await start();
    desk.change({ name: "My violin" }, "name");
    await desk.sendOpen();
    desk.open(2);
    await settled();
    expect(updatedSound(desk.getState(), sound())).toBeUndefined();
    await desk.sendOpen();
    expect(board.sent[1].name).toBe("Cello");
    expect(board.sent[1].id).not.toBe(board.sent[0].id);
    await desk.openFiles(files);
    expect(desk.getState().sounds.every(({ link }) => !link)).toBe(true);
    expect(sound().edit.name).toBe("Violin");
  });
  it("asks before it replaces a sound that is there", async () => {
    const { desk, board } = await start();
    board.put(onBoard("violin", "Font", { id: "ab".repeat(16) }));
    const send = async (choice: "replace" | "keep" | undefined) => {
      const sending = desk.sendOpen();
      await settled();
      expect(desk.getState().question).toMatchObject([{ objectIdHex: "ab".repeat(16), name: "violin" }]);
      desk.choose(choice);
      await sending;
    };
    await send(undefined);
    expect(board.sent).toHaveLength(0);
    await send("keep");
    expect(board.sent[0].name).toBe("Violin 2");
    await desk.openFiles(files);
    await settled();
    await send("replace");
    expect(board.sent[1]).toMatchObject({ name: "Violin", id: "ab".repeat(16) });
  });
  it("parts a sound from one that took its place on the HexBoard", async () => {
    const { desk, board, sound } = await start();
    await desk.sendOpen();
    desk.open(2);
    await settled();
    desk.change({ name: "Violin" }, "name");
    const sending = desk.sendOpen();
    await settled();
    desk.choose("replace");
    await sending;
    expect(board.sent[1].id).toBe(board.sent[0].id);
    desk.open(0);
    await settled();
    expect(sound()).toMatchObject({ unsent: true, link: undefined });
    desk.change({ name: "First violin" }, "name");
    await desk.sendOpen();
    expect(board.saved.map(({ name }) => name)).toEqual(["Violin", "First violin"]);
  });
  it("keeps a name and folder chosen while sounds are sent, for the next time", async () => {
    const { desk, board, sound } = await start();
    const { until, end } = pause();
    board.slow = until;
    desk.tick([0, 2], true);
    const sending = desk.sendTicked();
    desk.open(2);
    await settled();
    desk.change({ name: "Bass" }, "name");
    desk.change({ folder: "Strings" }, "folder");
    end();
    await sending;
    expect(board.sent.map(({ name, folder }) => `${folder}/${name}`)).toEqual(["Font/Violin", "Font/Cello"]);
    expect(sound()).toMatchObject({ unsent: true, edit: { name: "Bass" }, link: { name: "Cello", folder: "Font" } });
    expect(folderOf(desk.getState(), sound())).toBe("Strings");
  });
  it("sends all ticked sounds, lists those that failed and keeps them ticked", async () => {
    const { desk, board, converter } = await start();
    converter.broken.add(1);
    desk.tick([0, 1, 2], true);
    await desk.sendTicked();
    expect(board.sent.map(({ name, play }) => [name, play])).toEqual([["Violin", false], ["Cello", true]]);
    expect(desk.getState().failures).toEqual([{ id: 1, name: "Violin 2", reason: "This sound is damaged." }]);
    expect(desk.getState().sounds.map(({ ticked }) => ticked)).toEqual([false, true, false]);
    expect(desk.getState().message).toEqual({ kind: "error", text: "2 of 3 sounds were sent. The other one is still ticked." });
  });
  it("stops when the player or the cable says so", async () => {
    const { desk, board, converter } = await start();
    converter.names = ["Violin", "Viola", "Cello"];
    await desk.openFiles(files);
    desk.tick([0, 1, 2], true);
    board.onSend = () => desk.stop();
    await desk.sendTicked();
    expect(board.sent).toHaveLength(1);
    board.onSend = () => desk.connect(undefined);
    await desk.sendTicked();
    expect(board.sent).toHaveLength(2);
    expect(desk.getState().sounds.map(({ ticked }) => ticked)).toEqual([false, false, true]);
  });
  it("says why the HexBoard refused, and when the original could not be kept", async () => {
    const { desk, board, store } = await start();
    board.refuse.add("Violin");
    await desk.sendOpen();
    expect(desk.getState().message).toMatchObject({ kind: "error", text: expect.stringContaining("no room for another sampler sound") });
    board.refuse.clear();
    store.works = false;
    await desk.sendOpen();
    expect(desk.getState().message!.text).toContain("could not keep the original");
  });
});

describe("opening a sound of the HexBoard", () => {
  it("brings back the original with its controls", async () => {
    const { desk, board, make, sound } = await start();
    desk.change({ settings: { ...sound().edit.settings, volume: -6 }, fit: { keys: [48, 72] } }, "test");
    await settled();
    await desk.sendOpen();
    const later = make();
    later.connect(board);
    await later.openTarget(targetOf(board.sent[0]));
    await settled();
    const state = later.getState(), opened = openSound(state)!;
    expect(state.original).toBe("here");
    expect(opened).toMatchObject({ unsent: false, edit: { settings: { volume: -6 }, fit: { keys: [48, 72] } } });
    expect(state.built!.bytes).toEqual(decodeHexSound(board.sent[0].file).instrument);
    await later.sendOpen();
    expect(board.sent[1].id).toBe(board.sent[0].id);
  });
  it("opens what is on the HexBoard when the original is gone or the sound changed elsewhere", async () => {
    const { desk, board, make, store } = await start();
    await desk.sendOpen();
    const target = targetOf(board.sent[0]);
    const other = await convert({ patch: patchOf([recording(tone(330, 0.3), 64)]) }, { pool: POOL });
    for (const [instrument, original] of [[other.bytes, "changed"], [target.instrument, "missing"]] as const) {
      if (original === "missing") store.entries.clear();
      const later = make();
      await later.openTarget({ ...target, instrument });
      await settled();
      const state = later.getState();
      expect(state.original).toBe(original);
      expect(canRefit(state, openSound(state)!)).toBe(false);
      expect(state.built!.bytes).toBe(instrument);
      await later.openOriginal(files);
      await settled();
      // The font has no sound of the generated instrument's name, so nothing is tied to the HexBoard's sound.
      expect(openSound(later.getState())!.link).toBeUndefined();
    }
  });
  it("leaves the choice to the player when a name does not tell which original it is", async () => {
    const { desk, board, make, store, converter } = await start();
    await desk.sendOpen();
    store.entries.clear();
    for (const names of [["Generated pad", "Other"], ["Generated", "generated"]]) {
      converter.names = names;
      const later = make();
      await later.openTarget(targetOf(board.sent[0]));
      await later.openOriginal(files);
      await settled();
      expect(openSound(later.getState())!.link).toBeUndefined();
      expect(later.getState().message!.text).toContain("Choose one");
    }
  });
  it("keeps the original when it could not be read this time", async () => {
    const { desk, board, make, store, converter } = await start();
    await desk.sendOpen();
    const open = converter.open.bind(converter);
    converter.open = async () => { throw Error("“Font.sf2” could not be read."); };
    const later = make();
    later.connect(board);
    await later.openTarget(targetOf(board.sent[0]));
    await settled();
    later.change({ name: "Fiddle" }, "name");
    await later.sendOpen();
    expect(store.entries.has(board.sent[0].id)).toBe(true);
    converter.open = open;
    const again = make();
    await again.openTarget(targetOf(board.sent[1]));
    expect(again.getState().original).toBe("here");
  });
  it("ties the original to it again when the player finds the file", async () => {
    const { desk, board, make, store, converter } = await start();
    await desk.sendOpen();
    store.entries.clear();
    converter.names = ["Other", "Generated"];
    const later = make();
    later.connect(board);
    await later.openTarget(targetOf(board.sent[0]));
    await later.openOriginal(files);
    await settled();
    expect(openSound(later.getState())).toMatchObject({ id: 1, edit: { name: "Violin" } });
    await later.sendOpen();
    expect(board.sent[1].id).toBe(board.sent[0].id);
  });
  it("keeps its settings, and hands envelope stages back to the controls when asked", async () => {
    const { desk, board, make } = await start();
    await desk.sendOpen();
    const target = targetOf(board.sent[0]);
    const body = decodeHexSound(soundFile({ ...target, folder: "Font", body: target.presetBody, envelopeOverride: 0b10001 })).presetBody;
    board.saved[0].body = body;
    const later = make();
    later.connect(board);
    await settled();
    await later.openTarget({ ...target, presetBody: body });
    await settled();
    expect(later.presetOf(openSound(later.getState())!)?.sampler?.envelopeOverride).toBe(0b10001);
    later.change({ envelopeOverride: 0b10000 }, "envelope");
    await later.sendOpen();
    expect(readSoundBody(decodeHexSound(board.sent[1].file).presetBody).envelopeOverride).toBe(0b10000);
  });
  it("is still as it was left when the player comes back to it", async () => {
    const { desk, board, sound } = await start();
    await desk.sendOpen();
    desk.change({ name: "Fiddle" }, "name");
    desk.rest();
    await desk.openTarget(targetOf(board.sent[0]));
    expect(sound().edit.name).toBe("Fiddle");
    expect(desk.getState().sounds).toHaveLength(3);
  });
});

describe("keeping each sound's own work", () => {
  const overrideOf = (file: Uint8Array) => readSoundBody(decodeHexSound(file).presetBody).envelopeOverride;

  it("updates a sound with its own settings, also after others have moved", async () => {
    const { desk, board } = await start();
    desk.tick([0, 2], true);
    await desk.sendTicked();
    // Both get settings of their own on the HexBoard.
    const [violin, cello] = board.sent;
    board.put(soundFile({ ...targetOf(violin), folder: "Font", body: targetOf(violin).presetBody, envelopeOverride: 0b00001 }));
    board.put(soundFile({ ...targetOf(cello), folder: "Font", body: targetOf(cello).presetBody, envelopeOverride: 0b10000 }));
    desk.change({ folder: "Strings" }, "folder");
    await desk.sendOpen();
    desk.open(2);
    await settled();
    desk.change({ settings: { ...openSound(desk.getState())!.edit.settings, volume: -3 } }, "volume");
    await desk.sendOpen();
    expect(board.sent.slice(2).map(({ name, folder, file }) => [name, folder, overrideOf(file)])).toEqual([["Violin", "Strings", 1], ["Cello", "Font", 16]]);
  });
  it("does not open another file, or the original, while a sound is sent", async () => {
    const { desk, board, sound } = await start();
    const { until, end } = pause();
    board.slow = until;
    const sending = desk.sendOpen();
    await settled();
    await desk.openFiles([{ path: "Other.sf2", file: new File([], "Other.sf2") }]);
    await desk.openOriginal(files);
    const target = { ...targetOf({ name: "Elsewhere", folder: "Keys", id: "", play: false, file: onBoard("Elsewhere", "Keys") }) };
    const opening = desk.openTarget(target);
    await settled();
    expect(sound().title).toBe("Violin");
    end();
    await sending;
    await opening;
    // The sent sound did not become the one that was opened after it.
    expect(sound()).toMatchObject({ edit: { name: "Elsewhere" }, link: { name: "Elsewhere" } });
    expect(sound().link!.objectIdHex).not.toBe(board.sent[0].id);
  });
  it("keeps a conversion only for the choices it was made for", async () => {
    const { desk, converter, sound } = await start();
    const first = pause();
    converter.hold = first.until;
    const replaced = converter.convert.bind(converter);
    // What ClassicConverter does when the second request finds the first still waiting.
    converter.convert = async (id, options) => {
      if (options.sustain) { await replaced(id, options); throw new Replaced(); }
      return replaced(id, options);
    };
    desk.change({ fit: { sustain: true } }, "held");
    await settled();
    desk.change({ fit: { keys: [48, 72] } }, "main notes");
    first.end();
    await settled();
    expect(sound()).toMatchObject({ fitting: false, fitted: { key: JSON.stringify([POOL, { keys: [48, 72] }]) } });
    expect(sound().problem).toBeUndefined();
  });
  it("finishes a conversion that a damaged file came in between of", async () => {
    const { desk, converter, sound } = await start();
    const { until, end } = pause();
    converter.hold = until;
    desk.change({ fit: { sustain: true } }, "held");
    await settled();
    converter.open = async () => { throw Error("“Bad.sf2” could not be read."); };
    await desk.openFiles([{ path: "Bad.sf2", file: new File([], "Bad.sf2") }]);
    end();
    await settled();
    expect(sound()).toMatchObject({ fitting: false, edit: { fit: { sustain: true } } });
    expect(sound().fitted!.key).toContain("sustain");
  });
  it("keeps detailed edits while another screen is open, and counts them as not sent", async () => {
    const { desk, sound } = await start();
    await desk.openDetailed();
    const { opened } = sound().detailed!;
    expect(opened.name).toBe("Violin");
    expect(desk.hasUnsent).toBe(false);
    const patch = { ...opened, zones: opened.zones!.map((zone) => ({ ...zone, gain: 0.25 })) };
    desk.keepDetailed(0, { opened, patch, history: [opened], redo: [] });
    desk.rest();
    expect(desk.hasUnsent).toBe(true);
    expect(sound().detailed!.history).toEqual([opened]);
    desk.closeDetailed(patch);
    expect(sound()).toMatchObject({ unsent: true, edit: { hand: patch } });
    expect(sound().detailed).toBeUndefined();
  });
  it("still has the open file, its edits and its sounds on the HexBoard for a new sound", async () => {
    const { desk, sound } = await start();
    await desk.sendOpen();
    desk.change({ name: "Fiddle" }, "name");
    expect(desk.holds()).toBe(true);
    await desk.startNew();
    expect(sound()).toMatchObject({ unsent: true, edit: { name: "Fiddle" }, link: { name: "Violin" } });
  });
  it("keeps a name and folder typed while the original is read", async () => {
    const { desk, board, make, converter } = await start();
    await desk.sendOpen();
    const { until, end } = pause();
    const open = converter.open.bind(converter);
    converter.open = async () => { await until; return open(); };
    const later = make();
    later.connect(board);
    void later.openTarget(targetOf(board.sent[0]));
    await settled();
    expect(later.getState().original).toBe("opening");
    later.change({ name: "Fiddle" }, "name");
    later.change({ folder: "Strings" }, "folder");
    await later.sendOpen(); // Not before its recordings are here.
    expect(board.sent).toHaveLength(1);
    end();
    await settled();
    const state = later.getState(), opened = openSound(state)!;
    expect(opened).toMatchObject({ unsent: true, edit: { name: "Fiddle" } });
    expect(folderOf(state, opened)).toBe("Strings");
    later.step("undo");
    expect(folderOf(later.getState(), openSound(later.getState())!)).toBe("Font");
  });
  it("keeps the settings of a sound that was opened from a file, as a sound of its own", async () => {
    const { desk, board, sound } = await start();
    const own = onBoard("Shared", "Keys", { id: "cd".repeat(16), envelopeOverride: 0b00001 });
    await desk.openFiles([{ path: "Shared.hexsound", file: new File([own as BlobPart], "Shared.hexsound") }]);
    await settled();
    expect(sound()).toMatchObject({ edit: { name: "Shared" }, link: undefined });
    await desk.sendOpen();
    expect(overrideOf(board.sent[0].file)).toBe(0b00001);
    expect(board.sent[0].id).not.toBe("cd".repeat(16));
  });
  it("saves the sound as its controls are, not as it was", async () => {
    const { desk, converter, sound } = await start();
    const other = await convert({ patch: patchOf([recording(tone(330, 0.3), 64)]) }, { pool: POOL });
    const { until, end } = pause();
    converter.hold = until;
    converter.convert = async () => { await until; return other; };
    desk.change({ fit: { sustain: true } }, "held");
    const saving = desk.saveFile();
    await settled();
    end();
    const file = await saving;
    expect(decodeHexSound(file!.bytes).instrument).toEqual(other.bytes);
    expect(sound().unsent).toBe(false);
  });
  it("takes over a new name and folder from the Library, and keeps those typed here", async () => {
    const { desk, board, sound } = await start();
    await desk.sendOpen();
    const moved = () => {
      const { instrument, presetBody } = targetOf(board.sent[0]);
      return targetOf({ ...board.sent[0], name: "Renamed", folder: "Strings", file: soundFile({ instrument, body: presetBody, name: "Renamed", folder: "Strings" }) });
    };
    await desk.openTarget(moved());
    expect(sound()).toMatchObject({ unsent: false, edit: { name: "Renamed" }, folder: "Strings" });
    desk.change({ name: "Typed" }, "name");
    await desk.openTarget({ ...moved(), name: "Again" });
    expect(sound()).toMatchObject({ edit: { name: "Typed" }, link: { name: "Again" }, folder: "Strings" });
  });
  it("sends a sound under the name and folder it was given in the Library", async () => {
    const { desk, board, sound } = await start();
    await desk.sendOpen();
    board.put(soundFile({ ...targetOf(board.sent[0]), body: targetOf(board.sent[0]).presetBody, name: "Renamed", folder: "Strings" }));
    await desk.startNew();
    expect(sound()).toMatchObject({ unsent: false, edit: { name: "Renamed" }, folder: "Strings" });
    board.put(soundFile({ ...targetOf(board.sent[0]), body: targetOf(board.sent[0]).presetBody, name: "Again", folder: "Strings" }));
    await desk.sendOpen();
    expect(board.sent[1]).toMatchObject({ name: "Again", folder: "Strings", id: board.sent[0].id });
  });
  it("does not save or play a sound without its changes while the HexBoard's memory is unknown", async () => {
    const { desk, board, sound } = await start();
    desk.change({ settings: { ...sound().edit.settings, volume: -6 } }, "volume");
    await settled();
    const { built } = desk.getState();
    for (const hand of [undefined, converted.patch]) {
      if (hand) desk.takeHandEdits(hand);
      await settled();
      const before = desk.getState().built;
      desk.connect({ ...board, library: () => board.library(), settings: board.settings, send: board.send, pool: () => new Promise(() => {}) });
      await settled();
      expect(desk.getState().built).toBe(before);
      expect(await desk.saveFile()).toBeUndefined();
      expect(desk.getState().message!.text).toContain("Waiting for your HexBoard");
      desk.connect(board);
      await settled();
    }
    expect(built!.bytes).not.toEqual(converted.bytes);
  });
  it("gives each sound that was sent a folder of its own", async () => {
    const { desk, board, sound } = await start();
    await desk.sendOpen();
    desk.change({ folder: "Strings" }, "folder");
    desk.open(2);
    expect(folderOf(desk.getState(), sound())).toBe("Font");
    await desk.sendOpen();
    expect(board.sent[1].folder).toBe("Font");
  });
  it("keeps the name of a sound that could not be sent as a new one", async () => {
    const { desk, board, sound } = await start();
    await desk.sendOpen();
    board.refuse.add("Violin 2");
    await desk.sendOpen({ asNew: true });
    expect(sound()).toMatchObject({ edit: { name: "Violin" }, link: { name: "Violin" } });
  });
  it("says what to do when detailed edits are too large for another HexBoard", async () => {
    const { desk, board } = await start();
    desk.takeHandEdits(converted.patch);
    board.size = 1000;
    desk.connect(board);
    await settled();
    expect(desk.getState()).toMatchObject({ built: undefined, buildProblem: expect.stringContaining("Start over") });
  });
  it("sees what the HexBoard saved by itself before it sends", async () => {
    const { desk, board } = await start();
    board.put(onBoard("Violin", "Font", { id: "ab".repeat(16) }));
    const sending = desk.sendOpen();
    await settled();
    expect(desk.getState().question).toHaveLength(1);
    desk.choose("keep");
    await sending;
    expect(board.sent[0].name).toBe("Violin 2");
  });
});

describe("sending many", () => {
  it("stops at a full HexBoard instead of trying the rest", async () => {
    const { desk, board, converter } = await start();
    converter.names = ["Violin", "Viola", "Cello"];
    await desk.openFiles(files);
    board.refuse.add("Viola").add("Cello");
    desk.tick([0, 1, 2], true);
    await desk.sendTicked();
    expect(board.tried).toEqual(["Violin", "Viola"]);
    expect(desk.getState().message).toMatchObject({ kind: "error", text: expect.stringMatching(/full.*1 of 3/) });
    expect(desk.getState().sounds.map(({ ticked }) => ticked)).toEqual([false, true, true]);
  });
  it("says beforehand where they go and that there are too many", async () => {
    const { desk, converter } = await start();
    converter.names = Array.from({ length: 130 }, (_, i) => `Sound ${i}`);
    await desk.openFiles(files);
    const ids = desk.getState().sounds.map(({ id }) => id);
    desk.tick(ids.slice(0, 40), true);
    expect(tickedPlan(desk.getState())).toEqual({ folders: ["Font", "Font 2"], problem: undefined });
    desk.tick(ids, true);
    expect(tickedPlan(desk.getState()).problem).toContain("128");
  });
  it("opens the first of several SoundFonts, and says so", async () => {
    const { desk, sound } = await start();
    await desk.openFiles(["Font.sf2", "B.sf2", "C.sf2"].map((name) => ({ path: name, file: new File([name], name) })));
    await settled();
    expect(sound().title).toBe("Violin");
    expect(desk.getState().file!.files).toHaveLength(1);
    expect(desk.getState().message!.text).toContain("other 2 SoundFonts");
  });
});

it("does not show a cancelled conversion as a problem", async () => {
  const { desk, converter, sound } = await start();
  converter.convert = async () => { throw new Cancelled(); };
  desk.change({ fit: { sustain: true } }, "held");
  await settled();
  expect(sound()).toMatchObject({ fitting: false });
  expect(sound().problem).toBeUndefined();
});
