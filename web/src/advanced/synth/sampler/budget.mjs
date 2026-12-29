// What a sampler sound costs the HexBoard in each block of audio, and how many held notes fit
// beside its effects. Voices and effects share one budget: a sound with more effects holds fewer
// notes. The figures are peak render times in microseconds, measured on a HexBoard (the
// firmware's docs/sampler-qualification.md, 2026-12-28):
//   mono 16 + 4 from the card 1,984 to 2,002, stereo 8 + 4 1,959 to 1,960;
//   24 + 4 mono 2,720 and 12 + 4 stereo 2,570: about 92 a mono voice and 152 a stereo one;
//   one rack effect alone 133 to 265, of which about 90 is what any rack with an effect costs;
//   several together cost less than their sum, because their peaks do not fall in one block:
//   Reverb and EQ 310, with Filter 347, Reverb, Chorus and EQ 363, with Ensemble 411, all eight 556.
// What gives out first depends on where the sound is. One that plays from the card drops voices
// when rendering leaves too little time to read ahead: four effects beside 16 mono or 8 stereo
// voices played clean (peaks 2,391 and 2,273) and a fifth dropped one to five voices in 30 seconds
// (2,402 and 2,358); with a voice fewer, six and all eight played clean. One that fits the
// board's memory is read whole in the background once it is chosen, has nothing left to read,
// and runs until the block's deadline: all eight effects played clean beside 16 mono (2,536)
// and 8 stereo (2,665), as did 22 mono and 12 stereo voices dry (2,673 and 2,623); 24 mono
// underran once at 2,786. The Salamander pianos, whose note starts are all held in memory,
// stayed clean to 2,627 and underran at 2,736.
import { playbackLimits } from "./playback.mjs";
import { samplerEffects } from "./rackRecord.mjs";
import { soundSize } from "./size.mjs";

export const budget = {
  // The reckoned cost a sound may reach: from the card by kind, in memory, and the pianos.
  limit: { mono: 2450, stereo: 2400, memory: 2630, piano: 2630 },
  base: { mono: 170, stereo: 136 },
  voice: { mono: 92, stereo: 152 },
  piano: 280,                       // Dampers, resonance and accents.
  room: 190, ensemble: 55, drive: 30,
  rack: 90,                         // Any rack with an effect in it.
  effects: { 1: 72, 2: 175, 3: 50, 4: 90, 5: 43, 6: 58, 7: 88, 8: 53 },
  together: 0.7,                    // What each effect after the dearest adds, of its price alone.
};
/** The fewest held notes a sound is cut to for its effects; below this an effect is refused instead. */
export const fewestHeld = 4;

const bypassRow = 12, bypassColumn = 2;   // The rack's bypass bits: one per effect, by id - 1 (schema.ts fxBypassCell).
const playing = (rack) => (rack?.order ?? []).filter((id) => samplerEffects.includes(id) && !(rack.values[bypassRow][bypassColumn] >> (id - 1) & 1));

/** The sound's effects alone: its own Room, Ensemble and Drive, and its rack. The rack's Reverb plays through the room, so the two are never both charged. */
export function effectsCost(patch) {
  const s = patch.settings ?? {}, rack = playing(patch.rack);
  const own = (s.space > 0 && !rack.includes(2) ? budget.room : 0) + (s.ensemble > 0 ? budget.ensemble : 0) + (s.drive > 0 ? budget.drive : 0);
  if (!rack.length) return own;
  const prices = rack.map((id) => budget.effects[id]).sort((a, b) => b - a);
  return own + Math.round(budget.rack + prices[0] + budget.together * prices.slice(1).reduce((n, price) => n + price, 0));
}

/**
 * Where a sound stands: its cost with the held notes it asks for, whether that fits, and the most
 * held notes that fit beside its effects (its release tails are kept as chosen).
 */
export function soundBudget(patch) {
  const { voices, tails } = playbackLimits(patch), stereo = patch.assets.some((a) => a.channels.length === 2), kind = stereo ? "stereo" : "mono";
  const piano = !!patch.settings?.pianoDamper;
  const limit = budget.limit[piano ? "piano" : soundSize(patch).fit === "memory" ? "memory" : kind];
  const fixed = budget.base[kind] + (piano ? budget.piano : 0) + effectsCost(patch);
  const most = Math.floor((limit - fixed) / budget.voice[kind]) - tails;
  const cost = fixed + (voices + tails) * budget.voice[kind];
  return { cost, limit, fits: cost <= limit, voices, tails, most: Math.max(0, most), stereo, effects: effectsCost(patch) };
}

/**
 * The sound with its held notes lowered to what its effects leave room for, and whether that was
 * needed. Undefined when even `fewestHeld` notes do not fit: the change that asked for it is refused.
 */
export function fitVoices(patch) {
  const now = soundBudget(patch);
  if (now.fits) return { patch, lowered: false, voices: now.voices };
  if (now.most < fewestHeld) return undefined;
  return { patch: { ...patch, playback: { voices: now.most, tails: now.tails } }, lowered: true, voices: now.most };
}
