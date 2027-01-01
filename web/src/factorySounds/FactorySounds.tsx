import { useEffect, useRef, useState } from "react";
import type { MidiTransport } from "../midi/types.ts";
import { PresetSyncClient } from "../midi/presetSyncClient.ts";
import type { DeviceConnection } from "../views/DeviceConnect.tsx";
import { isPostponed, postpone } from "../firmware/release.ts";
import { factorySoundSets, factorySoundsGiven, soundsSince, type FactorySoundName } from "./sets.ts";
import type { InstallProgress } from "./install.ts";
import "../firmware/firmwareUpdate.css";
import "./factorySounds.css";

export interface FactorySoundsJob {
  names: FactorySoundName[];
  state: "asking" | "working" | "done" | "failed";
  progress?: InstallProgress;
  added?: number;
  problem?: string;
}

export interface FactorySounds {
  /** Factory sounds the connected board has not been offered. */
  names: FactorySoundName[];
  prompting: boolean;
  job: FactorySoundsJob | null;
  open: () => void;
  close: () => void;
  later: () => void;
  install: () => void;
  /** Turns these sounds down for good; the board remembers. */
  decline: () => void;
}

const topic = "factory-sounds", latest = factorySoundSets.length;

/** `waiting` holds the offer back while the board needs firmware: new sounds may need it. */
export function useFactorySounds(connection: DeviceConnection, transport: MidiTransport, waiting: boolean): FactorySounds {
  const { connected, soundSet, selectedDeviceKey } = connection;
  const [settled, setSettled] = useState<string[]>([]);
  const [resting, setResting] = useState(false);
  const [job, setJob] = useState<FactorySoundsJob | null>(null);
  const names = connected && !waiting && !settled.includes(selectedDeviceKey) ? soundsSince(soundSet) : [];

  // A board that comes back is asked again.
  useEffect(() => { if (!connected) setSettled([]); }, [connected]);
  useEffect(() => {
    const given = () => setSettled(keys => [...keys, selectedDeviceKey]);
    window.addEventListener(factorySoundsGiven, given);
    return () => window.removeEventListener(factorySoundsGiven, given);
  }, [selectedDeviceKey]);

  /** A board that misses this is offered the sounds again, and finds it has them. */
  const settle = async () => {
    setSettled(keys => [...keys, selectedDeviceKey]);
    await new PresetSyncClient(transport).factorySoundSet(latest).catch(() => undefined);
  };
  const working = job?.state === "working";
  const latestSettle = useRef(settle);
  latestSettle.current = settle;
  // Started once the workspace has stepped aside.
  useEffect(() => {
    if (!working) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", stay);
    void (async () => {
      try {
        const { installFactorySounds } = await import("./install.ts");
        const added = await installFactorySounds(transport, job!.names, progress => setJob(value => value && { ...value, progress }));
        await latestSettle.current();
        setJob(value => value && { ...value, state: "done", added });
      } catch (error) {
        setJob(value => value && { ...value, state: "failed", problem: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => window.removeEventListener("beforeunload", stay);
  }, [working]); // eslint-disable-line react-hooks/exhaustive-deps -- one run for each press of Add sounds

  return {
    names,
    prompting: names.length > 0 && !job && !resting && !postponed(),
    job,
    open: () => setJob({ names, state: "asking" }),
    close: () => setJob(value => value?.state === "working" ? value : null),
    later: () => {
      setResting(true);
      try { postpone(window.localStorage, topic, String(latest)); } catch { /* Rests until the page reloads. */ }
    },
    install: () => setJob(value => value && { names: value.names, state: "working" }),
    decline: () => { setJob(null); void settle(); }
  };
}

function postponed() {
  try { return isPostponed(window.localStorage, topic, String(latest)); } catch { return false; }
}

const count = (sounds: number) => `${sounds} new sound${sounds === 1 ? "" : "s"}`;

/** Up to three names, then how many more. */
export function namesInShort(names: FactorySoundName[]): string {
  const shown = names.slice(0, names.length > 4 ? 3 : 4).map(([, name]) => name), more = names.length - shown.length;
  const parts = more ? [...shown, `${more} more`] : shown;
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}

/** Sits where the firmware card does, once that has nothing to say. */
export function FactorySoundsPrompt({ sounds }: { sounds: FactorySounds }) {
  if (!sounds.prompting) return null;
  return (
    <section className="firmwarePrompt" aria-label="New sounds">
      <div role="status">
        <strong>{count(sounds.names.length)} for your HexBoard</strong>
        <p>{namesInShort(sounds.names)}.</p>
      </div>
      <div className="firmwareActions">
        <button type="button" onClick={sounds.later}>Not now</button>
        <button type="button" className="primary" onClick={sounds.open}>Add sounds…</button>
      </div>
    </section>
  );
}

export function FactorySoundsDialog({ sounds, job }: { sounds: FactorySounds; job: FactorySoundsJob }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const focused = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => focused?.focus();
  }, []);
  const folders = [...new Set(job.names.map(([folder]) => folder))];
  const { progress } = job, working = job.state === "working";

  return (
    <dialog ref={dialog} className="firmwareGuide" aria-labelledby="factory-sounds-title"
      onCancel={event => { event.preventDefault(); sounds.close(); }}>
      {job.state === "done" ? (
        <div className="firmwareDone" role="status">
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3 42 13.5v21L24 45 6 34.5v-21Z" /><path d="m15.5 24.5 6 6 11.5-12.5" /></svg>
          <h2 id="factory-sounds-title">{job.added ? "Your new sounds are ready" : "You already have these sounds"}</h2>
          <p>On the board, open Synth, then Synth presets, and look in {new Intl.ListFormat("en").format(folders)}.</p>
          <button type="button" className="primary" onClick={sounds.close}>Start playing</button>
        </div>
      ) : (
        <>
          <header>
            <h2 id="factory-sounds-title">{count(job.names.length)}</h2>
            {working ? null : <button type="button" className="firmwareClose" aria-label="Close" onClick={sounds.close}>×</button>}
          </header>
          <p>They are saved on your HexBoard beside the sounds you have, which stay as they are.</p>
          <dl className="factorySoundsList">
            {folders.map(folder => (
              <div key={folder}>
                <dt>{folder}</dt>
                <dd>{job.names.filter(([where]) => where === folder).map(([, name]) => name).join(", ")}</dd>
              </div>
            ))}
          </dl>
          {job.state === "failed" ? (
            <p className="firmwareNotice" role="alert">The sounds were not all added. {job.problem}</p>
          ) : null}
          {working ? (
            <div className="factorySoundsProgress">
              <span role="status">{progress?.label ?? "Getting ready"}…</span>
              <progress aria-label="Adding sounds" max={progress?.total ?? 1} value={progress?.done ?? 0} />
              <span>Keep the board plugged in. It plays again when this is done.</span>
            </div>
          ) : (
            <>
              <p>The board stops playing while they are added. If you are editing a sound here, save it first.</p>
              <div className="firmwareActions">
                <button type="button" onClick={sounds.decline}>No, thanks</button>
                <button type="button" className="primary" onClick={sounds.install}>{job.state === "failed" ? "Try again" : "Add sounds"}</button>
              </div>
            </>
          )}
        </>
      )}
    </dialog>
  );
}
