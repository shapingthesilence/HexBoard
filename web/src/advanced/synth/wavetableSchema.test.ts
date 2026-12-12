import {attackId} from './wavetableAttack.ts';
import {sampleChecksum} from './wavetableAttack.ts';
import {describe, expect, it, vi} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {factoryAttackSamples, AttackEncoding} from './wavetableAttack.ts';
import {P, S, emptyMatrix, partialBase, wavetableParameters, effectiveWavetable, initialWavetable, option, optionValue, routeKey, routesUsed, sourceCount, validWavetable, wavetableFromUnknown, wavetableFromWords, wavetablePreset, wavetableWords, withRoute, wordCount, editCount, wavetableFormat, wavetableDefaultFx, defaultFilterGain, driveCurve, driveGain, driveMakeup, Warp, warpNames, subNames, driveNames, driveCustom, curveAt, curveStart, curveNodesOf, curveWordsOf, straightCurve, curveWords, warpShape, resonanceQ, resonanceFromLinear, defaultResonance, openResonance, modulatable as canModulate, parameterCount} from './wavetableSchema.ts';
import {factoryWavetablePresets} from './assets/factorySounds.ts';
import {wavetableCapacityUs, wavetableCost, filterOpen} from './wavetableBudget.ts';
import {defaultFx} from './schema.ts';
import {fxRoutePatch} from './fxRouting.ts';
import {frameSpectrum, warp} from './WavetableVisuals.tsx';
import {AdvancedSynthEditor} from './AdvancedSynthEditor.tsx';
import {WavetableSynthEditor} from './WavetableSynthEditor.tsx';
import {wavetableDraftKey} from './editorDraft.ts';

