import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type {BypassedRoutes} from "./schema.ts";
import { clampDepth, routeDepthStep } from "./SynthControls.tsx";
import {Range,depthWord,fromPhysical,keptRange,rangeChoices,shownRange,wordDepth,wordRange} from "./modulation.ts";

/** Depth given to a route created by dropping a source on a knob. */
export const dropDepth = 16384;
const pct = (depth: number) => `${depth > 0 ? "+" : ""}${Math.round(depth / 65536 * 100)}%`;

export type SourceDrag = { source: number; x: number; y: number; target?: number };
/** Knob containers mark themselves with data-mod-target so a dropped source can find them. */
export const targetAt = (x: number, y: number) => {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-mod-target]");
  return el ? Number(el.dataset.modTarget) : undefined;
};

/** Drag a source button onto a knob. A press that never moves stays an ordinary click; check dragged() in onClick. */
export function useSourceDrag(onDrop: (target: number, source: number) => void) {
  const [drag, setDrag] = useState<SourceDrag>();
  const start = useRef<{ x: number; y: number; source: number; moved: boolean } | undefined>(undefined);
  const swallowClick = useRef(false);
  const drop = useRef(onDrop); drop.current = onDrop;
  const bind = (source: number) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => { swallowClick.current = false; if (e.button === 0) start.current = { x: e.clientX, y: e.clientY, source, moved: false }; },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const s = start.current; if (!s) return;
      if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
      if (!s.moved) { s.moved = true; e.currentTarget.setPointerCapture(e.pointerId); }
      setDrag({ source, x: e.clientX, y: e.clientY, target: targetAt(e.clientX, e.clientY) });
    },
    onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const s = start.current; start.current = undefined;
      if (!s?.moved) return;
      swallowClick.current = true; setDrag(undefined);
      const target = targetAt(e.clientX, e.clientY);
      if (target !== undefined) drop.current(target, source);
    },
    onPointerCancel: () => { start.current = undefined; setDrag(undefined); },
  });
  /** True once for the click that ends a drag, so the button skips its normal action. */
  const dragged = () => { const was = swallowClick.current; swallowClick.current = false; return was; };
  return { drag, bind, dragged };
}

/** Where an editor keeps its sound's bypassed depths: the record and a way to change it. */
export interface BypassEdit {routes?:BypassedRoutes;update:(change:(old:BypassedRoutes)=>BypassedRoutes)=>void}
const without=(old:BypassedRoutes,key:string)=>{const next={...old};delete next[key];return next;};
/** A bypassed route keeps its depth and range with the sound, as one depth word, while the board receives zero. Sources are Physical Strings' ids. */
export function bypassStore(edit:BypassEdit|undefined,prefix=''){
  const key=(target:number,source:number)=>`${prefix}${target}:${source}`;
  const put=(old:BypassedRoutes,k:string,word:number|undefined)=>word?{...old,[k]:word}:without(old,k);
  const word=(target:number,source:number)=>edit?.routes?.[key(target,source)]??0;
  return {
    depth:(target:number,source:number)=>wordDepth(word(target,source)),
    range:(target:number,source:number)=>wordRange(word(target,source)),
    set:(target:number,source:number,depth:number,range=wordRange(word(target,source)))=>edit?.update(old=>put(old,key(target,source),depthWord(depth,range))),
    move:(target:number,from:number,to:number)=>edit?.update(old=>{const held=old[key(target,from)]??0;return put(without(old,key(target,from)),key(target,to),depthWord(wordDepth(held),keptRange(fromPhysical(to),wordRange(held))));}),
  };
}
/** The change a preset setter applies for a BypassEdit: an empty record is dropped. */
export function withBypassed<T extends {bypassed?:BypassedRoutes}>(preset:T,change:(old:BypassedRoutes)=>BypassedRoutes):T{
  const next=change(preset.bypassed??{});
  return {...preset,bypassed:Object.keys(next).length?next:undefined};
}

