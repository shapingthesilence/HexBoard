// The lists of saved bundles and folders, in this browser and on the HexBoard.
import { writeStoredText } from "../../editor/autosave.ts";
import {
  createDefaultTuningBundle,
  objectIdToHex,
  parseTuningBundleFile,
  parseTuningBundleLibrary,
  type TuningBundle
} from "../../catalogs/index.ts";
import { ObjectListFlag, type ObjectListRecord } from "../../protocol/index.ts";
import type { TlvRecord } from "../../protocol/tlv.ts";
import { sanitizeEditorBundle } from "./bundle.ts";
import { decodeDeviceFolderPath, normalizeDisplayFolderPath, rootFolderPath } from "./folders.ts";

const tuningBundleStorageKey = "hexboard.tuningBundles.v1";
const legacyLayoutBundleStorageKey = "hexboard.layoutBundles.v1";
export const geometryOrderWriteDebounceMs = 2000;
export const geometryOrderDragMime = "application/x-hexboard-geometry-order";
export const bundleItemOrderDragMime = "application/x-hexboard-bundle-item-order";
const geometryFoldersStorageKey = "hexboard.geometryFolders.v1";
export const geometryLibraryFileFormat = "hexboard.tuningBundleLibrary.v1";
export const defaultGeometryFolders = [rootFolderPath];
export type GeometryLibrarySpace = "computer" | "hexboard";

export interface HexBoardGeometryBundleEntry {
  objectIdHex: string;
  deviceHandle: number;
  name: string;
  folderPath: string;
  schemaMajor: number;
  schemaMinor: number;
  catalogOrder: number;
}

export type GeometryOrganizationRequest =
  | { space: "computer"; bundle: TuningBundle }
  | { space: "hexboard"; entry: HexBoardGeometryBundleEntry };

export interface DeviceGeometryObject {
  record: ObjectListRecord;
  body: Uint8Array;
  records: TlvRecord[];
}

export function loadStoredBundles(): TuningBundle[] {
  if (typeof window === "undefined") {
    return orderedComputerBundles([createDefaultTuningBundle()]);
  }
  try {
    const current = window.localStorage.getItem(tuningBundleStorageKey);
    const legacy = window.localStorage.getItem(legacyLayoutBundleStorageKey);
    const raw = current ?? legacy;
    if (!raw) {
      return orderedComputerBundles([createDefaultTuningBundle()]);
    }
    const parsed = JSON.parse(raw) as unknown;
    const migrated = orderedComputerBundles(parseTuningBundleLibrary(parsed));
    if (!current && legacy) {
      writeStoredText(window.localStorage, tuningBundleStorageKey, JSON.stringify(migrated));
    }
    return migrated;
  } catch {
    return orderedComputerBundles([createDefaultTuningBundle()]);
  }
}

export function persistBundles(bundles: TuningBundle[]) {
  if (typeof window !== "undefined") {
    writeStoredText(window.localStorage, tuningBundleStorageKey, JSON.stringify(orderedComputerBundles(bundles)));
  }
}

export function loadStoredGeometryFolders(): string[] {
  if (typeof window === "undefined") {
    return defaultGeometryFolders;
  }
  try {
    const parsed = JSON.parse(window.localStorage.getItem(geometryFoldersStorageKey) ?? "[]") as unknown;
    if (Array.isArray(parsed)) {
      return Array.from(new Set([
        rootFolderPath,
        ...parsed.filter((folder): folder is string => typeof folder === "string").map(normalizeDisplayFolderPath)
      ]));
    }
  } catch {
    window.localStorage.removeItem(geometryFoldersStorageKey);
  }
  return defaultGeometryFolders;
}

export function persistGeometryFolders(folders: string[]) {
  if (typeof window !== "undefined") {
    writeStoredText(window.localStorage, geometryFoldersStorageKey, JSON.stringify(folders.filter((folder) => folder !== rootFolderPath)));
  }
}

export function tuningBundlesFromUnknown(value: unknown): TuningBundle[] {
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (record.format === geometryLibraryFileFormat && Array.isArray(record.tuningBundles)) {
      if (record.tuningBundles.length === 0) {
        throw new Error("Tuning library file does not contain any bundles");
      }
      return parseTuningBundleLibrary(record.tuningBundles);
    }
  }
  return [parseTuningBundleFile(value)];
}

export function fileBaseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "") || "Imported Tuning";
}

export function downloadTextFile(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function orderedComputerBundles(bundles: TuningBundle[]): TuningBundle[] {
  return bundles.map((bundle, catalogOrder) => ({
    ...sanitizeEditorBundle(bundle),
    catalogOrder
  }));
}

export function reorderByObjectId<T extends { objectIdHex: string }>(items: T[], draggedId: string, targetId: string): T[] {
  if (draggedId === targetId) return items;
  const fromIndex = items.findIndex((item) => item.objectIdHex === draggedId);
  const targetIndex = items.findIndex((item) => item.objectIdHex === targetId);
  if (fromIndex < 0 || targetIndex < 0) return items;
  const next = [...items];
  const [dragged] = next.splice(fromIndex, 1);
  next.splice(targetIndex, 0, dragged);
  return next;
}

function hexBoardGeometryEntryFromRecord(record: ObjectListRecord, catalogOrder: number): HexBoardGeometryBundleEntry {
  return {
    objectIdHex: objectIdToHex(record.objectId),
    deviceHandle: record.handle,
    name: record.name || "User Tuning",
    folderPath: decodeDeviceFolderPath(record.folderPath || rootFolderPath),
    schemaMajor: record.schemaMajor,
    schemaMinor: record.schemaMinor,
    catalogOrder
  };
}

export function partitionHexBoardGeometryRecords(records: ObjectListRecord[]): {
  entries: HexBoardGeometryBundleEntry[];
  rescueActive: boolean;
} {
  const editableRecords = records.filter((record) => (record.flags & ObjectListFlag.ReadOnly) === 0);
  return {
    entries: editableRecords.map((record, catalogOrder) => hexBoardGeometryEntryFromRecord(record, catalogOrder)),
    rescueActive: records.some((record) => (record.flags & ObjectListFlag.ReadOnly) !== 0)
  };
}