describe('wavetable patch', () => {
  it('round-trips the firmware word layout', () => {
    const patch = initialWavetable(); patch.routes[3] = {source: S.TiltX, destination: P.Width, depth: -20000};
    const words = wavetableWords(patch);
    expect(words).toHaveLength(wordCount);
    expect(words[editCount]).toBe(routeKey(S.Pressure, P.Frame));
    expect(words[editCount + 2 * 15]).toBe(routeKey(sourceCount, 0));
    expect(wavetableFromWords(words)).toEqual(patch);
  });
  it('matches firmware option rounding and route rules', () => {
    for (const id of [P.Unison, P.WarpMode, P.Resonator]) for (let c = 0; c < 4; ++c) expect(option(id, optionValue(id, c))).toBe(c);
    const bad = initialWavetable(); bad.routes[2] = {source: S.Velocity, destination: P.SubReserved, depth: 1};
    expect(validWavetable(bad)).toBe(false);
    bad.routes[2] = {source: S.Pressure, destination: P.WarpMode, depth: 1};
    expect(validWavetable(bad)).toBe(false);
    expect(() => wavetableFromUnknown({format: wavetableFormat, name: 'x', ...bad})).toThrow();
  });
  it('allocates, edits and clears sparse routes beyond the original sixteen slots', () => {
    let patch = initialWavetable();
    const first = withRoute(patch, P.Cutoff, S.Lfo2, 9000)!; patch = first.patch;
    expect(patch.routes[first.index]).toEqual({source: S.Lfo2, destination: P.Cutoff, depth: 9000});
    for (let i = 0; routesUsed(patch) < 16; ++i) patch = withRoute(patch, [P.Detune, P.Width, P.Noise, P.Sub, P.Resonance, P.KeyTrack, P.AmpAttack][i % 7], i % sourceCount, 100 + i)?.patch ?? patch;
    const before=wavetableCost(patch).us;
    const expanded=withRoute(patch, P.Level, S.Joystick, 1)!;
    expect(expanded.index).toBe(16);
    expect(wavetableCost(expanded.patch).us).toBe(before+8);
    expect(wavetableFromWords(wavetableWords(expanded.patch))).toEqual(expanded.patch);
    const cleared = withRoute(patch, P.Cutoff, S.Lfo2, 0)!;
    expect(cleared.patch.routes[first.index].source).toBe(sourceCount);
  });
  it('computes live values like the board', () => {
    const values = effectiveWavetable(initialWavetable(), [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(values[P.Frame]).toBeCloseTo((22000 + 26000) / 65535 + (26000 / 65536 - 26000 / 65535), 3);
  });
  it('keeps factory sounds valid and inside the measured budget', () => {
    for (const p of factoryWavetablePresets) { expect(validWavetable(p)).toBe(true); expect(wavetableCost(p).fits).toBe(true); }
    expect(new Set(factoryWavetablePresets.map(p => p.name)).size).toBe(factoryWavetablePresets.length);
  });
});

describe('wavetable DSP estimate', () => {
  it('charges a body only while its Mix can be heard, and no switched-off effect', () => {
    const body = initialWavetable(); body.parameters[P.Resonator] = optionValue(P.Resonator, 3); body.parameters[P.ResonatorMix] = 20000;
    const base = wavetableCost(initialWavetable()).us, withBody = wavetableCost(body).us;
    expect(withBody).toBeGreaterThan(base + 500);
    body.parameters[P.ResonatorMix] = 0; expect(wavetableCost(body).us).toBe(base);
    expect(wavetableCost(withRoute(body, P.ResonatorMix, S.Env1, 30000)!.patch).us).toBe(withBody);
    const effects = {...defaultFx(), order: [6, 2, 0, 0, 0, 0, 0, 0]}, on = wavetableCost({...initialWavetable(), effects}).us;
    const values = effects.values.map(row => [...row]); values[12][2] = 1 << (2 - 1);
    expect(wavetableCost({...initialWavetable(), effects: {...effects, values}}).us).toBe(on - 220);
  });
  it('reserves capacity for the default and combined workloads', () => {
    // November 4 hardware, 200 Hz expression with full bend: default 981 µs, combined 2,674 µs.
    // The December 7 recalibration charges each further unison copy 25% more,
    // so the three-copy default is reserved at 1,081 µs.
    expect(wavetableCost(initialWavetable()).us).toBeGreaterThan(975);
    expect(wavetableCost(initialWavetable()).us).toBeLessThan(1090);
    const combined = initialWavetable(); const set = (id: number, v: number) => { combined.parameters[id] = v; };
    set(P.Unison, optionValue(P.Unison, 4)); set(P.FrameSpread, 65535); set(P.WarpMode, optionValue(P.WarpMode, 4)); set(P.Brightness, 40000);
    set(P.Noise, 20000); set(P.Transient, 20000); set(P.Sub, 20000); set(P.Resonator, optionValue(P.Resonator, 2));
    const us = wavetableCost({...combined, effects: wavetableDefaultFx()}).us;
    expect(us).toBeGreaterThan(2200); expect(us).toBeLessThan(2873); expect(us).toBeLessThan(wavetableCapacityUs);
  });
  it('charges the stereo filter offset like the board and accepts it as a destination', () => {
    const p = initialWavetable(), base = wavetableCost(p).us;
    expect(p.parameters[P.FilterStereo]).toBe(32768);
    p.parameters[P.FilterStereo] = 40000; expect(wavetableCost(p).us).toBe(base + 24);
    const routed = withRoute(initialWavetable(), P.FilterStereo, S.Lfo1, 30000)!.patch;
    expect(validWavetable(routed)).toBe(true); expect(wavetableCost(routed).us).toBe(base + 24);
    const open = initialWavetable(); open.parameters[P.Resonance] = 0; expect(filterOpen(open)).toBe(true);
    open.parameters[P.FilterStereo] = 20000; expect(filterOpen(open)).toBe(false);
    expect(wavetableParameters[P.FilterStereo].describe(32768)).toBe('Centered');
    expect(wavetableParameters[P.FilterStereo].describe(65535)).toBe('R +1.00 oct');
    expect(wavetableParameters[P.FilterStereo].describe(0)).toBe('L +1.00 oct');
  });
  it('switches the filter off and charges drive like the board', () => {
    const p = initialWavetable(), base = wavetableCost(p).us;
    expect(filterOpen(p)).toBe(false);
    p.parameters[P.FilterBypass] = 65535;
    expect(filterOpen(p)).toBe(true); expect(wavetableCost(p).us).toBe(base - 85);
    const driven = initialWavetable(); driven.parameters[P.DriveMode] = optionValue(P.DriveMode, 1);
    expect(wavetableCost(driven).us).toBe(base + 239);
    driven.parameters[P.DriveMode] = optionValue(P.DriveMode, 3); expect(wavetableCost(driven).us).toBe(base + 292);
    expect(validWavetable(withRoute(driven, P.Drive, S.Pressure, 20000)!.patch)).toBe(true);
    expect(withRoute(driven, P.Drive, S.Pressure, 20000)!.patch.routes.some(r => r.destination === P.Drive)).toBe(true);
    for (const id of [P.DriveMode, P.FilterBypass]) { const bad = initialWavetable(); bad.routes[2] = {source: S.Pressure, destination: id, depth: 1}; expect(validWavetable(bad)).toBe(false); }
  });
  it('shapes drive like the board: unity slope, bounded, level-matched makeup', () => {
    expect(driveCurve(1, .01)).toBeCloseTo(.01, 4); expect(driveCurve(1, 1.5)).toBeCloseTo(1); expect(driveCurve(1, -9)).toBe(-1);
    expect(driveCurve(2, .5)).toBe(.5); expect(driveCurve(2, 3)).toBe(1);
    expect(driveCurve(3, 1.5)).toBeCloseTo(.5); expect(driveCurve(3, 3)).toBeCloseTo(-1);
    expect(driveGain(1)).toBe(16); expect(driveMakeup(1)).toBeCloseTo(.5);
  });
  it('treats a fully open, unmoving low-pass as bypassed', () => {
    const p = initialWavetable(); p.parameters[P.Resonance] = 0;
    expect(filterOpen(p)).toBe(true);
    expect(filterOpen(withRoute(p, P.Cutoff, S.Pressure, -1000)!.patch)).toBe(false);
  });
});

describe('wavetable previews', () => {
  it('follows the Basic Shapes spectrum and warp ranges', () => {
    expect(frameSpectrum(0).slice(0, 3)).toEqual([1, 0, 0]);
    expect(frameSpectrum(15)[2]).toBeCloseTo(4 / (3 * Math.PI));
    expect(warp(.25, Warp.Sync, 1)[0]).toBeCloseTo(2);
    expect(warp(.5, Warp.BendUp, 0)[0]).toBe(.5);
    // The curve warps move the phase to their curve at full amount and halfway there at half.
    expect(warp(.25, Warp.BendUp, 1)[0]).toBeCloseTo(1 - .75 ** 3);expect(warp(.25, Warp.BendDown, 1)[0]).toBeCloseTo(.25 ** 3);
    expect(warp(.25, Warp.Squeeze, 1)[0]).toBeCloseTo(4 * .25 ** 3);expect(warp(.75, Warp.Mirror, 1)[0]).toBeCloseTo(.5);expect(warp(.75, Warp.Mirror, .5)[0]).toBeCloseTo(.625);
    const drawn = curveWordsOf([{x: .5, y: 1, bend: 0}, {x: 1, y: 1, bend: 0}]);
    expect(warp(.25, Warp.Custom, 1, drawn)[0]).toBeCloseTo(.5);expect(warp(.75, Warp.Custom, 1, drawn)[0]).toBeCloseTo(1);expect(warp(.25, Warp.Custom, 1)[0]).toBe(.25);
    expect(frameSpectrum(15, 0).slice(0, 3)).toEqual([4 / Math.PI, 0, 0]); // Darkest: full-level fundamental only.
  });
  it('renders offline in signal-flow order and in the engine selector', () => {
    const html = renderToStaticMarkup(createElement(WavetableSynthEditor, {}));
    const order = ['Oscillator', 'Warp', 'Unison', 'Layers', 'Resonator', 'Drive', 'Filter', 'Amp', 'Output'].map(s => html.indexOf(`wt-stage-${s.toLowerCase()}`));
    expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]))).toBe(true);
    // Continuous meter/readout updates must not become screen-reader announcements.
    expect(html).toContain('<output aria-live="off"');
    expect(html).toContain('FX rack');expect(html).not.toContain('Motion sources');
    expect(renderToStaticMarkup(createElement(AdvancedSynthEditor, {engines: true}))).toContain('Wavetable');
    expect(wavetablePreset('x', initialWavetable()).format).toBe(wavetableFormat);
  });
});

