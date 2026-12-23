import { useRef, useState, type ReactNode } from "react";
import { bendDrag, bendHandle, type BendBox } from "../synth/envelopeCurve.ts";

/** A point on a response curve, in the curve's own units. Handles carry a bend,
 * -100..100, shaping the stretch that ends at them. */
export interface PlotPoint { x: number; y: number; bend?: number }
export const plotSize = { width: 640, height: 312 };
const { width, height } = plotSize, left = 38, right = 628, top = 14, bottom = 262;
const span = right - left, rise = bottom - top;

/** How a curve's units sit on the plot: shares 0…1 across and up, and back. */
export interface PlotScale {
  across: (x: number) => number; at: (share: number) => number;
  up: (y: number) => number; level: (share: number) => number;
}
/** What a curve allows. Each returns the points unchanged when the edit is not allowed. */
export interface PlotRules {
  /** Most handles. */
  max: number;
  move: (points: PlotPoint[], i: number, x: number, y: number) => PlotPoint[];
  add: (points: PlotPoint[], x: number, y: number) => PlotPoint[];
  remove: (points: PlotPoint[], i: number) => PlotPoint[];
  bend: (points: PlotPoint[], i: number, bend: number) => PlotPoint[];
  /** The arrow keys' step for a point (Shift for `fine`). */
  nudge: (p: PlotPoint, key: string, fine: boolean) => { x: number; y: number } | undefined;
  /** Points that stay where they are, such as the ends of the pressure curve. */
  pinned?: (points: PlotPoint[], i: number) => boolean;
}
export interface PlotLook {
  xTicks: Array<{ value: number; label: string }>;
  yTicks: Array<{ value: number; label: string }>;
  caption: string; label: string;
  /** The words for a point on the curve, shown beside a hovered or dragged point or diamond. */
  describe: (p: PlotPoint) => string;
  /** A handle's aria-valuetext. */
  pointText: (p: PlotPoint) => string;
}
type Place = { xOf: (x: number) => number; yOf: (y: number) => number };

/** The curve editor the velocity and pressure curves share. The board plays
 * `played`, straight pieces drawn as the line; the handles are the points the
 * player drags, with a diamond on each stretch that bends it. Drag a point;
 * double-click empty space to add one and a point to remove it. Drag a diamond
 * across its stretch to bend it (Shift for finer); double-click it to
 * straighten it. Arrow keys nudge the focused point or diamond. */
