import type { Patch } from "./prepare.mjs";
export const budget: { limit: { mono: number; stereo: number; memory: number; piano: number }; together: number; base: { mono: number; stereo: number }; voice: { mono: number; stereo: number }; piano: number; room: number; ensemble: number; drive: number; rack: number; effects: Record<number, number> };
export const fewestHeld: number;
export function effectsCost(patch: Patch): number;
export function soundBudget(patch: Patch): { cost: number; limit: number; fits: boolean; voices: number; tails: number; most: number; stereo: boolean; effects: number };
export function fitVoices(patch: Patch): { patch: Patch; lowered: boolean; voices: number } | undefined;
