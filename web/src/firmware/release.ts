// The newest public firmware for each HexBoard, and whether a board is behind it.
import type { BoardId } from "../midi/boardContext.ts";

const repositories: Record<BoardId, string> = {
  hexboard: "shapingthesilence/HexBoard",
  advanced: "shapingthesilence/HexBoard_Advanced"
};

export interface FirmwareFile {
  name: string;
  url: string;
  bytes: number;
}

export interface FirmwareRelease {
  board: BoardId;
  version: string;
  files: FirmwareFile[];
  /** The release's change log in Markdown, without its installing steps. */
  notes: string;
}

/** One release's part of what changed since the board's version. */
export interface ReleaseChanges {
  version: string;
  notes: string;
  /** The board cannot say whether it already has this one. */
  uncertain?: boolean;
}

/** The last HexBoard Advanced release that cannot report its version. */
const lastSilentVersion = "1.0.5";

/** Stands for every original HexBoard release from before Sync, which cannot connect. */
export const beforeSync = "1.3.0";
/** From this one on, an original HexBoard keeps its sounds and tunings through an update. */
const firstKeptLibrary = "2.0.0-beta.4";
/** From this one on, it keeps its settings too. */
const firstKeptSettings = "2.0.0";

/**
 * What a board said about its firmware: its version, `null` for one from before
 * boards could say (1.0.5 and earlier), or undefined when it was not asked or
 * was too busy to answer.
 */
export type BoardFirmware = string | null | undefined;

/** "2.0.0-beta.4" comes before "2.0.0"; the kind of build ("+sequencer") does not count. */
function numbers(version: string): number[] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?(?:\+[a-z]+)?$/.exec(version);
  return match ? [...match.slice(1, 4).map(Number), match[4] === undefined ? Infinity : Number(match[4])] : null;
}

/** A version as the board's own screen writes it. */
export function shownVersion(version: string): string {
  return version.replace(/\+.*$/, "").replace("-beta.", " beta ");
}

/**
 * The original HexBoard's version when it cannot say: 2.0.0 and its betas each
 * raised the settings version they report on connecting. A higher one belongs
 * to firmware that can say, so silence from it means nothing.
 */
export function versionForSettings(settingsVersion: number): BoardFirmware {
  if (settingsVersion > 37) return undefined;
  if (settingsVersion === 37) return "2.0.0";
  return `2.0.0-beta.${settingsVersion >= 29 ? 4 : settingsVersion >= 26 ? 3 : 2}`;
}

/** Whether to offer the release. Someone's own build ("1.0.6-jane") is left alone. */
export function isOlderFirmware(board: BoardFirmware, release: string): boolean {
  if (board === undefined) return false;
  const have = numbers(board ?? lastSilentVersion), latest = numbers(release);
  if (!have || !latest) return false;
  const at = have.findIndex((part, index) => part !== latest[index]);
  return at >= 0 && have[at] < latest[at];
}

export type Keeps = "everything" | "library" | "nothing";
/** What stays on the board through the update. */
export function updateKeeps(board: BoardId, firmware: BoardFirmware): Keeps {
  if (board === "advanced") return "everything";
  return isOlderFirmware(firmware, firstKeptLibrary) ? "nothing" : isOlderFirmware(firmware, firstKeptSettings) ? "library" : "everything";
}

/** The file for this board, or undefined when the release has none that is safe for it. */
export function updateFile(release: FirmwareRelease, firmware: BoardFirmware, sequencer = hasSequencer(firmware)): FirmwareFile | undefined {
  if (release.board === "advanced") return release.files[0];
  const kind = updateKeeps(release.board, firmware) === "nothing" ? "Factory" : "Update";
  const named = (name: string) => release.files.find(file => file.name === `HexBoard_${name}${kind}.uf2`);
  // The Sequencer had its own files until it became part of every build.
  return (sequencer ? named("Sequencer_") : undefined) ?? named("");
}

export function hasSequencer(firmware: BoardFirmware): boolean {
  return Boolean(firmware?.endsWith("+sequencer"));
}

