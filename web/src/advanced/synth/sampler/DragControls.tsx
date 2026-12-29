import { useRef, useState, type CSSProperties } from "react";

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const stepped = (value: number, step: number) => Math.round(Math.round(value / step) * step * 1e6) / 1e6;

/**
 * A number that shows it can be dragged: a small upright slider with the value written on it.
 * Its fill rises with the value across the range (from zero, where the range runs both ways),
 * and an up and a down arrow beside it point the way it moves. Drag it up or down, Shift for
 * fine steps; click an arrow for one step; click the number to type. `onChange` is told whether a change begins a
 * gesture, so a whole drag can be one step to undo.
 */
export function DragNumber({ label, value, min, max, step = 1, onChange, reset, className }: {
  label: string; value: number; min: number; max: number; step?: number;
  onChange: (value: number, first: boolean) => void;
  /** A double-click returns to this. */
  reset?: number;
  className?: string;
}) {
  const drag = useRef<{ y: number; from: number; moved: boolean; sent: number; on: EventTarget | null } | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null), [dragging, setDragging] = useState(false);
  // A drag up or down about 200 pixels covers the range; a short range still moves a step for every few pixels.
  const unit = Math.max(step / 4, (max - min) / 200);
  const shown = Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0;
  const place = (v: number) => (max > min ? clamp((v - min) / (max - min), 0, 1) * 100 : 0);
  // The fill runs from the low end, or from zero when the range has both signs.
  const rest = min < 0 && max > 0 ? place(0) : 0, at = place(shown);
  const typing = () => document.activeElement === input.current;
  return <span
    className={`sampler-drag-field${className ? ` ${className}` : ""}`}
    data-dragging={dragging || undefined}
    title="Drag up or down to change. Click an arrow for one step, or the number to type."
    style={{ "--from": `${Math.min(rest, at)}%`, "--to": `${Math.max(rest, at)}%` } as CSSProperties}
    // Typing is under way once the number has the caret; until then a press starts a drag and selects nothing.
    onMouseDown={(e) => { if (!typing()) e.preventDefault(); }}
    onPointerDown={(e) => {
      if (e.button !== 0 || (typing() && e.target === input.current)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { y: e.clientY, from: shown, moved: false, sent: shown, on: e.target };
    }}
    onPointerMove={(e) => {
      const d = drag.current; if (!d) return;
      const travel = d.y - e.clientY; // Up is more.
      if (!d.moved && Math.abs(travel) < 4) return;
      const next = clamp(stepped(d.from + travel * (e.shiftKey ? step / 4 : unit), step), min, max);
      if (next !== d.sent) { onChange(next, !d.moved || d.sent === d.from); d.sent = next; }
      if (!d.moved) { d.moved = true; setDragging(true); input.current?.blur(); }
    }}
    onPointerUp={() => {
      const d = drag.current; drag.current = undefined; setDragging(false);
      if (!d || d.moved) return;
      // A press that did not move: an arrow steps once, the number takes the caret.
      const arrow = d.on instanceof Element ? d.on.closest<HTMLElement>("[data-step]") : null;
      if (arrow) onChange(clamp(stepped(shown + Number(arrow.dataset.step) * step, step), min, max), true);
      else { input.current?.focus(); input.current?.select(); }
    }}
    onPointerCancel={() => { drag.current = undefined; setDragging(false); }}
    onDoubleClick={reset === undefined ? undefined : () => { onChange(reset, true); input.current?.blur(); }}
  >
    <input
      ref={input}
      className="sampler-drag-number"
      aria-label={label}
      type="number" min={min} max={max} step={step} value={shown}
      onChange={(e) => { if (e.target.value !== "") onChange(clamp(+e.target.value, min, max), true); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur(); }}
    />
    <span className="sampler-drag-arrows" aria-hidden="true"><b data-step={1}>▴</b><b data-step={-1}>▾</b></span>
  </span>;
}

