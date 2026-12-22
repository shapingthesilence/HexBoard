import {useState,type ReactNode} from 'react';
import {CurveEditor} from './CurveEditor.tsx';
import {SynthPopover} from './SynthPopover.tsx';
import {RangeSelect, TrashIcon} from './modulationGestures.tsx';
import {wordDepth, wordRange} from './modulation.ts';
import {CurveSelect, CurveThumb, ModifierList, SourceSelect, newModifier, type SourceOption} from './ConnectionEditor.tsx';
import {effectTypes, fxRow, fxShared, fxSharedRow, fxSourceCount, fxSourceIds, fxTargetIds, type FxRack} from './schema.ts';
import {
  activeSource, matrixCurvePresets, modifierCount, rackConnection, rackInputTarget, rackSourceOf, routeInUse, sourceCount,
  wavetableParameters, wavetableRackSource, wavetableSourceColors, wavetableSources,
  type WavetableModifier, type WavetablePatch,
} from './wavetableSchema.ts';

const signed = (value: number) => `${value > 0 ? '+' : ''}${value}%`;
export const voiceChoices: SourceOption[] = wavetableSources.flatMap((name, id) => activeSource(id) && name ? [{id, label: name}] : []);
/** The rack runs once a block, so its connections read only the global sources. */
export const rackChoices = voiceChoices.filter(c => wavetableRackSource(c.id) >= 0);

/** "Filter cutoff", "Reverb amount"… for each FX parameter a connection can move. */
export const fxNames = new Map<number, string>([[fxSharedRow * 4 + fxShared.inputGain, 'Input gain']]);
for (const f of effectTypes) f.controls.forEach((label, i) => {
  const row = f.shared?.includes(i) ? fxSharedRow : fxRow(f.id);
  fxNames.set(row * 4 + (f.params?.[i] ?? i), `${f.name} ${label.toLowerCase()}`);
});

interface Connection {
  /** The modifier connection: a route index, or a rack connection. */
  connection: number; source: number; destination: string; bypassed: boolean;
  /** The depth (-65536..65536) and how it reads in its knob's own unit. */
  depth: number; text: string;
  /** Sources a modifier may read, and sources that could take the connection over. */
  choices: SourceOption[]; swaps: SourceOption[];
  toggle: () => void; remove: () => void; setDepth: (depth: number) => void; setSource: (source: number) => void | boolean;
  /** A voice route's curve and how to change it; FX connections read their source linearly. */
  curve?: number; setCurve?: (curve: number) => void;
  /** Which way it reads its source (modulation.ts). */
  range: number; setRange: (range: number) => void;
}

/**
 * Every connection in the sound, and the modifiers that scale them. Each
 * connection's source is a menu that hands it to another source with its depth
 * and modifiers, and its depth can be changed here. A modifier is another
 * source, read linearly or through a drawn curve, that scales one connection's
 * depth: at a positive depth the source opens the connection as it rises, at a
 * negative one it closes it. Removing a modifier leaves the connection as it
 * was. A connection's switch bypasses it and brings it back with its depth and
 * modifiers.
 */
