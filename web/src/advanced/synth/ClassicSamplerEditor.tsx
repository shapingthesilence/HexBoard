import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { MidiTransport } from "../../midi/types.ts";
import type { SourceFile } from "./sampler/classic/openFiles.ts";
import { AskDialog } from "./classicSampler/AskDialog.tsx";
import { SamplerBoard } from "./classicSampler/board.ts";
import { chosenFiles, droppedFiles, SOUND_FILES } from "./classicSampler/chosenFiles.ts";
import { drumsIn, isUnsent, openSound, SamplerDesk, tickedPlan, type DeskState } from "./classicSampler/desk.ts";
import { OpenSound } from "./classicSampler/OpenSound.tsx";
import { PlayDock } from "./classicSampler/PlayDock.tsx";
import type { SamplerSoundTarget } from "./classicSampler/soundFile.ts";
import { SoundList } from "./classicSampler/SoundList.tsx";
import { useSamplerPlayer } from "./classicSampler/useSamplerPlayer.ts";
import { SteadyButton } from "./classicSampler/SteadyButton.tsx";
import { count, folderText } from "./classicSampler/words.ts";
import { historyKey, SoundHistory } from "./SynthShell.tsx";
import "./SynthIdentity.css";
import "../../components/library.css";
import "./ClassicSamplerEditor.css";

const SamplerEditor = lazy(() => import("./SamplerEditor.tsx").then((module) => ({ default: module.SamplerEditor })));

/** The work in progress. It stays while other screens are open. */
let sharedDesk: SamplerDesk | undefined;
function theDesk(): SamplerDesk {
  if (sharedDesk) return sharedDesk;
  const desk = sharedDesk = new SamplerDesk();
  // Other screens do not show the work, and closing the page would still lose it.
  globalThis.window?.addEventListener("beforeunload", (event) => { if (desk.hasUnsent) event.preventDefault(); });
  return desk;
}

interface ClassicSamplerEditorProps {
  /** The connected HexBoard, when it has the sampler. */
  transport?: MidiTransport;
  /** Why a connected HexBoard cannot be used. */
  problem?: string;
  /** A sound of the library to open; without one, a new sound. */
  sound?: SamplerSoundTarget;
  /** sent: the sound of the HexBoard that was sent last from here, by object id. */
  onBack(sent?: string): void;
  desk?: SamplerDesk;
}

