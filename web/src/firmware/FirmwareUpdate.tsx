import { useCallback, useEffect, useRef, useState } from "react";
import { CourseMarkdown } from "../learn/CourseMarkdown.tsx";
import type { DeviceConnection } from "../views/DeviceConnect.tsx";
import type { BoardId } from "../midi/boardContext.ts";
import {
  beforeSync, changesSince, fetchChangesSince, fetchLatestRelease, hasSequencer, isOlderFirmware, isPostponed, postpone, releasesPage, shownVersion,
  updateFile, updateKeeps, type BoardFirmware, type FirmwareRelease, type Keeps, type ReleaseChanges
} from "./release.ts";
import "./firmwareUpdate.css";

/** Between tries to reach a board that is back on USB but still starting. */
const reconnectDelayMs = 2500;

/** One update: the release, and the firmware the board has before it. */
export interface FirmwareJob {
  release: FirmwareRelease;
  from: BoardFirmware;
}

export interface FirmwareUpdate {
  /** The newest release, when the connected board is behind it. */
  offer: FirmwareRelease | null;
  /** The update under way while the guide is open. */
  installing: FirmwareJob | null;
  prompting: boolean;
  /** No board answered, and an original HexBoard from before Sync would not. */
  unseen: boolean;
  open: () => void;
  close: () => void;
  later: () => void;
}

/** What "Not now" is remembered under. */
const topics: Record<BoardId | "unseen", string> = { advanced: "firmware", hexboard: "hexboard-firmware", unseen: "old-hexboard" };

function postponed(topic: string, version: string) {
  try { return isPostponed(window.localStorage, topic, version); } catch { return false; }
}

export function useFirmwareUpdate(connection: DeviceConnection): FirmwareUpdate {
  const { connected, board, firmware, selectedDeviceKey, noneFound, hasConnected } = connection;
  const [release, setRelease] = useState<FirmwareRelease | null>(null);
  const [installing, setInstalling] = useState<FirmwareJob | null>(null);
  const [resting, setResting] = useState("");
  const missing = noneFound && !hasConnected && !installing;
  const wanted: BoardId | undefined = connected ? (firmware !== undefined ? board : undefined) : missing ? "hexboard" : undefined;

  useEffect(() => {
    if (!wanted) return;
    const request = new AbortController();
    void fetchLatestRelease(wanted, request.signal).then(latest => { if (latest && !request.signal.aborted) setRelease(latest); });
    return () => request.abort();
  }, [wanted, selectedDeviceKey]);

  const latest = wanted && release?.board === wanted ? release : null;
  const offer = latest && connected && isOlderFirmware(firmware, latest.version) && updateFile(latest, firmware) ? latest : null;
  const unseen = latest && missing && updateFile(latest, beforeSync) ? latest : null;
  const card = offer ?? unseen, topic = unseen ? topics.unseen : topics[card?.board ?? "advanced"];
  const shown = Boolean(card && !installing && resting !== `${topic} ${card.version}` && !postponed(topic, card.version));
  return {
    offer,
    installing,
    prompting: Boolean(offer && shown),
    unseen: Boolean(unseen && shown),
    open: () => { if (card) setInstalling({ release: card, from: offer ? firmware : beforeSync }); },
    close: useCallback(() => setInstalling(null), []),
    later: () => {
      if (!card) return;
      setResting(`${topic} ${card.version}`);
      try { postpone(window.localStorage, topic, card.version); } catch { /* Rests until the page reloads. */ }
    }
  };
}

/** Opens under the board's name when it is behind, or under Connect when an old board may be why nothing answered. It never blocks the page. */
export function FirmwarePrompt({ update, firmware }: { update: FirmwareUpdate; firmware: DeviceConnection["firmware"] }) {
  if (!update.unseen && !(update.prompting && update.offer)) return null;
  return (
    <section className="firmwarePrompt" aria-label="HexBoard update">
      <div role="status">
        {update.offer ? <>
          <strong>An update is ready for your HexBoard</strong>
          <p>
            Version {update.offer.version}. {firmware ? `Your board has ${shownVersion(firmware)}.` : "Your board has an earlier version."} It takes a few minutes.
            {updateKeeps(update.offer.board, firmware) === "nothing" ? " It also clears the sounds and settings saved on the board." : null}
          </p>
        </> : <>
          <strong>Is it an original HexBoard?</strong>
          <p>Boards with firmware 1.3 or earlier need an update before they can connect to Sync. The screen shows the version in the Advanced menu.</p>
        </>}
      </div>
      <div className="firmwareActions">
        <button type="button" onClick={update.later}>Not now</button>
        <button type="button" className="primary" onClick={update.open}>{update.offer ? "Update…" : "Show me how…"}</button>
      </div>
    </section>
  );
}

