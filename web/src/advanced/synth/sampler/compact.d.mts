import type { Patch, Prepared, Progress } from "./prepare.mjs";
export const compactLimits: Readonly<{pcmBytes:number;maxPcmBytes:number;assets:number;zones:number;voices:number}>;
export function prepareCompactPatch(patch: Patch, progress?: (p: Progress) => void, pool?: number): Promise<Prepared>;
export function readCompactPatch(bytes: Uint8Array): Patch;
