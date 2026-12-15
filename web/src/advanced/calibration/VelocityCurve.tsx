import { useMemo, useRef, useState } from "react";
import { KnobValue } from "../synth/SynthControls.tsx";
import { addPoint, curveValue, curveVelocity, movePoint, removePoint, respacePoints, type CurvePoint, type Strike } from "./model.ts";
import { parseSpeed, speedAt, speedPosition, speedRange, speedText, speedTicks, timeText, travelTime } from "./speedAxis.ts";

const width = 640, height = 312, left = 38, right = 628, top = 14, bottom = 262;
const span = right - left, rise = bottom - top;
const yOf = (velocity: number) => bottom - (velocity - 1) / 126 * rise;
const velocityAt = (y: number) => 1 + (bottom - y) / rise * 126;
const velocityTicks = [1, 32, 64, 96, 127];

/** The velocity curve on a logarithmic speed axis, drawn as the board plays it.
 * Drag a point, double-click empty space to add one and a point to remove it.
 * Recent strikes show as dots so points can go where the playing is. */
export function VelocityCurve({ points, onChange, strikes, distance16, interval, disabled }: {
  points: CurvePoint[]; onChange: (points: CurvePoint[]) => void;
  /** Recent strikes of this curve's kind, oldest first. */
  strikes: Strike[];
  /** Travel measured for this curve, 0…65535 = 0…4 mm, to show speeds as times. */
  distance16: number; interval: string; disabled?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null), dragging = useRef(false), pressed = useRef<number | null>(null), frozen = useRef<[number, number] | null>(null);
  const [selected, setSelected] = useState(0), [hover, setHover] = useState<number>();
  const measured = strikes.filter(s => s.speed);
  const latest = measured.at(-1);
  const live = speedRange([...points.map(p => p.speed), ...measured.map(s => s.speed!)]);
  // The axis holds still under a dragged point and refits when it is let go.
  const range = dragging.current && frozen.current ? frozen.current : live;
  const xOf = (speed: number) => left + speedPosition(speed, range) * span;
  const at = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * width, y = (e.clientY - r.top) / r.height * height;
    return { speed: speedAt(Math.max(0, Math.min(1, (x - left) / span)), range), velocity: velocityAt(Math.max(top, Math.min(bottom, y))) };
  };
  const path = useMemo(() => {
    const samples: Array<[number, number]> = [];
    for (let i = 0; i <= 160; ++i) samples.push([speedAt(i / 160, range), 0]);
    points.forEach(p => samples.push([p.speed, 0]));
    return "M" + samples.filter(([s]) => s >= range[0] && s <= range[1]).sort((a, b) => a[0] - b[0])
      .map(([s]) => `${(left + speedPosition(s, range) * span).toFixed(1)} ${yOf(curveValue(points, s)).toFixed(1)}`).join("L");
  }, [points, range[0], range[1]]);
  const index = Math.min(selected, points.length - 1), point = points[index];
  const shown = hover ?? (dragging.current ? index : undefined);
  const set = (next: CurvePoint[]) => { if (!disabled) onChange(next); };
  const nudge = (i: number, e: React.KeyboardEvent) => {
    const p = points[i], fine = e.shiftKey;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); set(removePoint(points, i)); setSelected(Math.max(0, i - 1)); return; }
    const ratio = e.key === "ArrowRight" ? (fine ? 1.01 : 1.05) : e.key === "ArrowLeft" ? 1 / (fine ? 1.01 : 1.05) : 1;
    const step = e.key === "ArrowUp" ? (fine ? 1 : 4) : e.key === "ArrowDown" ? -(fine ? 1 : 4) : 0;
    if (ratio === 1 && !step) return;
    e.preventDefault(); set(movePoint(points, i, p.speed * ratio, p.velocity + step));
  };
  const time = (speed: number) => timeText(travelTime(speed, distance16));
  return <div className="velocity-curve">
    <div className="curve-presets">
      <span className="velocity-curve-count">{points.length}/8 points</span>
      <button type="button" disabled={disabled} title="Keep the softest and hardest points and spread the rest evenly between them" onClick={() => set(respacePoints(points, points.length))}>Even spacing</button>
    </div>
    <svg ref={svg} className="curve-plot velocity-curve-plot" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Velocity curve · drag points"
      onPointerMove={e => {
        if (!dragging.current || disabled) return;
        const p = at(e); set(movePoint(points, index, p.speed, p.velocity));
      }}
      onPointerUp={() => { dragging.current = false; frozen.current = null; setHover(undefined); }}
      onPointerCancel={() => { dragging.current = false; frozen.current = null; }}
      onPointerDown={() => { pressed.current = null; }}
      onDoubleClick={e => {
        if (disabled) return;
        // A press on a point captures the pointer, so its double-click arrives here.
        if (pressed.current !== null) { set(removePoint(points, pressed.current)); setSelected(Math.max(0, pressed.current - 1)); pressed.current = null; return; }
        const p = at(e), next = addPoint(points, p.speed, p.velocity);
        if (next !== points) { set(next); setSelected(next.findIndex(q => q.speed === Math.round(p.speed))); }
      }}>
      <rect className="curve-frame" x={left} y={top} width={span} height={rise} rx="4"/>
      <path className="curve-grid" d={[...speedTicks(range).map(s => `M${xOf(s).toFixed(1)} ${top}V${bottom}`), ...velocityTicks.slice(1, -1).map(v => `M${left} ${yOf(v).toFixed(1)}H${right}`)].join("")}/>
      {speedTicks(range).map((s, i, all) => <text key={s} className="curve-axis" x={xOf(s)} y={bottom + 16} textAnchor={i === all.length - 1 && s === range[1] ? "end" : i === 0 && s === range[0] ? "start" : "middle"}>{s / 1000}</text>)}
      {velocityTicks.map(v => <text key={v} className="curve-axis" x={left - 6} y={yOf(v) + 3} textAnchor="end">{v}</text>)}
      <text className="curve-axis" x={right} y={height - 2} textAnchor="end">Key speed (mm/s) · softer ← → harder</text>
      {measured.map((s, i) => i === measured.length - 1 ? null :
        <circle key={i} className="velocity-strike" cx={xOf(s.speed!)} cy={yOf(Math.max(1, s.velocity))} r="3" style={{ opacity: .2 + .55 * i / Math.max(1, measured.length - 1) }}/>)}
      <path className="curve-line" d={path}/>
      {latest && <g className="velocity-latest">
        <line x1={xOf(latest.speed!)} x2={xOf(latest.speed!)} y1={top} y2={bottom}/>
        <circle cx={xOf(latest.speed!)} cy={yOf(Math.max(1, latest.velocity))} r="4.5"/>
        {curveVelocity(points, latest.speed!) !== latest.velocity && <circle className="velocity-predicted" cx={xOf(latest.speed!)} cy={yOf(curveVelocity(points, latest.speed!))} r="8"><title>This strike with your edits: velocity {curveVelocity(points, latest.speed!)}</title></circle>}
      </g>}
      {points.map((p, i) => <circle key={i} className="curve-node" data-node={i} data-active={i === index || undefined} role="slider" tabIndex={disabled ? -1 : 0}
        aria-label={`Point ${i + 1} of ${points.length}`} aria-valuemin={1} aria-valuemax={127} aria-valuenow={p.velocity}
        aria-valuetext={`Velocity ${p.velocity} at ${speedText(p.speed)}`} cx={xOf(p.speed)} cy={yOf(p.velocity)} r="7"
        onPointerDown={e => {
          if (disabled || e.button !== 0) return;
          e.preventDefault(); e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId);
          frozen.current = range; dragging.current = true; pressed.current = i; setSelected(i);
        }}
        onPointerEnter={() => setHover(i)} onPointerLeave={() => { if (!dragging.current) setHover(undefined); }}
        onFocus={() => setSelected(i)} onKeyDown={e => { if (!disabled) nudge(i, e); }}/>)}
      {shown !== undefined && points[shown] && (() => {
        const p = points[shown], x = xOf(p.speed), flip = x > right - 130, y = Math.max(top + 14, yOf(p.velocity) - 14);
        return <text className="velocity-tag" x={flip ? x - 12 : x + 12} y={y} textAnchor={flip ? "end" : "start"}>{p.velocity} · {speedText(p.speed)} · {time(p.speed)}</text>;
      })()}
    </svg>
    {point && <div className="velocity-point" aria-label="Selected point">
      <strong>Point {index + 1}<small> of {points.length}</small></strong>
      <label><span>Velocity</span><KnobValue label={`Point ${index + 1} velocity`} text={String(point.velocity)} disabled={disabled}
        parse={input => { const n = Number(input.trim()); return Number.isFinite(n) && n >= 1 && n <= 127 ? Math.round(n) : undefined; }}
        onCommit={v => set(movePoint(points, index, point.speed, v))}/></label>
      <label><span>Speed</span><KnobValue label={`Point ${index + 1} speed`} text={speedText(point.speed)} disabled={disabled} title="Type mm/s, or a time such as 12 ms"
        parse={input => parseSpeed(input, distance16)} onCommit={v => set(movePoint(points, index, v, point.velocity))}/></label>
      <label><span>{interval}</span><output>{time(point.speed)}</output></label>
      <button type="button" disabled={disabled || !latest} title={latest ? `Move this point to your last strike, ${speedText(latest.speed!)}` : "Play a strike first"}
        onClick={() => latest && set(movePoint(points, index, latest.speed!, point.velocity))}>Use last strike{latest ? ` · ${speedText(latest.speed!)}` : ""}</button>
    </div>}
  </div>;
}
