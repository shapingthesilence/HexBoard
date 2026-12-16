import { useRef } from "react";
import { KnobValue } from "../synth/SynthControls.tsx";

const width = 420, height = 88, left = 12, right = 406, bar = 48;
const full = 65535, gap = 164; // 0.01 mm between depths
const shallow = 13107; // 0.8 mm: below it, the strip shows the first millimetre
export const depthText = (travel16: number) => `${Number((travel16 * 4 / full).toFixed(2))} mm`;
export function parseDepth(input: string) {
  const match = /^\s*(\d*\.?\d+)\s*(mm)?\s*$/i.exec(input);
  return match ? Math.round(Math.max(0, Math.min(4, Number(match[1]))) * full / 4) : undefined;
}

export interface DepthMarker {
  /** 0…65535 = 0…4 mm. */
  value: number; label: string; kind: "measure" | "release" | "pressure";
  /** Where it may go, 0…65535. */
  low: number; high: number;
}

/** Depths on one key's travel, top of the key at the left: draggable markers,
 * a shaded zone between two depths, faint context marks and the monitored
 * key's depth as a bright line. Shallow depths get the first millimetre. */
export function TravelStrip({ markers, zone, context = [], live, label, onMove, disabled }: {
  markers: DepthMarker[]; zone?: [number, number];
  context?: Array<{ value: number; label: string }>; live?: number; label: string;
  onMove: (index: number, value: number) => void; disabled?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null), drag = useRef<number | null>(null), held = useRef<number | null>(null);
  // The scale holds while a marker is dragged.
  const scale = drag.current !== null && held.current ? held.current : Math.max(0, ...markers.map(m => m.value), ...context.map(c => c.value)) < shallow ? full / 4 : full;
  const xOf = (travel16: number) => left + Math.min(travel16, scale) / scale * (right - left);
  const place = (i: number, value: number) => {
    const m = markers[i], next = Math.round(Math.max(m.low, Math.min(m.high, value)));
    if (!disabled && next !== m.value) onMove(i, next);
  };
  const travelAt = (clientX: number) => { const r = svg.current!.getBoundingClientRect(); return ((clientX - r.left) / r.width * width - left) / (right - left) * scale; };
  const ticks = Array.from({ length: 9 }, (_, i) => i * scale / 8), mm = scale * 4 / full;
  // Close markers stagger their names so none covers another.
  const order = markers.map((_, i) => i).sort((a, b) => markers[a].value - markers[b].value), lift: number[] = [];
  order.forEach((i, at) => { const before = order[at - 1]; lift[i] = at && xOf(markers[i].value) - xOf(markers[before].value) < 46 ? lift[before] + 1 : 0; });
  return <svg ref={svg} className="key-travel-plot" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={label}
    onPointerMove={e => { if (drag.current !== null) place(drag.current, travelAt(e.clientX)); }}
    onPointerUp={() => { drag.current = null; held.current = null; }} onPointerCancel={() => { drag.current = null; held.current = null; }}>
    <rect className="key-travel-track" x={left} y={bar} width={right - left} height="12" rx="3"/>
    {zone && <rect className="key-travel-measured" data-kind={markers[0]?.kind} x={xOf(zone[0])} y={bar} width={Math.max(0, xOf(zone[1]) - xOf(zone[0]))} height="12"/>}
    {ticks.map(t => <g key={t}><line className="key-travel-tick" x1={xOf(t)} x2={xOf(t)} y1={bar + 14} y2={bar + 18}/>
      {(mm === 4 || Math.round(t / scale * 8) % 2 === 0) && <text className="curve-axis" x={xOf(t)} y={bar + 29} textAnchor={t === scale ? "end" : t ? "middle" : "start"}>{t === scale ? `${mm} mm` : Number((t * 4 / full).toFixed(2))}</text>}</g>)}
    {context.map(c => <g key={c.label} className="key-travel-context"><line x1={xOf(c.value)} x2={xOf(c.value)} y1={bar - 2} y2={bar + 14}/>
      <text x={xOf(c.value)} y={bar - 5} textAnchor="middle">{c.label}</text></g>)}
    {live !== undefined && <line className="key-travel-live" x1={xOf(live)} x2={xOf(live)} y1={bar - 6} y2={bar + 18}><title>Monitored key now: {depthText(live)}</title></line>}
    {markers.map((m, i) => <g key={m.label} className="key-travel-marker" data-kind={m.kind} role="slider" tabIndex={disabled ? -1 : 0}
      aria-label={m.label} aria-valuemin={0} aria-valuemax={4} aria-valuenow={Number((m.value * 4 / full).toFixed(2))} aria-valuetext={depthText(m.value)}
      onPointerDown={e => { if (disabled || e.button !== 0) return; e.preventDefault(); svg.current!.setPointerCapture(e.pointerId); held.current = scale; drag.current = i; }}
      onKeyDown={e => {
        const step = (e.shiftKey ? .002 : .01) * full / 4 * (e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0);
        if (step) { e.preventDefault(); place(i, m.value + step); }
      }}>
      <line x1={xOf(m.value)} x2={xOf(m.value)} y1={bar - 4} y2={bar + 16}/>
      <path d={`M${xOf(m.value) - 6} ${bar - 12}h12l-6 8z`}/>
      <text x={xOf(m.value)} y={bar - 15 - 12 * lift[i]} textAnchor="middle">{m.label}</text>
    </g>)}
  </svg>;
}

/** The thresholds as depths on one key's travel, top of the key at the left.
 * Drag a marker or type its depth; the live line is the monitored key. */
export function KeyTravel({ thresholds, labels, live, onChange, disabled }: {
  /** [start or arm, end or trigger, release], 0…65535 = 0…4 mm. */
  thresholds: number[]; labels: [string, string, string]; live?: number;
  onChange: (thresholds: number[]) => void; disabled?: boolean;
}) {
  // Release sits above Start, Start above End: each marker stays between its neighbours.
  const order = [2, 0, 1];
  const markers: DepthMarker[] = order.map((i, at) => ({ value: thresholds[i], label: labels[i], kind: i === 2 ? "release" : "measure",
    low: at ? thresholds[order[at - 1]] + gap : 0, high: at < 2 ? thresholds[order[at + 1]] - gap : full }));
  const move = (at: number, value: number) => { const next = thresholds.slice(); next[order[at]] = value; onChange(next); };
  return <div className="key-travel">
    <TravelStrip markers={markers} zone={[thresholds[0], thresholds[1]]} live={live} label="Thresholds on the key's travel" disabled={disabled} onMove={move}/>
    <div className="key-travel-values">{markers.map((m, at) => <label key={m.label} data-kind={m.kind}><span>{m.label}</span>
      <KnobValue label={m.label} text={depthText(m.value)} disabled={disabled} parse={parseDepth}
        onCommit={v => { const next = Math.round(Math.max(m.low, Math.min(m.high, v))); if (next !== m.value) move(at, next); }}/></label>)}</div>
  </div>;
}
