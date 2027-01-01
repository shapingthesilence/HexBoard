import { crc32 } from "../protocol/index.ts";

/**
 * `.hbapp`: the image scripts/build_app.py writes and the HexBoard runs. The
 * header is HbAppHeader in src/firmware/engine/AppInterface.h, and the file
 * checks follow src/firmware/engine/AppImage.h. The board checks every image
 * itself; checking here first explains a problem before anything is sent.
 */
export const APP_EXTENSION = ".hbapp";
/** The start of the header, up to app_version. It stays the same in every app interface. */
export const APP_IDENTITY_BYTES = 84;
const appMagic = 0x50414248; // "HBAP"
// Above any engine region, so that a wrong file is not read into memory.
export const APP_FILE_MAX_BYTES = 256 * 1024;

export interface AppIdentity {
  name: string;
  objectIdHex: string;
  version: number;
  interfaceMajor: number;
  interfaceMinor: number;
  imageBytes: number;
  /** RAM the app takes when it starts: the image and its zeroed data. */
  memoryBytes: number;
  imageCrc: number;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Whether these bytes begin like an app. */
export const startsAsApp = (bytes: Uint8Array) => bytes.length >= 4 && view(bytes).getUint32(0, true) === appMagic;

/** What the first APP_IDENTITY_BYTES of a header say, without checking them. */
export function readAppIdentity(bytes: Uint8Array): AppIdentity {
  const data = view(bytes), nameField = bytes.slice(48, 80), nameEnd = nameField.indexOf(0);
  return {
    name: String.fromCharCode(...nameField.slice(0, Math.max(0, nameEnd))),
    objectIdHex: Array.from(bytes.slice(32, 48), byte => byte.toString(16).padStart(2, "0")).join(""),
    version: data.getUint32(80, true),
    interfaceMajor: data.getUint16(4, true),
    interfaceMinor: data.getUint16(6, true),
    imageBytes: data.getUint32(12, true),
    memoryBytes: data.getUint32(12, true) + data.getUint32(16, true),
    imageCrc: data.getUint32(24, true)
  };
}

/** Checks a whole file. Throws a message for the player. */
export function readAppFile(bytes: Uint8Array): AppIdentity {
  if (!startsAsApp(bytes)) throw new Error("This is not a HexBoard app. Choose a file that ends in .hbapp.");
  const whole = bytes.length >= APP_IDENTITY_BYTES, headerBytes = whole ? view(bytes).getUint32(8, true) : 0;
  const app = readAppIdentity(whole ? bytes : new Uint8Array(APP_IDENTITY_BYTES));
  const header = bytes.slice(0, headerBytes);
  header.fill(0, 28, 32);
  if (!/^[\x20-\x7e]+$/.test(app.name) || app.imageBytes !== bytes.length || headerBytes < APP_IDENTITY_BYTES || headerBytes > bytes.length
      || crc32(header) !== view(bytes).getUint32(28, true) || crc32(bytes.slice(headerBytes)) !== app.imageCrc) {
    throw new Error("This app file is damaged or incomplete. Get a new copy of it.");
  }
  return app;
}
