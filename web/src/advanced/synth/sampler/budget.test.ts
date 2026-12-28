import { describe, expect, it } from "vitest";
import { defaultFx, fxBypassCell, fxBypassPatch } from "../schema.ts";
import { budget, effectsCost, fewestHeld, fitVoices, soundBudget } from "./budget.mjs";
import type { Patch } from "./prepare.mjs";
import { soundSize } from "./size.mjs";

// A short tone is held whole in memory; nine megabytes play from the card.
const short = new Float32Array(64), long = new Float32Array(4_600_000);
const sound = (over: object = {}, channels = 1, wave = short): Patch => ({
  name: "Budget", assets: [{ name: "Tone", rate: 44100, rootMidi: 57, channels: Array(channels).fill(wave) }], ...over,
} as Patch);
const card = (over: object = {}, channels = 1) => sound(over, channels, channels === 2 ? long.subarray(0, long.length / 2) : long);
const stereo = { playback: { voices: 8, tails: 4 } };
const rack = (...order: number[]) => ({ ...defaultFx(), order });
const all = [1, 2, 3, 4, 5, 6, 7, 8];

describe("voices and effects share a sampler sound's budget", () => {
  it("knows where each test sound lives", () => {
    expect(soundSize(sound()).fit).toBe("memory");
    expect(soundSize(card()).fit).toBe("card");
    expect(soundSize(card({}, 2)).fit).toBe("card");
  });
  it("reckons sounds from the card as the board played them", () => {
    // 16 + 4 mono and 8 + 4 stereo play clean, dry and with up to four effects; a fifth dropped voices.
    expect(soundBudget(card())).toMatchObject({ cost: 2010, limit: 2450, fits: true, voices: 16, tails: 4 });
    expect(soundBudget(card(stereo, 2))).toMatchObject({ cost: 1960, limit: 2400, fits: true });
    for (const order of [[2], [2, 7], [2, 7, 5], [2, 4, 7], [2, 4, 6, 7]]) {
      expect(soundBudget(card({ rack: rack(...order) })).fits).toBe(true);
      expect(soundBudget(card({ ...stereo, rack: rack(...order) }, 2)).fits).toBe(true);
    }
    for (const order of [[2, 4, 6, 7, 5], [1, 2, 4, 6, 7, 5], [1, 2, 3, 4, 6, 7, 5], all]) {
      expect(soundBudget(card({ rack: rack(...order) })).fits).toBe(false);
      expect(soundBudget(card({ ...stereo, rack: rack(...order) }, 2)).fits).toBe(false);
    }
    // 24 + 4 mono and 12 + 4 stereo dropped voices with no effects at all.
    expect(soundBudget(card({ playback: { voices: 24, tails: 4 } })).fits).toBe(false);
    expect(soundBudget(card({ playback: { voices: 12, tails: 4 } }, 2)).fits).toBe(false);
  });
  it("gives a sound held in memory the whole block", () => {
    // All eight effects played clean beside 16 mono and 8 stereo voices; 20 mono with them came late.
    expect(soundBudget(sound({ rack: rack(...all) }))).toMatchObject({ limit: 2630, fits: true });
    expect(soundBudget(sound({ ...stereo, rack: rack(...all) }, 2)).fits).toBe(true);
    expect(soundBudget(sound({ playback: { voices: 20, tails: 4 }, rack: rack(...all) })).fits).toBe(false);
    // 24 mono with a Reverb and 12 stereo with one both underran.
    expect(soundBudget(sound({ playback: { voices: 24, tails: 4 }, rack: rack(2) })).fits).toBe(false);
    expect(soundBudget(sound({ playback: { voices: 12, tails: 4 }, rack: rack(2) }, 2)).fits).toBe(false);
  });
  it("holds the pianos to what they played", () => {
    // With the rack's Reverb, and with EQ before it, the Salamander played clean; four effects underran.
    const piano = { settings: { pianoDamper: 1 } };
    expect(soundBudget(card({ ...piano, rack: rack(2) }))).toMatchObject({ limit: 2630, fits: true });
    expect(soundBudget(card({ ...piano, rack: rack(7, 2) })).fits).toBe(true);
    expect(soundBudget(card({ ...piano, rack: rack(4, 7, 6, 2) })).fits).toBe(false);
    // A piano's own Room, in a file the editor never opened, is priced as before.
    expect(soundBudget(card({ settings: { pianoDamper: 1, space: 0.2 } }))).toMatchObject({ cost: 2480, fits: true });
  });
  it("charges effects together less than their sum, the room once, and nothing for a bypassed effect", () => {
    expect(effectsCost(sound({ rack: rack(2) }))).toBe(budget.rack + budget.effects[2]);
    expect(effectsCost(sound({ rack: rack(7, 2) }))).toBe(Math.round(budget.rack + budget.effects[2] + budget.together * budget.effects[7]));
    // The measured racks, each reckoned at or a little over what it took: 310, 347, 363, 411 and 556.
    expect([[2, 7], [2, 7, 5], [2, 4, 7], [2, 4, 6, 7], all].map(order => effectsCost(sound({ rack: rack(...order) })))).toEqual([327, 357, 390, 430, 583]);
    expect(effectsCost(sound({ settings: { space: 0.2 } }))).toBe(budget.room);
    expect(effectsCost(sound({ settings: { space: 0.2 }, rack: rack(2) }))).toBe(budget.rack + budget.effects[2]);
    expect(fxBypassCell).toEqual([12, 2]);
    expect(effectsCost(sound({ rack: fxBypassPatch(rack(7, 2), 2, true) }))).toBe(budget.rack + budget.effects[7]);
    expect(effectsCost(sound({ rack: rack() }))).toBe(0);
  });
  it("gives up held notes for effects, down to a floor", () => {
    const five = card({ rack: rack(2, 4, 6, 7, 5) }), fitted = fitVoices(five)!;
    expect(soundBudget(five)).toMatchObject({ fits: false, most: 15 });
    expect(fitted).toMatchObject({ lowered: true, voices: 15 });
    expect(fitted.patch.playback).toEqual({ voices: 15, tails: 4 });
    expect(soundBudget(fitted.patch).fits).toBe(true);
    expect(fitVoices(card({ rack: rack(2, 4, 6, 7) }))).toMatchObject({ lowered: false, voices: 16 });
    // Stereo voices cost more: all eight effects leave a stereo sound from the card seven held notes, a mono one fourteen.
    expect(fitVoices(card({ ...stereo, rack: rack(...all) }, 2))!.voices).toBe(7);
    expect(fitVoices(card({ rack: rack(...all) }))!.voices).toBe(14);
    // Were there room for fewer than the floor, the change would be refused, not the sound left with almost none.
    const limit = budget.limit.stereo; budget.limit.stereo = 1500;
    try { expect(soundBudget(card({ rack: rack(...all) }, 2)).most).toBeLessThan(fewestHeld); expect(fitVoices(card({ rack: rack(...all) }, 2))).toBeUndefined(); }
    finally { budget.limit.stereo = limit; }
  });
});
