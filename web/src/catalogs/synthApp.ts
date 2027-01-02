// A sound that a synth app plays carries the app's reference: SynthAppReference in
// the firmware. Sync keeps it exactly as the HexBoard made it, in hexadecimal. Only
// the app knows what its settings mean, and they are changed on the HexBoard.

const idBytes = 16, nameBytes = 32, valueBytes = 16;
export const SYNTH_APP_BYTES = idBytes + nameBytes + valueBytes;

export function hexToBytes(hex: string): Uint8Array {
  return Uint8Array.from({ length: hex.length / 2 }, (_, index) => parseInt(hex.slice(2 * index, 2 * index + 2), 16));
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The app's name, or undefined for anything that the HexBoard would refuse. */
export function synthAppName(app: unknown): string | undefined {
  if (typeof app !== "string" || app.length !== 2 * SYNTH_APP_BYTES || !/^[0-9a-f]+$/i.test(app)) return undefined;
  const name = String.fromCharCode(...hexToBytes(app).slice(idBytes, idBytes + nameBytes));
  return /^([ -~]+)\0/.exec(name)?.[1];
}
