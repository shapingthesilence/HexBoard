import { describe, expect, it } from "vitest";
import { joinDraft, splitDraft } from "./draftStorage.ts";
import type { Patch } from "./prepare.mjs";

const left = Float32Array.of(1, 2, 3), right = Float32Array.of(4, 5, 6), mono = Float32Array.of(7, 8);
const patch = { name: "Draft", assets: [{ name: "Wide", rate: 44100, rootMidi: 60, channels: [left, right] }, { name: "Narrow", rate: 44100, rootMidi: 64, channels: [mono] }], zones: [{ asset: 0 }, { asset: 1 }] } as Patch;

describe("a sampler draft is stored with each recording's audio apart", () => {
  it("keeps no audio in the draft's own record", () => {
    const { head, audio } = splitDraft("advanced", patch, "instrument", "now");
    expect(head).toMatchObject({ id: "advanced", template: "instrument", savedAt: "now", parts: 2 });
    expect(head.patch.assets.map(a => a.channels)).toEqual([[], []]);
    expect(head.patch.assets.map(a => a.name)).toEqual(["Wide", "Narrow"]);
    expect(audio.map(part => part.id)).toEqual(["advanced/audio/00000", "advanced/audio/00001"]);
    expect(audio[0].channels[1]).toBe(right);      // The audio itself, not a copy.
    expect(patch.assets[0].channels).toHaveLength(2);   // The sound in the editor is untouched.
  });
  it("puts the draft back together", () => {
    const { head, audio } = splitDraft("advanced", patch, "kit", "now"), draft = joinDraft(head, audio)!;
    expect(draft.patch.assets[0].channels).toEqual([left, right]);
    expect(draft.patch.assets[1].channels[0]).toBe(mono);
    expect(draft).toMatchObject({ id: "advanced", template: "kit", savedAt: "now" });
    expect("parts" in draft).toBe(false);
  });
  it("gives up a draft whose audio is missing, and passes on one stored whole", () => {
    const { head, audio } = splitDraft("advanced", patch, "instrument");
    expect(joinDraft(head, audio.slice(0, 1))).toBeUndefined();
    const whole = { id: "advanced" as const, patch, template: "instrument", savedAt: "then" };
    expect(joinDraft(whole, [])).toBe(whole);
  });
  it("orders audio records so that the ones past the last recording can be removed together", () => {
    const many = { ...patch, assets: Array.from({ length: 12 }, () => patch.assets[1]) } as Patch;
    const ids = splitDraft("advanced", many, "instrument").audio.map(part => part.id);
    expect([...ids].sort()).toEqual(ids);
    expect(ids[10] > ids[9] && ids[11] < "advanced/audio/~").toBe(true);
  });
});
