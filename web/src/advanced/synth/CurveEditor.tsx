import {useMemo, useRef, useState} from 'react';
import {bendDrag, bendHandle} from './envelopeCurve.ts';
import {curveAt, curveNodes, curveNodesOf, curveStart, curveWordsOf, straightCurve, type CurveNode} from './wavetableSchema.ts';
import {SynthPopover} from './SynthPopover.tsx';

export interface CurvePreset {name: string; nodes: CurveNode[]}
const size = 320, pad = 18, span = size - 2 * pad;
const xOf = (v: number) => pad + v * span, yOf = (v: number) => size - pad - v * span;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Draw a curve with points and bends. Drag a point to move it, the diamond
 * between two points to bend that stretch, double-click empty space to add a
 * point and a point to remove it. The first point moves up and down the left
 * edge (`fixedStart` says why it cannot, and pins it at zero) and the last up
 * and down the right. */
export function CurveEditor({title, words, presets = [], note, across, up, fixedStart, disabled, onChange, onClose}: {
  title: string; words: number[]; presets?: CurvePreset[]; note: string; across: string; up: string; fixedStart?: string; disabled?: boolean; onChange: (words: number[]) => void; onClose: () => void;
}) {
  const svg = useRef<SVGSVGElement>(null), [active, setActive] = useState<number>(), bending = useRef<ReturnType<typeof bendDrag> | null>(null);
  const nodes = curveNodesOf(words), start = curveStart(words);
  const path = useMemo(() => `M${Array.from({length: 129}, (_, i) => `${xOf(i / 128).toFixed(1)} ${yOf(curveAt(words, i / 128)).toFixed(1)}`).join('L')}`, [words.join()]);
  const screen = (e: {clientX: number; clientY: number}) => { const r = svg.current!.getBoundingClientRect(); return {x: (e.clientX - r.left) / r.width * size, y: (e.clientY - r.top) / r.height * size}; };
  const point = (e: {clientX: number; clientY: number}) => { const p = screen(e); return {x: clamp((p.x - pad) / span), y: clamp((size - pad - p.y) / span)}; };
  const commit = (next: CurveNode[]) => onChange(curveWordsOf(next, start));
  const moveStart = (y: number) => { if (!fixedStart) onChange(curveWordsOf(nodes, clamp(y))); };
  const move = (i: number, x: number, y: number) => {
    const last = i === nodes.length - 1, low = i ? nodes[i - 1].x : 0, high = last ? 1 : nodes[i + 1].x;
    commit(nodes.map((n, j) => j === i ? {...n, x: last ? 1 : Math.max(low, Math.min(high, x)), y} : n));
  };
  const remove = (i: number) => { if (nodes.length > 1 && i < nodes.length - 1) { commit(nodes.filter((_, j) => j !== i)); setActive(undefined); } };
  const add = (x: number, y: number) => {
    if (nodes.length >= curveNodes || x >= 1) return;
    const at = nodes.findIndex(n => n.x > x), next = [...nodes]; next.splice(at < 0 ? nodes.length - 1 : at, 0, {x, y, bend: 0}); commit(next);
  };
  const starts = nodes.map((_, i) => i ? nodes[i - 1] : {x: 0, y: start, bend: 0});
  return <SynthPopover title={title} className="curve-popover" onClose={onClose}>
    <div className="curve-presets"><button type="button" disabled={disabled} onClick={() => onChange(straightCurve())}>Linear</button>{presets.map(p => <button type="button" key={p.name} disabled={disabled} onClick={() => onChange(curveWordsOf(p.nodes))}>{p.name}</button>)}<span>{nodes.length}/{curveNodes} points</span></div>
    <svg ref={svg} className="curve-plot" viewBox={`0 0 ${size} ${size}`} role="group" aria-label={`${title} · drag points and bends`}
      onDoubleClick={e => { if (disabled || (e.target as Element).closest('[data-node],[data-bend]')) return; const p = point(e); add(p.x, p.y); }}>
      <rect className="curve-frame" x={pad} y={pad} width={span} height={span} rx="4"/>
      <path className="curve-grid" d={[.25, .5, .75].map(v => `M${xOf(v)} ${pad}V${size - pad}M${pad} ${yOf(v)}H${size - pad}`).join('')}/>
      <path className="curve-reference" d={`M${xOf(0)} ${yOf(0)}L${xOf(1)} ${yOf(1)}`}/>
      <path className="curve-line" d={path}/>
      <text className="curve-axis" x={size / 2} y={size - 4} textAnchor="middle">{across}</text>
      <text className="curve-axis" x={10} y={size / 2} textAnchor="middle" transform={`rotate(-90 10 ${size / 2})`}>{up}</text>
      {nodes.map((n, i) => {
        // The handle sits on the stretch's curve, as far from one end as from the other.
        const from = starts[i], to = i === nodes.length - 1 ? 1 : Math.max(from.x, n.x), box = {x: xOf(from.x), y: yOf(from.y), w: (to - from.x) * span, h: yOf(n.y) - yOf(from.y)};
        const m = bendHandle(n.bend, box.w, box.h), hx = box.x + m.x * box.w, hy = box.y + m.y * box.h;
        const bend = (b: number) => commit(nodes.map((q, j) => j === i ? {...q, bend: Math.max(-1, Math.min(1, b))} : q));
        return Math.abs(n.y - from.y) < .02 || to - from.x < .03 ? null : <rect key={`b${i}`} className="curve-bend" data-bend={i} role="slider" tabIndex={disabled ? -1 : 0} aria-label={`Bend of stretch ${i + 1}`} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(n.bend * 100)}
          x={hx - 5} y={hy - 5} width="10" height="10" transform={`rotate(45 ${hx} ${hy})`}
          onPointerDown={e => { if (disabled || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); bending.current = bendDrag(n.bend, box, screen(e)); }}
          onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId) && bending.current) bend(bending.current(screen(e), e.shiftKey)); }}
          onPointerUp={() => { bending.current = null; }} onPointerCancel={() => { bending.current = null; }}
          onDoubleClick={() => { if (!disabled) bend(0); }}
          onKeyDown={e => { if (disabled || !['ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); bend(n.bend + (e.key === 'ArrowUp' ? -1 : 1) * (e.shiftKey ? .01 : .05) * Math.sign(n.y - from.y || 1)); }}><title>Drag to bend this stretch, Shift for finer · double-click to straighten it</title></rect>;
      })}
      <circle className="curve-node" data-node="start" data-fixed={!!fixedStart || undefined} data-active={active === -1 || undefined} role="slider" tabIndex={disabled || fixedStart ? -1 : 0}
        aria-label="Start of the curve" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(start * 100)} aria-valuetext={`${Math.round(start * 100)}% up`} aria-disabled={!!fixedStart || undefined}
        cx={xOf(0)} cy={yOf(start)} r={fixedStart ? 4 : 7}
        onPointerDown={e => { if (disabled || fixedStart || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setActive(-1); }}
        onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) moveStart(point(e).y); }}
        onDoubleClick={() => { if (!disabled) moveStart(0); }} onFocus={() => setActive(-1)}
        onKeyDown={e => { if (disabled || !['ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); moveStart(start + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? .005 : .02)); }}><title>{fixedStart ?? 'Drag up or down · double-click to return it to zero'}</title></circle>
      {nodes.map((n, i) => <circle key={`n${i}`} className="curve-node" data-node={i} data-active={active === i || undefined} data-last={i === nodes.length - 1 || undefined} role="slider" tabIndex={disabled ? -1 : 0}
        aria-label={`Point ${i + 1} of ${nodes.length}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(n.y * 100)} aria-valuetext={`${Math.round(n.x * 100)}% across, ${Math.round(n.y * 100)}% up`}
        cx={xOf(n.x)} cy={yOf(n.y)} r="7"
        onPointerDown={e => { if (disabled || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setActive(i); }}
        onPointerMove={e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const p = point(e); move(i, p.x, p.y); }}
        onDoubleClick={() => { if (!disabled) remove(i); }} onFocus={() => setActive(i)}
        onKeyDown={e => {
          if (disabled) return;
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(i); return; }
          const step = e.shiftKey ? .005 : .02, dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0, dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
          if (dx || dy) { e.preventDefault(); move(i, clamp(n.x + dx), clamp(n.y + dy)); }
        }}/>)}
    </svg>
    <p className="panel-note">{note} Double-click empty space to add a point (up to {curveNodes}) and a point to remove it; drag a diamond to bend the stretch it sits on.{fixedStart ? ` ${fixedStart}` : ' The first and last points move up and down.'}</p>
  </SynthPopover>;
}
