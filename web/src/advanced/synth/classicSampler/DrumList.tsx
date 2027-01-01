import type { Drum } from "../sampler/classic/convert.mjs";
import type { Fit } from "./edits.ts";
import { basicDrums, padOrder } from "./kit.ts";
import { useOneTabStop } from "./oneTabStop.ts";

interface DrumListProps {
  drums: readonly Drum[];
  fit: Fit;
  refit: boolean;
  onPress(key: number): void;
  onRelease(key: number): void;
  onChange(drums: number[] | undefined): void;
}

/** The drums of a kit: hear each, and choose which the HexBoard gets. */
export function DrumList({ drums, fit, refit, onPress, onRelease, onChange }: DrumListProps) {
  const kept = fit.drums ?? drums.map(({ key }) => key);
  const basic = basicDrums(drums);
  const rows = padOrder(drums);
  const stop = useOneTabStop(rows.map(({ key }) => key));
  const isBasic = basic && basic.length === kept.length && basic.every((key) => kept.includes(key));
  const toggle = (key: number, on: boolean) => {
    const next = on ? [...kept, key].sort((a, b) => a - b) : kept.filter((other) => other !== key);
    onChange(next.length === drums.length ? undefined : next);
  };
  return <fieldset className="cs-panel"><legend>{refit ? "Drums to keep" : "Drums"}</legend>
    {refit && <div className="cs-drum-tools">
      <p className="cs-hint">{kept.length} of {drums.length}. Fewer drums sound closer to the original.</p>
      {basic && <button type="button" aria-pressed={isBasic} onClick={() => onChange(basic)}>{basic.length === 10 ? "Basic 10" : `Basic ${basic.length}`}</button>}
      <button type="button" aria-pressed={!fit.drums} onClick={() => onChange(undefined)}>All</button>
    </div>}
    <ul className="cs-drums" onKeyDown={stop.onKeyDown}>{rows.map(({ key, name, borrows }) => {
      const on = kept.includes(key);
      const same = drums.find((drum) => drum.key === borrows)?.name;
      return <li key={key} data-entry={key} onFocus={stop.onFocus(key)} data-off={!on || undefined}>
        {refit && <label className="cs-box"><input type="checkbox" tabIndex={stop.tabIndex(key)} aria-label={`Keep ${name}`} checked={on} disabled={on && kept.length === 1}
          title={on && kept.length === 1 ? "A kit needs at least one drum" : undefined} onChange={(event) => toggle(key, event.target.checked)}/></label>}
        <button type="button" disabled={!on} tabIndex={stop.tabIndex(key)} aria-label={`Play ${name}`} title={on && same ? `Plays the recording of ${same}` : undefined}
          onPointerDown={() => onPress(key)} onPointerUp={() => onRelease(key)} onPointerLeave={() => onRelease(key)} onPointerCancel={() => onRelease(key)}
          onKeyDown={(event) => { if ((event.key === " " || event.key === "Enter") && !event.repeat) { event.preventDefault(); onPress(key); } }}
          onKeyUp={() => onRelease(key)} onBlur={() => onRelease(key)}><i aria-hidden="true">▶</i>{name}</button>
      </li>;
    })}</ul>
  </fieldset>;
}
