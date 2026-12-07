import {useState} from 'react';
import {CurveEditor, type CurvePreset} from './CurveEditor.tsx';
import {SynthPopover} from './SynthPopover.tsx';
import {
  activeSource, curveAt, matrixCurveCount, modifierCount, modifierUnity, routeInUse, sourceCount, unusedModifier,
  wavetableParameters, wavetableSourceColors, wavetableSources,
  type WavetableModifier, type WavetablePatch,
} from './wavetableSchema.ts';

/** Starting shapes for a modifier's curve: source in, share of the effect out. */
export const matrixCurvePresets: CurvePreset[] = [
  {name: 'Late', nodes: [{x: 1, y: 1, bend: .7}]},
  {name: 'Early', nodes: [{x: 1, y: 1, bend: -.7}]},
  {name: 'S-curve', nodes: [{x: .5, y: .5, bend: .6}, {x: 1, y: 1, bend: -.6}]},
  {name: 'Threshold', nodes: [{x: .45, y: 0, bend: 0}, {x: .55, y: 1, bend: 0}, {x: 1, y: 1, bend: 0}]},
];
const percent = (depth: number) => Math.round(depth / modifierUnity * 100);
const signed = (value: number) => `${value > 0 ? '+' : ''}${value}%`;
const sourceChoices = wavetableSources.flatMap((name, id) => activeSource(id) && name ? [{id, name}] : []);

/** A small picture of a drawn curve, for the curve buttons. */
function CurveThumb({words}: {words: number[]}) {
  const d = `M${Array.from({length: 33}, (_, i) => `${(2 + i / 32 * 36).toFixed(1)} ${(30 - curveAt(words, i / 32) * 28).toFixed(1)}`).join('L')}`;
  return <svg className="matrix-curve-thumb" viewBox="0 0 40 32" aria-hidden="true"><rect x="2" y="2" width="36" height="28" rx="3"/><path d={d}/></svg>;
}

/**
 * Every connection in the sound, and the modifiers that scale them. A
 * modifier is another source, read straight or through a drawn curve, that
 * scales one connection's depth: at a positive depth the source opens the
 * connection as it rises, at a negative one it closes it. Removing a modifier
 * leaves the connection as it was.
 */
export function ModulationMatrix({patch, disabled, routeText, onModifier, onCurve, onClose}: {
  patch: WavetablePatch; disabled?: boolean;
  /** The route's depth in its knob's own unit. */
  routeText: (destination: number, depth: number) => string;
  /** Returns false when the board's DSP budget refuses the change. */
  onModifier: (index: number, modifier: WavetableModifier) => boolean;
  onCurve: (curve: number, words: number[]) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<number>();
  const routes = patch.routes.flatMap((route, index) => routeInUse(route) ? [{route, index}] : []);
  const used = patch.modifiers.filter(m => m.source !== sourceCount).length;
  const free = patch.modifiers.findIndex(m => m.source === sourceCount);
  const add = (route: number, source: number) => {
    // Pressure, unless the connection is already Pressure's: half open at rest.
    if (free >= 0) onModifier(free, {route, source: source === 1 ? 0 : 1, curve: 0, depth: Math.round(modifierUnity / 2)});
  };
  return <>
    <SynthPopover title="Modulation matrix" className="matrix-popover" onClose={onClose}
      actions={<small className="matrix-count">{used}/{modifierCount} modifiers</small>}>
      <p className="panel-note">Every connection in this sound. A modifier lets another source scale a connection’s depth: at + the source opens the connection as it rises, at − it closes it. A curve shapes how the source is read.</p>
      {!routes.length && <p className="matrix-empty">No connections yet. Drag a modulation source onto a knob to make one, then come back here to modify it.</p>}
      <ol className="matrix-routes">
        {routes.map(({route, index}) => {
          const modifiers = patch.modifiers.flatMap((m, i) => m.source !== sourceCount && m.route === index ? [{m, i}] : []);
          const name = wavetableParameters[route.destination]?.name ?? `Parameter ${route.destination}`;
          return <li key={index} className="matrix-route">
            <div className="matrix-connection">
              <span className="matrix-source" style={{color: wavetableSourceColors[route.source]}}>{wavetableSources[route.source]}</span>
              <span aria-hidden="true">→</span>
              <span className="matrix-destination">{name}</span>
              <output>{routeText(route.destination, route.depth)}</output>
              <button type="button" disabled={disabled || free < 0} title={free < 0 ? `All ${modifierCount} modifiers are in use` : `Let another source scale ${wavetableSources[route.source]} → ${name}`}
                onClick={() => add(index, route.source)}>+ Modifier</button>
            </div>
            {modifiers.map(({m, i}) => {
              const label = `Modifier on ${wavetableSources[route.source]} → ${name}`, set = (next: Partial<WavetableModifier>) => onModifier(i, {...m, ...next});
              return <div key={i} className="matrix-modifier" role="group" aria-label={label}>
                <span className="matrix-by">scaled by</span>
                <select aria-label={`${label}: source`} value={m.source} disabled={disabled} style={{color: wavetableSourceColors[m.source]}} onChange={e => set({source: Number(e.target.value)})}>
                  {sourceChoices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select aria-label={`${label}: curve`} value={m.curve} disabled={disabled} onChange={e => set({curve: Number(e.target.value)})}>
                  <option value={0}>Straight</option>
                  {Array.from({length: matrixCurveCount}, (_, c) => <option key={c} value={c + 1}>Curve {c + 1}</option>)}
                </select>
                <input type="range" aria-label={`${label}: depth`} min={-100} max={100} step={1} value={percent(m.depth)} disabled={disabled}
                  onChange={e => set({depth: Math.round(Number(e.target.value) / 100 * modifierUnity)})} onDoubleClick={() => set({depth: 0})}/>
                <output className="matrix-depth">{signed(percent(m.depth))}</output>
                <button type="button" className="matrix-remove" aria-label={`Remove ${label.toLowerCase()}`} disabled={disabled} onClick={() => onModifier(i, unusedModifier())}>×</button>
              </div>;
            })}
          </li>;
        })}
      </ol>
      <section className="matrix-curves" aria-label="Modifier curves">
        <strong>Curves</strong>
        {patch.curves.map((words, c) => <button key={c} type="button" disabled={disabled} onClick={() => setEditing(c)} aria-label={`Edit curve ${c + 1}`}>
          <CurveThumb words={words}/><span>Curve {c + 1}</span>
          <small>{patch.modifiers.filter(m => m.source !== sourceCount && m.curve === c + 1).length || ''}</small>
        </button>)}
      </section>
    </SynthPopover>
    {editing !== undefined && <CurveEditor title={`Curve ${editing + 1}`} words={patch.curves[editing]} presets={matrixCurvePresets} disabled={disabled}
      across="Source" up="Share of the effect"
      note="Modifiers set to this curve read their source through it. A straight line reads the source as it is; a bipolar source (tilt, LFO, joystick) uses the same curve on either side."
      onChange={words => onCurve(editing, words)} onClose={() => setEditing(undefined)}/>}
  </>;
}