export function ModulationMatrix({patch, rack, fxHeld, disabled, routeText, canRoute, onRouteDepth, onRouteSource, onRouteCurve, onRouteRange, fxHeldRange, onFxRange, onFxDepth, onFxSource, onModifier, onCurve, onRouteBypass, onFxBypass, onClose}: {
  patch: WavetablePatch; rack: FxRack; disabled?: boolean;
  /** A bypassed FX connection's depth, kept with the sound (0 when it is not bypassed). */
  fxHeld: (parameter: number, source: number) => number;
  /** The route's depth in its knob's own unit. */
  routeText: (destination: number, depth: number) => string;
  /** Whether a source can move a voice destination. */
  canRoute: (destination: number, source: number) => boolean;
  onRouteDepth: (destination: number, source: number, depth: number) => void;
  onRouteSource: (destination: number, from: number, to: number) => void;
  onRouteCurve: (destination: number, source: number, curve: number) => void;
  onRouteRange: (destination: number, source: number, range: number) => void;
  /** A bypassed FX connection's range, and how to change an FX connection's. */
  fxHeldRange: (parameter: number, source: number) => number;
  onFxRange: (parameter: number, source: number, range: number) => void;
  onFxDepth: (parameter: number, source: number, depth: number) => void;
  /** FX sources are Physical-numbered (fxSourceIds). */
  onFxSource: (parameter: number, from: number, to: number) => void;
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
    depth: route.depth, text: routeText(route.destination, route.depth), bypassed: !!route.bypassed, choices: voiceChoices,
    swaps: voiceChoices.filter(c => c.id !== route.source && canRoute(route.destination, c.id) && !patch.routes.some(r => routeInUse(r) && r.destination === route.destination && r.source === c.id)),
    toggle: () => onRouteBypass(route.destination, route.source, !route.bypassed), remove: () => onRouteDepth(route.destination, route.source, 0),
    setDepth: d => onRouteDepth(route.destination, route.source, d), setSource: to => onRouteSource(route.destination, route.source, to),
    curve: route.curve ?? 0, setCurve: curve => onRouteCurve(route.destination, route.source, curve),
    range: route.range ?? 0, setRange: range => onRouteRange(route.destination, route.source, range),
  }] : []);
  const fx: Connection[] = fxTargetIds.flatMap((parameter, t) => fxSourceIds.flatMap((fxSource, s) => {
    const word = rack.routes?.[t * fxSourceCount + s] ?? 0, depth = wordDepth(word), held = depth ? 0 : fxHeld(parameter, fxSource);
    if (!depth && !held) return [];
    const taken = (i: number) => !!(rack.routes?.[t * fxSourceCount + i] || fxHeld(parameter, fxSourceIds[i]));
    return [{connection: rackConnection + t * fxSourceCount + s, source: rackSourceOf(s), destination: `FX · ${fxNames.get(parameter) ?? `parameter ${parameter}`}`,
      depth: depth || held, text: signed(Math.round((depth || held) / 65536 * 100)), bypassed: !depth,
      // Input gain is applied in each voice, so its modifiers may read any source.
      choices: t === rackInputTarget ? voiceChoices : rackChoices,
      swaps: fxSourceIds.flatMap((other, i) => i !== s && !taken(i) ? [{id: other, label: wavetableSources[rackSourceOf(i)]}] : []),
      toggle: () => onFxBypass(parameter, fxSource, !!depth), remove: () => onFxDepth(parameter, fxSource, 0),
      setDepth: d => onFxDepth(parameter, fxSource, d), setSource: to => onFxSource(parameter, fxSource, to),
      range: depth ? wordRange(word) : fxHeldRange(parameter, fxSource), setRange: range => onFxRange(parameter, fxSource, range)}];
  }));
  // A modifier whose connection is gone holds nothing and its slot is free.
  const listed = new Set([...voice, ...fx].map(c => c.connection));
  const live = (m: WavetableModifier) => m.source !== sourceCount && listed.has(m.route);
  const used = patch.modifiers.filter(live).length, free = patch.modifiers.findIndex(m => !live(m));
  const row = (c: Connection) => {
    const name = `${wavetableSources[c.source]} → ${c.destination}`, rackRow = c.connection >= rackConnection;
    const modifiers = patch.modifiers.flatMap((m, i) => live(m) && m.route === c.connection ? [{m, i}] : []);
    return <li key={c.connection} className="matrix-route" data-bypassed={c.bypassed || undefined}>
      <ConnectionControls c={c} name={name} rackRow={rackRow} disabled={disabled}
        menuSource={rackRow ? fxSourceIds[(c.connection-rackConnection)%fxSourceCount] : c.source}>
        {c.setCurve && <CurveSelect label={`${name}: curve`} curve={c.curve ?? 0} curves={patch.curves} disabled={disabled} onChange={c.setCurve} onEdit={k => setEditing(k - 1)}/>}
      </ConnectionControls>
      <ModifierList name={name} modifiers={modifiers} choices={c.choices} disabled={disabled} free={free} total={modifierCount} onModifier={onModifier}
        onAdd={slot => onModifier(slot, newModifier(c.connection, c.source, rackRow))}/>
    </li>;
  };
  return <MatrixPanel voice={voice.map(row)} fx={fx.map(row)} used={used} total={modifierCount}
    curves={patch.curves} curveUses={n=>(patch.modifiers.filter(m => live(m) && m.curve === n).length + patch.routes.filter(r => routeInUse(r) && r.curve === n).length)}
    disabled={disabled} editing={editing} setEditing={setEditing} onCurve={onCurve} onClose={onClose}/>;
}