it('retains the shared effects rack through wavetable preset export and reload',()=>{
 const p=wavetablePreset('Rack',initialWavetable());p.effects.order=[1,2,3,4,5];p.effects.values[0][0]=45678;
 const roundtrip=wavetableFromUnknown(JSON.parse(JSON.stringify(p)));
 expect(roundtrip.effects).toEqual(p.effects);
 expect(wavetableCost(roundtrip).us).toBeGreaterThan(wavetableCost(initialWavetable()).us+700);
});

it('starts wavetable sounds with the rack ensemble and refuses superseded files',()=>{
 const p=wavetablePreset('Default',initialWavetable());
 expect(p.effects.order).toEqual([6]);expect(p.effects.values[6]).toEqual([32768,52000,0,32768]);
 expect(()=>wavetableFromUnknown({...JSON.parse(JSON.stringify(p)),format:'hexboard.wavetable.v1'})).toThrow();
});

it('pins the estimate the board enforces (Advanced wavetable_budget_test.cpp)',()=>{
 const full=()=>{let e=defaultFx();e.order=[1,2,3,4,5,6];e.values[6][2]=1;for(const [id,source,depth] of [[0,3,3000],[20,6,12000],[13,7,10000],[4,8,5000],[25,3,9000]])e=fxRoutePatch(e,id,source,depth);return e;};
 const with_=(values:[number,number][])=>{const p=initialWavetable();for(const [id,v] of values)p.parameters[id]=v;return p;};
 const dense=with_([[P.Unison,optionValue(P.Unison,4)],[P.Brightness,34000],[P.WarpMode,optionValue(P.WarpMode,1)],[P.WarpAmount,24000],[P.Noise,12000],[P.Transient,12000],[P.Sub,24000],[P.Cutoff,45000],[P.Resonance,20000]]);
 const worst=with_([[P.Unison,optionValue(P.Unison,6)],[P.Brightness,40000],[P.WarpMode,optionValue(P.WarpMode,Warp.Sync)],[P.Noise,1],[P.Transient,1],[P.Sub,1],[P.Resonator,optionValue(P.Resonator,1)],[P.Resonance,1]]);
 expect([wavetableCost({...initialWavetable(),effects:defaultFx()}).us,wavetableCost({...initialWavetable(),effects:wavetableDefaultFx()}).us,wavetableCost({...initialWavetable(),effects:full()}).us,wavetableCost({...dense,effects:full()}).us,wavetableCost({...worst,effects:full()}).us]).toEqual([1081,1167,1902,3013,4201]);
 // Second oscillator: saw phase-modulating, and a heard sine.
 const pm={...dense,parameters:dense.parameters.map((v,i)=>i===P.Osc2Shape?optionValue(P.Osc2Shape,2):i===P.PhaseMod?30000:v)},heard={...dense,parameters:dense.parameters.map((v,i)=>i===P.Osc2Level?20000:v)};
 expect([wavetableCost({...pm,effects:full()}).us,wavetableCost({...heard,effects:full()}).us]).toEqual([3199,3093]);
});

