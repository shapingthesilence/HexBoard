import { useRef, useState } from "react";
import { KnobValue } from "../synth/SynthControls.tsx";
import { TravelStrip, depthText, parseDepth, type DepthMarker } from "./KeyTravel.tsx";
import { movePressurePoint } from "./model.ts";

const full = 65535, gap = 164; // 0.01 mm between depths
const percentText = (value16: number) => `${Number((value16 / full * 100).toFixed(1))}%`;
function parsePercent(input: string, low = 0, high = 100) {
  const match = /^\s*(\d*\.?\d+)\s*%?\s*$/.exec(input);
  return match ? Math.round(Math.max(low, Math.min(high, Number(match[1]))) / 100 * full) : undefined;
}
export const pressureModes = [
  { id: 0, label: "Off", note: "Held keys send no pressure." },
  { id: 1, label: "Full travel", note: "Pressure follows the whole key travel: it starts at the top of the key and is full at Full, or at the key's firmest press if that comes first." },
  { id: 2, label: "Damper zone", note: "Notes play on the way down; pressure starts below them, at Start, so you lean into a held note for more." }
] as const;

/** Where pressure starts and ends on a key's travel, with the key's note
 * thresholds faint for reference. `pressure` is [mode, start, full end, damper end]. */
export function PressureRange({ pressure, onChange, noteDepth, noteLabel, live, rawDamper, disabled }: {
  pressure: number[]; onChange: (pressure: number[]) => void;
  /** The depth notes play at, for reference. */
  noteDepth: number; noteLabel: string;
  live?: number;
  /** The damper zone ends at each key's own firmest press, scaled by pressure[3]. */
  rawDamper: boolean; disabled?: boolean;
}) {
  const [mode, start, fullEnd, damperEnd] = pressure;
  const set = (i: number, value: number) => { if (value !== pressure[i]) onChange(pressure.map((p, j) => j === i ? value : p)); };
  const firmEnd = mode === 2 && rawDamper;
  // Each marker, which slot of `pressure` it moves, and where it may go.
  const slots: Array<DepthMarker & { slot: number }> = mode === 1 ? [{ slot: 2, value: fullEnd, label: "Full", kind: "pressure", low: gap, high: full }]
    : mode === 2 ? [{ slot: 1, value: start, label: "Start", kind: "pressure", low: 0, high: firmEnd ? full - gap : damperEnd - gap },
      ...(firmEnd ? [] : [{ slot: 3, value: damperEnd, label: "Full", kind: "pressure" as const, low: start + gap, high: full }])] : [];
  const zone: [number, number] | undefined = mode === 1 ? [0, fullEnd] : mode === 2 ? [start, firmEnd ? full : damperEnd] : undefined;
  const commit = (m: typeof slots[number], value: number) => set(m.slot, Math.round(Math.max(m.low, Math.min(m.high, value))));
  return <div className="key-travel pressure-range">
    <div className="cal-segmented" role="group" aria-label="Pressure">{pressureModes.map(m =>
      <button type="button" key={m.id} aria-pressed={mode === m.id} disabled={disabled} onClick={() => set(0, m.id)}>{m.label}</button>)}</div>
    <p className="panel-note">{pressureModes.find(m => m.id === mode)?.note}</p>
    {mode > 0 && <>
      <TravelStrip markers={slots} zone={zone} context={[{ value: noteDepth, label: noteLabel }]} live={live}
        label="Pressure on the key's travel" disabled={disabled} onMove={(i, value) => set(slots[i].slot, value)}/>
      <div className="key-travel-values">
        {slots.map(m => <label key={m.label} data-kind="pressure"><span>{m.label}</span>
          <KnobValue label={`Pressure ${m.label.toLowerCase()}`} text={depthText(m.value)} disabled={disabled} parse={parseDepth} onCommit={v => commit(m, v)}/></label>)}
        {firmEnd && <label data-kind="pressure"><span>Full at</span>
          <KnobValue label="Full pressure at this share of the firm press" text={`${percentText(damperEnd)} of firm press`} disabled={disabled}
            title="Lower it to reach full pressure with a lighter press" parse={input => parsePercent(input.replace(/of firm press/i, ""), 1, 100)} onCommit={v => set(3, v)}/></label>}
      </div>
      {live !== undefined && <div className="pressure-here">
        <button type="button" disabled={disabled || !slots.length} title="Move the first marker to where the monitored key is now"
          onClick={() => commit(slots[0], live)}>{slots[0].label} at the key's depth · {depthText(live)}</button>
        {slots.length > 1 && <button type="button" disabled={disabled} onClick={() => commit(slots[1], live)}>{slots[1].label} at the key's depth</button>}
      </div>}
    </>}
  </div>;
}

const width = 640, height = 312, left = 38, right = 628, top = 14, bottom = 262;
const span = right - left, rise = bottom - top;
const xOf = (input: number) => left + input / 100 * span;
const yOf = (output16: number) => bottom - output16 / full * rise;
const knots = [0, 25, 50, 75, 100];
/** What the board sends for a share of the pressure range (0…100): straight
 * lines between the curve's points, as the board joins them. */
export function pressureOut(curve: number[], input: number) {
  const values = [0, ...curve, full], i = Math.min(3, Math.floor(Math.max(0, Math.min(100, input)) / 25));
  return values[i] + (values[i + 1] - values[i]) * (Math.max(0, Math.min(100, input)) - knots[i]) / 25;
}
const presets: Array<{ name: string; title: string; curve: number[] }> = [
  { name: "Linear", title: "Pressure rises evenly with the press", curve: [16384, 32768, 49151] },
  { name: "Soft start", title: "Little pressure at first, more control of the gentle end", curve: [4096, 16384, 36864] },
  { name: "Fast start", title: "Pressure arrives early in the press", curve: [28672, 49152, 61440] }
];

/** The pressure response: how much pressure the board sends (up) for how far
 * into the pressure range a key is (across). The board plays the straight lines
 * between three points at a quarter, half and three quarters of the range. */
export function PressureCurve({ curve, onChange, input, sent, disabled }: {
  /** Output at 25, 50 and 75% of the range, 0…65535. */
  curve: number[]; onChange: (curve: number[]) => void;
  /** The monitored key now: how far into the range (0…100) and what the board sends (0…65535). */
  input?: number; sent?: number; disabled?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null), dragging = useRef<number | null>(null);
  const [selected, setSelected] = useState(1);
  const set = (next: number[]) => { if (!disabled && next.some((v, i) => v !== curve[i])) onChange(next); };
  const outAt = (clientY: number) => { const r = svg.current!.getBoundingClientRect(); return (bottom - (clientY - r.top) / r.height * height) / rise * full; };
  const values = [0, ...curve, full];
  const path = "M" + knots.map((k, i) => `${xOf(k).toFixed(1)} ${yOf(values[i]).toFixed(1)}`).join("L");
  const ticks = [0, 25, 50, 75, 100];
  return <div className="velocity-curve pressure-curve">
    <div className="curve-presets">
      <span className="velocity-curve-count">3 points</span>
      {presets.map(p => <button type="button" key={p.name} title={p.title} disabled={disabled} aria-pressed={p.curve.every((v, i) => v === curve[i])} onClick={() => set(p.curve)}>{p.name}</button>)}
    </div>
    <svg ref={svg} className="curve-plot velocity-curve-plot" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Pressure curve · drag points"
      onPointerMove={e => { if (dragging.current !== null) set(movePressurePoint(curve, dragging.current, outAt(e.clientY))); }}
      onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}>
      <rect className="curve-frame" x={left} y={top} width={span} height={rise} rx="4"/>
      <path className="curve-grid" d={ticks.slice(1, -1).map(t => `M${xOf(t)} ${top}V${bottom}M${left} ${yOf(t / 100 * full).toFixed(1)}H${right}`).join("")}/>
      <path className="curve-reference" d={`M${xOf(0)} ${yOf(0)}L${xOf(100)} ${yOf(full)}`}/>
      {ticks.map((t, i) => <text key={`x${t}`} className="curve-axis" x={xOf(t)} y={bottom + 16} textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}>{t}%</text>)}
      {ticks.map(t => <text key={`y${t}`} className="curve-axis" x={left - 6} y={yOf(t / 100 * full) + 3} textAnchor="end">{t}</text>)}
      <text className="curve-axis" x={right} y={height - 2} textAnchor="end">How far into the pressure range · lighter ← → firmer</text>
      <path className="curve-line" d={path}/>
      {input !== undefined && <g className="velocity-latest">
        <line x1={xOf(input)} x2={xOf(input)} y1={top} y2={bottom}/>
        <circle cx={xOf(input)} cy={yOf(sent ?? pressureOut(curve, input))} r="4.5"/>
        <text className="velocity-tag" x={xOf(input) > right - 120 ? xOf(input) - 10 : xOf(input) + 10} y={Math.max(top + 14, yOf(sent ?? pressureOut(curve, input)) - 10)}
          textAnchor={xOf(input) > right - 120 ? "end" : "start"}>{Math.round(input)}% → {percentText(sent ?? pressureOut(curve, input))}</text>
      </g>}
      {[0, 4].map(i => <circle key={`e${i}`} className="curve-node" data-fixed="" cx={xOf(knots[i])} cy={yOf(values[i])} r="4"/>)}
      {curve.map((v, i) => <circle key={i} className="curve-node" data-node={i} data-active={i === selected || undefined} role="slider" tabIndex={disabled ? -1 : 0}
        aria-label={`Pressure at ${knots[i + 1]}% of the range`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number((v / full * 100).toFixed(1))} aria-valuetext={percentText(v)}
        cx={xOf(knots[i + 1])} cy={yOf(v)} r="7"
        onPointerDown={e => {
          if (disabled || e.button !== 0) return;
          e.preventDefault(); svg.current!.setPointerCapture(e.pointerId); dragging.current = i; setSelected(i);
        }}
        onFocus={() => setSelected(i)}
        onKeyDown={e => {
          if (disabled || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
          e.preventDefault(); set(movePressurePoint(curve, i, v + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 66 : 655)));
        }}><title>Drag up or down · arrow keys nudge, Shift for finer steps</title></circle>)}
    </svg>
    <div className="velocity-point" aria-label="Selected point">
      <strong>Point {selected + 1}<small> of 3</small></strong>
      <label><span>At</span><output>{knots[selected + 1]}% of the range</output></label>
      <label><span>Sends</span><KnobValue label={`Pressure at ${knots[selected + 1]}% of the range`} text={percentText(curve[selected])} disabled={disabled}
        parse={input => parsePercent(input)} onCommit={v => set(movePressurePoint(curve, selected, v))}/></label>
    </div>
  </div>;
}

/** The monitored key's pressure over the last few seconds. */
export function PressureTrace({ history }: { history: Array<{ x: number; y: number }> }) {
  const w = 640, h = 72, last = history.at(-1)?.x ?? 0, seconds = 5;
  const shown = history.filter(p => p.x >= last - seconds);
  const d = shown.map((p, i) => `${i ? "L" : "M"}${(w - (last - p.x) / seconds * w).toFixed(1)} ${(h - 4 - p.y / 100 * (h - 8)).toFixed(1)}`).join("");
  return <svg className="pressure-trace" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Pressure over the last few seconds">
    <path className="curve-grid" d={`M0 ${h / 2}H${w}`}/>
    {d && <path className="curve-line" d={d} vectorEffect="non-scaling-stroke"/>}
  </svg>;
}