export function CurvePlot({ points, played, playing, scale, rules, look, selected, onSelect, onChange, onDragging, under, over, disabled }: {
  points: PlotPoint[]; played: PlotPoint[];
  /** What the board plays now, when it differs from `played`: a faint line. */
  playing?: PlotPoint[];
  scale: PlotScale; rules: PlotRules; look: PlotLook;
  selected: number; onSelect: (i: number) => void;
  onChange: (points: PlotPoint[]) => void;
  /** A drag starts (true) or ends (false), so the caller can hold its scale still. */
  onDragging?: (dragging: boolean) => void;
  /** Drawn under the curve, and over it. */
  under?: (place: Place) => ReactNode; over?: (place: Place) => ReactNode;
  disabled?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null), pressed = useRef<{ kind: "node" | "bend"; index: number } | null>(null);
  const drag = useRef<{ kind: "node"; index: number } | { kind: "bend"; index: number; move: ReturnType<typeof bendDrag> } | null>(null);
  const [hover, setHover] = useState<{ kind: "node" | "bend"; index: number }>();
  const [dragged, setDragged] = useState<{ kind: "node" | "bend"; index: number }>();
  const xOf = (x: number) => left + scale.across(x) * span, yOf = (y: number) => bottom - scale.up(y) * rise;
  const screen = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * width, y: (e.clientY - r.top) / r.height * height };
  };
  const value = (p: { x: number; y: number }) => ({ x: scale.at(Math.max(0, Math.min(1, (p.x - left) / span))), y: scale.level(Math.max(0, Math.min(1, (bottom - p.y) / rise))) });
  const set = (next: PlotPoint[]) => { if (!disabled && next !== points && JSON.stringify(next) !== JSON.stringify(points)) onChange(next); };
  const pinned = (i: number) => Boolean(rules.pinned?.(points, i));
  // Straight pieces between the board's points, in the curve's own units, sampled
  // finely enough to show them on a scale that is not straight (velocity's speeds).
  const trace = (curve: PlotPoint[]) => {
    if (curve.length < 2) return "";
    const xs = [...Array.from({ length: 201 }, (_, i) => scale.at(i / 200)), ...curve.map(p => p.x)]
      .filter(x => x >= curve[0].x && x <= curve.at(-1)!.x).sort((a, b) => a - b);
    const y = (x: number) => { let i = 1; while (i < curve.length - 1 && x > curve[i].x) ++i; const a = curve[i - 1], b = curve[i]; return b.x === a.x ? b.y : a.y + (x - a.x) * (b.y - a.y) / (b.x - a.x); };
    const lead = curve[0].x > scale.at(0) ? `M${left} ${yOf(curve[0].y).toFixed(1)}L` : "M";
    const tail = curve.at(-1)!.x < scale.at(1) ? `L${right} ${yOf(curve.at(-1)!.y).toFixed(1)}` : "";
    return lead + xs.map(x => `${xOf(x).toFixed(1)} ${yOf(y(x)).toFixed(1)}`).join("L") + tail;
  };
  const box = (i: number): BendBox => { const a = points[i - 1], b = points[i]; return { x: xOf(a.x), y: yOf(a.y), w: xOf(b.x) - xOf(a.x), h: yOf(b.y) - yOf(a.y) }; };
  const handleAt = (i: number) => { const r = box(i), m = bendHandle((points[i].bend ?? 0) / 100, r.w, r.h); return { x: r.x + m.x * r.w, y: r.y + m.y * r.h }; };
  const bendable = (i: number) => { if (i < 1) return false; const r = box(i); return Math.abs(r.h) >= 6 && r.w >= 24; };
  const end = () => { if (drag.current) onDragging?.(false); drag.current = null; setDragged(undefined); };
  const shown = dragged ?? hover;
  const tag = shown && points[shown.index] && (shown.kind === "node" || bendable(shown.index)) ? (() => {
    const at = shown.kind === "node" ? { x: xOf(points[shown.index].x), y: yOf(points[shown.index].y) } : handleAt(shown.index);
    const flip = at.x > right - 150, y = Math.max(top + 14, at.y - 14);
    return <text className="velocity-tag" x={flip ? at.x - 12 : at.x + 12} y={y} textAnchor={flip ? "end" : "start"}>{look.describe(shown.kind === "node" ? points[shown.index] : value(at))}</text>;
  })() : null;
  return <svg ref={svg} className="curve-plot velocity-curve-plot" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={look.label}
    onPointerMove={e => {
      const d = drag.current;
      if (!d || disabled) return;
      if (d.kind === "bend") { set(rules.bend(points, d.index, 100 * d.move(screen(e), e.shiftKey))); return; }
      const p = value(screen(e)); set(rules.move(points, d.index, p.x, p.y));
    }}
    onPointerUp={end} onPointerCancel={end}
    onPointerDown={() => { pressed.current = null; }}
    onDoubleClick={e => {
      if (disabled) return;
      // A press on a point or diamond captures the pointer, so its double-click arrives here:
      // a point is removed, a bend straightened.
      const target = pressed.current;
      pressed.current = null;
      if (target?.kind === "bend") { set(rules.bend(points, target.index, 0)); return; }
      if (target) { if (!pinned(target.index)) { set(rules.remove(points, target.index)); onSelect(Math.max(0, target.index - 1)); } return; }
      const p = value(screen(e)), next = rules.add(points, p.x, p.y);
      if (next.length > points.length) { set(next); onSelect(next.findIndex((q, i) => !points[i] || q.x !== points[i].x || q.y !== points[i].y)); }
    }}>
    <rect className="curve-frame" x={left} y={top} width={span} height={rise} rx="4"/>
    <path className="curve-grid" d={[...look.xTicks.filter(t => t.value > scale.at(0) && t.value < scale.at(1)).map(t => `M${xOf(t.value).toFixed(1)} ${top}V${bottom}`),
      ...look.yTicks.slice(1, -1).map(t => `M${left} ${yOf(t.value).toFixed(1)}H${right}`)].join("")}/>
    {look.xTicks.map((t, i, all) => <text key={`x${t.value}`} className="curve-axis" x={xOf(t.value)} y={bottom + 16}
      textAnchor={i === all.length - 1 && xOf(t.value) > right - 8 ? "end" : i === 0 && xOf(t.value) < left + 8 ? "start" : "middle"}>{t.label}</text>)}
    {look.yTicks.map(t => <text key={`y${t.value}`} className="curve-axis" x={left - 6} y={yOf(t.value) + 3} textAnchor="end">{t.label}</text>)}
    <text className="curve-axis" x={right} y={height - 2} textAnchor="end">{look.caption}</text>
    {under?.({ xOf, yOf })}
    {playing && <path className="velocity-played" d={trace(playing)}><title>What the board plays now</title></path>}
    <path className="curve-line" d={trace(played)}/>
    {points.map((p, i) => {
      if (!bendable(i)) return null;
      const h = handleAt(i), up = box(i).h < 0 ? -1 : 1;
      return <rect key={`b${i}`} className="curve-bend" data-bend={i} role="slider" tabIndex={disabled ? -1 : 0}
        aria-label={`Bend between points ${i} and ${i + 1}`} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={p.bend ?? 0}
        x={h.x - 5} y={h.y - 5} width="10" height="10" transform={`rotate(45 ${h.x} ${h.y})`}
        onPointerEnter={() => setHover({ kind: "bend", index: i })} onPointerLeave={() => setHover(undefined)}
        onPointerDown={e => {
          if (disabled || e.button !== 0) return;
          e.preventDefault(); e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId);
          drag.current = { kind: "bend", index: i, move: bendDrag((p.bend ?? 0) / 100, box(i), screen(e)) };
          pressed.current = { kind: "bend", index: i }; setDragged({ kind: "bend", index: i }); onDragging?.(true);
        }}
        onKeyDown={e => {
          if (disabled || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
          // Up moves the diamond up the screen, whichever way the stretch runs.
          e.preventDefault(); set(rules.bend(points, i, (p.bend ?? 0) + (e.key === "ArrowUp" ? 1 : -1) * up * (e.shiftKey ? 1 : 5)));
        }}><title>Drag across the line to bend this stretch, Shift for finer · double-click to straighten it</title></rect>;
    })}
    {over?.({ xOf, yOf })}
    {points.map((p, i) => pinned(i)
      ? <circle key={i} className="curve-node" data-fixed="" cx={xOf(p.x)} cy={yOf(p.y)} r="4"><title>{look.describe(p)} · fixed</title></circle>
      : <circle key={i} className="curve-node" data-node={i} data-active={i === selected || undefined} role="slider" tabIndex={disabled ? -1 : 0}
        aria-label={`Point ${i + 1} of ${points.length}`} aria-valuetext={look.pointText(p)} cx={xOf(p.x)} cy={yOf(p.y)} r="7"
        onPointerDown={e => {
          if (disabled || e.button !== 0) return;
          e.preventDefault(); e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId);
          drag.current = { kind: "node", index: i }; pressed.current = { kind: "node", index: i };
          setDragged({ kind: "node", index: i }); onSelect(i); onDragging?.(true);
        }}
        onPointerEnter={() => setHover({ kind: "node", index: i })} onPointerLeave={() => setHover(undefined)}
        onFocus={() => onSelect(i)}
        onKeyDown={e => {
          if (disabled) return;
          if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); set(rules.remove(points, i)); onSelect(Math.max(0, i - 1)); return; }
          const to = rules.nudge(p, e.key, e.shiftKey);
          if (to) { e.preventDefault(); set(rules.move(points, i, to.x, to.y)); }
        }}/>)}
    {tag}
  </svg>;
}
/** What the curve editors tell the player about dragging, adding and bending. */
export const curveHelp = "Drag a point; double-click empty space to add one (up to 8) and a point to remove it. Drag a diamond across its line to bend that stretch (Shift for finer); double-click it to straighten it. Arrow keys nudge the focused point or diamond, Shift for finer steps.";