describe('pitch, mono and second oscillator', () => {
  it('describes pitch offsets in cents while routes stay continuous', async () => {
    const {modulatable, wavetablePreset} = await import('./wavetableSchema.ts');
    expect(wavetableParameters[P.Coarse].describe(49152)).toBe('+1200¢');
    expect(wavetableParameters[P.Osc2Coarse].describe(32768)).toBe('0¢');
    for (const id of [P.Coarse, P.Fine, P.SubCoarse, P.SubFine, P.Osc2Level, P.Osc2Coarse, P.Osc2Fine, P.PhaseMod]) expect(modulatable(id)).toBe(true);
    expect(modulatable(P.Osc2Shape)).toBe(false);
    const sound = {...wavetablePreset('Mono', initialWavetable()), mono: {flags: 2, glideMs: 120}};
    expect(wavetableFromUnknown(JSON.parse(JSON.stringify(sound))).mono).toEqual({flags: 2, glideMs: 120});
  });
  it('shows position controls only when the waveform uses them', () => {
    const sound = wavetablePreset('Position', initialWavetable());
    vi.stubGlobal('localStorage', {getItem: (key:string)=>key==='hexboard.wavetable.draft.v8'?JSON.stringify(sound):null});
    try {
      for(const [shape, knob] of [[0,false],[65534,false],[65533,true]] as const){
        sound.parameters[P.Osc2Shape]=shape;
        const html=renderToStaticMarkup(createElement(WavetableSynthEditor,{}));
        expect(html).toContain('Wavetable · linked');
        expect(html).toContain('Wavetable · independent');
        expect(html.includes('data-mod-target="29"')).toBe(knob);
        expect(html.includes('aria-description="Osc 2 position: frame')).toBe(knob);
      }
    } finally { vi.unstubAllGlobals(); }
  });
  it.each([
    [P.Osc2Level, 'osc2', 'Osc 2', S.Pressure, 12000],
    [P.PhaseMod, 'osc2', 'Osc 2', S.TiltX, -12000],
    [P.Noise, 'layers', 'Attack &amp; noise', S.Pressure, 12000],
    [P.Transient, 'layers', 'Attack &amp; noise', S.Velocity, 12000],
    [P.Sub, 'sub', 'Sub', S.Pressure, 12000],
  ] as const)('keeps zero-base control %i visible when modulated', (id, stage, flow, source, depth) => {
    const patch = initialWavetable();
    for (const amount of [P.Osc2Level, P.PhaseMod, P.Noise, P.Transient, P.Sub]) patch.parameters[amount] = 0;
    const routed = withRoute(patch, id, source, depth)!.patch;
    const cleared = withRoute(routed, id, source, 0)!.patch;
    let draft = wavetablePreset('Zero base', routed);
    vi.stubGlobal('localStorage', {getItem: (key: string) => key === wavetableDraftKey ? JSON.stringify(draft) : null});
    try {
      for (const [current, active] of [[routed, true], [cleared, false]] as const) {
        draft = wavetablePreset('Zero base', current);
        const html = renderToStaticMarkup(createElement(WavetableSynthEditor, {}));
        const fieldset = html.match(new RegExp(`<fieldset id="wt-stage-${stage}"[^>]*>`))?.[0];
        const flowNode = html.match(new RegExp(`<div class="wt-flow-box wt-flow-source" data-source="${flow}"[^>]*>`))?.[0];
        expect(fieldset?.includes('data-active="true"')).toBe(active);
        expect(flowNode?.includes('data-active="true"')).toBe(active);
      }
    } finally { vi.unstubAllGlobals(); }
  });
  it('places Osc 2 after the oscillator with pitch controls', () => {
    const html = renderToStaticMarkup(createElement(WavetableSynthEditor, {}));
    expect(html).toContain('Current wavetable');
    expect([0,16383,32767,49151,65535,65534].map(word=>option(P.Osc2Shape,word))).toEqual([0,1,2,3,4,5]);
    expect(optionValue(P.Osc2Shape,5)).toBe(65534);
    expect(option(P.Osc2Shape,65533)).toBe(5);
    const independent=initialWavetable();
    independent.parameters[P.Osc2Shape]=65533;
    independent.parameters[P.Osc2Frame]=48000;
    independent.routes[4]={source:S.Lfo2,destination:P.Osc2Frame,depth:-18000};
    expect(wavetableFromWords(wavetableWords(independent))).toEqual(independent);
    expect(html.indexOf('wt-stage-osc2')).toBeGreaterThan(html.indexOf('wt-stage-oscillator'));
    expect(html.indexOf('wt-stage-osc2')).toBeLessThan(html.indexOf('wt-stage-warp'));
    for (const label of ['Osc 2 shape', 'Phase mod', 'Carrier ratio', 'Offset', 'Fine', 'Voice mode']) expect(html).toContain(label);
    for (const label of ['Pitch unit', 'Interval stack', 'Tuning steps']) expect(html).not.toContain(label);
  });
});


