import {Knob} from './SynthControls.tsx';
import {TrashIcon} from './modulationGestures.tsx';
import {curveAt, matrixCurveCount, modifierUnity, unusedModifier, wavetableSourceColors, type WavetableModifier} from './wavetableSchema.ts';

/** The pieces a modulation connection is edited with, the same in the knob's
 * route popup and in each row of the matrix: which source drives it, and the
 * modifiers that scale it. */

export interface SourceOption {id: number; label: string}
/** The source driving a connection, as a menu: the current one is selected and
 * any other listed source takes the connection over with its depth and modifiers. */
export function SourceSelect({label, source, current, options, color, disabled, onChange}: {
  label: string; source: number; current: string; options: SourceOption[]; color: string; disabled?: boolean; onChange: (source: number) => void;
}) {
  return <select className="connection-source" aria-label={label} value={source} disabled={disabled || !options.length} style={{color}}
    title={options.length ? 'Change the source: the connection keeps its depth and modifiers' : undefined}
    onChange={e => { const next = Number(e.target.value); if (next !== source) onChange(next); }}>
    <option value={source}>{current}</option>
    {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
  </select>;
}

/** A small picture of a drawn curve: words undefined is linear. */
export function CurveThumb({words}: {words?: number[]}) {
  const d = `M${Array.from({length: 33}, (_, i) => `${(2 + i / 32 * 36).toFixed(1)} ${(30 - (words ? curveAt(words, i / 32) : i / 32) * 28).toFixed(1)}`).join('L')}`;
  return <svg className="matrix-curve-thumb" viewBox="0 0 40 32" aria-hidden="true"><rect x="2" y="2" width="36" height="28" rx="3"/><path d={d}/></svg>;
}
/** How a connection reads its source: Linear or one of the sound's four
 * curves, with a picture of it and a way to draw it. The same four curves
 * serve the connections and their modifiers. */
export function CurveSelect({label, curve, curves, disabled, onChange, onEdit}: {
  label: string; curve: number; curves: number[][]; disabled?: boolean; onChange: (curve: number) => void; onEdit?: (curve: number) => void;
}) {
  return <span className="connection-curve">
    <CurveThumb words={curve ? curves[curve - 1] : undefined}/>
    <select aria-label={label} value={curve} disabled={disabled} title="How the source is read: Linear, or through one of the sound's curves"
      onChange={e => onChange(Number(e.target.value))}>
      <option value={0}>Linear</option>
      {Array.from({length: matrixCurveCount}, (_, k) => <option key={k} value={k + 1}>Curve {k + 1}</option>)}
    </select>
    {onEdit && curve > 0 && <button type="button" className="connection-curve-edit" disabled={disabled} aria-label={`Draw curve ${curve}`} title={`Draw curve ${curve}: every connection and modifier using it changes`} onClick={() => onEdit(curve)}>✎</button>}
  </span>;
}

const percent = (depth: number) => Math.round(depth / modifierUnity * 100);
const signed = (value: number) => `${value > 0 ? '+' : ''}${value}%`;

/** A new modifier: Pressure on a voice connection (Velocity on one Pressure
 * drives); the joystick (the pedal on a joystick one) on an FX connection. At
 * full depth, so it can be turned down from there. */
export function newModifier(connection: number, source: number, rack: boolean): WavetableModifier {
  const by = rack ? (source === 9 ? 10 : 9) : (source === 1 ? 0 : 1);
  return {route: connection, source: by, curve: 0, depth: modifierUnity};
}

/** The modifiers on one connection, each a source read linearly or through a
 * drawn curve with a depth knob, and a button to add another. */
export function ModifierList({name, modifiers, choices, disabled, free, total, onModifier, onAdd}: {
  /** The connection, as in "LFO 1 → Frame". */
  name: string; modifiers: {m: WavetableModifier; i: number}[]; choices: SourceOption[]; disabled?: boolean;
  /** A free modifier slot, or -1. */
  free: number; total: number;
  onModifier: (index: number, modifier: WavetableModifier) => boolean | void; onAdd: (slot: number) => void;
}) {
  return <div className="connection-modifiers">
    {modifiers.map(({m, i}) => {
      const label = `Modifier on ${name}`, set = (next: Partial<WavetableModifier>) => onModifier(i, {...m, ...next});
      return <div key={i} className="matrix-modifier" role="group" aria-label={label}>
        <span className="matrix-by">scaled by</span>
        <select aria-label={`${label}: source`} value={m.source} disabled={disabled} style={{color: wavetableSourceColors[m.source]}} onChange={e => set({source: Number(e.target.value)})}>
          {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
        </select>
        <select aria-label={`${label}: curve`} value={m.curve} disabled={disabled} onChange={e => set({curve: Number(e.target.value)})}>
          <option value={0}>Linear</option>
          {Array.from({length: matrixCurveCount}, (_, k) => <option key={k} value={k + 1}>Curve {k + 1}</option>)}
        </select>
        <span className="modifier-knob"><Knob label={`${label}: depth`} value={m.depth} min={-modifierUnity} max={modifierUnity} neutral={0} disabled={disabled}
          valueText={signed(percent(m.depth))} onChange={v => set({depth: Math.round(v)})}/></span>
        <output className="matrix-depth">{signed(percent(m.depth))}</output>
        <button type="button" className="matrix-remove" aria-label={`Remove ${label.toLowerCase()}`} disabled={disabled} onClick={() => onModifier(i, unusedModifier())}><TrashIcon/></button>
      </div>;
    })}
    <button type="button" className="connection-add-modifier" disabled={disabled || free < 0}
      title={free < 0 ? `All ${total} modifiers are in use` : `Let another source scale ${name}`} onClick={() => onAdd(free)}>+ Modifier</button>
  </div>;
}
