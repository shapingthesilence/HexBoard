import type { BasicSoundBank } from "spessasynth_core";
import type { Patch } from "../prepare.mjs";

export interface Drum {
  /** The key that plays it. */
  key: number;
  name: string;
  /** false when it was left out, which makes its key silent. */
  kept: boolean;
  /** The key whose recording it plays, when that is another drum's. */
  borrows?: number;
}
/** How many of the sound's `total` recordings an entry applies to. */
interface Affected { recordings: number; total: number }
/** Something the conversion gave up. */
export type Change =
  | { code: "recordings"; from: number; to: number }
  | { code: "drums"; kept: number; total: number }
  /** This many drums play another drum's recording. */
  | { code: "sharedDrums"; drums: number }
  /** Up to `layers` recordings sounded together and are now one. */
  | ({ code: "layersBlended"; layers: number } & Affected)
  /** Notes had up to `layers` recordings for different strengths and use one. hardest: false when the one for the
   *  very hardest hits was passed over for the next. */
  | ({ code: "strengths"; layers: number; hardest: boolean } & Affected)
  /** Recordings that took turns on repeated notes and were left out. */
  | { code: "alternates"; dropped: number }
  /** Highest frequency kept and in the original, in Hz: the middle value of notes around middle C, or of a kit's drums. */
  | { code: "highsReduced"; kept: number; original: number }
  /** Seconds kept and in the original, of the recording that lost most. looped: its end then repeats. */
  | ({ code: "shortened"; seconds: number; original: number; looped: boolean } & Affected)
  /** Held notes repeat a short steady part, near middle C from `after` seconds on. */
  | ({ code: "steadyTone"; after: number } & Affected)
  /** Held notes go silent, near middle C from `after` seconds on. early: the original would still sound. */
  | ({ code: "endsOnItsOwn"; after: number; early: boolean } & Affected)
  /** Many held notes go on sounding where the original has died away. */
  | { code: "outlasts" }
  | ({ code: "stereoToMono" } & Affected)
  /** A moving tone filter is part of the recordings and no longer moves. */
  | ({ code: "filterBaked" } & Affected)
  /** Vibrato, tremolo or sliding pitch is part of the recordings. */
  | ({ code: "motionBaked" } & Affected)
  /** Vibrato, tremolo or sliding pitch was left out. */
  | ({ code: "motionDropped" } & Affected);

export interface ConvertOptions {
  /** Sample bytes on the board. */
  pool: number;
  /** Lowest and highest source key that matter most. Ignored when the sound has no notes there. */
  keys?: [low: number, high: number];
  /** Held notes never end. Ignored for kits. */
  sustain?: boolean;
  /** Source keys to keep in a kit. Ignored when none of them has a drum. */
  drums?: number[];
}
export type ConvertSource =
  | { bank: BasicSoundBank; presetId: number }
  /** drums: the map is a drum kit. */
  | { patch: Patch; drums?: boolean };
export interface Converted {
  bytes: Uint8Array;
  /** What `bytes` holds, for the controls in shape.mjs. */
  patch: Patch;
  changes: Change[];
  /** The gain at which a player of the source is as loud as BoardPreview is with the converted sound, to compare the two. */
  sourceGain: number;
  /** The source has no audible sound. */
  silent: boolean;
  kit: { drums: Drum[] } | null;
}
export function convert(source: ConvertSource, options: ConvertOptions): Promise<Converted>;
