import { useState } from "react";
import { Plot } from "./Charts.tsx";
import { NumberField } from "./VelocityControls.tsx";
import "./calibration.css";
import { DEFAULT_SMOOTHING, FRAME_US, SEND_INTERVAL_US, SMOOTHING_MAX_US, THRESHOLD_MAX, riseMs, traceStats, type TraceFrame } from "./smoothing.ts";

const percent = (value: number) => value / 65535 * 100;
const PLOT_FRAMES = 2240;  // About two seconds.

// Tune the board's sensor smoothing while holding a key. The plot shows every
// scanner frame of the selected key: unsmoothed and smoothed pressure, and the
// value the board last sent to the synth and MIDI (all after the curve).
export function PressureSmoothingPanel({ settings, onChange, frames, dropped, keyLabel, disabled, followKey, onFollowKey }: {
  settings: number[]; onChange: (next: number[]) => void; frames: TraceFrame[]; dropped: number;
  keyLabel: string; disabled?: boolean; followKey: boolean; onFollowKey: (follow: boolean) => void;
}) {
  const [zoom, setZoom] = useState(true);
  const [time, threshold] = settings;
  const stats = traceStats(frames, time);
  const shown = frames.slice(-PLOT_FRAMES);
  const last = shown.length ? shown[shown.length - 1].frame : 0;
  const x = (f: TraceFrame) => (f.frame - last) * FRAME_US / 1e6;
  // Thin dense frames for drawing; keep every sent change.
  const step = Math.max(1, Math.floor(shown.length / 700));
  const thin = (pick: (f: TraceFrame) => number) => shown.filter((_, i) => i % step === 0 || i === shown.length - 1).map(f => ({ x: x(f), y: percent(pick(f)) }));
  const sent = shown.flatMap((f, i) => i && f.sent !== shown[i - 1].sent ? [{ x: x(f), y: percent(shown[i - 1].sent) }, { x: x(f), y: percent(f.sent) }] : i === 0 || i === shown.length - 1 ? [{ x: x(f), y: percent(f.sent) }] : []);
  let yRange: [number, number] = [0, 100];
  if (zoom && shown.length) {
    const values = shown.slice(-560).flatMap(f => f.input ? [percent(f.input), percent(f.smoothed)] : []);
    if (values.length) {
      const low = Math.min(...values), high = Math.max(...values), middle = (low + high) / 2, half = Math.max(1.5, (high - low) * .6);
      yRange = [Math.max(0, middle - half), Math.min(100, middle + half)];
    }
  }
  return <section className="calCard calSmoothing">
    <h3>Pressure smoothing</h3>
    <p className="calHint">The Hall sensors are noisy and coarse: one ADC count is about a quarter of a percent of a key’s pressure range. The board smooths each held key’s pressure on every scan, before the response curve, then sends a new value only when it changes by at least the threshold, at most every {SEND_INTERVAL_US / 1000} ms. The synth then ramps between those updates. Hold {followKey ? "any key" : keyLabel} still, then press and release slowly, and watch the lines.</p>
    <div className="calReadings">
      <strong>{stats.held ? `${stats.noise.toFixed(2)}%` : "—"}<small>sensor noise (±1σ)</small></strong>
      <strong>{stats.held ? `${stats.residual.toFixed(2)}%` : "—"}<small>left after smoothing</small></strong>
      <strong>{stats.seconds ? stats.sendsPerSecond.toFixed(0) : "—"}<small>updates sent per second</small></strong>
      <strong>{riseMs(time).toFixed(0)} ms<small>smoothing delay to 90%</small></strong>
    </div>
    {shown.length ? <Plot series={[
      { label: "Unsmoothed", points: thin(f => f.input), color: "var(--text-soft)" },
      { label: "Smoothed", points: thin(f => f.smoothed), color: "var(--brand)" },
      { label: "Sent", points: sent, color: "#bc7e19" }
    ]} xLabel="Seconds before now" yLabel="Pressure after curve (%)" range={[-PLOT_FRAMES * FRAME_US / 1e6, 0]} yRange={yRange} />
      : <div className="calEmpty">Hold the selected key to see its pressure.</div>}
    <p className="calLegend"><span className="calSwatch" style={{ background: "var(--text-soft)" }} />Unsmoothed <span className="calSwatch" style={{ background: "var(--brand)" }} />Smoothed <span className="calSwatch" style={{ background: "#bc7e19" }} />Sent to the synth
      {dropped > 0 && <> · {dropped} frames missed by the monitor</>}</p>
    <div className="calFields">
      <label className="calField"><span>Smoothing: {(time / 1000).toFixed(1)} ms</span>
        <input type="range" min={0} max={40000} step={500} value={Math.min(time, 40000)} disabled={disabled}
          onChange={e => onChange([Number(e.target.value), threshold])} /></label>
      <NumberField label="Smoothing time" value={Number((time / 1000).toFixed(1))} min={0} max={SMOOTHING_MAX_US / 1000} step={.5} unit="ms" disabled={disabled}
        onChange={n => onChange([Math.round(n * 1000), threshold])} />
      <label className="calField"><span>Change threshold: {percent(threshold).toFixed(2)}%</span>
        <input type="range" min={0} max={1311} step={13} value={Math.min(threshold, 1311)} disabled={disabled}
          onChange={e => onChange([time, Number(e.target.value)])} /></label>
      <NumberField label="Change threshold" value={Number(percent(threshold).toFixed(2))} min={0} max={percent(THRESHOLD_MAX)} step={.01} unit="%" disabled={disabled}
        onChange={n => onChange([time, Math.round(n / 100 * 65535)])} />
    </div>
    <div className="calActions">
      <button type="button" disabled={disabled} onClick={() => onChange([...DEFAULT_SMOOTHING])}>Reset to firmware default ({DEFAULT_SMOOTHING[0] / 1000} ms, {percent(DEFAULT_SMOOTHING[1]).toFixed(2)}%)</button>
      <button type="button" disabled={disabled} onClick={() => onChange([0, threshold])}>Smoothing off</button>
      <label className="calCheck"><input type="checkbox" checked={zoom} onChange={e => setZoom(e.target.checked)} /> Zoom to the key</label>
      <label className="calCheck"><input type="checkbox" checked={followKey} onChange={e => onFollowKey(e.target.checked)} /> Follow the key I play</label>
    </div>
    <p className="calHint">More smoothing removes more noise and gives finer steps, but adds delay. The threshold is measured on the key’s pressure range before the curve, so it hides the same noise wherever the key rests; lower it for finer detail, raise it if a still key keeps sending updates. Edits apply while you hold the key and last until the board restarts; they are not saved. To change the default, set it in the firmware.</p>
  </section>;
}