// Engines own their stored connections and route limits. The matrix presents
// both through the same controls, grouping, curve bank and editor.
export function MatrixPanel({voice,fx,used,total,curves,curveUses,disabled,editing,setEditing,onCurve,onClose}:{
  voice:ReactNode[];fx:ReactNode[];used:number;total:number;curves:number[][];curveUses:(n:number)=>number;
  disabled?:boolean;editing?:number;setEditing:(index?:number)=>void;
  onCurve:(index:number,words:number[])=>void;onClose:()=>void;
}){
  return <>
    <SynthPopover title="Modulation matrix" className="matrix-popover" onClose={onClose}
      actions={<small className="matrix-count">{used}/{total} modifiers</small>}>
      <p className="panel-note">Choose a source, depth, range and curve for each connection. Bypass keeps the settings. A positive modifier opens a connection as its source rises. A negative modifier closes it.</p>
      {!voice.length && !fx.length && <p className="matrix-empty">No connections yet. Drag a modulation source onto a knob to make one, then come back here to modify it.</p>}
      {!!voice.length && <ol className="matrix-routes" aria-label="Voice connections">{voice}</ol>}
      {!!fx.length && <>
        <h3 className="matrix-heading">FX rack</h3>
        <p className="panel-note">The rack runs once for all voices, so its modifiers read tilt, global copies of LFO 1 and LFO 2, the joystick, the pedal and Mod Spring. Input gain is applied in each voice, so its modifiers can read any source.</p>
        <ol className="matrix-routes" aria-label="FX rack connections">{fx}</ol>
      </>}
      <section className="matrix-curves" aria-label="Modifier curves">
        <strong>Curves</strong>
        {curves.map((words, k) => <button key={k} type="button" disabled={disabled} onClick={() => setEditing(k)} aria-label={`Edit curve ${k + 1}`}>
          <CurveThumb words={words}/><span>Curve {k + 1}</span>
          <small>{curveUses(k+1) || ''}</small>
        </button>)}
      </section>
    </SynthPopover>
    {editing !== undefined && <CurveEditor title={`Curve ${editing + 1}`} words={curves[editing]} presets={matrixCurvePresets} disabled={disabled}
      across="Source" up="Share of the effect"
      note="Connections and modifiers set to this curve read their source through it. Linear reads the source as it is; a bipolar source (tilt, LFO, joystick) uses the same curve on either side. Raise the start and even the lowest reading has some effect."
      onChange={words => onCurve(editing, words)} onClose={() => setEditing(undefined)}/>}
  </>;
}

// Both engines use the same source numbering here. The menu value stays in
// the owning engine's numbering so changing a source round-trips its ID.
export type ConnectionControlsData = Omit<Connection,"connection"|"choices"|"curve"|"setCurve">;
export function ConnectionControls({c,name,rackRow,menuSource,disabled,children}:{
  c:ConnectionControlsData; name:string; rackRow:boolean; menuSource:number; disabled?:boolean; children?:ReactNode;
}){
    // A depth of zero would remove the connection: the slider stops one step short.
    const depthInput = (v: number) => c.setDepth(v === 0 ? Math.sign(c.depth) || 1 : v);
    return (
      <div className="matrix-connection">
        <button type="button" className="matrix-remove matrix-route-remove" aria-label={`Remove ${name}`} title={`Remove ${name}`} disabled={disabled} onClick={c.remove}><TrashIcon/></button>
        <button type="button" className="fx-power matrix-power" role="switch" aria-checked={!c.bypassed} aria-label={`${name} on`} disabled={disabled}
          title={c.bypassed ? `Bring back ${name}` : `Bypass ${name}: it keeps its depth`} onClick={c.toggle}/>
        <SourceSelect label={`Source for ${c.destination}`} source={menuSource}
          current={wavetableSources[c.source]} options={c.swaps} color={wavetableSourceColors[c.source]} disabled={disabled} onChange={c.setSource}/>
        <span aria-hidden="true">→</span>
        <span className="matrix-destination">{c.destination}</span>
        <input type="range" className="matrix-route-depth" aria-label={`${name}: depth`} min={-65536} max={65536} step={rackRow ? 655.36 : 1} value={c.depth} disabled={disabled}
          style={{accentColor: wavetableSourceColors[c.source]}} onChange={e => depthInput(Math.round(Number(e.target.value)))}/>
        <output>{c.text}{c.bypassed && ' · bypassed'}</output>
        <RangeSelect label={`${name}: range`} source={c.source} value={c.range} disabled={disabled} onChange={c.setRange}/>
        {children}
      </div>
    );
}

export function MatrixButton({open,disabled,onOpen}:{open:boolean;disabled?:boolean;onOpen:()=>void}){
  return <button type="button" className="matrix-open" aria-pressed={open} disabled={disabled} title="Edit all connections in the sound" onClick={onOpen}><svg className="matrix-chevron" viewBox="0 0 8 12" aria-hidden="true"><path d="M1.5 1.5 6 6l-4.5 4.5"/></svg><svg viewBox="0 0 14 14" aria-hidden="true"><rect x="0" y="0" width="4" height="4" rx="1"/><rect x="5" y="0" width="4" height="4" rx="1"/><rect x="10" y="0" width="4" height="4" rx="1"/><rect x="0" y="5" width="4" height="4" rx="1"/><rect x="5" y="5" width="4" height="4" rx="1"/><rect x="10" y="5" width="4" height="4" rx="1"/><rect x="0" y="10" width="4" height="4" rx="1"/><rect x="5" y="10" width="4" height="4" rx="1"/><rect x="10" y="10" width="4" height="4" rx="1"/></svg>Matrix<svg className="matrix-chevron" viewBox="0 0 8 12" aria-hidden="true"><path d="M6.5 1.5 2 6l4.5 4.5"/></svg></button>;
}