/** One route under a knob: drag vertically for depth, click for the route menu, arrows/Delete from the keyboard. */
/** `format` words the depth in the knob's own unit (cents on a pitch knob); percent of the range otherwise. */
export function RouteChip({ short, label, color, depth, bypassed, curve, range = 0, disabled, format = pct, onDepth, onMenu }: {
  short: string; label: string; color: string; depth: number; bypassed?:boolean; /** The matrix curve it reads its source through, if any. */ curve?: number; /** Its range, when chosen for this connection (modulation.ts). */ range?: number; disabled?: boolean; format?: (depth: number) => string;
  onDepth: (depth: number) => void; onMenu: (x: number, y: number) => void;
}) {
  const drag = useRef<{ y: number; depth: number; moved: boolean } | undefined>(undefined), dragged = useRef(false);
  return <button type="button" className="route-chip" data-bypassed={bypassed||undefined} style={{ color }} disabled={disabled}
    aria-label={`${label} ${format(depth)}. Drag or use arrow keys to change, Delete to remove, Enter for options`}
    title={`${label}: ${format(depth)}${curve ? ` · through curve ${curve}` : ""}${range ? range === Range.Bipolar ? " · both ways" : " · up only" : ""} · drag to change · click for options`}
    onPointerDown={e => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, depth, moved: false }; dragged.current = false; }}
    onPointerMove={e => {
      const d = drag.current; if (!d) return;
      const dy = d.y - e.clientY;
      if (!d.moved && Math.abs(dy) < 3) return;
      d.moved = dragged.current = true; onDepth(clampDepth(d.depth + routeDepthStep(dy, e.shiftKey)));
    }}
    onPointerUp={() => { drag.current = undefined; }}
    onPointerCancel={() => { drag.current = undefined; }}
    onClick={e => { if (dragged.current) { dragged.current = false; return; } const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left, r.bottom + 4); }}
    onContextMenu={e => { e.preventDefault(); onMenu(e.clientX, e.clientY); }}
    onKeyDown={e => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); onDepth(clampDepth(depth + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 65.536 : 655.36))); }
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onDepth(0); }
    }}>{short} {format(depth)}{curve ? <span className="route-chip-curve" aria-hidden="true"> ∿{curve}</span> : null}{range ? <span className="route-chip-curve" aria-hidden="true"> {range === Range.Bipolar ? "±" : "↑"}</span> : null}{bypassed&&" · bypassed"}</button>;
}

/** One modulation on a knob, as the route row shows it. */
export interface RouteEntry { i: number; short: string; label: string; color: string; depth: number; bypassed?:boolean; curve?: number; range?: number }
/** The modulations on one knob. One shows its chip; with several, a dot per
 * source picks which one that is, so every route stays reachable however
 * narrow the knob's column. A newly added route is picked. `selected` and
 * `onSelect` let the editor follow the choice (otherwise it is kept here). */
export function KnobRoutes({ routes, target, prefer, selected, onSelect, format, disabled, onDepth, onMenu }: {
  routes: RouteEntry[]; target: string; /** Shown first when nothing has been picked: the editor's active source. */ prefer?: number;
  selected?: number; onSelect?: (source: number) => void; format?: (depth: number) => string; disabled?: boolean;
  onDepth: (source: number, depth: number) => void; onMenu: (source: number, x: number, y: number) => void;
}) {
  const [local, setLocal] = useState<number>(), known = useRef<number[]>(routes.map(r => r.i));
  const pick = (source: number) => { setLocal(source); onSelect?.(source); };
  useEffect(() => {
    const added = routes.find(r => !known.current.includes(r.i));
    known.current = routes.map(r => r.i);
    if (added) pick(added.i);
  });
  const wanted = selected ?? local;
  const shown = routes.find(r => r.i === wanted) ?? routes.find(r => r.i === prefer) ?? routes[0];
  return <div className="knob-routes" data-many={routes.length > 1 || undefined}>
    {routes.length > 1 && <span className="route-picks" role="radiogroup" aria-label={`Modulations on ${target}`}>
      {routes.map(r => <button type="button" role="radio" key={r.i} className="route-pick" aria-checked={r === shown} disabled={disabled} style={{ color: r.color }}
        aria-label={`${r.label} ${(format ?? pct)(r.depth)}`} title={`${r.label}: ${(format ?? pct)(r.depth)} · click to edit this modulation`} onClick={() => pick(r.i)}/>)}
    </span>}
    {shown && <RouteChip key={shown.i} short={shown.short} label={`${shown.label} → ${target}`} color={shown.color} depth={shown.depth} bypassed={shown.bypassed} curve={shown.curve} range={shown.range} format={format} disabled={disabled}
      onDepth={depth => onDepth(shown.i, depth)} onMenu={(x, y) => onMenu(shown.i, x, y)}/>}
  </div>;
}

/** A connection's depth: drag it up or down like a route chip, click to type, arrow keys or the chevrons for one unit
 * (Shift for ten). Nothing is selected when the menu opens. `span` units cover the whole range (100 for percent). */
