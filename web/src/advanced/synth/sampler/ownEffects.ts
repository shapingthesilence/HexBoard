// A sampler sound once had three effects of its own: Room, Ensemble and Drive. The shared rack
// has the same three, made by the same code on the board, so a sound that still carries its own
// is given the rack's instead, set to sound as it did. The board keeps playing the old settings
// of files that were never opened here.
import { defaultFx, distortionUnity, fxBypassed, fxShared, fxSharedRow, roomDecaySeconds, roomDecayWord, type FxRack } from "../schema.ts";
import { defaults } from "./encode.mjs";
import type { Patch } from "./prepare.d.mts";

const word = (value: number) => Math.round(65535 * Math.max(0, Math.min(1, value)));
const reverb = 2, ensemble = 6, distortion = 1;

/** Whether the sound still has an effect of its own playing. */
export const hasOwnEffects = (patch: Patch) => { const s = { ...defaults, ...patch.settings }; return s.space > 0 || s.ensemble > 0 || s.drive > 0; };

/**
 * The sound with its own effects moved into its rack: Ensemble, Reverb, Distortion, in the
 * order the board played them, ahead of what the rack already held. An effect the rack already
 * has keeps the rack's settings (the board played the rack's Reverb in place of the Room).
 */
export function ownEffectsToRack(patch: Patch): Patch {
  if (!hasOwnEffects(patch)) return patch;
  const settings = { ...defaults, ...patch.settings }, rack: FxRack = patch.rack ? { ...patch.rack, values: patch.rack.values.map((row) => [...row]) } : defaultFx();
  const added: number[] = [];
  if (settings.ensemble > 0 && !rack.order.includes(ensemble)) {
    // Two voices at full width and the plain rate: what the sampler's own ensemble was.
    rack.values[ensemble] = [word(settings.ensemble), 65535, 0, 32768]; added.push(ensemble);
  }
  if (settings.space > 0 && !rack.order.includes(reverb)) {
    // The sampler's room shrank with decays under a second; the rack has that as Room size.
    const seconds = Math.max(.2, Math.min(8, settings.roomDecay / 1000));
    rack.values[1] = [word(settings.space), roomDecayWord(seconds), word(settings.roomTone), word(settings.roomWidth)];
    rack.values[fxSharedRow][fxShared.roomSize] = Math.round(65535 * (Math.min(1, seconds) - .1) / .9);
    added.push(reverb);
  }
  if (settings.drive > 0 && !rack.order.includes(distortion)) {
    // Drive was up to 16 times into the soft curve, mixed in by the same amount. The rack turns
    // its shaped signal down as Drive rises; Output puts that back.
    const drive = Math.log2(1 + 15 * settings.drive) / 8, trimOctaves = 1.5 * (1 - 2 ** (-4 * drive));
    rack.values[0] = [word(drive), word(settings.drive), 0, Math.round(distortionUnity + trimOctaves * 32767 / 3)]; added.push(distortion);
  }
  return { ...patch, settings: { ...patch.settings, space: 0, ensemble: 0, drive: 0 }, rack: { ...rack, order: [...added, ...rack.order] } };
}

/** What the browser can play of a rack: its Reverb, as the room the preview already makes. */
export function roomOfRack(rack: FxRack | undefined) {
  if (!rack?.order.includes(reverb) || fxBypassed(rack, reverb)) return { space: 0 };
  const [amount, decay, tone, width] = rack.values[1];
  return { space: amount / 65535, roomDecay: Math.round(roomDecaySeconds(decay) * 1000), roomTone: tone / 65535, roomWidth: width / 65535 };
}
