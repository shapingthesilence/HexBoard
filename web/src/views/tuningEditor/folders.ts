// Folders of tuning bundles. Their names may be longer than those of sounds, which
// catalogs/deviceFolder.ts handles.
import { clampGeometryFolderPath } from "../../catalogs/index.ts";

export const rootFolderPath = "/";

export function normalizeDisplayFolderPath(folderPath: string): string {
  return clampGeometryFolderPath(folderPath);
}

export function folderLabel(folderPath: string): string {
  return normalizeDisplayFolderPath(folderPath) === rootFolderPath ? "Root" : folderPath;
}

export function compareFolderPaths(left: string, right: string): number {
  if (left === rootFolderPath) {
    return -1;
  }
  if (right === rootFolderPath) {
    return 1;
  }
  return folderLabel(left).localeCompare(folderLabel(right));
}

export function encodeDeviceFolderPath(folderPath: string): string {
  const normalized = normalizeDisplayFolderPath(folderPath);
  if (normalized === rootFolderPath) {
    return rootFolderPath;
  }
  return normalized
    .replace(/%/g, "%25")
    .replace(/\//g, "%2F")
    .replace(/\\/g, "%5C");
}

export function decodeDeviceFolderPath(folderPath: string): string {
  const normalized = normalizeDisplayFolderPath(folderPath);
  if (normalized === rootFolderPath) {
    return rootFolderPath;
  }
  return normalized.replace(/%(25|2f|2F|5c|5C)/g, (match) => {
    switch (match.toUpperCase()) {
      case "%25":
        return "%";
      case "%2F":
        return "/";
      case "%5C":
        return "\\";
      default:
        return match;
    }
  });
}
