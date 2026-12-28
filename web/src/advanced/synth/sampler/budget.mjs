// What a sampler sound costs the HexBoard in each block of audio, and how many held notes fit
// beside its effects. Voices and effects share one budget: a sound with more effects holds fewer
// notes. The figures are peak render times in microseconds, measured on a HexBoard with the
// bench build of the shared rack (the firmware's docs/sampler-qualification.md, 2026-12-28):
//   mono 16 + 4 from the card 1,984 to 2,002, stereo 8 + 4 1,959 to 1,960;
//   24 + 4 mono 2,720 and 12 + 4 stereo 2,570, where voices began to drop out;
//   one rack effect alone 133 to 265, of which about 90 is what any rack with an effect costs.
// Sounds stay clean from the card up to about 2,300; the Salamander pianos, whose note starts
// are all held in memory, stayed clean to 2,627 and underran at 2,736.
import { playbackLimits } from "./playback.mjs";
import { samplerEffects } from "./rackRecord.mjs";

export const budget = {
  limit: 2300, pianoLimit: 2630,
  base: { mono: 170, stereo: 136 },
  voice: { mono: 92, stereo: 152 },
  piano: 280,                       // Dampers, resonance and accents.
  room: 190, ensemble: 55, drive: 30,
  rack: 90,                         // Any rack with an effect in it.
  effects: { 1: 72, 2: 175, 3: 50, 4: 90, 5: 43, 6: 58, 7: 88, 8: 53 },
};
/** The fewest held notes a sound is cut to for its effects; below this an effect is refused instead. */
export const fewestHeld = 4;

const bypassRow = 12, bypassColumn = 2;   // The rack's bypass bits: one per effect, by id - 1 (schema.ts fxBypassCell).
const playing = (rack) => (rack?.order ?? []).filter((id) => samplerEffects.includes(id) && !(rack.values[bypassRow][bypassColumn] >> (id - 1) & 1));

/** The sound's effects alone: its own Room, Ensemble and Drive, and its rack. The rack's Reverb plays through the room, so the two are never both charged. */
export function effectsCost(patch) {
  const s = patch.settings ?? {}, rack = playing(patch.rack);
  const own = (s.space > 0 && !rack.includes(2) ? budget.room : 0) + (s.ensemble > 0 ? budget.ensemble : 0) + (s.drive > 0 ? budget.drive : 0);
  return own + (rack.length ? budget.rack + rack.reduce((n, id) => n + budget.effects[id], 0) : 0);
}

/**
 * Where a sound stands: its cost with the held notes it asks for, whether that fits, and the most
 * held notes that fit beside its effects (its release tails are kept as chosen).
 */
export function soundBudget(patch) {
  const { voices, tails } = playbackLimits(patch), stereo = patch.assets.some((a) => a.channels.length === 2), kind = stereo ? "stereo" : "mono";
  const piano = !!patch.settings?.pianoDamper, limit = piano ? budget.pianoLimit : budget.limit;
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