/** Makes sounds for the HexBoard Classic from SoundFonts and recordings: choose one, hear it, send it. */
export function ClassicSamplerEditor({ transport, problem, sound: target, onBack, desk = theDesk() }: ClassicSamplerEditorProps) {
  const state = useSyncExternalStore(desk.subscribe, desk.getState, desk.getState);
  const sound = openSound(state);
  const [asking, setAsking] = useState<{ open(): void }>();
  /** Until its button has the focus back. */
  const [wasDetailed, setWasDetailed] = useState(false);
  useEffect(() => setWasDetailed(false), [wasDetailed]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  /** Opens something in place of what is on the desk, after asking when that has changes. */
  const replace = useCallback((open: () => void) => { if (desk.hasUnsent) setAsking({ open }); else open(); }, [desk]);
  // Before a sound is opened, so that it waits for the HexBoard's memory.
  useEffect(() => {
    desk.connect(transport && new SamplerBoard(transport));
    return () => desk.connect(undefined);
  }, [desk, transport]);
  useEffect(() => {
    const open = () => void (target ? desk.openTarget(target) : desk.startNew());
    if (desk.holds(target)) open(); else replace(open);
  }, [desk, target, replace]);
  useEffect(() => () => desk.rest(), [desk]);

  const player = useSamplerPlayer(desk, state, sound);
  const openFiles = (files: SourceFile[]) => { if (files.length) replace(() => { player.hearNext(); void desk.openFiles(files); }); };

  const busy = Boolean(state.sending);
  const reading = state.opening !== undefined;
  const screen = sound?.detailed ? <Suspense fallback={<p role="status">Opening the detailed editor…</p>}>
    <SamplerEditor key={sound.id} target="classic" work={sound.detailed} onWork={(work) => desk.keepDetailed(sound.id, work)} pool={desk.pool} transport={transport}
      onDone={(hand) => { setWasDetailed(true); desk.closeDetailed(hand); }}/>
  </Suspense> : <section className="sampler-identity classic-sampler" aria-labelledby="classic-sampler-title"
    onKeyDown={(event) => {
      const direction = historyKey(event);
      if (direction) { event.preventDefault(); player.hearChange(); desk.step(direction); }
    }}
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={(event) => { event.preventDefault(); void droppedFiles(event.dataTransfer).then(openFiles); }}>
    <header className="cs-header">
      <button type="button" disabled={busy} onClick={() => { player.stop(); onBack(desk.takeLastSent()); }}>← Sounds</button>
      <h2 ref={heading} tabIndex={-1} id="classic-sampler-title">Sampler</h2>
      <FileButtons disabled={busy || reading} first={!sound} onFiles={openFiles}/>
      {sound && <SoundHistory canUndo={sound.history.undo.length > 0} canRedo={sound.history.redo.length > 0}
        onUndo={() => { player.hearChange(); desk.step("undo"); }} onRedo={() => { player.hearChange(); desk.step("redo"); }}/>}
    </header>
    <Messages desk={desk} state={state}/>

    {!sound
      ? <div className="cs-empty"><h3>Start with a sound</h3>
          <p>Open a SoundFont and pick an instrument. Sync fits it to your HexBoard by itself. You can also drop a file, WAV recordings or an SFZ folder here.</p></div>
      : <div className="cs-grid">
          {state.sounds.length > 1 && <div className="cs-side">
            <SoundList name={state.file?.name ?? ""} sounds={state.sounds} openId={state.openId} disabled={busy}
              onOpen={(id) => { player.hearNext(id === state.openId); desk.open(id); }} onTick={(ids, ticked) => desk.tick(ids, ticked)}/>
            <SendTicked desk={desk} state={state} connected={Boolean(transport)}/>
          </div>}
          <OpenSound key={sound.id} desk={desk} state={state} sound={sound} player={player} connected={Boolean(transport)} problem={problem}
            onOpenOriginal={(files) => { player.hearNext(); void desk.openOriginal(files); }} wasDetailed={wasDetailed} onDetailed={() => { player.stop(); void desk.openDetailed(); }}/>
        </div>}

    {sound && <PlayDock patch={state.built?.patch} drums={drumsIn(sound)?.filter(({ kept }) => kept)} transport={transport} boardPlays={player.boardPlays}
      hasOriginal={Boolean(state.file?.files)} original={player.original} onOriginal={player.setOriginal} volume={player.volume} onVolume={player.setVolume}
      hearChanges={player.hearChanges} onHearChanges={player.setHearChanges}
      onPress={player.press} onRelease={player.release} onPlayed={player.setPlayed} onStop={player.stop}/>}
  </section>;

  return <>{screen}
    {state.question && <AskDialog title={state.question.length === 1 ? `“${state.question[0].name}” is already on your HexBoard` : `${state.question.length} of these names are already on your HexBoard`}
      actions={[{ label: "Keep both", kind: "primary", onClick: () => desk.choose("keep") }, { label: state.question.length === 1 ? "Replace it" : "Replace them", onClick: () => desk.choose("replace") }]}
      onCancel={() => desk.choose(undefined)}>
      <p>{state.question.length === 1 ? `It is in ${folderText(state.question[0].folder)}.` : `${listed(state.question.map(({ name }) => `“${name}”`))}.`} A replaced sound can't be brought back. Keeping both adds a number to the new name.</p>
    </AskDialog>}
    {asking && <AskDialog title="Your changes were not sent" actions={[{ label: "Drop changes", kind: "warning", onClick: () => { setAsking(undefined); asking.open(); } }]} onCancel={() => setAsking(undefined)}>
      <p>You changed {listed(state.sounds.filter(isUnsent).map(({ edit }) => `“${edit.name}”`))}. Opening another sound or file drops that, and Undo can't bring it back.</p>
    </AskDialog>}
  </>;
}

const listed = (names: string[]) => (names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", "));

