import { describe, expect, it } from "vitest";
import { folderChoices, folderNamed } from "./folderChoices.ts";

const label = (path: string) => path || "Unfiled";
const folders = ["", "Bass", "Init Folder", "Keys/Soft Pads", "Pads", "Spads"];
const names = (typed: string, current = "") => folderChoices(folders, current, typed, label).map((c) => (c.isNew ? `+${c.label}` : c.startsRest ? `| ${c.label}` : c.label));

describe("choosing a folder", () => {
  it("lists the current folder first, then every other one", () => {
    expect(names("", "Init Folder")).toEqual(["Init Folder", "Unfiled", "Bass", "Keys/Soft Pads", "Pads", "Spads"]);
    expect(names("  ")).toEqual(folders.map(label));
    expect(names("", "Not saved yet")).toEqual(["Not saved yet", ...folders.map(label)]);
  });
  it("brings matches to the top, then the current folder, then the rest", () => {
    expect(names("pad", "Init Folder")).toEqual(["Pads", "Keys/Soft Pads", "Spads", "+pad", "| Init Folder", "Unfiled", "Bass"]);
    expect(names("pad", "Keys/Soft Pads").slice(0, 5)).toEqual(["Pads", "Keys/Soft Pads", "Spads", "+pad", "| Unfiled"]);
  });
  it("offers a new folder only for a name no folder has, whatever its case", () => {
    expect(names("pads").slice(0, 4)).toEqual(["Pads", "Keys/Soft Pads", "Spads", "| Unfiled"]);
    expect(names("Leads", "Bass").slice(0, 3)).toEqual(["+Leads", "| Bass", "Unfiled"]);
    expect(folderNamed(folders, " PADS ", label)).toBe("Pads");
    expect(folderNamed(folders, "unfiled", label)).toBe("");
    expect(folderNamed(folders, "pad", label)).toBeUndefined();
  });
  it("reads paths written with a leading slash", () => {
    const rooted = (path: string) => (path === "/" ? "Root" : path);
    expect(folderNamed(["/", "/Pads"], "pads", rooted)).toBe("/Pads");
    expect(folderNamed(["/", "/Pads"], "/", rooted)).toBe("/");
    expect(folderChoices(["/", "/Pads"], "/", "Pad", rooted).map((c) => c.label)).toEqual(["/Pads", "Pad", "Root"]);
  });
});
