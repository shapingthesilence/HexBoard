import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import type { MidiTransport } from "../midi/types.ts";
import { DeleteSelectedDialog } from "../components/LibraryBulkActions.tsx";
import { APP_EXTENSION, APP_FILE_MAX_BYTES, readAppFile, type AppIdentity } from "./appFile.ts";
import { AppInstallCancelled, BoardAppsClient, appErrorText, appProblem, installProblem, kilobytes, sameImage, type BoardApp, type BoardApps } from "./boardApps.ts";

export interface ChosenApp { fileName: string; bytes: Uint8Array; app: AppIdentity }
type Board = { state: "reading" | "unsupported" } | { state: "failed"; error: string } | { state: "ready"; apps: BoardApps };

export function AppsView({ transport, connected }: { transport: MidiTransport; connected: boolean }) {
  // One client, so that overlapping requests never share a transaction number.
  const client = useMemo(() => new BoardAppsClient(transport), [transport]);
  const [board, setBoard] = useState<Board>({ state: "reading" });
  const [chosen, setChosen] = useState<ChosenApp>();
  const [sending, setSending] = useState<number>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [deleting, setDeleting] = useState<BoardApp>();
  const [working, setWorking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false), session = useRef(0), sendingNow = useRef<ChosenApp | undefined>(undefined);

  async function read() {
    const mine = session.current;
    setBoard({ state: "reading" });
    try {
      const apps = await client.list();
      if (mine === session.current) setBoard(apps ? { state: "ready", apps } : { state: "unsupported" });
    } catch (failure) { if (mine === session.current) setBoard({ state: "failed", error: appErrorText(failure) }); }
  }

  useEffect(() => {
    session.current += 1;
    if (sendingNow.current) setStatus(`Installing ${sendingNow.current.app.name} was interrupted. When the HexBoard is connected again, this page shows what it kept.`);
    sendingNow.current = undefined;
    setChosen(undefined); setSending(undefined); setDeleting(undefined); setWorking(false); setError("");
    if (connected) void read();
    return () => { session.current += 1; };
  }, [client, connected]);

  useEffect(() => {
    if (sending === undefined) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sending === undefined]);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setStatus(""); setError("");
    try {
      if (file.size > APP_FILE_MAX_BYTES) throw new Error("This file is too large to be a HexBoard app.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      setChosen({ fileName: file.name, bytes, app: readAppFile(bytes) });
    } catch (failure) { setStatus(`${file.name}: ${failure instanceof Error ? failure.message : "This file could not be read."}`); }
  }

  async function install(item: ChosenApp) {
    const mine = session.current;
    cancelled.current = false; sendingNow.current = item;
    setError(""); setSending(0);
    try {
      const apps = await client.install(item.bytes, item.app, {
        cancelled: () => cancelled.current,
        progress: fraction => { if (mine === session.current) setSending(fraction); }
      });
      if (mine !== session.current) return;
      setBoard({ state: "ready", apps }); setChosen(undefined);
      setStatus(`${item.app.name} is installed. Start it on the HexBoard under Apps, on the main menu. The first time, the board asks you to press again.`);
    } catch (failure) {
      if (mine !== session.current) return;
      if (failure instanceof AppInstallCancelled) { setChosen(undefined); setStatus("Installation canceled. Nothing was changed."); }
      else setError(appErrorText(failure));
    } finally {
      if (mine === session.current) { sendingNow.current = undefined; setSending(undefined); }
    }
  }

  async function remove(app: BoardApp) {
    const mine = session.current;
    setDeleting(undefined); setWorking(true); setStatus(`Deleting ${app.name}…`);
    try {
      const apps = await client.remove(app);
      if (mine === session.current) { setBoard({ state: "ready", apps }); setStatus(`Deleted ${app.name}.`); }
    } catch (failure) { if (mine === session.current) setStatus(appErrorText(failure)); }
    finally { if (mine === session.current) setWorking(false); }
  }

  const ready = connected && board.state === "ready" ? board.apps : undefined;
  return (
    <section className="panel stack appsView">
      <input ref={fileInput} className="hiddenFileInput" type="file" accept={APP_EXTENSION} onChange={event => void chooseFile(event)} />
      <div className="row between">
        <h2>Apps</h2>
        {ready?.installLimit ? <button className="primary" type="button" disabled={working} onClick={() => fileInput.current?.click()}>Install app…</button> : null}
      </div>
      <p className="muted">Apps are small programs that run on the HexBoard: games, and synths that play your sounds another way. Start them on the board, under Apps on the main menu.</p>
      {status ? <div className="status" role="status">{status}</div> : null}
      {!connected ? <p>Connect your HexBoard to see and install its apps.</p>
        : board.state === "reading" ? <p role="status">Reading apps from HexBoard…</p>
        : board.state === "unsupported" ? <p>This HexBoard’s firmware cannot install apps. Update the firmware, then connect again.</p>
        : board.state === "failed" ? <div className="row"><span>{board.error}</span><button type="button" onClick={() => void read()}>Try again</button></div>
        : null}
      {ready ? <AppList board={ready} disabled={working} onDelete={setDeleting} /> : null}
      {chosen && ready ? <InstallDialog chosen={chosen} board={ready} sending={sending} error={error}
        onInstall={() => void install(chosen)} onCancelSending={() => { cancelled.current = true; }} onClose={() => { setChosen(undefined); setError(""); }} /> : null}
      {deleting ? <DeleteSelectedDialog deletion={{ noun: "app", plural: "apps", library: "HexBoard apps", from: "your HexBoard", names: [deleting.name], onDelete: () => {} }}
        onCancel={() => setDeleting(undefined)} onDelete={() => void remove(deleting)} /> : null}
    </section>
  );
}