it('reserves spectral crossfades for warp sweeps and manual edits at full brightness',()=>{
 const p=initialWavetable();p.parameters[P.WarpMode]=optionValue(P.WarpMode,Warp.Sync);
 expect(wavetableCost(p).us).toBe(1550);
 p.routes[2]={source:5,destination:P.WarpAmount,depth:65536};expect(wavetableCost(p).us).toBe(1550);
 // Every curve warp, the drawn one included, costs the same; a drawn drive costs what Fold does.
 for(const mode of [Warp.BendUp,Warp.BendDown,Warp.Squeeze,Warp.Mirror,Warp.Custom]){p.parameters[P.WarpMode]=optionValue(P.WarpMode,mode);expect(wavetableCost(p).us).toBe(1470);}
 const driven=initialWavetable();driven.parameters[P.DriveMode]=optionValue(P.DriveMode,driveCustom);expect(wavetableCost(driven).us).toBe(1081+292);
 // The sub is charged by shape: sine and triangle alike, the saw a little more, the square most.
 const bass=initialWavetable();bass.parameters[P.Sub]=30000;
 expect([0,1,3,2].map(shape=>{bass.parameters[P.SubShape]=optionValue(P.SubShape,shape);return wavetableCost(bass).us-1081;})).toEqual([27,27,42,80]);
});

