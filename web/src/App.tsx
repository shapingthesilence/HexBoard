import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {writeStoredText} from './editor/autosave.ts';
import { DeviceConnect, useDeviceConnection } from "./views/DeviceConnect.tsx";
import { FirmwareGuide, useFirmwareUpdate } from "./firmware/FirmwareUpdate.tsx";
import { FactorySoundsDialog, useFactorySounds } from "./factorySounds/FactorySounds.tsx";
import { boardForHello, hasAdvancedDevice } from "./midi/boardContext.ts";
import { MockMidiTransport } from "./midi/mockTransport.ts";
import type { MidiTransport } from "./midi/types.ts";
import type { HelloResponsePayload } from "./protocol/index.ts";

import { visibleLocation } from "./advancedVisibility.ts";
import { initialLocation, saveLocation, storedLocation, type AppLocation, type ViewKey } from "./navigation.ts";
const CalibrationWorkspace = lazy(() => import("./advanced/calibration/CalibrationWorkspace.tsx").then(module => ({ default: module.CalibrationWorkspace })));
const SynthContext = lazy(() => import("./views/SynthContext.tsx").then(module => ({ default: module.SynthContext })));
const TuningLayoutEditor = lazy(() => import("./views/TuningLayoutEditor.tsx").then(module => ({ default: module.TuningLayoutEditor })));
const SketchbookView = lazy(() => import("./advanced/sketchbook/SketchbookView.tsx").then(module => ({ default: module.SketchbookView })));
const ProfilesView = lazy(() => import("./advanced/profiles/ProfilesView.tsx").then(module => ({ default: module.ProfilesView })));
const Learn = lazy(() => import("./views/Learn.tsx").then(module => ({ default: module.Learn })));
const AppsView = lazy(() => import("./apps/AppsView.tsx").then(module => ({ default: module.AppsView })));
const ManualView = lazy(() => import("./manual/ManualView.tsx").then(module => ({ default: module.ManualView })));
type ThemeMode = "light" | "dark";

const views: Array<{ key: ViewKey; label: string }> = [
  { key: "learn", label: "Learn" },
  {
    key: "layouts",
    label: "Tunings & Layouts"
  },
  {
    key: "synth",
    label: "Synth Editor"
  },
  { key: "apps", label: "Apps" },
  { key: "manual", label: "Manual" },
];

const themeStorageKey = "hexboard-sync-theme";

function loadStoredTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "light";
  }
  try {
    const stored = window.localStorage.getItem(themeStorageKey);
    if (stored === "light" || stored === "dark") return stored;
  } catch { /* Use the system theme when browser storage is unavailable. */ }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function App() {
  const [location, setLocation] = useState<AppLocation>(initialLocation);
  const navigate = useCallback((next: AppLocation, replace = false) => {
    saveLocation(next, replace);
    setLocation(next);
  }, []);
  useEffect(() => {
    saveLocation(location, true);
    const restore = () => {
      const next = initialLocation();
      saveLocation(next, true);
      setLocation(next);
    };
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("hashchange", restore);
    };
  }, []);
  const [transport, setTransport] = useState<MidiTransport>(() => new MockMidiTransport());
  const [deviceHello, setDeviceHello] = useState<HelloResponsePayload | null>(null);
  const [connectionLabel, setConnectionLabel] = useState("Not connected");
  const [theme, setTheme] = useState<ThemeMode>(() => loadStoredTheme());
  const connection = useDeviceConnection({
    onTransportChange: setTransport,
    onHelloChange: setDeviceHello,
    connectionLabel,
    onConnectionLabelChange: setConnectionLabel
  });

  const firmwareUpdate = useFirmwareUpdate(connection);
  const factorySounds = useFactorySounds(connection, transport, Boolean(firmwareUpdate.offer || firmwareUpdate.installing));

  const advancedConnected = hasAdvancedDevice(deviceHello) && !(transport instanceof MockMidiTransport);
  const activeView = visibleLocation(location, advancedConnected).view;
  useEffect(() => {
    if (visibleLocation(location, advancedConnected) !== location) navigate({ view: "layouts" }, true);
  }, [location, advancedConnected, navigate]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { writeStoredText(window.localStorage, themeStorageKey, theme); } catch { /* Optional preference. */ }
  }, [theme]);

  const content = useMemo(() => {
    switch (activeView) {
      case "learn":
        return <Learn connectionControl={<DeviceConnect connection={connection} placement="lesson" />} navigation={location.view === "learn" ? location : undefined} onNavigate={navigate} transport={transport} deviceHello={deviceHello} connected={deviceHello !== null && !(transport instanceof MockMidiTransport)} />;
      case "layouts":
        return <TuningLayoutEditor transport={transport} deviceHello={deviceHello} />;
      case "calibration":
        return advancedConnected && deviceHello ? <CalibrationWorkspace key={transport.label} transport={transport} hello={deviceHello} /> : null;
      case "sketchbook":
        return advancedConnected ? <SketchbookView key={transport.label} transport={transport} /> : null;
      case "profiles":
        return advancedConnected ? <ProfilesView key={transport.label} transport={transport} /> : null;
      case "synth":
        return <SynthContext transport={transport} hello={deviceHello} />;
      case "apps":
        return <AppsView transport={transport} connected={deviceHello !== null && !(transport instanceof MockMidiTransport)} />;
      case "manual":
        return <ManualView transport={transport} connectedBoard={!deviceHello || transport instanceof MockMidiTransport ? null : boardForHello(deviceHello).id} />;
    }
  }, [location, deviceHello, transport, navigate, connection, advancedConnected]);
  return (
    <div className="appShell">
      <header className="topBar">
        <div className="brandBlock">
          <svg className="brandMark" viewBox="0 0 32 30" aria-hidden="true">
            <path fill="var(--strings-1)" d="M8 1 15 5v8l-7 4-7-4V5Z"/>
            <path fill="var(--wavetable-1)" d="M24 1 31 5v8l-7 4-7-4V5Z"/>
            <path fill="var(--sampler-1)" d="M16 14 23 18v8l-7 4-7-4v-8Z"/>
          </svg>
          <h1><span className="orbitWordmark">HexBoard</span> <span className="syncLabel">Sync</span></h1>
        </div>
        <nav className="tabs" aria-label="Main views">
          {[...views.filter(view => !(advancedConnected && view.key === "apps")), ...(advancedConnected ? [{ key: "sketchbook" as const, label: "Sketchbook" }, { key: "profiles" as const, label: "Profiles" }, { key: "calibration" as const, label: "Calibration" }] : [])].map((view) => (
            <button
              key={view.key}
              className={view.key === activeView ? "active" : ""}
              aria-current={view.key === activeView ? "page" : undefined}
              onClick={() => navigate(storedLocation(view.key) ?? (view.key === "learn" ? { view: "learn", page: "course" } : { view: view.key }))}
              type="button"
            >
              {view.label}
            </button>
          ))}
        </nav>
        <div className="topBarActions">
          <button
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            aria-pressed={theme === "dark"}
            className="themeToggle"
            title={`Use ${theme === "dark" ? "light" : "dark"} appearance`}
            type="button"
            onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
              {theme === "dark"
                ? <><circle cx="10" cy="10" r="4"/><path d="M10 1v3m0 12v3M1 10h3m12 0h3M3.6 3.6l2.1 2.1m8.6 8.6 2.1 2.1m-12.8 0 2.1-2.1m8.6-8.6 2.1-2.1"/></>
                : <path d="M9 2a8 8 0 1 0 9 9A7 7 0 0 1 9 2Z"/>}
            </svg>
          </button>
          <DeviceConnect connection={connection} update={firmwareUpdate} sounds={factorySounds} />
        </div>
      </header>
      {firmwareUpdate.installing ? <FirmwareGuide job={firmwareUpdate.installing} connection={connection} onClose={firmwareUpdate.close} /> : null}
      {factorySounds.job ? <FactorySoundsDialog sounds={factorySounds} job={factorySounds.job} /> : null}
      <main>
        {/* The workspaces talk to the synth too, so they step aside while sounds are added. */}
        {factorySounds.job?.state === "working" ? <p>Adding sounds to your HexBoard…</p>
          : <Suspense fallback={<p role="status">Opening workspace…</p>}>{content}</Suspense>}
      </main>
    </div>
  );
}
