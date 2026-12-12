// How Dynamic JI moves notes: saved with a sound, and once as the player's own.
// The HexBoard keeps it as these 22 bytes, in its files and in sampler instruments.
export const jiBytesLength = 22;
export const jiSources = 4;
const glideAuto = 0xffff;
const limits = { movement: 2, drift: 4, leader: 2, purity: 100 };
/** The defaults: glideMs null follows the sound's attack; routes are tenths of a percent of the whole range. */
export const defaultJi = () => ({ movement: 0, drift: 1, leader: 0, purity: 100, glideMs: null, purityRoutes: [0, 0, 0, 0], glideRoutes: [0, 0, 0, 0] });
const whole = (v, low, high) => Number.isInteger(v) && v >= low && v <= high;
const routes = v => Array.isArray(v) && v.length === jiSources && v.every(depth => whole(depth, -1000, 1000));
export function validateJi(value) {
  if (!value || Object.entries(limits).some(([key, most]) => !whole(value[key], 0, most)) ||
      (value.glideMs !== null && !whole(value.glideMs, 0, 1000)) || !routes(value.purityRoutes) || !routes(value.glideRoutes))
    throw Error("Invalid Dynamic JI settings.");
  const { movement, drift, leader, purity, glideMs, purityRoutes, glideRoutes } = value;
  return { movement, drift, leader, purity, glideMs, purityRoutes: [...purityRoutes], glideRoutes: [...glideRoutes] };
}
export function encodeJi(value) {
  const ji = validateJi(value), bytes = new Uint8Array(jiBytesLength), view = new DataView(bytes.buffer);
  bytes.set([ji.movement, ji.drift, ji.leader, ji.purity]);
  view.setUint16(4, ji.glideMs ?? glideAuto, true);
  [...ji.purityRoutes, ...ji.glideRoutes].forEach((depth, i) => view.setInt16(6 + 2 * i, depth, true));
  return bytes;
}
export function decodeJi(bytes) {
  if (bytes.length !== jiBytesLength) throw Error("Invalid Dynamic JI settings.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), glide = view.getUint16(4, true);
  const depths = Array.from({ length: 2 * jiSources }, (_, i) => view.getInt16(6 + 2 * i, true));
  return validateJi({ movement: bytes[0], drift: bytes[1], leader: bytes[2], purity: bytes[3], glideMs: glide === glideAuto ? null : glide, purityRoutes: depths.slice(0, jiSources), glideRoutes: depths.slice(jiSources) });
}
export const sameJi = (a, b) => JSON.stringify(validateJi(a)) === JSON.stringify(validateJi(b));
/** What a saved sound carries: nothing for the defaults, which an older sound has too. */
export const storedJi = value => value === undefined || sameJi(value, defaultJi()) ? undefined : validateJi(value);
