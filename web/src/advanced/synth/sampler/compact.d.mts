import type { Patch, Prepared, Progress, Recording } from "./prepare.mjs";
export const compactLimits: Readonly<{pcmBytes:number;maxPcmBytes:number;assets:number;zones:number;voices:number}>;
/** The MIDI notes between which a region can play its recording on the board. */
export function playableRange(recording: Pick<Recording, "rate" | "rootMidi">, keyTrack: number): [lowest: number, highest: number];
/** A name as the instrument holds it: ASCII, 31 characters, never empty. */
export function instrumentName(name?: string): string;
export function prepareCompactPatch(patch: Patch, progress?: (p: Progress) => void, pool?: number): Promise<Prepared>;
export function readCompactPatch(bytes: Uint8Array): Patch;
