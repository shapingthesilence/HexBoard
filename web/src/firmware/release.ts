// The newest public HexBoard Advanced firmware, and whether a board is behind it.

const repository = "shapingthesilence/HexBoard_Advanced";
const latestReleaseUrl = `https://api.github.com/repos/${repository}/releases/latest`;
const downloadPrefix = `https://github.com/${repository}/releases/download/`;

export interface FirmwareRelease {
  version: string;
  fileName: string;
  fileUrl: string;
  fileBytes: number;
  /** The release's change log in Markdown, without its installing steps. */
  notes: string;
}

/** The last release that cannot report its version. */
const lastSilentVersion = "1.0.5";

/**
 * What a board said about its firmware: its version, `null` for one from before
 * boards could say (1.0.5 and earlier), or undefined when it was not asked or
 * was too busy to answer.
 */
export type BoardFirmware = string | null | undefined;

function numbers(version: string): number[] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? match.slice(1).map(Number) : null;
}

/** Whether to offer the release. Someone's own build ("1.0.6-jane") is left alone. */
export function isOlderFirmware(board: BoardFirmware, release: string): boolean {
  if (board === undefined) return false;
  const have = numbers(board ?? lastSilentVersion), latest = numbers(release);
  if (!have || !latest) return false;
  const at = have.findIndex((part, index) => part !== latest[index]);
  return at >= 0 && have[at] < latest[at];
}

/** Release notes are wrapped at 80 columns; the page wraps its own lines. */
export function readableNotes(body: string): string {
  const lines: string[] = [];
  let skipping = false;
  for (const line of body.replace(/\r/g, "").split("\n")) {
    if (/^#{1,2}\s/.test(line)) skipping = /^##\s+Installing\s*$/i.test(line);
    if (skipping) continue;
    const previous = lines.at(-1);
    if (previous?.trim() && !/^#/.test(previous) && line.trim() && !/^(#|[-*]\s|\d+\.\s|>)/.test(line)) {
      lines[lines.length - 1] = `${previous} ${line.trim()}`;
    } else {
      lines.push(line);
    }
  }
  return lines.join("\n").trim();
}

/** Reads GitHub's answer. Anything unexpected means there is nothing to offer. */
export function parseRelease(answer: unknown): FirmwareRelease | null {
  const release = answer as { tag_name?: unknown; body?: unknown; assets?: unknown } | null;
  const version = typeof release?.tag_name === "string" ? release.tag_name.replace(/^v/, "") : "";
  if (!numbers(version) || !Array.isArray(release?.assets)) return null;
  const file = (release.assets as Array<{ name?: unknown; browser_download_url?: unknown; size?: unknown }>)
    .find(asset => typeof asset?.name === "string" && /\.uf2$/i.test(asset.name));
  if (typeof file?.name !== "string" || typeof file.browser_download_url !== "string"
    || !file.browser_download_url.startsWith(downloadPrefix)) return null;
  return {
    version,
    fileName: file.name,
    fileUrl: file.browser_download_url,
    fileBytes: typeof file.size === "number" ? file.size : 0,
    notes: typeof release.body === "string" ? readableNotes(release.body) : ""
  };
}

/** Offline, rate limited or changed: no release, and no complaint about it. */
export async function fetchLatestRelease(signal?: AbortSignal): Promise<FirmwareRelease | null> {
  try {
    const response = await fetch(latestReleaseUrl, { signal, headers: { Accept: "application/vnd.github+json" } });
    return response.ok ? parseRelease(await response.json()) : null;
  } catch {
    return null;
  }
}

const laterKey = "hexboard-sync-firmware-later";
const laterMs = 7 * 24 * 60 * 60 * 1000;

/** "Not now" rests the prompt for a week, or until a newer release. */
export function postponeRelease(storage: Storage, version: string, now = Date.now()) {
  storage.setItem(laterKey, JSON.stringify({ version, until: now + laterMs }));
}

export function isPostponed(storage: Storage, version: string, now = Date.now()): boolean {
  try {
    const later = JSON.parse(storage.getItem(laterKey) ?? "null") as { version?: unknown; until?: unknown } | null;
    return later?.version === version && typeof later.until === "number" && now < later.until;
  } catch {
    return false;
  }
}
