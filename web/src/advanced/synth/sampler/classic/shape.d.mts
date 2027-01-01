import type { Patch } from "../prepare.mjs";

/** The whole-instrument controls. 0 is neutral for all of them. */
export interface ShapeSettings {
  /** dB, -12 to 3. */
  volume: number;
  /** -100 (darker) to 100 (brighter). */
  tone: number;
  /** Fade in, 0 to 100. See fadeInMs. */
  attack: number;
  /** Ring after release, -100 to 100. See ringMs. */
  release: number;
  /** Seconds a held note takes to fade away, up to 20. 0 keeps it as recorded. */
  fade: number;
  /** -2 to 2, positive is higher. */
  octave: number;
  /** -50 to 50, positive is higher. */
  cents: number;
}
/** A correction for the region that plays `key`, a key of the converted patch. */
export interface Fix { key: number; gainDb: number; cents: number }

export const neutral: Readonly<ShapeSettings>;
export const ranges: Readonly<Record<keyof ShapeSettings, [lowest: number, highest: number]>>;
export function fadeInMs(attack: number): number;
export function ringMs(release: number, setting: number): number;
export function shape(patch: Patch, settings?: Partial<ShapeSettings>): Patch;
export function applyFixes(patch: Patch, fixes?: Fix[]): Patch;
export function keysFixedWith(patch: Patch, key: number): { level: number[]; pitch: number[] };
