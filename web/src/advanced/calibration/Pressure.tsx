import { useMemo, useState } from "react";
import { KnobValue } from "../synth/SynthControls.tsx";
import { CurvePlot, type PlotPoint, type PlotRules } from "./CurvePlot.tsx";
import { TravelStrip, depthText, parseDepth, type DepthMarker } from "./KeyTravel.tsx";
import { PRESSURE_HANDLES, addPressure, bendPressure, densePressure, linearPressure, movePressure, pressureAt, removePressure, type PressurePoint } from "./model.ts";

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

const percentTicks = [0, 25, 50, 75, 100].map(t => ({ value: t / 100 * full, label: String(t) }));
const toPlot = (points: PressurePoint[]): PlotPoint[] => points.map(p => ({ x: p.input, y: p.output, ...(p.bend === undefined ? {} : { bend: p.bend }) }));
const fromPlot = (points: PlotPoint[]): PressurePoint[] => points.map(p => ({ input: p.x, output: p.y, ...(p.bend === undefined ? {} : { bend: p.bend }) }));
const via = (edit: (points: PressurePoint[]) => PressurePoint[]) => (points: PlotPoint[]) => toPlot(edit(fromPlot(points)));
const rules: PlotRules = {
  max: PRESSURE_HANDLES,
  move: (points, i, x, y) => via(p => movePressure(p, i, x, y))(points),
  add: (points, x, y) => via(p => addPressure(p, x, y))(points),
  remove: (points, i) => via(p => removePressure(p, i))(points),
  bend: (points, i, bend) => via(p => bendPressure(p, i, bend))(points),
  nudge: (p, key, fine) => {
    const step = fine ? 66 : 655, dx = key === "ArrowRight" ? step : key === "ArrowLeft" ? -step : 0, dy = key === "ArrowUp" ? step : key === "ArrowDown" ? -step : 0;
    return dx || dy ? { x: p.x + dx, y: p.y + dy } : undefined;
  },
  pinned: (points, i) => i === 0 || i === points.length - 1
};
/** What the board sends for a share of the pressure range (0…100), 0…65535. */
export const pressureOut = (played: PressurePoint[], input: number) => pressureAt(played, Math.max(0, Math.min(100, input)) / 100 * full);
const presets: Array<{ name: string; title: string; points: PressurePoint[] }> = [
  { name: "Linear", title: "Pressure rises evenly with the press", points: linearPressure() },
  { name: "Soft start", title: "Little pressure at first, so a light lean stays gentle; most of it comes near a firm press", points: [{ input: 0, output: 0, bend: 0 }, { input: full, output: full, bend: 50 }] },
  { name: "Fast start", title: "Pressure arrives early in the press, then levels off", points: [{ input: 0, output: 0, bend: 0 }, { input: full, output: full, bend: -50 }] }
];

/** The pressure response: how much pressure the board sends (up) for how far
 * into the pressure range a key is (across). It works as the velocity curve
 * does, in the same editor: points and bends, played by the board as up to 32
 * straight pieces. It always runs from none at the start of the range to full
 * at its end, so those two points stay put. */
export function PressureCurve({ points, played, onChange, input, sent, span, disabled }: {
  /** The handles the player edits. */
  points: PressurePoint[]; onChange: (points: PressurePoint[]) => void;
  /** What the board plays now. */
  played: PressurePoint[];
  /** The monitored key now: how far into the range (0…100) and what the board sends (0…65535). */
  input?: number; sent?: number;
  /** Where the range starts and ends on the key, for the axis. */
  span: string; disabled?: boolean;
}) {
  const [selected, setSelected] = useState(1);
  const drawn = useMemo(() => densePressure(points), [points]);
  const differs = JSON.stringify(played) !== JSON.stringify(drawn);
  const index = Math.max(0, Math.min(selected, points.length - 1)), point = points[index], fixed = index === 0 || index === points.length - 1;
  const set = (next: PressurePoint[]) => { if (!disabled && JSON.stringify(next) !== JSON.stringify(points)) onChange(next); };
  const now = input === undefined ? undefined : { x: input / 100 * full, y: sent ?? pressureOut(played, input) };
  return <div className="velocity-curve pressure-curve">
    <div className="curve-presets">
      <span className="velocity-curve-count">{points.length}/{PRESSURE_HANDLES} points</span>
      {presets.map(p => <button type="button" key={p.name} title={p.title} disabled={disabled} aria-pressed={JSON.stringify(p.points) === JSON.stringify(points)} onClick={() => { set(p.points); setSelected(1); }}>{p.name}</button>)}
      <button type="button" disabled={disabled || points.every(p => !p.bend)} title="Make every stretch straight" onClick={() => set(points.map(p => ({ ...p, bend: 0 })))}>Straighten</button>
    </div>
    <CurvePlot points={toPlot(points)} played={toPlot(drawn)} playing={differs ? toPlot(played) : undefined} rules={rules} disabled={disabled}
      scale={{ across: x => x / full, at: share => share * full, up: y => y / full, level: share => share * full }}
      look={{ xTicks: percentTicks.map(t => ({ ...t, label: `${t.label}%` })), yTicks: percentTicks,
        caption: `${span} · lighter → firmer`, label: "Pressure curve · drag points and diamonds",
        describe: p => `${percentText(p.x)} in → ${percentText(p.y)} sent`, pointText: p => `${percentText(p.y)} at ${percentText(p.x)} of the range` }}
      selected={index} onSelect={setSelected} onChange={next => set(fromPlot(next))}
      under={({ xOf, yOf }) => <path className="curve-reference" d={`M${xOf(0)} ${yOf(0)}L${xOf(full)} ${yOf(full)}`}/>}
      over={({ xOf, yOf }) => now && <g className="velocity-latest">
        <line x1={xOf(now.x)} x2={xOf(now.x)} y1={yOf(full)} y2={yOf(0)}/>
        <circle cx={xOf(now.x)} cy={yOf(now.y)} r="4.5"/>
        <text className="velocity-tag" x={xOf(now.x) > xOf(full) - 120 ? xOf(now.x) - 10 : xOf(now.x) + 10} y={Math.max(yOf(full) + 14, yOf(now.y) - 10)}
          textAnchor={xOf(now.x) > xOf(full) - 120 ? "end" : "start"}>{Math.round(input!)}% → {percentText(now.y)}</text>
      </g>}/>
    <div className="velocity-point" aria-label="Selected point">
      <strong>Point {index + 1}<small> of {points.length}</small></strong>
      {fixed ? <p className="panel-note">{index ? "The end of the range always sends full pressure." : "The start of the range always sends none."} {points.length < 3 ? "Double-click the line to add a point, or drag its diamond to bend it." : ""}</p> : <>
        <label><span>Into range</span><KnobValue label={`Point ${index + 1} position in the range`} text={percentText(point.input)} disabled={disabled}
          parse={text => parsePercent(text)} onCommit={v => set(movePressure(points, index, v, point.output))}/></label>
        <label><span>Sends</span><KnobValue label={`Point ${index + 1} pressure sent`} text={percentText(point.output)} disabled={disabled}
          parse={text => parsePercent(text)} onCommit={v => set(movePressure(points, index, point.input, v))}/></label>
        {now && <button type="button" disabled={disabled} title="Move this point across to where the monitored key is in the range"
          onClick={() => set(movePressure(points, index, now.x, point.output))}>Use the key's place · {Math.round(input!)}%</button>}
      </>}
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
