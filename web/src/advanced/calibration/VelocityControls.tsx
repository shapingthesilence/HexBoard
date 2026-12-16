import { useEffect, useRef, useState } from "react";
import { engineDescriptions } from "./engines.mjs";
import { VelocityPicker } from "../synth/VelocityPicker.tsx";
import { KeyTravel } from "./KeyTravel.tsx";
import { EACH_SOUND, type LabConfig } from "./model.ts";

export function NumberField({ label, value, onChange, min, max, step = 1, unit = "", disabled }: {
  label: string; value: number; onChange: (value: number) => void;
  min?: number; max?: number; step?: number; unit?: string; disabled?: boolean;
}) {
  const cancel = useRef(false);
  const display = (n: number) => Number.isFinite(n) ? String(Number(n.toPrecision(7))) : "";
  const [text, setText] = useState(() => display(value)), [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(display(value)); }, [value, editing]);
  const commit = (raw: string) => {
    const n = raw.trim() ? Number(raw) : NaN;
    if (!Number.isFinite(n)) { setText(display(value)); return; }
    const bounded = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n));
    setText(display(bounded)); onChange(bounded);
  };
  return <label className="calField"><span>{label}{unit && ` (${unit})`}</span><input type="text" inputMode="decimal" role="spinbutton"
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={Number.isFinite(value) ? value : undefined}
    value={text} disabled={disabled} onFocus={() => { cancel.current = false; setEditing(true); }}
    onChange={e => { setText(e.target.value); }}
    onBlur={() => { if (!cancel.current) commit(text); setEditing(false); }}
    onKeyDown={e => {
      if (e.key === "Enter") { e.preventDefault(); commit(text); e.currentTarget.blur(); }
      if (e.key === "Escape") { cancel.current = true; setText(display(value)); e.currentTarget.blur(); }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault(); const n = text.trim() && Number.isFinite(Number(text)) ? Number(text) : value;
        commit(String(Number((n + (e.key === "ArrowUp" ? step : -step)).toPrecision(12))));
      }
    }} /></label>;
}
export const thresholdLabels = (kind: number): [string, string, string] =>
  kind === 4 ? ["Re-arm", "Trigger", "Release"] : ["Start", "End", "Release"];
export function VelocityControls({ config, change, disabled, live, onEngine, onDefaults }: {
  config: LabConfig; change: (config: LabConfig) => void; disabled: boolean;
  /** The monitored key's depth now, 0…65535. */
  live?: number;
  /** Give the engine that plays a fresh board's settings for it. */
  onDefaults: (kind: number) => void;
  /** The player's choice: EACH_SOUND, or an engine for every sound, with its own thresholds and pressure. */
  onEngine: (choice: number) => void;
}) {
  const kind = config.engine[0] === 4 ? 4 : 0, name = kind === 4 ? "Fixed Velocity" : "Threshold Strike";
  return <fieldset className="calCard cal-response">
    <legend>Response</legend>
    <div className="cal-response-head">
      <VelocityPicker value={config.engineChoice} disabled={disabled} onChange={onEngine}
        eachSound={{ engine: config.soundEngine, onPick: () => onEngine(EACH_SOUND) }} />
      <button type="button" disabled={disabled} title={kind === 4 ? "Return Fixed Velocity's thresholds, level and pressure to a fresh board's" : "Return Threshold Strike's thresholds, velocity curves and pressure to a fresh board's"} onClick={() => onDefaults(kind)}>Suggested settings</button>
    </div>
    <p className="panel-note"><strong>{config.engineChoice === EACH_SOUND ? `This sound plays ${name}.` : `Every sound plays ${name}.`}</strong> These are its settings.</p>
    <p className="panel-note">{engineDescriptions[kind]}</p>
    <KeyTravel thresholds={config.thresholds} labels={thresholdLabels(kind)} live={live} disabled={disabled}
      onChange={thresholds => change({ ...config, thresholds })} />
    {kind === 4 && <div className="calFields">
      <NumberField label="Fixed velocity" value={config.engine[2]} min={1} max={127} disabled={disabled}
        onChange={value => change({ ...config, engine: config.engine.map((p, j) => j === 2 ? Math.round(value) : p) })} />
    </div>}
    <p className="panel-note">Depths run from the top of the key (left) to the bottom. Drag a marker or click its depth to type one; arrow keys move a focused marker, Shift for finer steps. The bright line is the monitored key. Edits apply after a short pause once keys are released.</p>
  </fieldset>;
}
