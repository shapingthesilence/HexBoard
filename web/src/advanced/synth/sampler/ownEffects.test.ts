import { describe, expect, it } from "vitest";
import { defaultFx, distortionDriveDb, distortionOutputDb, distortionUnity, fxBypassPatch, fxShared, fxSharedRow, roomDecaySeconds, roomScale } from "../schema.ts";
import { hasOwnEffects, ownEffectsToRack, roomOfRack } from "./ownEffects.ts";
import type { Patch } from "./prepare.d.mts";

const tone = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i / 4));
const sound = (settings: Patch["settings"], rack?: Patch["rack"]): Patch => ({ name: "Test", assets: [{ name: "Tone", rate: 44100, rootMidi: 60, channels: [tone] }], zones: [{ asset: 0, lowMidi: 0, highMidi: 127 }], settings, rack });

describe("a sampler sound's own effects become rack effects", () => {
  it("leaves a sound without them alone", () => {
    const dry = sound({ space: 0, ensemble: 0, drive: 0 });
    expect(hasOwnEffects(dry)).toBe(false);
    expect(ownEffectsToRack(dry)).toBe(dry);
    expect(hasOwnEffects(sound(undefined))).toBe(false);
  });

  it("puts them in the order the board played them, ahead of the rack's", () => {
    const moved = ownEffectsToRack(sound({ space: .2, ensemble: .35, drive: .25 }, { ...defaultFx(), order: [7, 4] }));
    expect(moved.rack!.order).toEqual([6, 2, 1, 7, 4]);
    expect(moved.settings).toMatchObject({ space: 0, ensemble: 0, drive: 0 });
    expect(hasOwnEffects(moved)).toBe(false);
  });

  it("sets the Reverb to the room the sampler made, which shrank with decays under a second", () => {
    const long = ownEffectsToRack(sound({ space: .2, roomDecay: 2400, roomTone: .5, roomWidth: .75 })).rack!;
    expect(long.values[1][0]).toBe(Math.round(.2 * 65535));
    expect(roomDecaySeconds(long.values[1][1])).toBeCloseTo(2.4, 3);
    expect(long.values[1][2] / 65535).toBeCloseTo(.5, 4);
    expect(long.values[1][3] / 65535).toBeCloseTo(.75, 4);
    expect(roomScale(long.values[fxSharedRow][fxShared.roomSize])).toBeCloseTo(1, 4);
    const short = ownEffectsToRack(sound({ space: .2, roomDecay: 500 })).rack!;
    expect(roomScale(short.values[fxSharedRow][fxShared.roomSize])).toBeCloseTo(.5, 4);     // The board's roomSize(seconds).
    expect(roomScale(ownEffectsToRack(sound({ space: .2, roomDecay: 200 })).rack!.values[fxSharedRow][fxShared.roomSize])).toBeCloseTo(.2, 4);
  });

  it("sets the Ensemble to two voices at full width and the plain rate", () => {
    expect(ownEffectsToRack(sound({ ensemble: .35 })).rack!.values[6]).toEqual([Math.round(.35 * 65535), 65535, 0, 32768]);
  });

  it("sets the Distortion to the same curve, drive and level", () => {
    for (const amount of [.1, .25, .6, 1]) {
      const [drive, mix, character, output] = ownEffectsToRack(sound({ drive: amount })).rack!.values[0];
      // The sampler drove the soft curve by 1 + 15 x amount and mixed it in by the amount.
      expect(10 ** (distortionDriveDb * drive / 65535 / 20)).toBeCloseTo(1 + 15 * amount, 2);
      expect(mix / 65535).toBeCloseTo(amount, 4);
      expect(character).toBe(0);
      // Output undoes the board's automatic trim, 2^(-1.5 (1 - 2^(-4 drive))) (fx_rack.h distortionTrim).
      const trim = 2 ** (-1.5 * (1 - 2 ** (-4 * drive / 65535))), level = 10 ** (distortionOutputDb * (output - distortionUnity) / 32767 / 20);
      expect(level * trim).toBeCloseTo(1, 3);
    }
  });

  it("keeps the rack's own setting of an effect it already has", () => {
    const rack = { ...defaultFx(), order: [2] }; rack.values[1] = [1234, 2345, 3456, 4567];
    const moved = ownEffectsToRack(sound({ space: .4, ensemble: .2 }, rack));
    expect(moved.rack!.order).toEqual([6, 2]);
    expect(moved.rack!.values[1]).toEqual([1234, 2345, 3456, 4567]);
    expect(moved.settings!.space).toBe(0);
  });

  it("gives the browser the rack's Reverb to play as its room", () => {
    const rack = ownEffectsToRack(sound({ space: .2, roomDecay: 2400, roomTone: .5, roomWidth: .75 })).rack!;
    const room = roomOfRack(rack);
    expect(room.space).toBeCloseTo(.2, 4); expect(room.roomDecay).toBeCloseTo(2400, -1); expect(room.roomTone).toBeCloseTo(.5, 4); expect(room.roomWidth).toBeCloseTo(.75, 4);
    expect(roomOfRack(fxBypassPatch(rack, 2, true))).toEqual({ space: 0 });
    expect(roomOfRack(undefined)).toEqual({ space: 0 });
  });
});
