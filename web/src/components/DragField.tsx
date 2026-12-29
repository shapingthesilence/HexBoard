import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./DragField.css";

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const stepped = (value: number, step: number) => Math.round(Math.round(value / step) * step * 1e6) / 1e6;

/**
 * Wraps a number's own input so that it shows it can be dragged: a small slider with the value
 * written on it. A fill follows the value across its range (from zero where the range runs both
 * ways; none where the range has no end), and an arrow at each end points the way it moves.
 * Drag it left or right, Shift for fine steps; click an arrow for one step; click the number to
 * type, which the input inside handles as it always did. `onDrag` is told whether a change
 * begins a gesture, so a whole drag can be one step to undo, and `onEnd` when a drag is let go.
 */
export function DragField({ value, min, max, step = 1, per, onDrag, onEnd, reset, disabled, className, children }: {
  value: number; min?: number; max?: number; step?: number;
  /** How much one pixel of drag is worth, where the range is far wider than the values in use. */
  per?: number;
  onDrag: (value: number, first: boolean) => void;
  onEnd?: () => void;
  /** A double-click returns to this. */
  reset?: number;
  disabled?: boolean;
  className?: string;
  /** The number's input. */
  children: ReactNode;
}) {
  const drag = useRef<{ x: number; from: number; moved: boolean; sent: number; on: EventTarget | null } | undefined>(undefined);
  const field = useRef<HTMLSpanElement>(null), [dragging, setDragging] = useState(false);
  const low = min ?? -Infinity, high = max ?? Infinity, bounded = Number.isFinite(low) && Number.isFinite(high) && high > low;
  // A drag across about 240 pixels covers a range that has ends; otherwise three pixels move one step.
  const unit = per ?? (bounded ? Math.max(step / 4, (high - low) / 240) : step / 3);
  const shown = Number.isFinite(value) ? value : 0;
  const place = (v: number) => (bounded ? clamp((v - low) / (high - low), 0, 1) * 100 : 0);
  // The fill runs from the low end, or from zero when the range has both signs.
  const rest = bounded && low < 0 && high > 0 ? place(0) : 0, at = place(shown);
  const input = () => field.current?.querySelector<HTMLInputElement>("input");
  const typing = () => !!input() && document.activeElement === input();
  return <span
    ref={field}
    className={`drag-field${className ? ` ${className}` : ""}`}
    data-dragging={dragging || undefined}
    data-disabled={disabled || undefined}
    title={disabled ? undefined : "Drag left or right to change. Click an arrow for one step, or the number to type."}
    style={{ "--from": `${Math.min(rest, at)}%`, "--to": `${Math.max(rest, at)}%` } as CSSProperties}
    // Typing is under way once the number has the caret; until then a press starts a drag and selects nothing.
    onMouseDown={(e) => { if (!disabled && !typing()) e.preventDefault(); }}
    onPointerDown={(e) => {
      if (disabled || e.button !== 0 || (typing() && e.target === input())) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, from: shown, moved: false, sent: shown, on: e.target };
    }}
    onPointerMove={(e) => {
      const d = drag.current; if (!d) return;
      const travel = e.clientX - d.x;
      if (!d.moved && Math.abs(travel) < 4) return;
      const next = clamp(stepped(d.from + travel * (e.shiftKey ? step / 4 : unit), step), low, high);
      if (next !== d.sent) { onDrag(next, !d.moved || d.sent === d.from); d.sent = next; }
      if (!d.moved) { d.moved = true; setDragging(true); input()?.blur(); }
    }}
    onPointerUp={() => {
      const d = drag.current; drag.current = undefined; setDragging(false);
      if (!d) return;
      if (d.moved) { onEnd?.(); return; }
      // A press that did not move: an arrow steps once, the number takes the caret.
      const arrow = d.on instanceof Element ? d.on.closest<HTMLElement>("[data-step]") : null;
      if (arrow) { onDrag(clamp(stepped(shown + Number(arrow.dataset.step) * step, step), low, high), true); onEnd?.(); }
      else { input()?.focus(); input()?.select(); }
    }}
    onPointerCancel={() => { drag.current = undefined; setDragging(false); }}
    onDoubleClick={reset === undefined || disabled ? undefined : () => { onDrag(reset, true); onEnd?.(); input()?.blur(); }}
  >
    <b data-step={-1} aria-hidden="true" />
    {children}
    <b data-step={1} aria-hidden="true" />
  </span>;
}

/** A number with no typing rules of its own: the field above around a plain number input. */
export function DragNumber({ label, value, min, max, step = 1, onChange, reset, disabled, className }: {
  label: string; value: number; min: number; max: number; step?: number;
  onChange: (value: number, first: boolean) => void;
  reset?: number;
  disabled?: boolean;
  className?: string;
}) {
  const shown = Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0;
  return <DragField value={shown} min={min} max={max} step={step} onDrag={onChange} reset={reset} disabled={disabled} className={className}>
    <input
      aria-label={label}
      type="number" min={min} max={max} step={step} value={shown} disabled={disabled}
      onChange={(e) => { if (e.target.value !== "") onChange(clamp(+e.target.value, min, max), true); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur(); }}
    />
  </DragField>;
}