/** What each board's update asks of the player. */
function guideText(board: BoardId, from: BoardFirmware, keeps: Keeps) {
  if (board === "advanced") return {
    drive: "RP2350",
    menu: "On the board, open Setup and choose Firmware",
    menuDetail: "Hold the stick button for the menu. Firmware is near the end of Setup. The board then shows up on your computer as a drive named RP2350.",
    copyDetail: "Drag it there from your downloads. The board restarts by itself, and your computer may say the drive was not ejected. That is fine.",
    wait: "Leave it plugged in for about a minute",
    waitDetail: "It finishes updating its sound engine. Keep this page open and it will tell you when it is ready.",
    help: "Unplug the USB cable. Hold the bootloader button while you plug the cable back in, then let go. Of the two small buttons next to the USB port, it is the one closer to the top edge of the board than to the left edge. The RP2350 drive then appears, even if the board would not start. Copy the update file onto it again. Your sounds and settings stay."
  };
  return {
    drive: "RPI-RP2",
    menu: from === beforeSync ? "On the board, open Advanced and choose Update Firmware" : "On the board, open Settings, then Advanced, and choose Update Firmware",
    menuDetail: "The screen says when it is ready. The board then shows up on your computer as a drive named RPI-RP2.",
    copyDetail: `Drag it there from your downloads.${keeps === "nothing" ? " This copy takes a few minutes, so leave the board plugged in until it finishes." : ""} The board restarts by itself, and your computer may say the drive was not ejected. That is fine.`,
    wait: "Wait for the board to start again",
    waitDetail: "Keep this page open and it will tell you when it is ready.",
    help: "Unplug the USB cable. Hold the board’s bootloader button while you plug the cable back in, then let go. On hardware 1.1 the button is next to the USB port. On 1.2 it is underneath the board, near the ports, and a paperclip reaches it. The RPI-RP2 drive then appears, even if the board would not start. Copy the update file onto it again."
  };
}

const keepsText: Record<Keeps, string> = {
  everything: "Your sounds, tunings and settings stay on the board. If you are editing a sound here, save it first.",
  library: "Your sounds, wavetables and tunings stay on the board. Its settings and profiles go back to their defaults, this one time.",
  nothing: "This update starts your HexBoard fresh. It erases the sounds, tunings and settings saved on the board and installs the new factory library, so write down anything you want to keep first."
};

export type GuidePhase = "prepare" | "copy" | "returning" | "unchanged" | "done";

/** Where the update stands, from what the connection can see. `unseen` is a board from before Sync that has not left USB yet. */
export function guidePhase(state: { connected: boolean; onUsb: boolean; left: boolean; firmware: BoardFirmware; unseen?: boolean }, release: string): GuidePhase {
  if (!state.connected) return state.unseen && !state.left ? "prepare" : state.onUsb ? "returning" : "copy";
  // Back, but too busy to name its version: ask again before calling it done.
  if (state.firmware === undefined) return "returning";
  return !isOlderFirmware(state.firmware, release) ? "done" : state.left ? "unchanged" : "prepare";
}

function megabytes(bytes: number) {
  return bytes > 0 ? `${(bytes / 1_000_000).toFixed(1)} MB` : "";
}

/** What changed in each release the board does not have, newest first. Betas start closed: the finished release covers them. */
export function FirmwareChanges({ changes, more }: { changes: ReleaseChanges[]; more?: string }) {
  if (!changes.length) return null;
  return (
    <details className="firmwareNotes">
      <summary>What’s new{changes.length > 1 ? ` in ${changes.length} versions` : ""}</summary>
      <div className="firmwareChanges">
        {changes.map(change => (
          <details key={change.version} open={!change.uncertain && !change.version.includes("-beta.")}>
            <summary>Version {shownVersion(change.version)}{change.uncertain ? <span> · your board may already have this</span> : null}</summary>
            <CourseMarkdown source={change.notes} />
          </details>
        ))}
        {more ? <p><a href={more} target="_blank" rel="noreferrer">See the changes in earlier versions</a></p> : null}
      </div>
    </details>
  );
}

