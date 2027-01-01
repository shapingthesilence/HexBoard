import { describe, expect, it } from "vitest";
import { folderName, planSend, soundName, uniqueName, type BoardSound, type SoundToSend } from "./sendPlan.ts";

const bytes = (text: string) => new TextEncoder().encode(text).length;
const onBoard = (name: string, folder = "Keys"): BoardSound => ({ objectIdHex: `${folder}/${name}`, name, folder });
const toSend = (names: string[], folder = "Keys"): SoundToSend[] => names.map((name, id) => ({ id, name, folder }));
const placed = (plan: ReturnType<typeof planSend>) => plan.sounds.map(({ name, folder }) => `${folder}/${name}`);

describe("names", () => {
  it("fit the HexBoard", () => {
    expect(soundName("  A very long name for a grand piano ")).toBe("A very long name for a");
    expect(bytes(soundName("ピアノピアノピアノピアノ"))).toBeLessThanOrEqual(23);
    expect(folderName("")).toBe("/");
    expect(folderName("Keys/Soft")).toBe("Keys/Soft");
  });
  it("become unique by a number, also where there is no room for one", () => {
    expect(uniqueName("Violin", ["violin", "Violin 2"])).toBe("Violin 3");
    const long = "Abcdefghijklmnopqrstuvw";
    expect(uniqueName(long, [long])).toBe("Abcdefghijklmnopqrstu 2");
  });
});

describe("planning what to send", () => {
  it("gives sounds of one name their own places", () => {
    expect(placed(planSend(toSend(["Violin", "Violin", "violin"]), [], "ask"))).toEqual(["Keys/Violin", "Keys/Violin 2", "Keys/violin 3"]);
  });
  it("continues a full folder in another, and finds the sounds there again", () => {
    const names = Array.from({ length: 70 }, (_, i) => `Sound ${i}`);
    const plan = planSend(toSend(names), [], "ask");
    const count = (folder: string) => plan.sounds.filter((sound) => sound.folder === folder).length;
    expect([count("Keys"), count("Keys 2"), count("Keys 3")]).toEqual([32, 32, 6]);
    const library = plan.sounds.map(({ name, folder }) => onBoard(name, folder));
    const again = planSend(toSend(names), library, "replace");
    expect(again.sameNames).toHaveLength(70);
    expect(placed(again)).toEqual(placed(plan));
    expect(again.problem).toBeUndefined();
  });
  it("asks about a name the HexBoard has, then replaces it or keeps both", () => {
    const library = [onBoard("violin"), onBoard("Violin", "Other")];
    expect(planSend(toSend(["Violin"]), library, "ask").sameNames).toEqual([library[0]]);
    expect(planSend(toSend(["Violin"]), library, "replace").sounds[0].replaces).toBe(library[0]);
    const both = planSend(toSend(["Violin"]), library, "keep");
    expect(both.sameNames).toEqual([]);
    expect(both.sounds[0]).toEqual({ id: 0, name: "Violin 2", folder: "Keys" });
  });
  it("updates a sound in its place, also under a new name", () => {
    const library = [onBoard("Halo"), onBoard("Pad")];
    const renamed = planSend([{ id: 0, name: "Glow", folder: "Keys", updates: "Keys/Halo" }], library, "ask");
    expect(renamed).toEqual({ sounds: [{ id: 0, name: "Glow", folder: "Keys", replaces: library[0] }], sameNames: [] });
    const taken = [{ id: 0, name: "Pad", folder: "Keys", updates: "Keys/Halo" }];
    expect(planSend(taken, library, "ask").sameNames).toEqual([library[1]]);
    expect(planSend(taken, library, "keep").sounds[0]).toEqual({ id: 0, name: "Pad 2", folder: "Keys", replaces: library[0] });
  });
  it("says when the HexBoard has no room", () => {
    const folders = Array.from({ length: 32 }, (_, i) => onBoard("One", `Folder ${i}`));
    expect(planSend(toSend(["Violin"]), folders, "ask").problem).toMatch(/32 preset folders/);
    expect(planSend(toSend(["Violin"], "Folder 3"), folders, "ask").problem).toBeUndefined();
  });
});
