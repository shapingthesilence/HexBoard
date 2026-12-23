import { useCallback, useEffect, useRef, useState } from "react";
import { CourseMarkdown } from "../learn/CourseMarkdown.tsx";
import type { DeviceConnection } from "../views/DeviceConnect.tsx";
import { fetchLatestRelease, isOlderFirmware, isPostponed, postponeRelease, type BoardFirmware, type FirmwareRelease } from "./release.ts";
import "./firmwareUpdate.css";

/** Between tries to reach a board that is back on USB but still starting. */
const reconnectDelayMs = 2500;

export interface FirmwareUpdate {
  /** The newest release, when the connected board is behind it. */
  offer: FirmwareRelease | null;
  /** The release being installed while the guide is open. */
  installing: FirmwareRelease | null;
  prompting: boolean;
  open: () => void;
  close: () => void;
  later: () => void;
}

function postponed(version: string) {
  try { return isPostponed(window.localStorage, version); } catch { return false; }
}

export function useFirmwareUpdate(connection: DeviceConnection): FirmwareUpdate {
  const { connected, firmware, selectedDeviceKey } = connection;
  const [release, setRelease] = useState<FirmwareRelease | null>(null);
  const [installing, setInstalling] = useState<FirmwareRelease | null>(null);
  const [resting, setResting] = useState("");
  const asks = connected && firmware !== undefined;

  useEffect(() => {
    if (!asks) return;
    const request = new AbortController();
    void fetchLatestRelease(request.signal).then(latest => { if (latest && !request.signal.aborted) setRelease(latest); });
    return () => request.abort();
  }, [asks, selectedDeviceKey]);

  const offer = asks && release && isOlderFirmware(firmware, release.version) ? release : null;
  return {
    offer,
    installing,
    prompting: Boolean(offer && !installing && resting !== offer.version && !postponed(offer.version)),
    open: () => setInstalling(offer),
    close: useCallback(() => setInstalling(null), []),
    later: () => {
      if (!offer) return;
      setResting(offer.version);
      try { postponeRelease(window.localStorage, offer.version); } catch { /* Rests until the page reloads. */ }
    }
  };
}

/** Opens under the board's name when it is behind. It never blocks the page. */
export function FirmwarePrompt({ update, firmware }: { update: FirmwareUpdate; firmware: DeviceConnection["firmware"] }) {
  if (!update.prompting || !update.offer) return null;
  return (
    <section className="firmwarePrompt" aria-label="HexBoard update">
      <div role="status">
        <strong>An update is ready for your HexBoard</strong>
        <p>Version {update.offer.version}. {firmware ? `Your board has ${firmware}.` : "Your board has an earlier version."} It takes a few minutes.</p>
      </div>
      <div className="firmwareActions">
        <button type="button" onClick={update.later}>Not now</button>
        <button type="button" className="primary" onClick={update.open}>Update…</button>
      </div>
    </section>
  );
}

export type GuidePhase = "prepare" | "copy" | "returning" | "unchanged" | "done";

/** Where the update stands, from what the connection can see. */
export function guidePhase(state: { connected: boolean; onUsb: boolean; left: boolean; firmware: BoardFirmware }, release: string): GuidePhase {
  if (!state.connected) return state.onUsb ? "returning" : "copy";
  // Back, but too busy to name its version: ask again before calling it done.
  if (state.firmware === undefined) return "returning";
  return !isOlderFirmware(state.firmware, release) ? "done" : state.left ? "unchanged" : "prepare";
}

function megabytes(bytes: number) {
  return bytes > 0 ? `${(bytes / 1_000_000).toFixed(1)} MB` : "";
}

export function FirmwareGuide({ release, connection, onClose }: {
  release: FirmwareRelease;
  connection: DeviceConnection;
  onClose: () => void;
}) {
  const { connected, onUsb, busy, firmware, reconnect } = connection;
  const dialog = useRef<HTMLDialogElement>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [left, setLeft] = useState(false);
  const phase = guidePhase({ connected, onUsb, left, firmware }, release.version);

  useEffect(() => {
    const focused = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => focused?.focus();
  }, []);
  useEffect(() => { if (!connected) setLeft(true); }, [connected]);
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
          <p>It now has version {firmware}.</p>
          <button type="button" className="primary" onClick={onClose}>Start playing</button>
        </div>
      ) : (
        <>
          <header>
            <h2 id="firmware-guide-title">Update your HexBoard to {release.version}</h2>
            <button type="button" className="firmwareClose" aria-label="Close" onClick={onClose}>×</button>
          </header>
          <p>Your sounds, tunings and settings stay on the board. If you are editing a sound here, save it first.</p>
          {release.notes ? <details className="firmwareNotes"><summary>What’s new</summary><CourseMarkdown source={release.notes} /></details> : null}
          {phase === "unchanged" ? <p className="firmwareNotice" role="status">Your HexBoard is back, but the update was not installed. Follow the steps again.</p> : null}
          <ol className="firmwareSteps">
            <li {...mark(1)}>
              <strong>Download the update</strong>
              <a className="firmwareDownload" href={release.fileUrl} download={release.fileName} onClick={() => setDownloaded(true)}>
                {downloaded ? "Download again" : "Download"}
              </a>
              <span>{[release.fileName, megabytes(release.fileBytes)].filter(Boolean).join(" · ")}</span>
            </li>
            <li {...mark(2)}>
              <strong>On the board, open Setup and choose Firmware</strong>
              <span>Hold the stick button for the menu. Firmware is near the end of Setup. The board then shows up on your computer as a drive named RP2350.</span>
            </li>
            <li {...mark(3)}>
              <strong>Copy the file onto the RP2350 drive</strong>
              <span>Drag it there from your downloads. The board restarts by itself, and your computer may say the drive was not ejected. That is fine.</span>
            </li>
            <li {...mark(4)}>
              <strong>Leave it plugged in for about a minute</strong>
              <span role="status">{phase === "returning" ? "Your HexBoard is back. Finishing the update…" : "It finishes updating its sound engine. Keep this page open and it will tell you when it is ready."}</span>
            </li>
          </ol>
          <details className="firmwareHelp">
            <summary>The drive doesn’t appear</summary>
            <p>Unplug the USB cable. Two small buttons sit beside the USB port. Hold the one that is harder to press while you plug the cable back in, then let go.</p>
          </details>
        </>
      )}
    </dialog>
  );
}
