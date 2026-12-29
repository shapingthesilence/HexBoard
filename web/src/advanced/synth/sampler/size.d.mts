import type {Patch} from './prepare.mjs';
export type SoundFit = 'memory' | 'card' | 'crowded';
export interface SoundSize {bytes: number; audio: number; pages: number; recordings: number; copies: number; starts: number; reserve: number; fit: SoundFit; stereo: boolean}
export const memoryPages: number;
export const streamPages: number;
export function soundSize(patch: Patch): SoundSize;
export function sizeNote(size: SoundSize): {state: SoundFit; label: string; detail: string};
