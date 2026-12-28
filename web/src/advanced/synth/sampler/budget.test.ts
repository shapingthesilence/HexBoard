import { describe, expect, it } from "vitest";
import { defaultFx, fxBypassCell, fxBypassPatch } from "../schema.ts";
import { budget, effectsCost, fewestHeld, fitVoices, soundBudget } from "./budget.mjs";
import type { Patch } from "./prepare.mjs";

const mono = new Float32Array(64), sound = (over: object = {}, channels = 1): Patch => ({
  name: "Budget", assets: [{ name: "Tone", rate: 44100, rootMidi: 57, channels: Array(channels).fill(mono) }], ...over,
} as Patch);
const rack = (...order: number[]) => ({ ...defaultFx(), order });

describe("voices and effects share a sampler sound's budget", () => {
  it("reckons the measured cases as the board played them", () => {
    // 16 + 4 mono and 8 + 4 stereo play clean from the card, dry and with the sound's own effects.
    expect(soundBudget(sound())).toMatchObject({ cost: 2010, fits: true, voices: 16, tails: 4 });
    expect(soundBudget(sound({ playback: { voices: 8, tails: 4 } }, 2))).toMatchObject({ cost: 1960, fits: true });
    expect(soundBudget(sound({ settings: { space: 0.2, ensemble: 0.35, drive: 0.25 } })).fits).toBe(true);
    // 24 + 4 mono and 12 + 4 stereo dropped voices.
    expect(soundBudget(sound({ playback: { voices: 24, tails: 4 } })).fits).toBe(false);
    expect(soundBudget(sound({ playback: { voices: 12, tails: 4 } }, 2)).fits).toBe(false);
    // One Reverb beside 16 mono voices played clean; all eight effects dropped voices.
    expect(soundBudget(sound({ rack: rack(2) })).fits).toBe(true);
    expect(soundBudget(sound({ rack: rack(1, 2, 3, 4, 5, 6, 7, 8) })).fits).toBe(false);
    // The Salamander piano with its Room, or with the rack's Reverb in its place, played clean; four effects underran.
    const piano = { settings: { pianoDamper: 1, space: 0.2 } };
    expect(soundBudget(sound(piano))).toMatchObject({ cost: 2480, fits: true });
    expect(soundBudget(sound({ ...piano, rack: rack(2) })).fits).toBe(true);
    expect(soundBudget(sound({ ...piano, rack: rack(4, 7, 6, 2) })).fits).toBe(false);
    // EQ and Reverb played clean once at 16 notes, 275 us inside the deadline: too near the edge to promise, so it holds 15.
    expect(soundBudget(sound({ ...piano, rack: rack(7, 2) }))).toMatchObject({ fits: false, most: 15 });
  });
  it("charges the room once, and nothing for a bypassed effect", () => {
    expect(effectsCost(sound({ settings: { space: 0.2 } }))).toBe(budget.room);
    expect(effectsCost(sound({ settings: { space: 0.2 }, rack: rack(2) }))).toBe(budget.rack + budget.effects[2]);
    expect(fxBypassCell).toEqual([12, 2]);
    expect(effectsCost(sound({ rack: fxBypassPatch(rack(7, 2), 2, true) }))).toBe(budget.rack + budget.effects[7]);
    expect(effectsCost(sound({ rack: rack() }))).toBe(0);
  });
  it("gives up held notes for effects, down to a floor", () => {
    const eqAndReverb = sound({ rack: rack(7, 2) }), fitted = fitVoices(eqAndReverb)!;
    expect(soundBudget(eqAndReverb)).toMatchObject({ fits: false, most: 15 });
    expect(fitted).toMatchObject({ lowered: true, voices: 15 });
    expect(fitted.patch.playback).toEqual({ voices: 15, tails: 4 });
    expect(soundBudget(fitted.patch).fits).toBe(true);
    expect(fitVoices(sound({ rack: rack(2) }))).toMatchObject({ lowered: false, voices: 16 });
    // Stereo voices cost more: the same rack leaves a stereo sound fewer.
    expect(fitVoices(sound({ rack: rack(7, 2), playback: { voices: 8, tails: 4 } }, 2))!.voices).toBe(7);
    // All eight effects still leave a stereo sound five held notes.
    expect(fitVoices(sound({ rack: rack(1, 2, 3, 4, 5, 6, 7, 8), playback: { voices: 8, tails: 4 } }, 2))!.voices).toBe(5);
    // Were there room for fewer than the floor, the change would be refused, not the sound left with almost none.
    const limit = budget.limit; budget.limit = 1500;
    try { expect(soundBudget(sound({ rack: rack(1, 2, 3, 4, 5, 6, 7, 8) }, 2)).most).toBeLessThan(fewestHeld); expect(fitVoices(sound({ rack: rack(1, 2, 3, 4, 5, 6, 7, 8) }, 2))).toBeUndefined(); }
    finally { budget.limit = limit; }
  });
});
