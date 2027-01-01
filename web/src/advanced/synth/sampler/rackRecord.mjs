// A sampler sound's effects rack as its file carries it (the firmware's
// src/sampler/rack_record.h): header flag 16 and one 256-byte record after the
// motion records.
//   0  'R'   1  version   2  connections   3  0
//   4  order, 8 effect ids, 0 after the last
//  12  values, 16 rows of four 16-bit words
// 140  steps, 16 words
// 172  connections, 9 of {control id, source id, 0, 0, 32-bit depth}
// 244  0   252  CRC-32 of everything before it
import { crc32 } from "./prepare.mjs";

export const rackRecordBytes = 256, rackConnectionLimit = 9;
/** The Delay needs memory the sampler keeps for its recordings. */
export const samplerEffects = [1, 2, 3, 4, 5, 6, 7, 8];
// The rack's controls and sources by the ids a file stores, in the rack's own order (schema.ts
// fxTargetIds, and fxSourceIds as the modulation sources they stand for).
const controls = [0, 1, 4, 5, 6, 8, 9, 10, 12, 13, 14, 20, 21, 22, 24, 25, 32, 36, 37, 38, 56, 57, 58, 59];
const sources = [3, 4, 6, 9, 10, 12, 8];
const rows = 16, outputRow = 11, outputColumn = 2, unity = 41285;
const word = (v) => Number.isInteger(v) && v >= 0 && v <= 65535;

/** Whether a rack changes the sound at all: one that does not is left out of the file, which then plays on any firmware. */
export function rackUsed(rack) {
  return !!rack && (rack.order.length > 0 || rack.values[outputRow][outputColumn] !== unity);
}

/** The connections a rack has, as the record lists them. */
function connections(rack) {
  const list = [];
  (rack.routes ?? []).forEach((depth, i) => {
    if (depth) list.push({ control: controls[Math.floor(i / sources.length)], source: sources[i % sources.length], depth });
  });
  return list;
}

export function rackRecord(rack) {
  if (!rack || !Array.isArray(rack.order) || rack.order.length > 8 || new Set(rack.order).size !== rack.order.length ||
      !Array.isArray(rack.values) || rack.values.length !== rows || rack.values.some((r) => !Array.isArray(r) || r.length !== 4 || !r.every(word)) ||
      !Array.isArray(rack.steps) || rack.steps.length !== 16 || !rack.steps.every(word) ||
      (rack.routes && rack.routes.length !== controls.length * sources.length))
    throw Error("Invalid effects rack.");
  if (rack.order.some((id) => !samplerEffects.includes(id))) throw Error("EmberTape has no Delay yet. Remove it from the effects.");
  const list = connections(rack);
  if (list.length > rackConnectionLimit) throw Error(`An EmberTape sound holds up to ${rackConnectionLimit} effect connections. Remove ${list.length - rackConnectionLimit}.`);
  const bytes = new Uint8Array(rackRecordBytes), view = new DataView(bytes.buffer);
  bytes[0] = 0x52; bytes[1] = 1; bytes[2] = list.length;
  bytes.set(rack.order, 4);
  rack.values.flat().forEach((v, i) => view.setUint16(12 + 2 * i, v, true));
  rack.steps.forEach((v, i) => view.setUint16(140 + 2 * i, v, true));
  list.forEach((c, i) => { bytes[172 + 8 * i] = c.control; bytes[173 + 8 * i] = c.source; view.setInt32(176 + 8 * i, c.depth, true); });
  view.setUint32(252, crc32(bytes.subarray(0, 252)), true);
  return bytes;
}

export function decodeRackRecord(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, rackRecordBytes);
  if (bytes.length < rackRecordBytes || bytes[0] !== 0x52 || bytes[3] || bytes[2] > rackConnectionLimit || crc32(bytes.subarray(0, 252)) !== view.getUint32(252, true))
    throw Error("Invalid effects in this sound.");
  if (bytes[1] !== 1) throw Error("This sound's effects need a newer HexBoard Sync.");
  const end = bytes.subarray(4, 12).indexOf(0), order = Array.from(bytes.subarray(4, end < 0 ? 12 : 4 + end));
  const routes = Array(controls.length * sources.length).fill(0);
  for (let i = 0; i < bytes[2]; i++) {
    const control = controls.indexOf(bytes[172 + 8 * i]), source = sources.indexOf(bytes[173 + 8 * i]);
    if (control >= 0 && source >= 0) routes[control * sources.length + source] = view.getInt32(176 + 8 * i, true);
  }
  return {
    room: true,
    order,
    values: Array.from({ length: rows }, (_, r) => Array.from({ length: 4 }, (_, c) => view.getUint16(12 + 2 * (r * 4 + c), true))),
    steps: Array.from({ length: 16 }, (_, i) => view.getUint16(140 + 2 * i, true)),
    routes,
  };
}
