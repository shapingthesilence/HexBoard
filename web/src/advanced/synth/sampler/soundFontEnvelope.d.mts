export function boardCurve(x: number, bend: number): number;
export function fitStage(depth: number, bend?: number): { scale: number; bend: number; error: number };
type Falling = { decay?: number; release?: number; sustain?: number };
type Shaped = { decay?: number; release?: number; sustain?: number; decayShape?: number; releaseShape?: number };
/** How far below full a level lies, as a share of the 100 dB a straight fall's time stands for. */
export function fallDepth(level: number): number;
/** The longest a straight fall's 100 dB may take, in ms. */
export const longestFall: number;
/** The board's curved stages nearest a straight region's falls, in ms. */
export function curvedTimes(zone: Falling, settings?: Shaped): { decay: number; release: number };
/** The straight falls nearest a region's curved stages, in ms for 100 dB. */
export function straightTimes(zone: Falling, settings?: Shaped): { decay: number; release: number };
/** Marks imported SoundFont regions as falling straight in decibels and returns the bends an older board's curved stages use. */
export function fitEnvelopes(regions: (Falling & { lowMidi: number; highMidi: number; straight?: boolean })[]): { decayShape: number; releaseShape: number };