export function DepthField({ depth, span, unit, onDepth, onEnter }: { depth: number; span: number; unit: string; onDepth: (depth: number) => void; onEnter: () => void }) {
  const shown = (d: number) => { const v = d / 65536 * span; return String(span === 100 ? Math.round(v) : Math.round(v * 10) / 10); };
  const [text, setText] = useState(shown(depth));
  useEffect(() => setText(shown(depth)), [depth, span]);
  const input = useRef<HTMLInputElement>(null), drag = useRef<{ y: number; depth: number; moved: boolean } | undefined>(undefined);
  const unitStep = 65536 / span, nudge = (sign: number, coarse: boolean) => onDepth(clampDepth(depth + sign * unitStep * (coarse ? 10 : 1)));
  const commit = () => {
    const n = Number(text.trim().replace(/^\+/, ""));
    if (text.trim() !== "" && Number.isFinite(n) && String(n) !== shown(depth)) onDepth(clampDepth(n / span * 65536)); else setText(shown(depth));
  };
  return <div className="depth-field"><span aria-hidden="true">Depth</span>
    <input ref={input} type="text" inputMode="decimal" aria-label={`Depth in ${unit === "%" ? "percent" : unit === "¢" ? "cents" : unit}`} value={text}
      title="Drag up or down to change · click to type · Shift for finer steps"
      onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => {
        if (e.key === "Enter") { commit(); onEnter(); }
        else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); nudge(e.key === "ArrowUp" ? 1 : -1, e.shiftKey); }
      }}
      onPointerDown={e => {
        if (e.button !== 0 || document.activeElement === e.currentTarget) return;
        e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, depth, moved: false };
      }}
      onPointerMove={e => {
        const d = drag.current; if (!d) return;
        const dy = d.y - e.clientY; if (!d.moved && Math.abs(dy) < 3) return;
        d.moved = true; onDepth(clampDepth(d.depth + routeDepthStep(dy, e.shiftKey)));
      }}
      onPointerUp={e => {
        const d = drag.current; drag.current = undefined; if (!d || d.moved) return;
        const el = e.currentTarget; el.focus(); const end = el.value.length; el.setSelectionRange(end, end);
      }}
      onPointerCancel={() => { drag.current = undefined; }}/>
    <span className="depth-field-unit">{unit}</span>
    <span className="depth-field-steps">
      <button type="button" aria-label="Increase depth" title="Up one · Shift for ten" onClick={e => nudge(1, e.shiftKey)}><svg viewBox="0 0 12 7" aria-hidden="true"><path d="M1.5 5.5 6 1.5l4.5 4"/></svg></button>
      <button type="button" aria-label="Decrease depth" title="Down one · Shift for ten" onClick={e => nudge(-1, e.shiftKey)}><svg viewBox="0 0 12 7" aria-hidden="true"><path d="M1.5 1.5 6 5.5l4.5-4"/></svg></button>
    </span>
  </div>;
}

/** A trash can: removes something for good, unlike a closing ×. */
export function TrashIcon() {
  return <svg className="trash-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h11M6.5 4.5V3a.8.8 0 0 1 .8-.8h1.4a.8.8 0 0 1 .8.8v1.5M4 4.5l.7 8.6a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L12 4.5M6.8 7v4.5M9.2 7v4.5"/></svg>;
}

/** A connection's range, as a menu: which way it reads its source. Nothing is
 * shown for a source without one (tilt, the joystick, Mod Spring, key tracking).
 * source is Wavetable's id (fromPhysical). */
