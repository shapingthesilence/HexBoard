import { PresetSyncClient, PresetSyncRefusal } from "../midi/presetSyncClient.ts";
import type { MidiTransport } from "../midi/types.ts";
import { ErrorCode } from "../protocol/index.ts";
import { APP_IDENTITY_BYTES, readAppIdentity, startsAsApp, type AppIdentity } from "./appFile.ts";

export interface BoardApp extends AppIdentity {
  handle: number;
  builtIn: boolean;
  /** False when this firmware has another app interface, or the stored file is damaged. */
  usable: boolean;
  /** An instrument, which plays in the synth's place. Known only for a usable app. */
  synth: boolean;
}

export interface BoardApps {
  interfaceMajor: number;
  interfaceMinor: number;
  memoryBytes: number;
  /** 0 when the board's storage is not available. */
  installLimit: number;
  apps: BoardApp[];
}

const catalogHeaderBytes = 12, recordBytes = 4 + APP_IDENTITY_BYTES;
const builtInFlag = 1, usableFlag = 2, synthFlag = 4;

/** The app catalog object; see "Apps" in docs/preset-sync-sysex.md. */
export function decodeAppCatalog(body: Uint8Array): BoardApps {
  const data = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (body.length < catalogHeaderBytes || (body.length - catalogHeaderBytes) % recordBytes) throw new Error("Invalid app list from HexBoard");
  const board = { interfaceMajor: data.getUint16(0, true), interfaceMinor: data.getUint16(2, true) };
  const apps: BoardApp[] = [];
  for (let at = catalogHeaderBytes; at < body.length; at += recordBytes) {
    const handle = data.getUint16(at, true), flags = data.getUint16(at + 2, true);
    const identity = body.slice(at + 4, at + recordBytes);
    // The board supplies the id and a name even for a file it cannot read. Nothing
    // else in such a file means anything, so its interface is not the reason shown.
    apps.push({ ...readAppIdentity(identity), ...(startsAsApp(identity) ? {} : { ...board, version: 0, imageBytes: 0 }), handle, builtIn: (flags & builtInFlag) !== 0, usable: (flags & usableFlag) !== 0, synth: (flags & synthFlag) !== 0 });
  }
  return { ...board, memoryBytes: data.getUint32(4, true), installLimit: data.getUint16(8, true), apps };
}

/** The stored copy of a file's app: installed from exactly this file. */
export const sameImage = (app: AppIdentity, file: AppIdentity) =>
  app.objectIdHex === file.objectIdHex && app.imageCrc === file.imageCrc && app.imageBytes === file.imageBytes && app.version === file.version;

type Interface = Pick<AppIdentity, "interfaceMajor" | "interfaceMinor">;
/** Below 0 when the app was made for an older interface than the board's. Only 0 runs, as in AppImage.h. */
const compareInterface = (app: Interface, board: Interface) => app.interfaceMajor - board.interfaceMajor || app.interfaceMinor - board.interfaceMinor;

/** Why this board cannot take a file, for the player. Undefined when it can. */
export function installProblem(file: AppIdentity, board: BoardApps): string | undefined {
  const stored = board.apps.find(app => app.objectIdHex === file.objectIdHex);
  if (stored?.builtIn) {
    return stored.name === file.name ? `${file.name} is built into your HexBoard’s firmware, so it cannot be installed or replaced.`
      : `This app has the same ID as ${stored.name}, which is built into the firmware. Its author must give it its own object_id.`;
  }
  const age = compareInterface(file, board);
  if (age < 0) return "This app was made for older firmware. Ask its author for a newer version.";
  if (age > 0) return "This app needs newer firmware. Update the HexBoard, then install the app.";
  if (file.memoryBytes > board.memoryBytes) return `This app needs ${kilobytes(file.memoryBytes)} of memory. Your HexBoard has ${kilobytes(board.memoryBytes)} for apps.`;
  if (!stored && board.apps.filter(app => !app.builtIn).length >= board.installLimit) return `Your HexBoard already has ${board.installLimit} installed apps, the most it can hold. Delete one first.`;
  return undefined;
}