/**
 * The bands of velocity a key's sounds answer, as one bar from the softest strike to the
 * hardest. Drag the line between two bands to move where they meet; click a band to take that
 * sound in hand. The lines answer the arrow keys too.
 */
export function VelocityBands({ bands, selected, onSelect, onChange }: {
  /** Each sound's lowest and highest velocity, in order from the softest; they meet end to end. */
  bands: { low: number; high: number; name: string }[];
  selected: number;
  onSelect: (index: number) => void;
  /** The highest velocity of every band but the last. */
  onChange: (tops: number[], first: boolean) => void;
}) {
  const track = useRef<HTMLDivElement>(null), moved = useRef(false);
  const tops = bands.slice(0, -1).map((b) => b.high);
  const set = (index: number, top: number, first: boolean) => {
    // Every band keeps at least one velocity.
    const next = clamp(Math.round(top), bands[index].low, bands[index + 1].high - 1);
    if (next !== tops[index]) onChange(tops.map((t, i) => (i === index ? next : t)), first);
  };
  return <div className="sampler-velocity-bands" ref={track} role="group" aria-label="Velocity bands, soft to hard">
    {bands.map((band, i) => (
      <button key={i} type="button" className="sampler-velocity-band" aria-pressed={i === selected} style={{ flexGrow: band.high - band.low + 1 }}
        title={`${band.name}: velocity ${band.low} to ${band.high}`} onClick={() => onSelect(i)}>
        <b>{i + 1}</b><small>{band.low}–{band.high}</small>
      </button>
    ))}
    {tops.map((top, i) => (
      <span key={i} className="sampler-velocity-edge" role="slider" tabIndex={0} aria-orientation="horizontal"
        aria-label={`Where sounds ${i + 1} and ${i + 2} meet`} aria-valuemin={bands[i].low} aria-valuemax={bands[i + 1].high - 1} aria-valuenow={top}
        title="Drag to move where these two meet" style={{ left: `${(top / 127) * 100}%` }}
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); moved.current = false; }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId) || !track.current) return;
          const box = track.current.getBoundingClientRect();
          const before = tops[i], at = clamp(Math.round(((e.clientX - box.left) / box.width) * 127), bands[i].low, bands[i + 1].high - 1);
          if (at !== before) { set(i, at, !moved.current); moved.current = true; }
        }}
        onKeyDown={(e) => {
          const by = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : 0;
          if (by) { e.preventDefault(); set(i, top + by * (e.shiftKey ? 8 : 1), true); }
        }}
      />
    ))}
  </div>;
}

/**
 * A group chosen with a click: none, the first eight, and any other group the kit already uses.
 * A group past those is set in the number at the end, by dragging or typing.
 */
export function GroupChips({ label, value, used = [], own, none = "None", onChange }: {
  label: string;
  /** The group, or undefined where `own` is offered and chosen. */
  value: number | undefined;
  used?: number[];
  /** Offers a first choice that follows another setting, such as the key's own group. */
  own?: string;
  none?: string;
  onChange: (value: number | undefined, first: boolean) => void;
}) {
  const offered = [...new Set([1, 2, 3, 4, 5, 6, 7, 8, ...used.filter((g) => g > 0), ...(value ? [value] : [])])].sort((a, b) => a - b);
  return <div className="sampler-group-chips" role="group" aria-label={label}>
    <span>{label}</span>
    {own !== undefined && <button type="button" aria-pressed={value === undefined} onClick={() => onChange(undefined, true)}>{own}</button>}
    <button type="button" aria-pressed={value === 0} onClick={() => onChange(0, true)}>{none}</button>
    {offered.map((group) => <button key={group} type="button" aria-pressed={value === group} onClick={() => onChange(group, true)}>{group}</button>)}
    <DragNumber label={`${label}, any number`} value={value ?? 0} min={0} max={255} onChange={onChange} />
  </div>;
}
