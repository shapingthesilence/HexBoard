import { useMemo, useRef, useState } from "react";
import { KnobValue } from "../synth/SynthControls.tsx";
import { bendAtMiddle, curveMiddle } from "../synth/envelopeCurve.ts";
import { addPoint, bendPoint, curveValue, curveVelocity, denseCurve, movePoint, removePoint, respacePoints, type CurvePoint, type Strike } from "./model.ts";
import { parseSpeed, speedAt, speedPosition, speedRange, speedText, speedTicks, timeText, travelTime } from "./speedAxis.ts";

const width = 640, height = 312, left = 38, right = 628, top = 14, bottom = 262;
const span = right - left, rise = bottom - top;
const yOf = (velocity: number) => bottom - (velocity - 1) / 126 * rise;
const velocityAt = (y: number) => 1 + (bottom - y) / rise * 126;
const velocityTicks = [1, 32, 64, 96, 127];

/** The velocity curve on a logarithmic speed axis. Stretches between points are
 * straight on this axis, or bent with the diamond between them, as the synth
 * curves are; the board plays them as up to 32 short straight pieces, drawn
 * here. Drag a point, double-click empty space to add one and a point to remove
 * it. Recent strikes show as dots so points can go where the playing is. */
export function VelocityCurve({ points, played, onChange, strikes, distance16, interval, disabled }: {
  points: CurvePoint[]; onChange: (points: CurvePoint[]) => void;
  /** What the board plays for this curve now, when it differs from the drawn one. */
  played: CurvePoint[];
  /** Recent strikes of this curve's kind, oldest first. */
  strikes: Strike[];
  /** Travel measured for this curve, 0…65535 = 0…4 mm, to show speeds as times. */
  distance16: number; interval: string; disabled?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null), dragging = useRef<"node" | "bend" | null>(null), pressed = useRef<{ kind: "node" | "bend"; index: number } | null>(null), frozen = useRef<[number, number] | null>(null);
  const [bending, setBending] = useState<number>();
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
  // Every point the board would play, sampled finely enough to show each straight piece.
  const trace = (curve: CurvePoint[]) => {
    const samples: number[] = [];
    for (let i = 0; i <= 200; ++i) samples.push(speedAt(i / 200, range));
    curve.forEach(p => samples.push(p.speed));
    return "M" + samples.filter(s => s >= range[0] && s <= range[1]).sort((a, b) => a - b)
      .map(s => `${(left + speedPosition(s, range) * span).toFixed(1)} ${yOf(curveValue(curve, s)).toFixed(1)}`).join("L");
  };
  const drawn = useMemo(() => denseCurve(points), [points]);
  const path = useMemo(() => trace(drawn), [drawn, range[0], range[1]]);
  const differs = JSON.stringify(played) !== JSON.stringify(drawn);
  const playedPath = useMemo(() => differs ? trace(played) : "", [played, differs, range[0], range[1]]);
  // A stretch's bend diamond, halfway along its line, as in the synth curve editors.
  const box = (i: number) => { const a = points[i - 1], b = points[i]; return { x: xOf(a.speed), y: yOf(a.velocity), w: xOf(b.speed) - xOf(a.speed), h: yOf(b.velocity) - yOf(a.velocity) }; };
  const bendAt = (i: number) => {
    const r = box(i), m = curveMiddle((points[i].bend ?? 0) / 100, r.w, r.h);
    return { x: r.x + m.x * r.w, y: r.y + m.y * r.h };
  };
  const bendable = (i: number) => i > 0 && points[i].velocity - points[i - 1].velocity >= 3 && xOf(points[i].speed) - xOf(points[i - 1].speed) >= 24;
  const index = Math.min(selected, points.length - 1), point = points[index];
  const shown = hover ?? (dragging.current === "node" ? index : undefined);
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
      <button type="button" disabled={disabled || points.every(p => !p.bend)} title="Make every stretch straight on this scale" onClick={() => set(points.map(p => ({ ...p, bend: 0 })))}>Straighten</button>
    </div>
    <svg ref={svg} className="curve-plot velocity-curve-plot" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Velocity curve · drag points"
      onPointerMove={e => {
        if (!dragging.current || disabled) return;
        if (dragging.current === "bend" && bending !== undefined) {
          const view = svg.current!.getBoundingClientRect(), x = (e.clientX - view.left) / view.width * width, y = (e.clientY - view.top) / view.height * height;
          const r = box(bending);
          set(bendPoint(points, bending, 100 * bendAtMiddle((x - r.x) / r.w, (y - r.y) / r.h, r.w, r.h)));
          return;
        }
        const p = at(e); set(movePoint(points, index, p.speed, p.velocity));
      }}
      onPointerUp={() => { dragging.current = null; frozen.current = null; setHover(undefined); setBending(undefined); }}
      onPointerCancel={() => { dragging.current = null; frozen.current = null; setBending(undefined); }}
      onPointerDown={() => { pressed.current = null; }}
      onDoubleClick={e => {
        if (disabled) return;
        // A press on a point or diamond captures the pointer, so its double-click arrives here:
        // a point is removed, a bend straightened.
        const target = pressed.current;
        pressed.current = null;
        if (target?.kind === "bend") { set(bendPoint(points, target.index, 0)); return; }
        if (target) { set(removePoint(points, target.index)); setSelected(Math.max(0, target.index - 1)); return; }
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
      {differs && <path className="velocity-played" d={playedPath}><title>What the board plays now</title></path>}
      <path className="curve-line" d={path}/>
      {points.map((b, i) => {
        if (!bendable(i)) return null;
        const h = bendAt(i);
        return <rect key={`b${i}`} className="curve-bend" data-bend={i} role="slider" tabIndex={disabled ? -1 : 0}
          aria-label={`Bend between points ${i} and ${i + 1}`} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={b.bend ?? 0}
          x={h.x - 5} y={h.y - 5} width="10" height="10" transform={`rotate(45 ${h.x} ${h.y})`}
          onPointerDown={e => {
            if (disabled || e.button !== 0) return;
            e.preventDefault(); e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId);
            frozen.current = range; dragging.current = "bend"; pressed.current = { kind: "bend", index: i }; setBending(i);
          }}
          onKeyDown={e => {
            if (disabled || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
            e.preventDefault(); set(bendPoint(points, i, (b.bend ?? 0) + (e.key === "ArrowUp" ? -5 : 5)));
          }}><title>Drag to bend this stretch · double-click to straighten it</title></rect>;
      })}
      {latest && <g className="velocity-latest">
        <line x1={xOf(latest.speed!)} x2={xOf(latest.speed!)} y1={top} y2={bottom}/>
        <circle cx={xOf(latest.speed!)} cy={yOf(Math.max(1, latest.velocity))} r="4.5"/>
        {curveVelocity(played, latest.speed!) !== latest.velocity && <circle className="velocity-predicted" cx={xOf(latest.speed!)} cy={yOf(curveVelocity(played, latest.speed!))} r="8"><title>This strike with your edits: velocity {curveVelocity(played, latest.speed!)}</title></circle>}
      </g>}
      {points.map((p, i) => <circle key={i} className="curve-node" data-node={i} data-active={i === index || undefined} role="slider" tabIndex={disabled ? -1 : 0}
        aria-label={`Point ${i + 1} of ${points.length}`} aria-valuemin={1} aria-valuemax={127} aria-valuenow={p.velocity}
        aria-valuetext={`Velocity ${p.velocity} at ${speedText(p.speed)}`} cx={xOf(p.speed)} cy={yOf(p.velocity)} r="7"
        onPointerDown={e => {
          if (disabled || e.button !== 0) return;
          e.preventDefault(); e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId);
          frozen.current = range; dragging.current = "node"; pressed.current = { kind: "node", index: i }; setSelected(i);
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