/** Release notes are wrapped at 80 columns; the page wraps its own lines. */
export function readableNotes(body: string): string {
  const lines: string[] = [];
  let skipping = false;
  for (const line of body.replace(/\r/g, "").split("\n")) {
    if (/^#{1,2}\s/.test(line)) skipping = /^##\s+(Installing|Read This Before Installing|How to Update)\s*$/i.test(line);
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
export function parseRelease(board: BoardId, answer: unknown): FirmwareRelease | null {
  const release = answer as { tag_name?: unknown; body?: unknown; assets?: unknown } | null;
  const version = typeof release?.tag_name === "string" ? release.tag_name.replace(/^v/, "") : "";
  if (!numbers(version) || !Array.isArray(release?.assets)) return null;
  const downloads = `https://github.com/${repositories[board]}/releases/download/`;
  const files = (release.assets as Array<{ name?: unknown; browser_download_url?: unknown; size?: unknown } | null>).flatMap(asset =>
    typeof asset?.name === "string" && /\.uf2$/i.test(asset.name)
      && typeof asset.browser_download_url === "string" && asset.browser_download_url.startsWith(downloads)
      ? [{ name: asset.name, url: asset.browser_download_url, bytes: typeof asset.size === "number" ? asset.size : 0 }] : []);
  if (!files.length) return null;
  return {
    board,
    version,
    files,
    notes: typeof release.body === "string" ? readableNotes(release.body) : ""
  };
}

/** Offline, rate limited or changed: no release, and no complaint about it. */
export async function fetchLatestRelease(board: BoardId, signal?: AbortSignal): Promise<FirmwareRelease | null> {
  try {
    const response = await fetch(`https://api.github.com/repos/${repositories[board]}/releases/latest`, { signal, headers: { Accept: "application/vnd.github+json" } });
    return response.ok ? parseRelease(board, await response.json()) : null;
  } catch {
    return null;
  }
}

/** A release's notes without a title that only repeats its version. */
function changeNotes(notes: string): string {
  return notes.replace(/^# HexBoard Advanced [\d.]+\s*\n+/, "");
}

/**
 * Every change log between the board's firmware and the release, newest first,
 * from GitHub's list of releases. The release itself is always there.
 */
export function changesSince(firmware: BoardFirmware, release: FirmwareRelease, answer: unknown): ReleaseChanges[] {
  const earlier = (Array.isArray(answer) ? answer : []).flatMap((entry: { tag_name?: unknown; body?: unknown; draft?: unknown; prerelease?: unknown } | null) => {
    if (typeof entry?.tag_name !== "string" || typeof entry.body !== "string" || entry.draft || entry.prerelease) return [];
    const version = entry.tag_name.replace(/^v/, "");
    if (!isOlderFirmware(version, release.version)) return [];
    const uncertain = release.board === "advanced" && firmware === null && version === lastSilentVersion;
    return uncertain || isOlderFirmware(firmware, version) ? [{ version, notes: readableNotes(entry.body), ...(uncertain ? { uncertain } : {}) }] : [];
  });
  earlier.sort((a, b) => isOlderFirmware(a.version, b.version) ? 1 : isOlderFirmware(b.version, a.version) ? -1 : 0);
  return [{ version: release.version, notes: release.notes }, ...earlier]
    .map(change => ({ ...change, notes: changeNotes(change.notes) })).filter(change => change.notes);
}

/** The change logs in between, or null when GitHub cannot be reached. */
export async function fetchChangesSince(firmware: BoardFirmware, release: FirmwareRelease, signal?: AbortSignal): Promise<ReleaseChanges[] | null> {
  try {
    const response = await fetch(`https://api.github.com/repos/${repositories[release.board]}/releases?per_page=100`, { signal, headers: { Accept: "application/vnd.github+json" } });
    return response.ok ? changesSince(firmware, release, await response.json()) : null;
  } catch {
    return null;
  }
}

/** Where every release can be read. */
export function releasesPage(board: BoardId): string {
  return `https://github.com/${repositories[board]}/releases`;
}

const laterKey = (topic: string) => `hexboard-sync-${topic}-later`;
const laterMs = 7 * 24 * 60 * 60 * 1000;

/** "Not now" rests an offer for a week, or until there is a newer one. */
export function postpone(storage: Storage, topic: string, version: string, now = Date.now()) {
  storage.setItem(laterKey(topic), JSON.stringify({ version, until: now + laterMs }));
}

export function isPostponed(storage: Storage, topic: string, version: string, now = Date.now()): boolean {
  try {
    const later = JSON.parse(storage.getItem(laterKey(topic)) ?? "null") as { version?: unknown; until?: unknown } | null;
    return later?.version === version && typeof later.until === "number" && now < later.until;
  } catch {
    return false;
  }
}
