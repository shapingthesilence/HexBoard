export interface SteadyLimits {
  /** The most a stretch of the loop may differ from the recording, as a share of its level (root mean square). */
  difference: number;
  /** The most any single frame may differ, as a share of the same level. */
  peak: number;
  /** The most the loop's pitch may differ from the recording's, in cents. */
  cents: number;
  /** Frames in each stretch that is compared. */
  window: number;
}
export const steadyLimits: SteadyLimits;
export interface SteadyLoop {
  /** The recording up to the loop's end; the loop is one pass of the repeat, read at `speed`. */
  channels: Float32Array[];
  loopStart: number;
  loopEnd: number;
  /** How many frames longer than the loop the repeat was: between -0.5 and 0.5. */
  drift: number;
  /** Frames of the recording read for each frame of the loop: 1 + drift / the loop's length. */
  speed: number;
  /** The largest differences found, as shares of the recording's level. */
  difference: number;
  peak: number;
}
export function steadyLoop(
  channels: Float32Array[],
  rate: number,
  options?: { rest?: number; shortest?: number; limits?: Partial<SteadyLimits> },
): SteadyLoop | undefined;
