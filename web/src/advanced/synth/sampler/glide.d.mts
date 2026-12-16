import type {Glide} from '../mono.ts';
export const glideParameter: number;
export const glideOffParameter: number;
export const maximumGlideMs: number;
export function validGlide(word: number): boolean;
export function glideFromWord(word: number, off?: number): Glide;
export function glideToWord(glide: Glide): number;
export function readGlide(header: Uint8Array): {word: number; off: number};
export function writeGlide(header: Uint8Array, word: number, off?: number): void;
