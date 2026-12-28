import type { FxRack } from "../schema.ts";
export const rackRecordBytes: number;
export const rackConnectionLimit: number;
export const samplerEffects: number[];
export function rackUsed(rack?: FxRack): boolean;
export function rackRecord(rack: FxRack): Uint8Array;
export function decodeRackRecord(bytes: Uint8Array): FxRack;