/** What is wrong with an app on the board, for its row. Undefined when nothing is. */
export function appProblem(app: BoardApp, board: BoardApps): string | undefined {
  if (!app.builtIn && board.apps.some(other => other.builtIn && other.objectIdHex === app.objectIdHex)) return "This app is now built into your HexBoard. You can delete this copy.";
  if (app.usable) return undefined;
  const age = compareInterface(app, board);
  return age < 0 ? "Cannot run on this firmware. Install a newer version of the app, or delete it."
    : age > 0 ? "Cannot run on this firmware. Update the HexBoard to use it."
    : "This app is damaged and cannot start. Install it again, or delete it.";
}

export const kilobytes = (bytes: number) => `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;

const busy = "HexBoard is busy. If an app is running, hold the encoder button for 1.5 seconds to leave it. Then try again.";

/** A refusal or failure in the player's words. */
export function appErrorText(error: unknown): string {
  if (error instanceof PresetSyncRefusal) {
    switch (error.errorCode) {
      case ErrorCode.Busy: return busy;
      case ErrorCode.StorageFull: return "HexBoard does not have enough free storage. Delete apps, sounds or wavetables you no longer need, then try again.";
      case ErrorCode.SchemaMismatch: return "This app was made for different firmware. Nothing was changed.";
      case ErrorCode.WriteProtected: return "This app is built into the firmware and cannot be changed.";
      case ErrorCode.ObjectMissing: return "This app is no longer on your HexBoard.";
      default: return "HexBoard checked the app and refused it. Nothing was changed. Get a new copy of the file if this happens again.";
    }
  }
  return "HexBoard stopped answering. Check the USB cable, then try again.";
}

export class AppInstallCancelled extends Error {}

export class BoardAppsClient {
  private readonly client: PresetSyncClient;
  constructor(transport: MidiTransport) { this.client = new PresetSyncClient(transport); }

  /** Undefined when the firmware cannot install apps. Another page's read may
   *  still be finishing, so a busy board is asked three times. */
  async list(attempts = 3, retryMs = 400): Promise<BoardApps | undefined> {
    for (let attempt = 1; ; ++attempt) {
      try { return decodeAppCatalog(await this.client.readAppCatalog()); }
      catch (error) {
        const code = error instanceof PresetSyncRefusal ? error.errorCode : undefined;
        if (code === ErrorCode.BadObjectType) return undefined;
        if (code !== ErrorCode.Busy || attempt >= attempts) throw error;
        await new Promise(resolve => setTimeout(resolve, retryMs));
      }
    }
  }

  /** Installs or replaces an app and returns the board's list afterwards. The
   *  list decides: an answer can be lost after the board has saved the app. */
  async install(bytes: Uint8Array, file: AppIdentity, options: { progress?: (fraction: number) => void; cancelled?: () => boolean } = {}): Promise<BoardApps> {
    try {
      await this.client.sendAppInstall(bytes, progress => {
        // Throwing here makes the client send TRANSFER_ABORT.
        if (options.cancelled?.() && progress.transferredBytes < progress.totalBytes) throw new AppInstallCancelled();
        options.progress?.(progress.transferredBytes / progress.totalBytes);
      });
    } catch (error) {
      if (error instanceof AppInstallCancelled || error instanceof PresetSyncRefusal) throw error;
      const after = await this.list().catch(() => undefined);
      if (!after?.apps.some(app => sameImage(app, file))) throw error;
      return after;
    }
    const after = await this.list();
    if (!after?.apps.some(app => app.usable && sameImage(app, file))) throw new Error("The app is missing after saving");
    return after;
  }

  /** Handles move when the list changes, so look the app up again first. */
  async remove(app: BoardApp): Promise<BoardApps> {
    const now = await this.list();
    const found = now?.apps.find(item => !item.builtIn && item.objectIdHex === app.objectIdHex && item.imageCrc === app.imageCrc);
    if (found) await this.client.deleteApp(found.handle);
    const after = await this.list();
    if (!after) throw new Error("Invalid app list from HexBoard");
    return after;
  }
}