/** Formats before v11 stored a unit per pitched layer; Ratio was 21845. */
const ratioUnits = (parameters: number[]) => { const p = [...parameters]; for (const id of [P.CarrierReserved, P.SubReserved, P.Osc2Reserved, ...[0, 1, 2, 3].map(partialBase)]) p[id] = 21845; return p; };
it('recalls v10 interval units and stacks as ratio + cents', () => {
  const sound = wavetablePreset('Units', initialWavetable()), old = {...JSON.parse(JSON.stringify(sound)), format: 'hexboard.wavetable.v10', parameters: ratioUnits(sound.parameters).slice(0, 102)};
  const w = old.parameters as number[];
  w[P.CarrierReserved] = 65535; w[P.Coarse] = 0;                                         // -2 periods
  w[P.SubReserved] = 0; w[P.SubCoarse] = 40000;                                           // cents; 1/2 ignored
  w[P.Osc2Reserved] = 43690; w[P.Osc2Coarse] = 32768 + 7 * 1024;                          // +7 steps
  w[partialBase(1)] = 21845;                                                              // ratio kept
  w[P.UnisonMode] = 65535; w[P.FilterGain] = 21845; w[P.UnisonReserved2] = 40000; w[P.UnisonReserved3] = 3; w[P.UnisonReserved4] = 2;
  old.routes[4] = {source: S.Lfo1, destination: P.UnisonReserved2, depth: 2000};
  const recalled = wavetableFromUnknown(old), r = recalled.parameters;
  expect(recalled.format).toBe(wavetableFormat);
  expect([r[P.CarrierRatioNum], r[P.CarrierRatioDen], r[P.Coarse]]).toEqual([1, 4, 32768]);
  expect([r[P.SubRatioNum], r[P.SubRatioDen], r[P.SubCoarse]]).toEqual([1, 1, 40000]);
  expect([r[P.Osc2RatioNum], r[P.Osc2RatioDen]]).toEqual([1, 1]);
  expect(wavetableParameters[P.Osc2Coarse].describe(r[P.Osc2Coarse])).toBe('+700¢');
  expect([r[P.Partial2Num], r[P.Partial2Den]]).toEqual([689, 250]);
  expect(option(P.UnisonMode, r[P.UnisonMode])).toBe(0);
  expect(recalled.routes[4]).toEqual({source: sourceCount, destination: 0, depth: 0});
  w[P.UnisonMode] = 32767;
  expect(option(P.UnisonMode, wavetableFromUnknown(old).parameters[P.UnisonMode])).toBe(1);
  // The current format keeps reserved words at zero.
  expect(() => wavetableFromUnknown({...JSON.parse(JSON.stringify(sound)), parameters: ratioUnits(sound.parameters)})).toThrow();
});

