// Folder names of sounds and wavetables, as Sync shows them and as the HexBoard stores them. The board's file system
// reserves slashes, so those are stored as %2F and %5C.
export const rootFolderPath = "/";
export const builtInWavetableFolder = "/Built In";
export const deviceFolderMaxBytes = 47;

export function clampUtf8Bytes(value: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(value).length <= maxBytes) {
    return value;
  }
  let output = "";
  let used = 0;
  for (const char of value) {
    const bytes = encoder.encode(char).length;
    if (used + bytes > maxBytes) {
      break;
    }
    output += char;
    used += bytes;
  }
  return output.trim() || value.slice(0, 1);
}

export function normalizeDisplayFolderPath(folderPath: string): string {
  const trimmed = folderPath.trim();
  if (!trimmed || trimmed === rootFolderPath) {
    return rootFolderPath;
  }
  if (trimmed === builtInWavetableFolder) {
    return builtInWavetableFolder;
  }
  return clampUtf8Bytes(trimmed.replace(/^\/+/, ""), deviceFolderMaxBytes);
}

export function encodeDeviceFolderPath(folderPath: string): string {
  const normalized = normalizeDisplayFolderPath(folderPath);
  if (normalized === rootFolderPath) {
    return rootFolderPath;
  }
  const encoded = normalized
    .replace(/%/g, "%25")
    .replace(/\//g, "%2F")
    .replace(/\\/g, "%5C");
  return trimPartialPercentEscape(clampUtf8Bytes(encoded, deviceFolderMaxBytes));
}

function trimPartialPercentEscape(value: string): string {
  const lastPercentIndex = value.lastIndexOf("%");
  if (lastPercentIndex >= 0 && value.length - lastPercentIndex < 3) {
    return value.slice(0, lastPercentIndex).trim() || rootFolderPath;
  }
  return value;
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
