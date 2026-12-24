import { useEffect, useMemo, useRef, useState } from "react";
import type { MidiTransport } from "../../midi/types.ts";
import type { HelloResponsePayload } from "../../protocol/index.ts";
import { CapabilityFlag } from "../../protocol/index.ts";
import { advancedNoteSurface } from "../../midi/boardContext.ts";
import { CalibrationClient, record } from "./client.ts";
import { RamSettingsSync, ramUpdates, type RamSyncStatus } from "./ramSync.ts";
import { EACH_SOUND, defaultConfig, denseCurve, densePressure, type LabConfig, type PressureSample, type Strike } from "./model.ts";
import { curveHelp } from "./CurvePlot.tsx";
import { mm, rawAt } from "./protocol.mjs";
import { parseVelocity } from "./live-velocity.mjs";
import { parsePressure, pressurePercent } from "./pressure.mjs";
import { engineMeasurement } from "./engines.mjs";
import { PressureCurve, PressureRange, PressureTrace } from "./Pressure.tsx";
import { NumberField, VelocityControls } from "./VelocityControls.tsx";
import { VelocityCurve } from "./VelocityCurve.tsx";
import { keyList, keySet, lightPress } from "./keyRange.ts";
import { HallPeakMap, parseHallPeaks, parseHallRests, parseHallRaw, parseHallLimits } from "./HallPeakMap.tsx";
import { CapStudyPanel } from "./CapStudyPanel.tsx";
import { PressureSmoothingPanel } from "./PressureSmoothingPanel.tsx";
import { appendTrace, parseTrace, SHOW_PRESSURE_SMOOTHING, type TraceFrame } from "./smoothing.ts";
import "../synth/PhysicalSynthEditor.css";
import "../synth/SynthIdentity.css";
import "../synth/SynthShell.css";
import "./calibration.css";

