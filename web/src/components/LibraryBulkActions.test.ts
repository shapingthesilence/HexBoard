import { describe, expect, it } from "vitest";
import { deletionCount, deletionPreview } from "./LibraryBulkActions.tsx";

describe("confirming a bulk delete", () => {
  it("names every item when there are few", () => {
    const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
    expect(deletionPreview(names)).toEqual({ shown: names, more: 0 });
  });
  it("names the first few and counts the rest", () => {
    const names = Array.from({ length: 20 }, (_, i) => `Sound ${i + 1}`);
    expect(deletionPreview(names)).toEqual({ shown: names.slice(0, 7), more: 13 });
  });
  it("counts in the player's words", () => {
    expect(deletionCount(1, "sound", "sounds")).toBe("1 sound");
    expect(deletionCount(12, "tuning", "tunings")).toBe("12 tunings");
  });
});