export function FirmwareGuide({ job: { release, from }, connection, onClose }: {
  job: FirmwareJob;
  connection: DeviceConnection;
  onClose: () => void;
}) {
  const { onUsb, busy, reconnect } = connection;
  // Another HexBoard on the same computer is not the one being updated.
  const connected = connection.connected && connection.board === release.board, firmware = connected ? connection.firmware : undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [left, setLeft] = useState(false);
  const [changes, setChanges] = useState<ReleaseChanges[] | null>();
  const [sequencer, setSequencer] = useState(hasSequencer(from));
  const [start] = useState({ unseen: !connected, onUsb });
  const phase = guidePhase({ connected, onUsb, left, firmware, unseen: start.unseen }, release.version);
  const keeps = updateKeeps(release.board, from), text = guideText(release.board, from, keeps);
  const file = updateFile(release, from, sequencer) ?? updateFile(release, from)!;
  const otherBuild = release.board === "hexboard" ? updateFile(release, from, !sequencer) : undefined;

  useEffect(() => {
    const focused = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => focused?.focus();
  }, []);
  useEffect(() => {
    const request = new AbortController();
    void fetchChangesSince(from, release, request.signal).then(found => { if (!request.signal.aborted) setChanges(found); });
    return () => request.abort();
  }, [from, release]);
  useEffect(() => { if (start.unseen ? onUsb !== start.onUsb : !connected) setLeft(true); }, [connected, onUsb, start]);
  // The board comes back by itself. Each try that finds it still starting ends
  // with `busy` false again, which sets up the next one.
  const latestReconnect = useRef(reconnect);
  latestReconnect.current = reconnect;
  useEffect(() => {
    if (phase !== "returning" || busy) return;
    const timer = window.setTimeout(() => void latestReconnect.current(), reconnectDelayMs);
    return () => window.clearTimeout(timer);
  }, [phase, busy]);

  const step = phase === "prepare" || phase === "unchanged" ? (downloaded ? 2 : 1) : phase === "copy" ? 3 : 4;
  const mark = (number: number) => ({
    "data-state": number < step ? "done" : number === step ? "now" : "next",
    "aria-current": number === step ? "step" as const : undefined
  });

  return (
    <dialog ref={dialog} className="firmwareGuide" aria-labelledby="firmware-guide-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      {phase === "done" ? (
        <div className="firmwareDone" role="status">
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3 42 13.5v21L24 45 6 34.5v-21Z" /><path d="m15.5 24.5 6 6 11.5-12.5" /></svg>
          <h2 id="firmware-guide-title">Your HexBoard is up to date</h2>
          <p>It now has version {shownVersion(firmware ?? release.version)}.</p>
          <button type="button" className="primary" onClick={onClose}>Start playing</button>
        </div>
      ) : (
        <>
          <header>
            <h2 id="firmware-guide-title">Update your HexBoard to {release.version}</h2>
            <button type="button" className="firmwareClose" aria-label="Close" onClick={onClose}>×</button>
          </header>
          <p className={keeps === "nothing" ? "firmwareNotice" : undefined}>{keepsText[keeps]}</p>
          <FirmwareChanges changes={changes ?? changesSince(from, release, null)} more={changes === null ? releasesPage(release.board) : undefined} />
          {phase === "unchanged" ? <p className="firmwareNotice" role="status">Your HexBoard is back, but the update was not installed. Follow the steps again.</p> : null}
          <ol className="firmwareSteps">
            <li {...mark(1)}>
              <strong>Download the update</strong>
              <a className="firmwareDownload" href={file.url} download={file.name} onClick={() => setDownloaded(true)}>
                {downloaded ? "Download again" : "Download"}
              </a>
              <span>{[file.name, megabytes(file.bytes)].filter(Boolean).join(" · ")}</span>
              {otherBuild ? <label className="firmwareBuild">
                <input type="checkbox" checked={sequencer} onChange={event => { setSequencer(event.target.checked); setDownloaded(false); }} />
                My HexBoard has the Sequencer menu
              </label> : null}
            </li>
            <li {...mark(2)}>
              <strong>{text.menu}</strong>
              <span>{text.menuDetail}</span>
            </li>
            <li {...mark(3)}>
              <strong>Copy the file onto the {text.drive} drive</strong>
              <span>{text.copyDetail}</span>
            </li>
            <li {...mark(4)}>
              <strong>{text.wait}</strong>
              <span role="status">{phase === "returning" ? "Your HexBoard is back. Finishing the update…" : text.waitDetail}</span>
            </li>
          </ol>
          <aside className="firmwareHelp" aria-labelledby="firmware-help-title">
            <strong id="firmware-help-title">If the update fails, the drive doesn’t appear or the board won’t start</strong>
            <p>{text.help}</p>
          </aside>
        </>
      )}
    </dialog>
  );
}
