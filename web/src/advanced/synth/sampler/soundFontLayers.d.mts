import type { Recording, Zone } from "./prepare.mjs";
/**
 * Mixes regions that sound together into one recording per group, when one voice plays the mix
 * exactly as the layers played. Otherwise the lists come back unchanged, with `blocked` saying why.
 */
export function mixLayers<A extends Recording, Z extends Zone>(
  assets: A[],
  zones: Z[],
  limits?: { recordings: number; zones: number },
): { assets: A[]; zones: Z[]; mixed: number; blocked?: string };