export interface RangeEdit { source: number; value: number; onChange: (range: number) => void }
export function RangeSelect({ label, source, value, disabled, onChange }: RangeEdit & { label: string; disabled?: boolean }) {
  const choices = rangeChoices(source);
  return choices.length ? <select className="connection-range" aria-label={label} value={shownRange(source, value)} disabled={disabled}
    title="Bipolar swings the control both ways around its setting; Unipolar only moves it one way from there" onChange={e => onChange(Number(e.target.value))}>
    {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
  </select> : null;
}

/** Small route options popover opened from a chip or ring. Depth is typed as
 * percent of the knob's range, or in the knob's own unit when `span` gives how
 * many of them the whole range covers (cents on a pitch knob). `title` reads
 * "Source → Target"; with `replacements` the source is a menu that hands the
 * connection to another source. `children` adds the connection's modifiers. */
export function RouteMenu({ title, color, depth, x, y, span = 100, unit = "%", bypassed, onBypass, replacements, onReplace, range, onDepth, onClose, children }: {
  title: string; color: string; depth: number; x: number; y: number; span?: number; unit?: string; bypassed?:boolean; onBypass?:()=>void; replacements?:{id:number;label:string}[]; onReplace?:(source:number)=>void; /** Which way it reads its source. */ range?: RangeEdit; onDepth: (depth: number) => void; onClose: () => void; children?: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  const [height, setHeight] = useState(210);
  useLayoutEffect(() => { const h = root.current?.offsetHeight; if (h && h !== height) setHeight(h); });
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close.current(); } };
    const outside = (e: PointerEvent) => { if (!(e.target instanceof Node && root.current?.contains(e.target))) close.current(); };
    document.addEventListener("keydown", key, true); document.addEventListener("pointerdown", outside, true);
    return () => { document.removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", outside, true); };
  }, []);
  const arrow = title.indexOf(" → "), sourceName = arrow < 0 ? title : title.slice(0, arrow), target = arrow < 0 ? "" : title.slice(arrow + 3);
  // Remove, then the bypass switch, then the source, as each row of the matrix reads.
  const remove = <button type="button" className="matrix-remove route-menu-remove" aria-label={`Remove ${title}`} title="Remove this modulation" onClick={() => { onDepth(0); onClose(); }}><TrashIcon/></button>;
  const power = onBypass && <button type="button" className="fx-power matrix-power" role="switch" aria-checked={!bypassed} aria-label={`${title} on`}
    title={bypassed ? "Bring this modulation back" : "Bypass this modulation: it keeps its depth and modifiers"} onClick={onBypass}/>;
  return <div ref={root} className="route-menu" role="dialog" aria-label={`${title} route`} data-wide={children ? true : undefined} data-bypassed={bypassed || undefined}
    style={{ left: Math.max(4, Math.min(x, window.innerWidth - (children ? 330 : 244))), top: Math.max(4, Math.min(y, window.innerHeight - height - 4)), borderColor: color }}>
    <strong className="route-menu-title">{remove}{power}
      {replacements && onReplace && arrow >= 0
        ? <><select className="connection-source" aria-label={`Source for ${target}`} value="" style={{ color }}
            title="Change the source: the connection keeps its depth and modifiers" onChange={e => { if (e.target.value !== "") onReplace(Number(e.target.value)); }}>
            <option value="">{sourceName}</option>
            {replacements.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select><span aria-hidden="true">→</span><span>{target}</span></>
        : <span>{title}</span>}</strong>
    <div className="route-menu-depth"><DepthField depth={depth} span={span} unit={unit} onDepth={onDepth} onEnter={onClose}/>
      <button type="button" className="route-menu-invert" aria-label="Invert" title="Invert: the source moves the control the other way" onClick={() => onDepth(-depth)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 13V3M2 6l3-3 3 3M11 3v10M8 10l3 3 3-3"/></svg><span>Invert</span></button></div>
    {range && rangeChoices(range.source).length > 0 && <label className="route-menu-curve">Range<RangeSelect label={`${title}: range`} {...range}/></label>}
    {children}
  </div>;
}

/** One source offered for a knob: its current depth there, or why it cannot be added. */
export interface SourceChoice { id: number; label: string; color: string; depth: number; blocked?: string; /** The depth in the knob's own unit. */ depthText?: string }
/** Right-click a knob: every modulation source that can move it. Picking one adds
 * it at a gentle depth (or opens the one already there) for its depth to be set. */
export function SourceMenu({ title, choices, x, y, onPick, onClearAll, onClose }: {
  title: string; choices: SourceChoice[]; x: number; y: number; onPick: (source: number) => void;
  /** Removes every modulation on this control at once; offered when there are any. */ onClearAll?: () => void; onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close.current(); } };
    const outside = (e: PointerEvent) => { if (!(e.target instanceof Node && root.current?.contains(e.target))) close.current(); };
    document.addEventListener("keydown", key, true); document.addEventListener("pointerdown", outside, true);
    root.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => { document.removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", outside, true); };
  }, []);
  const routed = choices.filter(c => c.depth).length, clearable = !!onClearAll && routed > 0;
  const height = 62 + choices.length * 27 + (clearable ? 34 : 0);
  return <div ref={root} className="route-menu source-menu" role="menu" aria-label={`Modulate ${title}`}
    style={{ left: Math.max(4, Math.min(x, window.innerWidth - 214)), top: Math.max(4, Math.min(y, window.innerHeight - height)) }}
    onKeyDown={e => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const items = [...root.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")], at = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    }}>
    <strong>Modulate {title}</strong>
    {choices.length ? choices.map(c => <button type="button" role="menuitem" key={c.id} disabled={!!c.blocked} title={c.blocked ?? (c.depth ? "Change or remove this modulation" : "Add this source")} onClick={() => onPick(c.id)}>
      <span className="source-dot" style={{ background: c.color }}/><span>{c.label}</span><span className="source-menu-depth">{c.depth ? c.depthText ?? pct(c.depth) : c.blocked ? "" : "Add"}</span>
    </button>) : <small>This control cannot be modulated.</small>}
    {clearable && <button type="button" role="menuitem" className="source-menu-clear" title={`Remove every modulation on ${title}`} onClick={() => { onClearAll!(); onClose(); }}>
      <span className="source-menu-clear-icon" aria-hidden="true"><TrashIcon/></span><span>Remove all modulation</span><span className="source-menu-depth">{routed}</span>
    </button>}
  </div>;
}
