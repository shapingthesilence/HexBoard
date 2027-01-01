// What the editor makes of the files a new sound starts from.
import type { Recording } from "./prepare.d.mts";

/** Recordings that are hits, not notes of one instrument: more than one, and no pitch found in any. */
export const looksLikeKit = (recordings: Recording[]) => recordings.length > 1 && recordings.every(r => r.pitchSource === "fallback");

/** A name for a new sound from its files: the one file's own, or the words several share. Undefined when they share none. */
export function soundNameFor(recordings: Recording[], kit: boolean) {
  const names = recordings.map(r => (r.name ?? "").trim()).filter(Boolean);
  if (!names.length) return undefined;
  // "Organ C4" is the organ: a note at the end names the recording, not the sound.
  if (names.length === 1) return names[0].replace(/[\s_-]+[A-Ga-g][#b♯♭]?-?\d$/, "") || names[0];
  const words = names.map(name => name.split(/[\s_-]+/));
  let shared = 0;
  while (words.every(w => w[shared] !== undefined && w[shared].toLowerCase() === words[0][shared].toLowerCase())) shared++;
  const common = words[0].slice(0, shared).join(" ");
  return common.length >= 3 ? common : kit ? "Drum kit" : undefined;
}

/** A recording that has died away by its end, like a pluck or a hit: a loop would hold it as a drone. */
export function fadesAway(recording: Recording) {
  const wave = recording.channels[0], start = recording.start ?? 0, end = recording.end ?? wave.length, length = end - start;
  if (length < 64) return true;
  let peak = 0;
  for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(wave[i]));
  const tail = Math.max(32, Math.floor(length / 10));
  let power = 0;
  for (let i = end - tail; i < end; i++) power += wave[i] * wave[i];
  return Math.sqrt(power / tail) < 0.05 * peak;
}

/** A hit on a kit's key plays to its end whatever the key does: One shot. One with a loop, or that never dies away, is left as it is. */
export const kitHit = (recording: Recording): Recording => (recording.mode ?? 0) === 0 && fadesAway(recording) ? { ...recording, mode: 2 } : recording;
