import type {Glide} from '../mono.ts';
export const glideParameter: number;
export const maximumGlideMs: number;
export function validGlide(word: number): boolean;
export function glideFromWord(word: number): Glide;
export function glideToWord(glide: Glide): number;
export function readGlide(header: Uint8Array): number;
export function writeGlide(header: Uint8Array, word: number): void;
