import { describe, expect, it } from "vitest";
import { patchOf, recording, tone, zone } from "../sampler/classic/testAudio.ts";
import { addFix, emptyHistory, fixAt, FIX_RANGE, newEdit, remember, removeFixesAt, sameEdit, stepBack, type Editable } from "./edits.ts";
import { basicDrums, distinctDrums, drumsOf, padOrder } from "./kit.ts";

const one = recording(tone(262, 0.1), 60);
/** Two recordings, the second of which plays two ranges of keys at their own levels. */
const patch = patchOf([one, recording(tone(523, 0.1), 72)], [zone(0, 0, 65), zone(1, 66, 80), zone(1, 81, 127)]);
const start: Editable = { ...newEdit("Flute"), folder: "Winds" };

describe("fixing one note", () => {
  it("changes the keys that share a level or a recording, and adds up", () => {
    const fixes = addFix(patch, addFix(patch, [], 70, { gainDb: 1 }), 70, { gainDb: 1, cents: 5 });
    expect(fixAt(patch, fixes, 75)).toEqual({ gainDb: 2, cents: 5 });
    expect(fixAt(patch, fixes, 90)).toEqual({ gainDb: 0, cents: 5 }); // Another level, the same recording.
    expect(fixAt(patch, fixes, 60)).toEqual({ gainDb: 0, cents: 0 });
  });
  it("stays within its range, from whichever key it is changed", () => {
    let fixes = addFix(patch, [], 70, { gainDb: FIX_RANGE.gainDb });
    fixes = addFix(patch, fixes, 72, { gainDb: 3 });
    expect(fixAt(patch, fixes, 70).gainDb).toBe(FIX_RANGE.gainDb);
  });
  it("is gone after going back to nothing, or when it is removed", () => {
    expect(addFix(patch, addFix(patch, [], 70, { cents: 5 }), 70, { cents: -5 })).toEqual([]);
    expect(removeFixesAt(patch, addFix(patch, [], 70, { gainDb: 2, cents: 5 }), 75)).toEqual([]);
  });
});

describe("undo", () => {
  it("takes one turn of a control back at once, and brings it again", () => {
    let history = remember(emptyHistory, start, { name: "F" }, "name", 1000);
    history = remember(history, { ...start, name: "F" }, { name: "Fl" }, "name", 1300);
    expect(history.undo).toHaveLength(1);
    const back = stepBack(history, { ...start, name: "Fl" }, "undo")!;
    expect(back.values).toEqual({ name: "Flute" });
    expect(stepBack(back.history, start, "redo")!.values).toEqual({ name: "Fl" });
  });
  it("takes back one press of a button at a time", () => {
    const first = remember(emptyHistory, start, { fixes: [] }, "fix", 1000);
    expect(remember(first, start, { fixes: [] }, "fix", 1100).undo).toHaveLength(2);
  });
  it("knows an edit that was taken back from one that was not", () => {
    expect(sameEdit(start, { ...start, settings: { ...start.settings }, fit: { keys: undefined } })).toBe(true);
    for (const other of [{ name: "F" }, { folder: "A" }, { hand: patch }, { fit: { sustain: true } }]) expect(sameEdit(start, { ...start, ...other })).toBe(false);
  });
  it("keeps apart what was done later or to something else", () => {
    let history = remember(emptyHistory, start, { name: "F" }, "name", 1000);
    history = remember(history, start, { folder: "A" }, "folder", 1100);
    history = remember(history, start, { folder: "B" }, "folder", 9000);
    expect(history.undo).toHaveLength(3);
  });
});

describe("drum kits", () => {
  const drums = [[33, "Zap"], [35, "Bass drum 2"], [36, "Bass drum"], [38, "Snare"]].map(([key, name]) => ({ key, name, kept: true }) as { key: number; name: string; kept: boolean });
  it("start with the bass drum, and put odd keys last", () => {
    expect(padOrder(drums).map(({ key }) => key)).toEqual([35, 36, 38, 33]);
  });
  it("tells drums with the same name apart", () => {
    expect(distinctDrums([...drums, { key: 90, name: "Zap", kept: true }]).map(({ name }) => name)).toEqual(["Zap · A1", "Bass drum 2", "Bass drum", "Snare", "Zap · F♯6"]);
  });
  it("finds the ten basic drums, or none when a kit has its own order", () => {
    const keys = Array.from({ length: 40 }, (_, i) => 35 + i);
    const kit = drumsOf(patchOf([one], keys.map((key) => zone(0, key, key))))!;
    expect(kit).toHaveLength(40);
    expect(basicDrums(kit)).toEqual([36, 37, 38, 39, 42, 45, 46, 48, 49, 51]);
    expect(basicDrums(kit.map((drum) => ({ ...drum, name: "Own" })))).toBeUndefined();
  });
  it("does not take an instrument for a kit", () => expect(drumsOf(patch)).toBeUndefined());
});
