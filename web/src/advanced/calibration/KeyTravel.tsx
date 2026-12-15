import { useRef } from "react";
import { KnobValue } from "../synth/SynthControls.tsx";

const width = 420, height = 88, left = 12, right = 406, bar = 48;
const full = 65535, gap = 164; // 0.01 mm between depths
const shallow = 13107; // 0.8 mm: below it, the strip shows the first millimetre
export const depthText = (travel16: number) => `${Number((travel16 * 4 / full).toFixed(2))} mm`;
function parseDepth(input: string) {
  const match = /^\s*(\d*\.?\d+)\s*(mm)?\s*$/i.exec(input);
  return match ? Math.round(Math.max(0, Math.min(4, Number(match[1]))) * full / 4) : undefined;
}

/** The thresholds as depths on one key's travel, top of the key at the left.
 * Drag a marker or type its depth; the live line is the monitored key. */
export function KeyTravel({ thresholds, labels, live, onChange, disabled }: {
  /** [start or arm, end or trigger, release], 0…65535 = 0…4 mm. */
  thresholds: number[]; labels: [string, string, string]; live?: number;
  onChange: (thresholds: number[]) => void; disabled?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null), drag = useRef<number | null>(null), held = useRef<number | null>(null);
  // Shallow thresholds (Fixed Velocity's) get the first millimetre; the scale holds while a marker is dragged.
  const scale = drag.current !== null && held.current ? held.current : Math.max(...thresholds) < shallow ? full / 4 : full;
  const xOf = (travel16: number) => left + Math.min(travel16, scale) / scale * (right - left);
  // Release sits above Start, Start above End: each marker stays between its neighbours.
  const order = [2, 0, 1];
  const place = (i: number, value: number) => {
    const at = order.indexOf(i), low = at ? thresholds[order[at - 1]] + gap : 0, high = at < 2 ? thresholds[order[at + 1]] - gap : full;
    const next = thresholds.slice(); next[i] = Math.round(Math.max(low, Math.min(high, value)));
    if (!disabled && next[i] !== thresholds[i]) onChange(next);
  };
  const travelAt = (clientX: number) => { const r = svg.current!.getBoundingClientRect(); return ((clientX - r.left) / r.width * width - left) / (right - left) * scale; };
  const ticks = Array.from({ length: 9 }, (_, i) => i * scale / 8), mm = scale * 4 / full;
  // Close markers stagger their names so none covers another.
  const lift: Record<number, number> = {};
  order.reduce((previous, i) => { lift[i] = previous !== null && xOf(thresholds[i]) - xOf(thresholds[previous]) < 46 ? lift[previous] + 1 : 0; return i; }, null as number | null);
  return <div className="key-travel">
    <svg ref={svg} className="key-travel-plot" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Thresholds on the key's travel"
      onPointerMove={e => { if (drag.current !== null) place(drag.current, travelAt(e.clientX)); }}
      onPointerUp={() => { drag.current = null; held.current = null; }} onPointerCancel={() => { drag.current = null; held.current = null; }}>
      <rect className="key-travel-track" x={left} y={bar} width={right - left} height="12" rx="3"/>
      <rect className="key-travel-measured" x={xOf(thresholds[0])} y={bar} width={Math.max(0, xOf(thresholds[1]) - xOf(thresholds[0]))} height="12"/>
      {ticks.map(t => <g key={t}><line className="key-travel-tick" x1={xOf(t)} x2={xOf(t)} y1={bar + 14} y2={bar + 18}/>
        {(mm === 4 || Math.round(t / scale * 8) % 2 === 0) && <text className="curve-axis" x={xOf(t)} y={bar + 29} textAnchor={t === scale ? "end" : t ? "middle" : "start"}>{t === scale ? `${mm} mm` : Number((t * 4 / full).toFixed(2))}</text>}</g>)}
      {live !== undefined && <line className="key-travel-live" x1={xOf(live)} x2={xOf(live)} y1={bar - 6} y2={bar + 18}><title>Monitored key now: {depthText(live)}</title></line>}
      {order.map(i => <g key={i} className="key-travel-marker" data-kind={i === 2 ? "release" : "measure"} role="slider" tabIndex={disabled ? -1 : 0}
        aria-label={labels[i]} aria-valuemin={0} aria-valuemax={4} aria-valuenow={Number((thresholds[i] * 4 / full).toFixed(2))} aria-valuetext={depthText(thresholds[i])}
        onPointerDown={e => { if (disabled || e.button !== 0) return; e.preventDefault(); svg.current!.setPointerCapture(e.pointerId); held.current = scale; drag.current = i; }}
        onKeyDown={e => {
          const step = (e.shiftKey ? .002 : .01) * full / 4 * (e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0);
          if (step) { e.preventDefault(); place(i, thresholds[i] + step); }
        }}>
        <line x1={xOf(thresholds[i])} x2={xOf(thresholds[i])} y1={bar - 4} y2={bar + 16}/>
        <path d={`M${xOf(thresholds[i]) - 6} ${bar - 12}h12l-6 8z`}/>
        <text x={xOf(thresholds[i])} y={bar - 15 - 12 * lift[i]} textAnchor="middle">{labels[i]}</text>
      </g>)}
    </svg>
    <div className="key-travel-values">{order.map(i => <label key={i} data-kind={i === 2 ? "release" : "measure"}><span>{labels[i]}</span>
      <KnobValue label={labels[i]} text={depthText(thresholds[i])} disabled={disabled} parse={parseDepth} onCommit={v => place(i, v)}/></label>)}</div>
  </div>;
}