type Step = "hall" | "velocity" | "pressure" | "diagnostics" | "caps";
const steps: Array<{ id: Step; label: string; description: string }> = [
  { id: "hall", label: "Hall setup", description: "Capture each key’s rest position and firm endpoint." },
  { id: "velocity", label: "Velocity", description: "Play, choose a response, and tune soft-to-hard strikes." },
  { id: "pressure", label: "Pressure", description: "Set the travel range and response for held notes." },
  { id: "caps", label: "Cap study", description: "Collect raw Hall readings at fixture-controlled distances, cap by cap." },
  { id: "diagnostics", label: "Diagnostics", description: "Inspect live readings, LEDs, and scanner timing." }
];
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function download(name: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = name; link.click(); URL.revokeObjectURL(url);
}
export function CalibrationWorkspace({ transport, hello }: { transport: MidiTransport; hello: HelloResponsePayload }) {
  const [capStudyActive, setCapStudyActive] = useState(false);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const client = useMemo(() => new CalibrationClient(transport), [transport, sessionEpoch]);
  const [step, setStep] = useState<Step>("hall"), [ready, setReady] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Reading calibration from your board…"), [error, setError] = useState(false);
  const [config, setConfig] = useState<LabConfig>(defaultConfig), [applied, setApplied] = useState<LabConfig>(defaultConfig);
  const [hallLimits, setHallLimits] = useState<number[]>([]), [hallMinimum, setHallMinimum] = useState(1);
  const [hallRaw, setHallRaw] = useState<number[]>([]);
  const [hallRests, setHallRests] = useState<number[]>([]);
  const [hallPeaks, setHallPeaks] = useState<number[]>([]);
  const [weakBelow, setWeakBelow] = useState(0);
  // The factory calibration, or the board's first one: its key ranges, and what to call it.
  const [copy, setCopy] = useState<{ name: string; peaks: number[] }>({ name: "", peaks: [] });
  // Fix a few keys: null while the page works on all of them; then the keys a sweep is for and their old ranges.
  const [chosen, setChosen] = useState<ReadonlySet<number> | null>(null);
  const [fixing, setFixing] = useState<{ keys: number[]; before: number[] } | null>(null);
  const [fixed, setFixed] = useState<{ key: number; before: number; after: number }[]>([]);
  const [hall, setHall] = useState<Record<string, string>>({}), [velocityStatus, setVelocityStatus] = useState<Record<string, string>>({});
  const [key, setKey] = useState(61), [showKeys, setShowKeys] = useState(false), [profile, setProfile] = useState(1);
  const [strikes, setStrikes] = useState<Strike[]>([]), [paused, setPaused] = useState(false), [filter, setFilter] = useState("all");
  const [rawPressure, setRawPressure] = useState<Record<string, string>>({});
  const [pressure, setPressure] = useState<PressureSample | null>(null), [pressureHistory, setPressureHistory] = useState<Array<{ x: number; y: number }>>([]);
  const sentBefore = useRef(0);
  const [trace, setTrace] = useState<TraceFrame[]>([]), [traceDropped, setTraceDropped] = useState(0), [followKey, setFollowKey] = useState(true);
  const [curveKind, setCurveKind] = useState<"on" | "off">("on");
  const [guided, setGuided] = useState(false), [guidedPoints, setGuidedPoints] = useState(4), [guidedSamples, setGuidedSamples] = useState(3);
  const [scan, setScan] = useState<Record<string, string>>({}), [monitorDropped, setMonitorDropped] = useState(0);
  const [ledResults, setLedResults] = useState<Array<Record<string, string>>>([]), [ledRunning, setLedRunning] = useState(false), [ledMax, setLedMax] = useState(4), [ledDuration, setLedDuration] = useState(2000), [ledSuite, setLedSuite] = useState("brightness");
  const [confirm, setConfirm] = useState<{ title: string; text: string; action: () => Promise<void> } | null>(null);
  const [ramStatus, setRamStatus] = useState<RamSyncStatus>("synced"), [ramDetail, setRamDetail] = useState("");
  // The settings last saved to the profile the board starts with, when the board has them now.
  const [saved, setSaved] = useState<{ config: LabConfig; profile: number } | null>(null);
  const operation = useRef(false), alive = useRef(false), ledAbort = useRef(false), selected = useRef({ key, paused, filter, step, guided, followKey, smoothing: false, rawDamper: false, hallPeaks: false, hallLive: false });
  const showSmoothing = SHOW_PRESSURE_SMOOTHING && step === "pressure" &&
    config.capabilities.includes("pressure_smoothing") && config.pressure[0] > 0;
  selected.current = { key, paused, filter, step, guided, followKey, smoothing: showSmoothing, rawDamper: config.capabilities.includes("raw_damper"), hallPeaks: config.capabilities.includes("cal_peaks"), hallLive: config.capabilities.includes("cal_live") };
  const supported = Boolean(hello.capabilityFlags & CapabilityFlag.AdvancedCalibrationLab);
  const hallActive = ["rest", "running"].includes(hall.status), locked = busy || ledRunning || hallActive || guided || capStudyActive;
  const dirty = JSON.stringify(config) !== JSON.stringify(applied);
  // Profiles keep everything but the developer smoothing settings and who chooses the engine.
  const kept = (c: LabConfig) => JSON.stringify({ ...c, pressureSmoothing: undefined, engineChoice: undefined, soundEngine: undefined });
  const unsaved = !saved || kept(saved.config) !== kept(applied), startupSaved = !unsaved && saved?.profile === 1;
  const ramSync = useMemo(() => new RamSettingsSync(async action => {
    while ((operation.current || client.busy) && alive.current) await delay(10);
    if (!alive.current) return;
    operation.current = true;
    try { await action(command => client.command(command)); } finally { operation.current = false; }
  }, next => { if (alive.current) setApplied(next); }, (status, detail = "") => {
    if (alive.current) { setRamStatus(status); setRamDetail(detail); }
  }), [client]);
  const points = config.curves[curveKind], curveStrikes = strikes.filter(s => s.kind === curveKind && !s.engine && s.speed);
  const freshPressure = pressure?.key === key && pressure.valid ? pressure : null;
  const notify = (text: string, failed = false) => { if (alive.current) { setMessage(text); setError(failed); } };
  async function readCopy() {
    const lines = await client.command("cal protected"), name = record(lines, "cal,protected,").copy;
    if (alive.current) setCopy(name && name !== "none" ? { name, peaks: parseHallPeaks(lines.map(line => line.replace("protected_peaks", "peaks"))) } : { name: "", peaks: [] });
  }
  async function readHall() {
    const progress = await client.command("cal progress"), peaks = parseHallPeaks(progress);
    setHallPeaks(peaks); setHall(record(await client.command("cal status"), "cal,status="));
    return peaks;
  }
  async function startFix() {
    const keys = [...chosen ?? []].sort((a, b) => a - b), before = await readHall();
    await client.command(`cal start ${keySet(keys)}`);
    setFixing({ keys, before }); setFixed([]); setHall(record(await client.command("cal status"), "cal,status="));
    notify("Keep every key released while rest is measured.");
  }
  async function finishFix() {
    if (!fixing) return;
    const captured = parseHallPeaks(await client.command("cal progress"));
    await client.command("cal finish");
    const after = await readHall(), { keys, before } = fixing;
    const missed = keys.filter(k => captured[k] < hallMinimum), pressed = keys.filter(k => !missed.includes(k));
    setFixed(pressed.map(k => ({ key: k, before: before[k], after: after[k] }))); setFixing(null); setChosen(null);
    notify(missed.length ? `${keyList(missed).replace(/^k/, "K")} ${missed.length === 1 ? "was not pressed and keeps its" : "were not pressed and keep their"} calibration.`
      : "Measured. Play them beside their neighbours, then save.");
  }
  function restoreCopy(keys: number[]) {
    const which = keys.length ? keyList(keys) : "all 133 keys", name = copy.name === "factory" ? "factory" : "original";
    requestConfirm(`Restore the ${name} calibration?`, `This brings back the ${copy.name === "factory" ? "calibration your board came with" : "first calibration this board kept"} for ${which}. Play it, then save to keep it after a restart.`, async () => {
      await client.command(keys.length ? `cal restore ${keySet(keys)}` : "cal restore"); await readHall();
      setChosen(null); setFixed([]); notify(`Restored the ${name} calibration for ${which}. Save Hall calibration to keep it.`);
    });
  }
  async function refresh() {
    const next = await client.config(); if (!alive.current) return;
    ramSync.reset(next); setConfig(next); setApplied(next);
    const calibrated = record(await client.command("cal status"), "cal,status="); setHall(calibrated);
    if (next.capabilities.includes("cal_keys")) await readCopy();
    if (!["rest", "running"].includes(calibrated.status)) setFixing(null);
    const status = record(await client.command("velocity status"), "velocity,status,");
    setVelocityStatus(status);
    setSaved(status.manual_saved === "1" ? { config: next, profile: Number(status.profile) } : null);
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    while (operation.current && alive.current) await delay(10);
    operation.current = true;
    while (client.busy && alive.current) await delay(10);
    if (!alive.current) { operation.current = false; return; }
    try { await action(); } catch (cause) { notify(cause instanceof Error ? cause.message : "Could not update calibration.", true); }
    finally { operation.current = false; if (alive.current) setBusy(false); }
  }
  useEffect(() => {
    alive.current = true; ledAbort.current = false; setReady(false);
    let polling = false, lastStatus = 0, lastMap = 0, disposed = false;
    if (!supported) { setMessage("This board firmware needs the Sync calibration update. Update main firmware, then reconnect HexBoard."); return () => { alive.current = false; }; }
    const initialize = async () => {
      try { await client.open(); if (disposed) return; await refresh(); if (!disposed && alive.current) { setReady(true); notify("Ready. Set up Hall keys first, then tune velocity and pressure."); } }
      catch (cause) { if (!disposed) notify(cause instanceof Error ? cause.message : "Could not open calibration.", true); }
    };
    void initialize();
    const timer = setInterval(() => {
      if (client.busy || operation.current || polling || !alive.current) return;
      polling = true;
      const poll = async () => {
        try {
          const current = selected.current, lines = await client.live(current.key);
          if (disposed || !alive.current) return;
          const incoming = lines.map(parseVelocity).filter((s): s is Strike => Boolean(s));
          if (!current.paused && incoming.length) setStrikes(previous => [...previous, ...incoming.filter(s => current.filter === "all" || s.key === current.key)].slice(-32));
          setRawPressure(record(lines, "pressure_raw,"));
          const sample = lines.map(line => parsePressure(line, current.rawDamper)).find(Boolean);
          if (sample) { setPressure(sample); if (sample.valid) setPressureHistory(previous => [...previous, { x: performance.now() / 1000, y: sample.pressure / 65535 * 100 }].slice(-64)); }
          if (current.smoothing) {
            const played = incoming.filter(s => s.kind === "on").at(-1);
            if (current.followKey && played && played.key !== current.key) { setKey(played.key); return; }
            const traced = parseTrace(lines, current.key, sentBefore.current);
            if (traced.frames.length) { sentBefore.current = traced.frames[traced.frames.length - 1].sent; setTrace(previous => appendTrace(previous, traced.frames)); }
            if (traced.dropped !== null) setTraceDropped(traced.dropped);
          }
          const dropped = record(lines, "lab,").dropped; if (dropped) setMonitorDropped(Number(dropped));
          if (current.step === "hall" && current.hallLive && performance.now() - lastMap > 200) {
            lastMap = performance.now();
            setHallRaw(parseHallRaw(await client.command("cal live")));
          }
          if (performance.now() - lastStatus > 700) {
            lastStatus = performance.now();
            if (current.step === "hall") {
              setHall(record(await client.command("cal status"), "cal,status="));
              if (current.hallPeaks) {
                const progress = await client.command("cal progress");
                setHallPeaks(parseHallPeaks(progress)); setHallRests(parseHallRests(progress));
                setHallLimits(parseHallLimits(progress)); setHallMinimum(Number(record(progress, "cal,peak_edit,").min) || 1);
                setWeakBelow(Number(record(progress, "cal,peak_edit,").weak) || 0);
              }
            }
            if (current.guided) {
              const next = record(await client.command("velocity status"), "velocity,status,"); setVelocityStatus(next);
              if (next.manual_status === "done" || next.manual_status === "complete" || next.manual_status === "idle") {
                setGuided(false); await refresh(); notify("Guided strikes complete. Play to test the response, then save the touch profile.");
              }
            }
          }
        } catch (cause) { if (!disposed) { setReady(false); setPressure(null); notify(cause instanceof Error ? cause.message : "Calibration connection lost.", true); } clearInterval(timer); }
        finally { polling = false; }
      };
      void poll();
    }, 80);
    return () => {
      disposed = true;
      const finalEdits = ramSync.pendingUpdates();
      ramSync.stop(); alive.current = false; ledAbort.current = true; clearInterval(timer);
      // Navigating just before the debounce expires must not discard a valid
      // edit. Drain current work, send the latest RAM edits, then release tools.
      if (!finalEdits.length) { void client.close(); return; }
      void (async () => {
        while (client.busy) await delay(10);
        try { for (const edit of finalEdits) for (const command of edit.commands) await client.command(command); }
        catch { /* Held keys or connection loss leave the last acknowledged RAM settings intact. */ }
        finally { await client.close(); }
      })();
    };
  }, [client, supported]);
  useEffect(() => { ramSync.update(config); }, [ramSync, config]);
  // The developer tuner's per-frame trace runs only while the tuner is shown.
  useEffect(() => {
    if (!showSmoothing || !ready) return;
    client.command(`velocity pressure_trace ${key}`).catch(() => undefined);
    return () => { client.command("velocity pressure_trace off").catch(() => undefined); };
  }, [client, showSmoothing, ready, key]);
  useEffect(() => { ramSync.setPaused(!ready || locked); }, [ramSync, ready, locked]);
  useEffect(() => { setPressure(null); setPressureHistory([]); setTrace([]); if (filter === "selected") setStrikes([]); }, [key, filter]);
  useEffect(() => { if (config.engine[0] > 0) setCurveKind("off"); }, [config.engine[0]]);
  const rawDamper = config.capabilities.includes("raw_damper");
  const measuredFirm = Number(rawPressure.key) === key ? Number(rawPressure.firm) : 0;
  const damperDraftEnd = Math.round(measuredFirm * config.pressure[3] / 65535);
  const damperDraftStart = Math.round(rawAt(mm(config.pressure[1]), { key: 0, baseline: 0, polarity: 1, valid: true, rest: 0, points: [] }));
  const rawDelta = freshPressure && Number(rawPressure.key) === key ? (freshPressure.raw - Number(rawPressure.baseline)) * Number(rawPressure.polarity) : 0;
  const damperReady = measuredFirm > 0 && damperDraftEnd - damperDraftStart >= 32;
  const draftPressure = rawDamper && config.pressure[0] === 2
    ? damperReady ? Math.max(0, Math.min(100, (rawDelta-damperDraftStart)/(damperDraftEnd-damperDraftStart)*100)) : 0
    : freshPressure ? pressurePercent(freshPressure.travel, ...config.pressure as [number, number, number, number], freshPressure.firmTravel) : 0;
  const validationError = useMemo(() => {
    try { ramUpdates(config, applied); return ""; }
    catch (cause) { return cause instanceof Error ? cause.message : "Check your settings."; }
  }, [config, applied]);
  async function applyDraft() {
    let acknowledged = applied;
    for (const edit of ramUpdates(config, applied)) {
      for (const command of edit.commands) await client.command(command);
      acknowledged = edit.acknowledge(acknowledged);
      setApplied(acknowledged);
    }
    ramSync.reset(config);
    return acknowledged;
  }
  const canEdit = ready && !locked;
  const hasSpeedCurve = config.engine[0] !== 4;
  const run = (action: () => Promise<void>) => () => void perform(action);
  const requestConfirm = (title: string, text: string, action: () => Promise<void>) => setConfirm({ title, text, action });
  const changeCurve = (kind: "on" | "off", next: typeof points) => setConfig({ ...config,
    curves: { ...config.curves, [kind]: next }, played: { ...config.played, [kind]: denseCurve(next) }, customCurves: { ...config.customCurves, [kind]: true } });
  // The player's choice, kept with their preferences: each sound's engine, or one for every sound.
  // Each engine keeps its own thresholds and pressure on the board; switching brings them back.
  const useEngine = (choice: number) => void perform(async () => {
    await applyDraft();
    await client.command(`velocity use ${choice === EACH_SOUND ? "sound" : choice === 4 ? "fixed" : "threshold"}`); await refresh();
    notify(choice === EACH_SOUND ? "Each sound plays the engine saved with it." : `Every sound plays ${choice === 4 ? "Fixed Velocity" : "Threshold Strike"}, with its own thresholds and pressure. Choose From sound to let each sound choose again.`);
  });
  // Threshold Strike or Fixed Velocity, with the settings a fresh board has for it.
  const restoreDefaults = (kind: number) => requestConfirm(`Restore ${kind === 4 ? "Fixed Velocity" : "Threshold Strike"}’s suggested settings?`,
    kind === 4 ? "This returns Fixed Velocity’s thresholds, level and pressure to a fresh board’s. Threshold Strike’s settings and the velocity curves stay."
      : "This returns Threshold Strike’s thresholds, pressure and both velocity curves to a fresh board’s. Fixed Velocity’s settings stay.", async () => {
    await client.command(`velocity defaults ${kind === 4 ? "fixed" : "threshold"}`); await refresh();
    notify(`${kind === 4 ? "Fixed Velocity" : "Threshold Strike"} settings restored. Save to keep them after restart.`);
  });
  async function ledTest() {
    if (!Number.isInteger(ledMax) || ledMax < 1 || ledMax > 255) throw Error("Choose a maximum brightness from 1 to 255.");
    ledAbort.current = false; setLedRunning(true); setLedResults([]);
    const load = ledSuite === "patterns" ? ["white", "rainbow", "burst", "random"].map(pattern => ({ pattern, brightness: ledMax }))
      : [...new Set([1, Math.ceil(ledMax / 4), Math.ceil(ledMax / 2), ledMax])].map(brightness => ({ pattern: "white", brightness }));
    const stages = [{ pattern: "off", brightness: 0 }, ...load, { pattern: "off", brightness: 0 }];
    try {
      await client.command("led power off"); await delay(500); await client.command("led baseline");
      for (const [i, stage] of stages.entries()) {
        if (!alive.current || ledAbort.current) break;
        notify(`LED check ${i + 1}/${stages.length}: ${stage.pattern}, brightness ${stage.brightness}. Keep keys released.`);
        await client.command("led lease 10000"); await client.command(`led brightness ${stage.brightness}`);
        await client.command(`led pattern ${stage.pattern}`); await client.command(`led power ${stage.brightness ? "on" : "off"}`);
        await delay(500); await client.command("led reset");
        const until = performance.now() + ledDuration;
        while (alive.current && !ledAbort.current && performance.now() < until) {
          await delay(100); if (!client.busy) await client.live(key);
        }
        const result = record(await client.command("led report"), "led,status,");
        setLedResults(previous => [...previous, { ...result, pattern: stage.pattern, brightness: String(stage.brightness) }]);
      }
      notify(ledAbort.current ? "LED check stopped. LEDs off." : "LED check complete. LEDs off; preview a layout to restore its colors.");
    } finally { if (!client.busy) await client.command("led power off").catch(() => {}); if (alive.current) setLedRunning(false); }
  }
  return <div className="calibrationPage physical-editor card">
    <header className="synth-header cal-header"><h2>Calibration</h2>
      <p role="status" className={error ? "error" : ""}><i className="synth-state-dot" data-ready={ready || undefined} aria-hidden="true"/><span>{message}</span></p>
      <div className="calSummary"><strong>{hall.valid ?? "—"}/133 keys ready</strong><span data-unsaved={!dirty && !startupSaved || undefined}>{dirty ? ramStatus === "applying" ? "Applying…" : "Edits pending" : startupSaved ? "Saved · plays after a restart" : unsaved ? "Not saved · a restart loses these" : `Saved to profile ${saved!.profile} · a restart plays profile 1`}</span></div></header>
    {!ready && supported && error && <button type="button" disabled={busy} onClick={() => {
      setBusy(true); void client.close().finally(() => { setBusy(false); setSessionEpoch(n => n + 1); });
    }}>Reconnect Calibration</button>}
    {validationError && <p className="calStatus" role="alert" data-error={true}>{validationError}</p>}
    <div className="modulation-toolbar cal-steps">
      <nav className="cal-segmented" aria-label="Calibration steps">{steps.map(item => <button type="button" key={item.id} aria-pressed={step === item.id}
        disabled={hallActive || guided || ledRunning || busy || capStudyActive} title={item.description} onClick={() => setStep(item.id)}>{item.label}</button>)}</nav>
      {step !== "hall" && step !== "caps" && <div className="cal-monitor"><NumberField label="Monitor key" value={key} min={0} max={132} disabled={locked}
        onChange={value => { if (Number.isInteger(value) && value >= 0 && value < 133) setKey(value); }} /><button type="button" aria-expanded={showKeys} onClick={() => setShowKeys(!showKeys)}>Choose on board</button>
        {freshPressure && <small>{mm(freshPressure.travel).toFixed(2)} mm · {(freshPressure.pressure / 65535 * 100).toFixed(1)}% pressure</small>}</div>}
      <small>{ramDetail || (step === "caps" ? `${steps.find(item => item.id === step)!.description} Measurements do not change calibration.` : `${steps.find(item => item.id === step)!.description} Edits apply to every key after a short pause; Save keeps them after restart.`)}</small>
    </div>
    {showKeys && step !== "hall" && step !== "caps" && <div className="calKeyGrid" aria-label="Choose a Hall key">{advancedNoteSurface.map(k => <button type="button" key={k.hallKey} disabled={locked} aria-pressed={key === k.hallKey}
      style={{ gridRow: k.row + 1, gridColumn: k.coordCol + 2 }} onClick={() => setKey(k.hallKey)}>{k.hallKey}</button>)}</div>}
    <div hidden={step !== "caps"}><CapStudyPanel sample={pressure} available={ready && !busy && !ledRunning && !hallActive && !guided} onTarget={setKey} onActive={setCapStudyActive} boardLabel={transport.label} /></div>
    {step === "hall" && <section className="calCard calHall"><h3>Rest position & firm press</h3>
      <p>Release every key before starting. Keep them untouched while rest readings are captured. Then press each key firmly and release it. Finish after sweeping the whole board.</p>
      <ol className="calInstructions"><li>Start with all keys released.</li><li>{hall.status === "rest" ? "Capturing rest readings. Keep keys untouched…" : "Wait for rest capture to finish."}</li>
        <li>{hall.status === "running" ? "Capture is running. Press every key firmly, then release all keys." : "Sweep all 133 keys with a firm press."}</li><li>Finish, check coverage, then save Hall calibration.</li></ol>
      {config.capabilities.includes("cal_keys") && <div className="calFix">
        <h4>Fix a few keys</h4>
        {fixing ? <><p className="calHint">{hall.status === "rest" ? "Measuring rest. Keep every key released." : `Press ${keyList(fixing.keys)} firmly, a few times. The other keys keep their calibration.`}</p>
          <ul className="calFixKeys">{fixing.keys.map(k => { const now = hallPeaks[k] ?? 0, ready = hall.status === "running" && now >= hallMinimum, light = ready && lightPress(fixing.before[k], now);
            return <li key={k} data-state={light ? "light" : ready ? "done" : undefined}>Key {k} <strong>{ready ? now : "—"}</strong> <small>{light ? `lighter than before (${fixing.before[k]}): press harder` : `was ${fixing.before[k]}`}</small></li>; })}</ul>
          <div className="calActions"><button type="button" className="primary" disabled={!ready || busy || hall.status !== "running"} onClick={run(finishFix)}>Finish these keys</button></div></>
        : chosen ? <><p className="calHint">Click each key that feels off, then release every key and start. {chosen.size ? `Chosen: ${keyList([...chosen].sort((a, b) => a - b))}.` : "No keys chosen yet."}</p>
          <div className="calActions"><button type="button" className="primary" disabled={!canEdit || !chosen.size} onClick={run(startFix)}>Measure {chosen.size === 1 ? "this key" : `these ${chosen.size || ""} keys`.replace("  ", " ")}</button>
            {copy.name && <button type="button" disabled={!canEdit || !chosen.size} onClick={() => restoreCopy([...chosen].sort((a, b) => a - b))}>Restore {copy.name} for these</button>}
            <button type="button" onClick={() => setChosen(null)}>Cancel</button></div></>
        : <><p className="calHint">Measure one key or a handful again, and leave the rest as they are.</p>
          {fixed.length > 0 && <ul className="calFixKeys">{fixed.map(f => <li key={f.key} data-state={lightPress(f.before, f.after) ? "light" : "done"}>Key {f.key} <strong>{f.after}</strong> <small>was {f.before}</small></li>)}</ul>}
          <div className="calActions"><button type="button" disabled={!canEdit || !Number(hall.valid)} onClick={() => { setFixed([]); setChosen(new Set()); }}>Choose keys</button>
            {weakBelow > 0 && hallPeaks.some(v => v < weakBelow) && <button type="button" disabled={!canEdit || !Number(hall.valid)} onClick={() => { setFixed([]); setChosen(new Set(hallPeaks.flatMap((v, k) => v < weakBelow ? [k] : []))); }}>Choose the weak keys</button>}</div></>}
      </div>}
      {config.capabilities.includes("cal_peaks") && <HallPeakMap weakBelow={weakBelow} copy={copy.peaks} copyName={copy.name} chosen={chosen ?? undefined} onChoose={chosen && !fixing ? k => setChosen(previous => { const next = new Set(previous); if (!next.delete(k)) next.add(k); return next; }) : undefined} limits={hallLimits} minimum={hallMinimum} onPeakEdit={config.capabilities.includes("cal_peak_edit") ? async (key, delta) => {
        await perform(async () => {
          await client.command(`cal peak ${key} ${delta}`);
          const progress = await client.command("cal progress"); setHallPeaks(parseHallPeaks(progress));
          setHall(record(await client.command("cal status"), "cal,status="));
          notify(`Key ${key} peak applied in RAM. Save Hall calibration to keep it.`);
        });
      } : undefined} raw={hallRaw} liveSupported={config.capabilities.includes("cal_live")} peaks={hallPeaks} rests={hallRests} phase={hall.status} disabled={busy || !ready} onView={view => void perform(async () => { await client.command(`cal lights ${view}`); })} />}
      <div className="calReadings"><strong>{hall.valid ?? "—"}<small>of 133 keys ready</small></strong><span>{hall.status === "rest" ? "Rest capture" : hall.status === "running" ? "Press capture running" : hall.valid === "133" ? "Full board ready" : Number(hall.valid) > 0 ? "Partial coverage · only calibrated keys play" : "Calibration needed"}{hall.status === "done" && " · not saved yet"}</span></div>
      <div className="calActions"><button type="button" className="primary" disabled={!ready || locked || chosen !== null} onClick={run(async () => { setFixed([]); await client.command("cal start"); setHallPeaks([]); setHallRests([]); setHall(record(await client.command("cal status"), "cal,status=")); notify("Keep keys released until rest capture finishes."); })}>Start Hall calibration</button>
        <button type="button" className="primary" disabled={!ready || busy || fixing !== null || hall.status !== "running"} onClick={run(async () => { await client.command("cal finish"); setHall(record(await client.command("cal status"), "cal,status=")); notify("Capture finished. Check ready-key coverage before saving."); })}>Finish calibration</button>
        <button type="button" disabled={!canEdit} onClick={run(refresh)}>Refresh</button></div>
      <p className="calHint">Calibration stays in memory until you choose Save. Starting a new sweep replaces the current rest/press measurements; saved calibration can be restored.</p>
      <div className="calActions"><button type="button" disabled={!canEdit || !Number(hall.valid)} onClick={() => requestConfirm("Save Hall calibration?", "This stores the current key measurements on the board. Saving briefly pauses scanning.", async () => { await client.command("cal save"); setFixed([]); if (config.capabilities.includes("cal_keys")) await readCopy(); notify("Hall calibration saved. It will load on restart."); })}>Save Hall calibration</button>
        <button type="button" disabled={!canEdit} onClick={() => requestConfirm("Restore saved Hall calibration?", "This replaces current key measurements with the last saved calibration.", async () => { await client.command("cal load"); setHall(record(await client.command("cal status"), "cal,status=")); notify("Saved Hall calibration restored."); })}>Restore saved calibration</button>
        {copy.name && <button type="button" disabled={!canEdit} onClick={() => restoreCopy([])}>Restore {copy.name} calibration</button>}
        <button type="button" disabled={!canEdit} onClick={() => setStep("velocity")}>Next: tune velocity →</button></div>
      <details className="calDetails"><summary>Reset options</summary><p>Clear removes the current measurements from memory. Erase removes the saved copy.{copy.name && ` The ${copy.name} copy stays, and plays after a restart if nothing else is saved.`} Neither runs automatically.</p>
        <button type="button" disabled={!canEdit} onClick={() => requestConfirm("Clear current Hall measurements?", "Keys will need calibration again. The saved copy is retained.", async () => { await client.command("cal clear"); setHall(record(await client.command("cal status"), "cal,status=")); })}>Clear current measurements</button>{" "}
        <button type="button" disabled={!canEdit} onClick={() => requestConfirm("Erase saved Hall calibration?", "This removes the saved copy from the board. Current measurements remain in memory until restart.", async () => { await client.command("cal erase"); notify("Saved Hall calibration erased."); })}>Erase saved calibration</button></details>
    </section>}
    {step === "velocity" && <>
      <fieldset className="calCard cal-play"><legend>Play</legend>
        <div className="calReadings"><strong>{strikes.at(-1)?.velocity ?? "—"}<small>last velocity</small></strong><span>{strikes.at(-1) ? `Key ${strikes.at(-1)!.key} · ${strikes.at(-1)!.kind === "on" ? "press" : "release"} · ${engineMeasurement(strikes.at(-1)!)}` : "Play a calibrated key to see its response."}</span>
          <div className="cal-play-actions"><div className="cal-segmented" role="group" aria-label="Keys to monitor"><button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All keys</button><button type="button" aria-pressed={filter === "selected"} onClick={() => setFilter("selected")}>Key {key}</button></div>
            <button type="button" aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</button><button type="button" onClick={() => setStrikes([])}>Clear</button></div></div>
        <div className="calHistory" aria-label="Latest 32 velocities">{strikes.map((s, i) => <div key={i} style={{ height: `${s.velocity / 127 * 100}%` }} data-kind={s.kind} title={`Key ${s.key}: ${s.velocity}, ${engineMeasurement(s)}`}><span>{s.velocity}</span></div>)}</div>
        {!!monitorDropped && <p className="panel-note">The monitor missed {monitorDropped} diagnostic records. This counter is separate from musical output.</p>}
      </fieldset>
      <div className="calColumns"><VelocityControls config={config} change={setConfig} disabled={!canEdit} live={freshPressure?.travel} onEngine={useEngine} onDefaults={restoreDefaults} />
      <fieldset className="calCard cal-curve" data-kind={curveKind}><legend>Velocity curve</legend>
        {!hasSpeedCurve ? <p className="panel-note">Fixed Velocity plays every attack and release at the same velocity. Pressure stays continuous while the key is held.</p> : <>
        <div className="cal-curve-head"><div className="cal-segmented" role="group" aria-label="Curve"><button type="button" disabled={config.engine[0] !== 0} aria-pressed={curveKind === "on"} onClick={() => setCurveKind("on")}>Attack</button><button type="button" aria-pressed={curveKind === "off"} onClick={() => setCurveKind("off")}>Release</button></div>
          <button type="button" disabled={!canEdit || config.engine[0] !== 0} title="Give the release the attack's curve" onClick={() => { changeCurve("off", config.curves.on.map(p => ({ ...p }))); setCurveKind("off"); }}>Copy attack to release</button></div>
        {JSON.stringify(config.played[curveKind]) !== JSON.stringify(denseCurve(points)) && <p className="calStatus cal-redraw">This curve was set before curves were drawn on this scale, so the board plays it slightly differently from the line: the faint line is what it plays now.
          <button type="button" disabled={!canEdit} onClick={() => setConfig({ ...config, played: { ...config.played, [curveKind]: denseCurve(points) }, customCurves: { ...config.customCurves, [curveKind]: true } })}>Play as drawn</button></p>}
        <VelocityCurve key={curveKind} points={points} played={config.played[curveKind]} onChange={next => changeCurve(curveKind, next)} strikes={curveStrikes} disabled={!canEdit}
          distance16={curveKind === "on" ? config.thresholds[1] - config.thresholds[0] : config.thresholds[1] - config.thresholds[2]}
          interval={curveKind === "on" ? `${config.engine[0] === 0 ? "Start" : "Arm"} → End` : `${config.engine[0] === 0 ? "End" : "Trigger"} → Release`} />
        <p className="panel-note">{curveKind === "on" ? "Attack velocity comes from the average speed between Start and End." : `Release velocity comes from the average speed between ${config.engine[0] === 0 ? "End" : "Trigger"} and Release; editing this curve turns it on.`} Speeds double at each step across, so soft and hard playing get equal room, and moving a threshold slides your strikes along the curve without bending it. {curveHelp} Dots are your recent strikes; the gold one is the latest, and a ring shows what your edits would give it.</p></>}
      </fieldset></div>
      {config.engine[0] === 0 && <fieldset className="calCard"><legend>Guided soft-to-hard calibration</legend><p className="panel-note">For Threshold Strike, play several strikes at each requested strength. The board averages their speeds into an attack curve.</p>
        <div className="calFields"><NumberField label="Strength levels" value={guidedPoints} min={4} max={8} disabled={locked} onChange={setGuidedPoints} /><NumberField label="Strikes per level" value={guidedSamples} min={1} max={8} disabled={locked} onChange={setGuidedSamples} /></div>
        {guided && <p className="calStatus">Level {velocityStatus.manual_point}/{guidedPoints} · target velocity {velocityStatus.manual_target_vel} · {velocityStatus.manual_left} strikes remaining. Start softly and increase strength at each level.</p>}
        <div className="calActions"><button type="button" disabled={!canEdit || config.engine[0] !== 0 || dirty} onClick={run(async () => {
          if (!Number.isInteger(guidedPoints) || guidedPoints < 4 || guidedPoints > 8 || !Number.isInteger(guidedSamples) || guidedSamples < 1 || guidedSamples > 8) throw Error("Choose 4–8 levels and 1–8 strikes per level.");
          await client.command(`velocity points ${guidedPoints}`); await client.command(`velocity samples ${guidedSamples}`); await client.command("velocity cal start");
          setVelocityStatus(record(await client.command("velocity status"), "velocity,status,")); setGuided(true); notify("Play the requested strength from softest to hardest. Release between strikes.");
        })}>Start guided calibration</button><button type="button" disabled={!guided || busy} onClick={run(async () => { await client.command("velocity cal cancel"); setGuided(false); await refresh(); notify("Guided calibration cancelled."); })}>Cancel guided calibration</button></div>
        <p className="panel-note">Wait for pending edits before starting. Finishing every level replaces the attack curve with one from your strikes; Cancel keeps the curve you had. Nothing is saved until you choose Save.</p>
      </fieldset>}
    </>}
    {step === "pressure" && <>
      <fieldset className="calCard cal-play"><legend>Play</legend>
        <div className="calReadings"><strong>{freshPressure ? `${(freshPressure.pressure / 65535 * 100).toFixed(1)}%` : "—"}<small>pressure sent</small></strong>
          <strong>{freshPressure ? mm(freshPressure.travel).toFixed(2) : "—"}<small>depth in mm</small></strong>
          <strong>{freshPressure && config.pressure[0] ? `${Math.round(draftPressure)}%` : "—"}<small>into the pressure range</small></strong>
          <span>{freshPressure ? `Key ${key}` : `Hold key ${key}, or choose another on the board, to see its pressure.`}</span></div>
        <PressureTrace history={pressureHistory} />
      </fieldset>
      <div className="calColumns">
        <fieldset className="calCard cal-response"><legend>Range</legend>
          <PressureRange pressure={config.pressure} rawDamper={rawDamper} disabled={!canEdit} live={freshPressure?.travel}
            noteDepth={config.thresholds[1]} noteLabel={config.engine[0] === 4 ? "Trigger" : "End"}
            onChange={pressure => setConfig({ ...config, pressure })} />
          {rawDamper && config.pressure[0] === 2 && !damperReady && <p className="calStatus" role="status">Key {key} has no firm press measured below Start, so it sends no pressure here. Run Hall setup with a firm sweep and save it, or move Start up.</p>}
          <p className="panel-note">Depths run from the top of the key (left) to the bottom; the faint mark is where notes play and the bright line is the monitored key. Drag a marker or click its value to type one.{rawDamper && config.pressure[0] === 2 ? " Each key is full at its own firmest press from Hall setup; lower Full at to get there with a lighter press." : ""} Pressure is relative key movement, not measured force.</p>
        </fieldset>
        <fieldset className="calCard cal-curve cal-pressure-curve"><legend>Pressure curve</legend>
          {config.pressure[0] ? <PressureCurve points={config.pressureCurve} played={config.pressurePlayed} disabled={!canEdit}
            onChange={pressureCurve => setConfig({ ...config, pressureCurve, pressurePlayed: densePressure(pressureCurve) })}
            span={config.pressure[0] === 1 ? `From the top to ${mm(config.pressure[2]).toFixed(2)} mm`
              : `From Start (${mm(config.pressure[1]).toFixed(2)} mm) to ${rawDamper ? config.pressure[3] < 65535 ? `${Math.round(config.pressure[3] / 655.35)}% of the firm press` : "the firm press" : `${mm(config.pressure[3]).toFixed(2)} mm`}`}
            input={freshPressure ? draftPressure : undefined} sent={freshPressure?.pressure} />
            : <p className="panel-note">Pressure is off. Choose Full travel or Damper zone to shape it.</p>}
          {!!config.pressure[0] && <p className="panel-note">Across is how far a key is into the pressure range; up is the pressure it sends. The curve always runs from none at the start of the range to full at its end. {curveHelp} The dashed line is linear; the upright line and dot are the monitored key now.</p>}
        </fieldset>
      </div>
    </>}
    {showSmoothing &&
      <PressureSmoothingPanel settings={config.pressureSmoothing} onChange={next => setConfig({ ...config, pressureSmoothing: next })}
        frames={trace} dropped={traceDropped} keyLabel={`key ${key}`} disabled={!canEdit} followKey={followKey} onFollowKey={setFollowKey} />}
    {step === "diagnostics" && <>
      <section className="calCard"><h3>Scanner timing</h3><p className="calHint">Normal-play targets: 30 µs settle, at most 893 µs period, 897 µs completed scan, and 0 µs measured jitter. Startup has a one-second warm-up.</p>
        <div className="calActions"><button type="button" disabled={!canEdit} onClick={run(async () => setScan(record(await client.command("scan status"), "scan,")))}>Read timing</button><button type="button" disabled={!canEdit} onClick={run(async () => { const reset = record(await client.command("scan reset"), "scan,"); notify(`Timing window ${reset.epoch} requested. Read timing after scanner acknowledgement; resetting is not evidence that jitter disappeared.`); })}>Start new timing window</button></div>
        {!!scan.period_max_us && <dl className="calStats">{[["Settle", scan.settle_us], ["Max period", scan.period_max_us], ["Max scan", scan.window_scan_max_us], ["Jitter", scan.jitter_pp_us]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value} µs</dd></div>)}<div><dt>Window / intervals</dt><dd>{scan.timing_epoch} / {scan.jitter_samples}</dd></div><div><dt>Overruns / dropped frames</dt><dd>{scan.window_overruns} / {scan.queue_dropped}</dd></div></dl>}
      </section>
      <details className="calCard"><summary>LED interference checks</summary><p>Keep all keys released. Compare an LED-off baseline, controlled loads, and recovery. Start at brightness 4; increasing load is a deliberate electrical test.</p>
        <div className="calFields"><label className="calField"><span>Test</span><select value={ledSuite} disabled={locked} onChange={e => setLedSuite(e.target.value)}><option value="brightness">White brightness sweep</option><option value="patterns">Switching patterns</option></select></label><NumberField label="Maximum brightness" value={ledMax} min={1} max={255} disabled={locked} onChange={setLedMax} /><label className="calField"><span>Measure each stage</span><select value={ledDuration} disabled={locked} onChange={e => setLedDuration(Number(e.target.value))}><option value="2000">2 seconds</option><option value="5000">5 seconds</option></select></label></div>
        <div className="calActions"><button type="button" disabled={!canEdit || dirty} onClick={run(ledTest)}>Run LED check</button><button type="button" disabled={!ledRunning} onClick={() => { ledAbort.current = true; }}>Stop · LEDs off</button><button type="button" disabled={!ledResults.length} onClick={() => download("hexboard-led-check.json", ledResults)}>Export results</button></div>
        {!!ledResults.length && <div className="calTableWrap"><table><thead><tr><th>Load</th><th>Brightness</th><th>Mean shift</th><th>Noise RMS</th><th>Worst key p-p</th><th>Jitter µs</th><th>Frames / gaps</th></tr></thead><tbody>{ledResults.map((result, i) => <tr key={i}><td>{result.pattern}</td><td>{result.brightness}</td><td>{result.mean_delta}</td><td>{Number(result.noise_rms_x100) / 100}</td><td>{result.max_key_pp}</td><td>{result.jitter_pp_us}</td><td>{result.frames} / {result.frame_gaps}</td></tr>)}</tbody></table></div>}
        <p className="calHint">Tests end with LED power off. Firmware expires unattended LED power after ten seconds. Hall statistics reveal interference; they do not measure supply voltage.</p>
      </details>
    </>}
    {step !== "hall" && <section className="calCard calProfile"><div><h3>Save your response</h3><p className="calHint">A touch profile keeps each engine’s thresholds and pressure (range and curve) and both velocity curves; loading one leaves the engine that plays. Hall measurements are saved separately.</p>{dirty && <p className="calHint">Save applies valid pending edits first, then stores the acknowledged settings. Release held keys before applying edits.</p>}
        {!startupSaved && ready && <p className="calStatus" data-warn={true} role="status">{unsaved ? "The board plays your edits now, but they are not saved: a restart brings back touch profile 1. Save to it to keep them." : `These settings are saved to touch profile ${saved!.profile}, but the board starts with touch profile 1. Save them there to play them after a restart.`}</p>}</div>
      <div className="calActions"><label className="calField"><span>Touch profile</span><select value={profile} disabled={locked} onChange={e => setProfile(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n === 1 ? "1 · at startup" : n}</option>)}</select></label>
        <button type="button" className="primary" disabled={!canEdit || Boolean(validationError)} title={validationError || "Apply your draft and save it to this touch profile"} onClick={() => requestConfirm(`Save settings to touch profile ${profile}?`, "This writes the board’s current response settings. Saving briefly pauses scanning.", async () => { const kept = await applyDraft(); await client.command(`velocity save ${profile}`); setSaved({ config: kept, profile });
          notify(profile === 1 ? "Saved to touch profile 1. The board starts with these settings." : `Saved to touch profile ${profile}. The board starts with touch profile 1: load touch profile ${profile} after a restart to play these.`); })}>Save settings</button>
        <button type="button" disabled={!canEdit || !dirty || Boolean(validationError)} title={validationError || "Apply to RAM without saving to flash"} onClick={run(async () => { await applyDraft(); notify("Preview applied. Play to try it; Save settings keeps it after restart."); })}>Preview now</button>
        <button type="button" disabled={!canEdit} onClick={() => requestConfirm(`Load touch profile ${profile}?`, "This replaces current board settings and any unapplied edits.", async () => { await client.command(`velocity load ${profile}`); await refresh(); notify(`Touch profile ${profile} loaded.`); })}>Load touch profile</button>
        <button type="button" disabled={!canEdit} onClick={run(refresh)}>Discard edits & refresh</button>
        <button type="button" disabled={!ready} onClick={() => download("hexboard-response-settings.json", applied)}>Export applied settings</button></div>
      <details className="calDetails"><summary>Erase a saved touch profile</summary><button type="button" disabled={!canEdit} onClick={() => requestConfirm(`Erase touch profile ${profile}?`, "This removes the saved touch profile. Applied settings remain in memory until replaced or restarted.", async () => { await client.command(`velocity erase ${profile}`); if (saved?.profile === profile) setSaved(null); notify(`Touch profile ${profile} erased.`); })}>Erase touch profile {profile}</button></details>
    </section>}
    {confirm && <div className="calModalBackdrop"><section className="calModal" role="dialog" aria-modal="true" aria-labelledby="cal-confirm-title" onKeyDown={e => {
      if (e.key === "Escape") setConfirm(null);
      if (e.key === "Tab") { const buttons = e.currentTarget.querySelectorAll("button"); const first = buttons[0], last = buttons[buttons.length - 1];
        if (e.shiftKey && e.target === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && e.target === last) { e.preventDefault(); first.focus(); }
      }
    }}><h3 id="cal-confirm-title">{confirm.title}</h3><p>{confirm.text}</p><div className="calActions"><button type="button" autoFocus onClick={() => setConfirm(null)}>Cancel</button><button type="button" className="primary" onClick={() => { const action = confirm.action; setConfirm(null); void perform(action); }}>Confirm</button></div></section></div>}
  </div>;
}
