import { envelopeTimeLabel } from "../../../views/classicSynth/classicSynthModel.ts";
import { ErrorCode } from "../../../protocol/index.ts";
import { rootFolderPath } from "../../../catalogs/deviceFolder.ts";
import type { SynthPresetValues } from "../../../catalogs/synthPresets.ts";
import { PresetSyncRefusal } from "../../../midi/presetSyncClient.ts";
import { noteName } from "../sampler/import.mjs";
import type { Change } from "../sampler/classic/convert.mjs";
import { fadeInMs, neutral } from "../sampler/classic/shape.mjs";
import { MAIN_NOTES, type Edit } from "./edits.ts";

const seconds = (value: number) => `${value < 10 ? value.toFixed(1) : Math.round(value)} s`;
/** A folder inside a sentence. */
export const folderText = (folder: string) => (folder === rootFolderPath ? "no folder" : `“${folder}”`);
/** A time the way a musician reads it. */
export const timeText = (ms: number) => (ms < 999.5 ? `${Math.round(ms)} ms` : seconds(ms / 1000));
const kiloHertz = (hz: number) => (hz / 1000).toFixed(1);
export const count = (number: number, one: string, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

/** How each control shows its setting. */
export const readout = {
  volume: (db: number) => (db ? `${db > 0 ? "+" : "−"}${Math.abs(db)} dB` : "Matched to other sounds"),
  tone: (value: number) => (value ? `${value > 0 ? "Brighter" : "Darker"} ${Math.abs(value)}` : "As recorded"),
  attack: (value: number) => (value ? timeText(Math.max(1, fadeInMs(value))) : "As recorded"),
  /** longest: how long the sound rings with this setting, in ms, unless each drum has its own time. */
  release: (value: number, longest?: number) => longest === undefined
    ? value ? `${value > 0 ? "Longer" : "Shorter"} ${Math.abs(value)}` : "As recorded"
    : `${value ? "" : "As recorded, "}${timeText(longest)}`,
  fade: (value: number) => seconds(value),
  cents: (value: number) => (value ? `${Math.abs(value)} cents ${value > 0 ? "higher" : "lower"}` : "As recorded"),
  octave: (value: number) => (value ? `${count(Math.abs(value), "octave")} ${value > 0 ? "higher" : "lower"}` : "As recorded"),
};

// Below this much treble the loss is easy to hear; above it only in bright sounds.
const DULL = 5000;
const SOFTENED = 8000;
const isDull = (change: Change, limit: number) => change.code === "highsReduced" && change.kept < limit && change.kept < 0.85 * change.original;

/** A change in plain words. edit: what the player chose, so that nothing is advised that is already done. loss: worth
 *  showing without being asked. */
export function changeText(change: Change, drums: boolean, { fit, settings }: Pick<Edit, "fit" | "settings"> = { fit: {}, settings: neutral }): { text: string; loss: boolean } {
  const say = (text: string, loss = false) => ({ text, loss });
  const held = "recordings" in change && "total" in change && change.recordings < change.total ? "Some held notes" : "Held notes";
  switch (change.code) {
    case "recordings": return say(`Uses ${change.to} of ${change.from} recordings, spread across the keys.`);
    case "drums": return say(`Keeps ${change.kept} of ${change.total} drums. The keys of the others are silent.`, true);
    case "sharedDrums": return say(`${count(change.drums, "drum plays", "drums play")} the recording of a similar drum.`);
    case "layersBlended": return say(`Up to ${change.layers} recordings sounded together on a note. They are blended into one.`);
    case "strengths": return say(change.hardest
      ? "Notes had recordings for soft and hard playing. HexBoard keys always play at full strength, so only the hardest is used."
      : "Notes had recordings for soft and hard playing. HexBoard keys always play at one strength, so one is used: the one just below the very hardest.");
    case "alternates": return say("Repeated notes took turns between recordings. Now they always use the same one.");
    case "highsReduced": {
      const loss = isDull(change, SOFTENED);
      const controls = [fit.keys?.[0] !== MAIN_NOTES.middle[0] && "Main notes", settings.tone <= 0 && "Tone"].filter(Boolean);
      const advice = drums ? " Keeping fewer drums makes the rest brighter." : controls.length ? ` ${controls.join(" or ")} can help.` : "";
      return say(`Less bright than the original, to fit: highs up to ${kiloHertz(change.kept)} kHz, from ${kiloHertz(change.original)} kHz.${loss ? advice : ""}`, loss);
    }
    case "shortened": return say(`The recording for the longest note is cut from ${seconds(change.original)} to ${seconds(change.seconds)}${change.looped ? ", and then repeats its last part" : ""}.`);
    case "steadyTone": return say(`${held} settle on a steady tone after ${seconds(change.after)}${settings.fade ? ", while they fade away" : ""}.`);
    case "endsOnItsOwn": return change.early
      ? say(`${held} end after ${seconds(change.after)}. The original lasts longer.${drums ? "" : " Choose Keep sounding to hold them."}`, true)
      : say(`${held} end by themselves after ${seconds(change.after)}, as in the original.`);
    case "outlasts": return settings.fade ? say(`Held notes fade away in ${seconds(settings.fade)}, as you chose.`) : say("Held notes keep sounding, and in the original they die away. Choose Fade away to end them.", true);
    case "stereoToMono": return say("Stereo became mono, because HexBoard plays one channel.");
    case "filterBaked": return say("The tone filter no longer moves as you play. Its sound is now part of the recordings.");
    case "motionBaked": return say("Vibrato and other movement is now part of the recordings.");
    case "motionDropped": return say("Built-in vibrato or other movement was left out.");
  }
}
/** The note in the list of sounds, or undefined when there is nothing a player needs to know before opening it. */
export const listNote = (changes: readonly Change[], drums: boolean) =>
  changes.some((change) => isDull(change, DULL)) ? "Less bright" : drums ? "Drum kit" : undefined;

/** Which keys, for a player: “D4 to B4”, or the names of drums. moved: semitones the Octave control has moved them. */
export function keysText(all: readonly number[], drumName?: (key: number) => string | undefined, moved = 0): string {
  const keys = all.map((key) => key - moved).filter((key) => key >= 0 && key < 128);
  if (!keys.length) return "no keys";
  if (drumName) {
    const names = keys.map((key) => drumName(key) ?? noteName(key));
    return names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
  }
  if (keys.length === 1) return `only ${noteName(keys[0])}`;
  if (all.length > 120) return "every key";
  const parted = keys.some((key, i) => i > 0 && key !== keys[i - 1] + 1);
  return parted ? `keys between ${noteName(keys[0])} and ${noteName(keys.at(-1)!)}` : `${noteName(keys[0])} to ${noteName(keys.at(-1)!)}`;
}

/** What a fix for one note adds up to: “2 dB louder, 5 cents flatter”. */
export const fixText = ({ gainDb, cents }: { gainDb: number; cents: number }) => [
  gainDb && `${Math.abs(gainDb)} dB ${gainDb > 0 ? "louder" : "quieter"}`,
  cents && `${Math.abs(cents)} cents ${cents > 0 ? "sharper" : "flatter"}`,
].filter(Boolean).join(", ");

/** The controls that the sound's own Amp envelope can replace, with its stages as bits of the override mask. */
export const envelopeControls = { attack: 0b00001, held: 0b01110, release: 0b10000 } as const;
export type EnvelopeControl = keyof typeof envelopeControls;
/** What the sound's Amp envelope sets instead of a control, or undefined when the control is in charge. */
export function envelopeText(control: EnvelopeControl, mask: number, values: SynthPresetValues): string | undefined {
  const time = (index?: number) => envelopeTimeLabel(index ?? 0);
  const set = mask & envelopeControls[control];
  if (!set) return undefined;
  const stages = [
    set & 1 && time(values.EnvelopeAttackIndex),
    set & 2 && `hold ${time(values.EnvelopeHoldIndex)}`,
    set & 4 && `decay ${time(values.EnvelopeDecayIndex)}`,
    set & 8 && `sustain ${Math.round(((values.EnvelopeSustainLevel ?? 127) / 127) * 100)}%`,
    set & 16 && time(values.EnvelopeReleaseIndex),
  ].filter(Boolean);
  return `Set to ${stages.join(", ")} in this sound's Amp envelope.`;
}

/** Why something failed on the HexBoard, and what to do about it. */
export function boardProblem(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (error instanceof PresetSyncRefusal) {
    if (error.errorCode === ErrorCode.StorageFull) return "Your HexBoard has no room for another sampler sound. Delete some sounds in the Library first.";
    if (error.errorCode === ErrorCode.Busy) return "Your HexBoard is busy. Wait a moment and send again.";
    return "Your HexBoard did not accept it. Send it again, and update the board's firmware if that does not help.";
  }
  return /timed out/i.test(text) ? "Your HexBoard did not answer. Check its cable and send again." : text;
}
