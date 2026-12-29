// More records: a section at the end of a sound file's settings that the board reads by label,
// so that a later addition is one more record and not a new kind of file. Firmware passes over
// a record it does not know, unless the record says it must be understood; then it refuses the
// sound. Eight bytes open the section ('X', version 1, the number of records, the section's
// length), and eight open each record (label, version, flags, zero, the body's length); a body
// is padded with zeros to four bytes. docs/sampler-format.md in the Advanced firmware has the layout.
export const moreFlag = 32,
  moreMaximumBytes = 65536,
  required = 1;
const pad = (n) => (n + 3) & ~3;

/** The section holding `records` ({label, version, flags, body}), or no bytes when there are none. */
export function moreSection(records) {
  if (!records.length) return new Uint8Array(0);
  const length = 8 + records.reduce((n, r) => n + 8 + pad(r.body.length), 0);
  if (length > moreMaximumBytes) throw Error("This sound's extra settings exceed what a sound file holds.");
  const bytes = new Uint8Array(length),
    v = new DataView(bytes.buffer);
  bytes[0] = 0x58;
  bytes[1] = 1;
  v.setUint16(2, records.length, true);
  v.setUint32(4, length, true);
  let at = 8;
  for (const r of records) {
    const label = typeof r.label === "string" ? r.label.charCodeAt(0) : r.label;
    if (!Number.isInteger(label) || label < 1 || label > 255 || !Number.isInteger(r.version) || r.version < 0 || r.version > 255)
      throw Error("Invalid sound record.");
    bytes[at] = label;
    bytes[at + 1] = r.version;
    bytes[at + 2] = r.flags ?? 0;
    v.setUint32(at + 4, r.body.length, true);
    bytes.set(r.body, at + 8);
    at += 8 + pad(r.body.length);
  }
  return bytes;
}

/** The records of the section that starts `bytes`, and the section's length. */
export function readMoreSection(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || bytes[0] !== 0x58 || bytes[1] !== 1) throw Error("Invalid sound records.");
  const count = v.getUint16(2, true),
    length = v.getUint32(4, true),
    records = [];
  if (length < 8 || length > bytes.length || length > moreMaximumBytes || length & 3) throw Error("Invalid sound records.");
  let at = 8;
  for (let i = 0; i < count; i++) {
    if (at + 8 > length) throw Error("Invalid sound records.");
    const size = v.getUint32(at + 4, true);
    if (!bytes[at] || bytes[at + 3] || at + 8 + pad(size) > length) throw Error("Invalid sound records.");
    records.push({ label: String.fromCharCode(bytes[at]), version: bytes[at + 1], flags: bytes[at + 2], body: bytes.slice(at + 8, at + 8 + size) });
    at += 8 + pad(size);
  }
  if (at !== length) throw Error("Invalid sound records.");
  return { records, length };
}

// Groups ('G', version 1): for each region, the group its notes belong to and the group whose
// notes silence it. A region record holds one number for both, up to 16, which is all a sound
// needs while every group only silences itself.
/** The group a region's notes belong to. */
export const groupOf = (zone) => zone.choke ?? 0;
/** The group whose notes silence a region: its own, unless it says otherwise. */
export const cutByOf = (zone) => zone.cutBy ?? groupOf(zone);
export const needsGroups = (zones) => zones.some((z) => groupOf(z) > 16 || cutByOf(z) !== groupOf(z));
export function groupsRecord(zones) {
  const body = new Uint8Array(zones.length * 2);
  zones.forEach((z, i) => {
    body[i * 2] = groupOf(z);
    body[i * 2 + 1] = cutByOf(z);
  });
  return { label: "G", version: 1, flags: 0, body };
}
/** Sets each region's group and what silences it from a groups record. */
export function applyGroups(zones, record) {
  if (record.version !== 1) return false;
  if (record.body.length !== zones.length * 2) throw Error("Invalid region groups.");
  zones.forEach((z, i) => {
    z.choke = record.body[i * 2];
    const cut = record.body[i * 2 + 1];
    // A region its own group silences needs no second number.
    if (cut === z.choke) delete z.cutBy;
    else z.cutBy = cut;
  });
  return true;
}

// Falls ('F', version 1): for each region, how long a 100 dB fall takes in its decay and in its
// release, in ms, as a SoundFont gives them. Such a stage falls in a straight line in decibels.
// Zero leaves the stage as the region's own record has it, which holds the nearest curved times
// for firmware that does not read this record.
const fall = (ms) => Math.max(1, Math.min(65535, Math.round(ms)));
export const needsFalls = (zones) => zones.some((z) => z.straight);
export function fallsRecord(zones) {
  const body = new Uint8Array(zones.length * 4),
    v = new DataView(body.buffer);
  zones.forEach((z, i) => {
    if (!z.straight) return;
    if (z.decay > 0) v.setUint16(i * 4, fall(z.decay), true);
    if (z.release > 0) v.setUint16(i * 4 + 2, fall(z.release), true);
  });
  return { label: "F", version: 1, flags: 0, body };
}
/** Marks the regions a falls record names as straight and gives them its times. */
export function applyFalls(zones, record) {
  if (record.version !== 1) return false;
  if (record.body.length !== zones.length * 4) throw Error("Invalid region falls.");
  const v = new DataView(record.body.buffer, record.body.byteOffset, record.body.byteLength);
  zones.forEach((z, i) => {
    const decay = v.getUint16(i * 4, true),
      release = v.getUint16(i * 4 + 2, true);
    if (!decay && !release) return;
    z.straight = true;
    if (decay) z.decay = decay;
    if (release) z.release = release;
  });
  return true;
}
