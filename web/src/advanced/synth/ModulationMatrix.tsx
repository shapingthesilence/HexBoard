import {useState} from 'react';
import {CurveEditor, type CurvePreset} from './CurveEditor.tsx';
import {SynthPopover} from './SynthPopover.tsx';
import {effectTypes, fxRow, fxShared, fxSharedRow, fxSourceCount, fxSourceIds, fxTargetIds, type FxRack} from './schema.ts';
import {
  activeSource, curveAt, matrixCurveCount, modifierCount, modifierUnity, rackConnection, rackInputTarget, rackSourceOf, routeInUse, sourceCount,
  unusedModifier, wavetableParameters, wavetableRackSource, wavetableSourceColors, wavetableSources,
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
const voiceChoices = wavetableSources.flatMap((name, id) => activeSource(id) && name ? [{id, name}] : []);
/** The rack runs once a block, so its connections read only the global sources. */
const rackChoices = voiceChoices.filter(c => wavetableRackSource(c.id) >= 0);

/** "Filter cutoff", "Reverb amount"… for each FX parameter a connection can move. */
const fxNames = new Map<number, string>([[fxSharedRow * 4 + fxShared.inputGain, 'Input gain']]);
for (const f of effectTypes) f.controls.forEach((label, i) => {
  const row = f.shared?.includes(i) ? fxSharedRow : fxRow(f.id);
  fxNames.set(row * 4 + (f.params?.[i] ?? i), `${f.name} ${label.toLowerCase()}`);
});

/** A small picture of a drawn curve, for the curve buttons. */
function CurveThumb({words}: {words: number[]}) {
  const d = `M${Array.from({length: 33}, (_, i) => `${(2 + i / 32 * 36).toFixed(1)} ${(30 - curveAt(words, i / 32) * 28).toFixed(1)}`).join('L')}`;
  return <svg className="matrix-curve-thumb" viewBox="0 0 40 32" aria-hidden="true"><rect x="2" y="2" width="36" height="28" rx="3"/><path d={d}/></svg>;
}

interface Connection {
  /** The modifier connection: a route index, or a rack connection. */
  connection: number; source: number; destination: string; depth: string; bypassed: boolean;
  choices: {id: number; name: string}[]; toggle: () => void;
}

/**
 * Every connection in the sound, and the modifiers that scale them. A
 * modifier is another source, read straight or through a drawn curve, that
 * scales one connection's depth: at a positive depth the source opens the
 * connection as it rises, at a negative one it closes it. Removing a modifier
 * leaves the connection as it was. A connection's switch bypasses it and
 * brings it back with its depth and modifiers.
 */
export function ModulationMatrix({patch, rack, fxHeld, disabled, routeText, onModifier, onCurve, onRouteBypass, onFxBypass, onClose}: {
  patch: WavetablePatch; rack: FxRack; disabled?: boolean;
  /** A bypassed FX connection's depth, kept with the sound (0 when it is not bypassed). */
  fxHeld: (parameter: number, source: number) => number;
  /** The route's depth in its knob's own unit. */
  routeText: (destination: number, depth: number) => string;
  /** Returns false when the board's DSP budget refuses the change. */
  onModifier: (index: number, modifier: WavetableModifier) => boolean;
  onCurve: (curve: number, words: number[]) => void;
  onRouteBypass: (destination: number, source: number, bypassed: boolean) => void;
  onFxBypass: (parameter: number, source: number, bypassed: boolean) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<number>();
  const voice: Connection[] = patch.routes.flatMap((route, index) => routeInUse(route) ? [{
    connection: index, source: route.source, destination: wavetableParameters[route.destination]?.name ?? `Parameter ${route.destination}`,
    depth: routeText(route.destination, route.depth), bypassed: !!route.bypassed, choices: voiceChoices,
    toggle: () => onRouteBypass(route.destination, route.source, !route.bypassed),
  }] : []);
  const fx: Connection[] = fxTargetIds.flatMap((parameter, t) => fxSourceIds.flatMap((fxSource, s) => {
    const depth = rack.routes?.[t * fxSourceCount + s] ?? 0, held = depth ? 0 : fxHeld(parameter, fxSource);
    if (!depth && !held) return [];
    return [{connection: rackConnection + t * fxSourceCount + s, source: rackSourceOf(s), destination: `FX · ${fxNames.get(parameter) ?? `parameter ${parameter}`}`,
      // Input gain is applied in each voice, so its modifiers may read any source.
      depth: signed(Math.round((depth || held) / 65536 * 100)), bypassed: !depth, choices: t === rackInputTarget ? voiceChoices : rackChoices,
      toggle: () => onFxBypass(parameter, fxSource, !!depth)}];
  }));
  // A modifier whose connection is gone holds nothing and its slot is free.
  const listed = new Set([...voice, ...fx].map(c => c.connection));
  const live = (m: WavetableModifier) => m.source !== sourceCount && listed.has(m.route);
  const used = patch.modifiers.filter(live).length, free = patch.modifiers.findIndex(m => !live(m));
  const add = (c: Connection) => {
    // Pressure on a voice route (Velocity on a Pressure one); the joystick (or
    // the pedal) on an FX connection. Half open at rest.
    const source = c.connection < rackConnection ? (c.source === 1 ? 0 : 1) : c.source === 9 ? 10 : 9;
    if (free >= 0) onModifier(free, {route: c.connection, source, curve: 0, depth: Math.round(modifierUnity / 2)});
  };
  const row = (c: Connection) => {
    const name = `${wavetableSources[c.source]} → ${c.destination}`;
    const modifiers = patch.modifiers.flatMap((m, i) => live(m) && m.route === c.connection ? [{m, i}] : []);
    return <li key={c.connection} className="matrix-route" data-bypassed={c.bypassed || undefined}>
      <div className="matrix-connection">
        <button type="button" className="fx-power matrix-power" role="switch" aria-checked={!c.bypassed} aria-label={`${name} on`} disabled={disabled}
          title={c.bypassed ? `Bring back ${name}` : `Bypass ${name}: it keeps its depth and modifiers`} onClick={c.toggle}/>
        <span className="matrix-source" style={{color: wavetableSourceColors[c.source]}}>{wavetableSources[c.source]}</span>
        <span aria-hidden="true">→</span>
        <span className="matrix-destination">{c.destination}</span>
        <output>{c.depth}{c.bypassed && ' · bypassed'}</output>
        <button type="button" disabled={disabled || free < 0} title={free < 0 ? `All ${modifierCount} modifiers are in use` : `Let another source scale ${name}`}
          onClick={() => add(c)}>+ Modifier</button>
      </div>
      {modifiers.map(({m, i}) => {
        const label = `Modifier on ${name}`, set = (next: Partial<WavetableModifier>) => onModifier(i, {...m, ...next});
        return <div key={i} className="matrix-modifier" role="group" aria-label={label}>
          <span className="matrix-by">scaled by</span>
          <select aria-label={`${label}: source`} value={m.source} disabled={disabled} style={{color: wavetableSourceColors[m.source]}} onChange={e => set({source: Number(e.target.value)})}>
            {c.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
          </select>
          <select aria-label={`${label}: curve`} value={m.curve} disabled={disabled} onChange={e => set({curve: Number(e.target.value)})}>
            <option value={0}>Straight</option>
            {Array.from({length: matrixCurveCount}, (_, k) => <option key={k} value={k + 1}>Curve {k + 1}</option>)}
          </select>
          <input type="range" aria-label={`${label}: depth`} min={-100} max={100} step={1} value={percent(m.depth)} disabled={disabled}
            onChange={e => set({depth: Math.round(Number(e.target.value) / 100 * modifierUnity)})} onDoubleClick={() => set({depth: 0})}/>
          <output className="matrix-depth">{signed(percent(m.depth))}</output>
          <button type="button" className="matrix-remove" aria-label={`Remove ${label.toLowerCase()}`} disabled={disabled} onClick={() => onModifier(i, unusedModifier())}>×</button>
        </div>;
      })}
    </li>;
  };
  return <>
    <SynthPopover title="Modulation matrix" className="matrix-popover" onClose={onClose}
      actions={<small className="matrix-count">{used}/{modifierCount} modifiers</small>}>
      <p className="panel-note">Every connection in this sound. The switch bypasses a connection and brings it back with its depth and modifiers. A modifier lets another source scale a connection’s depth: at + the source opens the connection as it rises, at − it closes it. A curve shapes how the source is read.</p>
      {!voice.length && !fx.length && <p className="matrix-empty">No connections yet. Drag a modulation source onto a knob to make one, then come back here to modify it.</p>}
      {!!voice.length && <ol className="matrix-routes" aria-label="Voice connections">{voice.map(row)}</ol>}
      {!!fx.length && <>
        <h3 className="matrix-heading">FX rack</h3>
        <p className="panel-note">The rack runs once for all voices, so its modifiers read tilt, a global LFO 1, the joystick, the pedal and Mod Spring. Input gain is applied in each voice, so its modifiers can read any source.</p>
        <ol className="matrix-routes" aria-label="FX rack connections">{fx.map(row)}</ol>
      </>}
      <section className="matrix-curves" aria-label="Modifier curves">
        <strong>Curves</strong>
        {patch.curves.map((words, k) => <button key={k} type="button" disabled={disabled} onClick={() => setEditing(k)} aria-label={`Edit curve ${k + 1}`}>
          <CurveThumb words={words}/><span>Curve {k + 1}</span>
          <small>{patch.modifiers.filter(m => live(m) && m.curve === k + 1).length || ''}</small>
        </button>)}
      </section>
    </SynthPopover>
    {editing !== undefined && <CurveEditor title={`Curve ${editing + 1}`} words={patch.curves[editing]} presets={matrixCurvePresets} disabled={disabled}
      across="Source" up="Share of the effect"
      note="Modifiers set to this curve read their source through it. A straight line reads the source as it is; a bipolar source (tilt, LFO, joystick) uses the same curve on either side."
      onChange={words => onCurve(editing, words)} onClose={() => setEditing(undefined)}/>}
  </>;
}