function FileButtons({ disabled, first, onFiles }: { disabled: boolean; first: boolean; onFiles(files: SourceFile[]): void }) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const input = (ref: typeof files, more: object) => <input ref={ref} type="file" multiple className="hiddenFileInput" {...more}
    onChange={(event) => { onFiles(chosenFiles(event.target.files)); event.target.value = ""; }}/>;
  return <div className="cs-files">
    <button type="button" className={first ? "primary" : undefined} disabled={disabled} onClick={() => files.current?.click()}>Open SoundFont or WAV…</button>
    <button type="button" disabled={disabled} onClick={() => folder.current?.click()}>SFZ folder…</button>
    {input(files, { accept: SOUND_FILES, "aria-label": "SoundFont or recordings" })}
    {input(folder, { webkitdirectory: "", "aria-label": "SFZ folder" })}
  </div>;
}

/** What is going on and how it went, read out as it changes. */
function Messages({ desk, state: { message, opening, sending, failures } }: { desk: SamplerDesk; state: DeskState }) {
  const progress = sending && (sending.total > 1 ? `Sending ${sending.done + 1} of ${sending.total} · ${sending.name}` : `Sending ${sending.name}…`);
  const info = opening !== undefined ? `Reading ${opening}…` : progress ?? (message?.kind !== "error" ? message?.text : undefined);
  return <div className="cs-messages">
    <p role="status" data-kind={message?.kind} hidden={!info}>{info}</p>
    <div role="alert">{!opening && !sending && message?.kind === "error" && <p>{message.text} <button type="button" onClick={() => desk.clearMessage()}>Close</button></p>}</div>
    {sending && <div className="cs-sending"><progress aria-label="Sending" max={sending.total} value={sending.done + sending.part}/>
      {sending.total > 1 && <button type="button" disabled={sending.stopping} onClick={() => desk.stop()}>{sending.stopping ? "Stopping after this sound…" : "Stop"}</button>}</div>}
    {failures.length > 1 || (failures.length === 1 && !sending && message?.text.includes(" of ")) ? <ul className="cs-failures" aria-label="Not sent">{failures.map(({ id, name, reason }) => <li key={id}><strong>{name}</strong> {reason}</li>)}</ul> : null}
  </div>;
}

function SendTicked({ desk, state, connected }: { desk: SamplerDesk; state: DeskState; connected: boolean }) {
  const { sounds, folder } = state, library = state.board?.library;
  const ticked = sounds.filter((sound) => sound.ticked).length;
  const { folders: [first, ...more], problem } = useMemo(() => tickedPlan(state), [sounds, folder, library]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ticked) return null;
  // All sent, this button is gone. The keyboard goes on in the list.
  const send = async () => {
    await desk.sendTicked();
    requestAnimationFrame(() => { if (document.activeElement === document.body) document.querySelector<HTMLElement>('.cs-list li button[tabindex="0"]')?.focus(); });
  };
  return <div className="cs-send-ticked">
    <SteadyButton className="primary" off={!connected || Boolean(state.sending || problem || state.opening !== undefined)} onClick={() => void send()}>Send {count(ticked, "ticked sound")}</SteadyButton>
    <p className="panel-note">{!connected ? "Connect your HexBoard to send them." : problem ?? `${ticked === 1 ? "It goes" : "They go"} in ${folderText(first)}${more.length ? ` and ${count(more.length, "more folder")}` : ""}.`}</p>
  </div>;
}