export function AppList({ board, disabled, onDelete }: { board: BoardApps; disabled?: boolean; onDelete: (app: BoardApp) => void }) {
  const installed = board.apps.filter(app => !app.builtIn).length;
  return <>
    <ul className="list">
      {board.apps.map(app => (
        <li className="listItem" key={app.handle}>
          <div>
            <strong>{app.name}</strong>
            <span>{[app.builtIn ? "Built in" : "Installed", ...(app.synth ? ["Synth app"] : []), ...(app.version ? [`Version ${app.version}`] : []), ...(app.imageBytes ? [kilobytes(app.imageBytes)] : [])].join(" · ")}</span>
            {appProblem(app, board) ? <p className="appProblem">{appProblem(app, board)}</p> : null}
          </div>
          {app.builtIn ? null : <button className="warning" type="button" disabled={disabled} aria-label={`Delete ${app.name}`} onClick={() => onDelete(app)}>Delete</button>}
        </li>
      ))}
    </ul>
    <p className="muted">{board.installLimit === 0 ? "HexBoard’s storage is not available, so apps cannot be listed or installed. On the HexBoard, see Settings → Advanced → Storage Status."
      : `${installed === 0 ? "No apps installed yet." : `${installed} of ${board.installLimit} app slots used.`} To install one, choose an .hbapp file from its author.`}</p>
  </>;
}

export function InstallDialog({ chosen, board, sending, error, onInstall, onCancelSending, onClose }: {
  chosen: ChosenApp; board: BoardApps; sending?: number; error: string; onInstall: () => void; onCancelSending: () => void; onClose: () => void;
}) {
  const { app, fileName } = chosen;
  const stored = board.apps.find(item => item.objectIdHex === app.objectIdHex);
  const already = stored?.usable && sameImage(stored, app);
  const problem = installProblem(app, board);
  const active = sending !== undefined, saving = sending === 1;
  const verb = !stored ? "Install" : app.version > stored.version ? "Update" : "Replace";
  const close = () => { if (!active) onClose(); };
  return (
    <div className="modalOverlay" role="presentation" onMouseDown={close}>
      <div aria-labelledby="installAppTitle" aria-modal="true" className="modalPanel stack overwriteDialog" role="alertdialog" onMouseDown={event => event.stopPropagation()}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); close(); } }}>
        <h3 id="installAppTitle">{active ? `Installing ${app.name}` : problem ? `${app.name} cannot be installed` : already ? `${app.name} is already installed` : `${verb} ${app.name}?`}</h3>
        <dl className="appDetails">
          <dt>File</dt><dd>{fileName}</dd>
          <dt>Version</dt><dd>{app.version}{!stored || problem || already ? "" : stored.imageBytes === 0 ? ". This replaces a damaged app on your HexBoard."
            : `. Your HexBoard has ${stored.name === app.name ? "" : `${stored.name} `}version ${stored.version}, which this replaces.`}</dd>
          <dt>Size</dt><dd>{kilobytes(app.imageBytes)}</dd>
        </dl>
        {active ? <div role="status">
          <progress aria-label={`Installing ${app.name}`} max={1} value={sending} /> {saving ? "Checking and saving…" : `${Math.floor(sending * 100)}%`}
          <p className="muted">Keep the HexBoard connected. Its synth is silent until this finishes.</p>
        </div>
          : problem ? <p>{problem}</p>
          : already ? <p>Your HexBoard already has this exact app. Install it again only if the HexBoard says that it is damaged.</p>
          : <p>An app is program code with full control of your HexBoard. A faulty or harmful app can crash the board or damage your saved sounds and settings. HexBoard Sync cannot tell who made this file or what it does. Install it only if you trust where you got it.</p>}
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="row overwriteDialogActions">
          {active ? <button type="button" disabled={saving} onClick={onCancelSending}>Cancel</button>
            : <button autoFocus type="button" onClick={onClose}>{problem ? "Close" : "Cancel"}</button>}
          {active || problem ? null : <button className="primary" type="button" onClick={onInstall}>{error ? "Try again" : already ? "Install again" : `${verb} app`}</button>}
        </div>
      </div>
    </div>
  );
}
