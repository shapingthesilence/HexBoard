import { useRef } from "react";
import { DragNumber } from "../../../components/DragField.tsx";

export { DragNumber };

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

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