it('upgrades v8 presets while preserving the sound and saves explicit zero controls', () => {
  // A plain sound with a mono default attack: what a v8 file could hold.
  // Sounds from before the matrix load with straight curves.
  const plain = wavetableFromUnknown(JSON.parse(JSON.stringify(wavetablePreset('Grain Keys', {...initialWavetable(), ...emptyMatrix()}))));
  const factory = {...plain, attack: factoryAttackSamples.find(a => a.encoding === AttackEncoding.Mono32)!, parameters: plain.parameters.map((v, i) => i === P.TransientShape ? optionValue(P.TransientShape, 3) : v)};
  const attack = {name:factory.attack!.name,frames:factory.attack!.frames.filter((_,i)=>!(i&1))};
  const crc = sampleChecksum(attack.frames), parameters = [...factory.parameters];
  parameters[P.AttackFrames] = attack.frames.length;
  parameters[P.AttackCrcLow] = crc & 65535;
  parameters[P.AttackCrcHigh] = crc >>> 16;
  const sound = {...factory,attack,parameters};
  // The stored resonance was linear from Q 0.5: 6000 is the Q today's default holds.
  const legacy = {...sound, format: 'hexboard.wavetable.v8', parameters: ratioUnits(sound.parameters).slice(0, 100).map((v, i) => i === P.Resonance ? 6000 : v)};
  // The attack comes back with its asset identity.
  expect(wavetableFromUnknown(JSON.parse(JSON.stringify(legacy)))).toEqual({...sound, attack: {...attack, id: attackId(attack)}});
  const migrated = wavetableFromUnknown(legacy);
  migrated.parameters[P.Osc1Level] = 0;
  migrated.parameters[P.AmpVelocity] = 0;
  expect(wavetableFromUnknown(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated);
  expect(wavetableFromWords(wavetableWords(migrated)).parameters.slice(100, 102)).toEqual([0, 0]);
});
it('recalls v12 sounds with their fixed bell and bright shelf as they sounded', () => {
  const sound = wavetablePreset('Shelf', initialWavetable());
  // v12 chose among seven filters: the bell was the third (two sixths of the scale), the bright shelf the sixth.
  const old = (word: number) => { const copy = {...JSON.parse(JSON.stringify(sound)), format: 'hexboard.wavetable.v12'}; copy.parameters = copy.parameters.slice(0, 102); copy.parameters[P.FilterMode] = word; copy.parameters[P.FilterGain] = 0; delete copy.effects; return wavetableFromUnknown(copy).parameters; };
  const bell = old(21845), shelf = old(54612), high = old(65535), band = old(32767);
  expect([option(P.FilterMode, bell[P.FilterMode]), bell[P.FilterGain]]).toEqual([4, defaultFilterGain]);
  expect(wavetableParameters[P.FilterGain].describe(bell[P.FilterGain])).toBe('+9.5 dB');
  // The bright shelf turned the lows down 12 dB: a low shelf at -12 dB.
  expect([option(P.FilterMode, shelf[P.FilterMode]), wavetableParameters[P.FilterGain].describe(shelf[P.FilterGain])]).toEqual([7, '−12.0 dB']);
  expect([option(P.FilterMode, high[P.FilterMode]), option(P.FilterMode, band[P.FilterMode])]).toEqual([2, 1]);
  // A current sound keeps the words it has, and new sounds start with the bell's former amount.
  const now = wavetablePreset('Now', initialWavetable()); now.parameters[P.FilterMode] = optionValue(P.FilterMode, 6); now.parameters[P.FilterGain] = 12345;
  expect(wavetableFromUnknown(JSON.parse(JSON.stringify(now))).parameters[P.FilterGain]).toBe(12345);
  expect(initialWavetable().parameters[P.FilterGain]).toBe(defaultFilterGain);
  expect(wavetableParameters[P.FilterGain].describe(32768)).toBe('0.0 dB');
});
it('counts the FX rack as its own stage of the DSP estimate', () => {
  const dry = wavetablePreset('Dry', {...initialWavetable(), effects: defaultFx()}), wet = {...dry, effects: {...defaultFx(), order: [2, 7]}};
  expect(wavetableCost(dry).stages.fx).toBe(0);
  expect(wavetableCost(wet).stages.fx).toBe(290);expect(wavetableCost(wet).stages.output).toBe(0);
  expect(wavetableCost(wet).us - wavetableCost(dry).us).toBe(290);
  // The Bitcrusher is charged what the EQ is.
  expect(wavetableCost({...dry, effects: {...defaultFx(), order: [8]}}).stages.fx).toBe(60);
});
it('recalls v13 sounds: Fold and Poly warps come back off, other choices and the resonance keep their meaning', () => {
  const sound = wavetablePreset('Warped', initialWavetable());
  const old = (fields: Record<number, number>) => { const copy = {...JSON.parse(JSON.stringify(sound)), format: 'hexboard.wavetable.v13'}; copy.parameters = copy.parameters.slice(0, 102); copy.parameters[P.Resonance] = 6000; for (const [id, v] of Object.entries(fields)) copy.parameters[Number(id)] = v; return wavetableFromUnknown(copy).parameters; };
  // v13 warp words: Off 0, Fold 16383, Poly 32767, Duty 49151, Sync 65535.
  expect([0, 16383, 32767, 49151, 65535].map(word => warpNames[option(P.WarpMode, old({[P.WarpMode]: word})[P.WarpMode])])).toEqual(['Off', 'Off', 'Off', 'PWM', 'Sync']);
  expect([0, 65535].map(word => subNames[option(P.SubShape, old({[P.SubShape]: word})[P.SubShape])])).toEqual(['Sine', 'Triangle']);
  expect([0, 21845, 43690, 65535].map(word => driveNames[option(P.DriveMode, old({[P.DriveMode]: word})[P.DriveMode])])).toEqual(['Off', 'Soft', 'Hard', 'Fold']);
  const recalled = old({[P.WarpMode]: 16383, [P.WarpAmount]: 30000});
  expect(recalled).toHaveLength(parameterCount);expect(recalled[P.WarpAmount]).toBe(30000);expect(recalled[P.Resonance]).toBe(defaultResonance);
  expect(recalled.slice(P.WarpCurve, P.WarpCurve + curveWords)).toEqual(straightCurve());expect(recalled.slice(P.DriveCurve, P.DriveCurve + curveWords)).toEqual(straightCurve());
  // It plays its whole attack recording, forward.
  expect(recalled.slice(P.AttackStart)).toEqual([0, 65535, 0, 0, 0, 0]);
  // Resonance: Q 0.3 to 8, with the old lowest (0.5) a sixth of the way up; an open low-pass at or below it is bypassed.
  expect(resonanceQ(0)).toBeCloseTo(.3);expect(resonanceQ(65535)).toBeCloseTo(8, 3);expect(resonanceQ(resonanceFromLinear(0))).toBeCloseTo(.5, 3);expect(resonanceQ(resonanceFromLinear(65535))).toBeCloseTo(8, 3);
  const open = initialWavetable();open.parameters[P.Resonance] = openResonance - 1;expect(filterOpen(open)).toBe(true);open.parameters[P.Resonance] = openResonance;expect(filterOpen(open)).toBe(false);
  expect(wavetableParameters[P.Resonance].describe(defaultResonance)).toBe('Q 1.19');
  // A current sound keeps the words it has.
  const now = wavetablePreset('Now', initialWavetable());now.parameters[P.WarpMode] = optionValue(P.WarpMode, Warp.Mirror);now.parameters[P.SubShape] = optionValue(P.SubShape, 3);
  expect(wavetableFromUnknown(JSON.parse(JSON.stringify(now))).parameters).toEqual(now.parameters);
});
it('reads drawn curves the way the board does', () => {
  const straight = straightCurve();
  for (const x of [0, .3, 1]) expect(curveAt(straight, x)).toBeCloseTo(x);
  const nodes = [{x: .25, y: .8, bend: 0}, {x: .6, y: .2, bend: -.5}, {x: 1, y: 1, bend: .5}], words = curveWordsOf(nodes);
  expect(words).toHaveLength(curveWords);expect(words[0]).toBe(3);
  curveNodesOf(words).forEach((n, i) => { expect(n.x).toBeCloseTo(nodes[i].x, 4);expect(n.y).toBeCloseTo(nodes[i].y, 4);expect(n.bend).toBeCloseTo(nodes[i].bend, 3); });
  expect(curveAt(words, .125)).toBeCloseTo(.4);expect(curveAt(words, .25)).toBeCloseTo(.8);expect(curveAt(words, .6)).toBeCloseTo(.2);expect(curveAt(words, 1)).toBeCloseTo(1);
  // A fast bend is past halfway at the middle of its stretch; a slow one is short of it.
  expect(curveAt(words, .425)).toBeLessThan(.5);expect(curveAt(words, .8)).toBeLessThan(.6);
  // The last point always ends the curve at the right edge, and points are kept left to right.
  expect(curveNodesOf(curveWordsOf([{x: .9, y: .5, bend: 0}, {x: .4, y: 1, bend: 0}])).map(n => n.x)).toEqual([expect.closeTo(.4, 4), 1]);
  expect(warpShape(Warp.Custom, .125, words)).toBeCloseTo(.4);
  // A drawn drive is mirrored for the negative half and level beyond full scale.
  // The start moves up the left edge; curves from before it could start at zero.
  const raised = curveWordsOf(nodes, .5);
  expect(curveStart(words)).toBe(0);expect(curveStart(raised)).toBeCloseTo(.5, 3);expect(curveNodesOf(raised)).toEqual(curveNodesOf(words));
  expect(curveAt(raised, 0)).toBeCloseTo(.5, 3);expect(curveAt(raised, .125)).toBeCloseTo(.65, 3);expect(curveAt(raised, .6)).toBeCloseTo(.2);
  const sound = initialWavetable();sound.curves[0] = raised;expect(validWavetable(sound)).toBe(true);expect(wavetableFromWords(wavetableWords(sound)).curves[0]).toEqual(raised);
  sound.parameters.splice(P.DriveCurve, raised.length, ...raised);expect(validWavetable(sound)).toBe(false);
  const fold = curveWordsOf([{x: .5, y: 1, bend: 0}, {x: 1, y: 0, bend: 0}]);
  expect(driveCurve(driveCustom, .25, fold)).toBeCloseTo(.5);expect(driveCurve(driveCustom, -.25, fold)).toBeCloseTo(-.5);expect(driveCurve(driveCustom, 3, fold)).toBeCloseTo(0);
  for (let id = P.WarpCurve; id < parameterCount; ++id) expect(canModulate(id)).toBe(false);
  const bad = initialWavetable();bad.parameters[P.DriveCurve] = 0;expect(validWavetable(bad)).toBe(false);bad.parameters[P.DriveCurve] = 9;expect(validWavetable(bad)).toBe(false);
});
