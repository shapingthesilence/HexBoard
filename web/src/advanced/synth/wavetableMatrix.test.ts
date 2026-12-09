import {describe, expect, it} from 'vitest';
import {P, S, curveAt, curveWordsOf, curveBase, editCount, emptyMatrix, initialWavetable, matrixBase, modifierKey, modifierScale, modifierUnity, pruneModifiers,
  bakedWavetable, rackConnection, rackConnectionOf, rackConnectionTarget, rackInputTarget, routeActive, sourceCount, unusedModifier, validWavetable,
  wavetableFromUnknown, wavetableFromWords, wavetablePreset, wavetableWords, withBypass, withRoute, routeKey, curvedSource, modifiersCharged, wavetableRouteUs, type WavetablePatch} from './wavetableSchema.ts';
import {wavetableCost} from './wavetableBudget.ts';
import {defaultFx, fxSourceCount} from './schema.ts';
import {fxRoutePatch} from './fxRouting.ts';
import {bakedSound} from './presetLibrary.ts';

// Mirrors Advanced tests/advanced_patch_test.cpp wavetableMatrix() and the
// matrix case in tests/wavetable_budget_test.cpp.
const withMatrix = (): WavetablePatch => {
  const p = initialWavetable();
  p.routes[1] = {source: S.Velocity, destination: P.Cutoff, depth: 30000};
  p.modifiers[1] = {route: 1, source: S.Pressure, curve: 1, depth: -12000};
  p.modifiers[5] = {route: 0, source: S.Lfo1, curve: 0, depth: modifierUnity};
  p.curves[0] = curveWordsOf([{x: 20000 / 65535, y: 50000 / 65535, bend: 0}, {x: 1, y: 1, bend: 0}]);
  return p;
};

describe('Wavetable modulation matrix', () => {
  // Mirrors advanced_patch_test.cpp and wavetable_budget_test.cpp (schema 18).
  it('reads a route through a matrix curve, carried in its key', () => {
    const p = withMatrix();p.routes[1] = {...p.routes[1], curve: 2};
    const words = wavetableWords(p);
    expect(words[editCount + 2]).toBe(routeKey(S.Velocity, P.Cutoff, false, 2));
    expect(routeKey(S.Velocity, P.Cutoff, true, 2)).toBe(S.Velocity << 8 | P.Cutoff | 1 << 12 | 2 << 13);
    expect(wavetableFromWords(words)).toEqual(p);
    expect(validWavetable({...p, routes: p.routes.map((r, i) => i === 1 ? {...r, curve: 5} : r)})).toBe(false);
    // A depth edit keeps the curve; removing the route clears it.
    expect(withRoute(p, P.Cutoff, S.Velocity, 12000)!.patch.routes[1].curve).toBe(2);
    expect(withRoute(p, P.Cutoff, S.Velocity, 0)!.patch.routes[1].curve).toBeUndefined();
    // Charged one route more, and nothing while bypassed.
    expect(modifiersCharged(p) - modifiersCharged(withMatrix())).toBe(1);
    const bypass = (q: WavetablePatch) => ({...q, routes: q.routes.map((r, k) => k === 1 ? {...r, bypassed: true} : r)});
    expect(wavetableCost(p).us - wavetableCost(withMatrix()).us).toBe(wavetableRouteUs);
    expect(wavetableCost(bypass(p)).us).toBe(wavetableCost(bypass(withMatrix())).us);
    // The curve keeps a bipolar source's sign.
    expect(curvedSource(p, 0, -.4)).toBe(-.4);
    expect(curvedSource(p, 1, -.5)).toBeCloseTo(-curveAt(p.curves[0], .5), 6);
  });
  it('carries modifiers and curves as edit words after the Mod settings', () => {
    const p = withMatrix(), words = wavetableWords(p);
    expect(validWavetable(p)).toBe(true);
    expect(words[matrixBase + 2]).toBe(1 | S.Pressure << 6 | 1 << 10);
    expect(words[matrixBase + 3]).toBe(32768 - 12000);
    expect(words[matrixBase]).toBe(sourceCount << 6);
    expect(words[matrixBase + 1]).toBe(32768);
    expect(words[curveBase]).toBe(2);
    expect(wavetableFromWords(words)).toEqual(p);
  });
  it('needs each modifier on a route in use, and clears them with the route', () => {
    const p = withMatrix();
    expect(validWavetable({...p, routes: p.routes.map((r, i) => i === 1 ? {...r, depth: 0} : r)})).toBe(false);
    expect(validWavetable({...p, modifiers: p.modifiers.map((m, i) => i === 3 ? {...unusedModifier(), depth: 5} : m)})).toBe(false);
    expect(validWavetable({...p, curves: p.curves.map((c, i) => i === 2 ? [0, ...c.slice(1)] : c)})).toBe(false);
    const cleared = withRoute(p, P.Cutoff, S.Velocity, 0)!.patch;
    expect(cleared.modifiers[1]).toEqual(unusedModifier());
    expect(cleared.modifiers[5].source).toBe(S.Lfo1);
    expect(validWavetable(cleared)).toBe(true);
    expect(withRoute(p, P.Cutoff, S.Velocity, -500)!.patch.modifiers[1].source).toBe(S.Pressure);
  });
  it('starts a new sound with the four preset curves, like the firmware', () => {
    const fresh = initialWavetable();
    expect(fresh.curves.map(c => c.slice(0, 1 + 3 * c[0]))).toEqual([[1, 65535, 65535, 55705], [1, 65535, 65535, 9831],
      [2, 32768, 32768, 52428, 65535, 65535, 13108], [3, 29491, 0, 32768, 36044, 65535, 32768, 65535, 65535, 32768]]);
    expect(validWavetable(fresh)).toBe(true);
  });
  it('scales a route like the firmware', () => {
    const plain = {...initialWavetable(), ...emptyMatrix()};
    for (const x of [0, .3, 1, -.6]) {
      expect(modifierScale(plain, {route: 0, source: S.Velocity, curve: 0, depth: 0}, x)).toBe(1);
      expect(modifierScale(plain, {route: 0, source: S.Velocity, curve: 0, depth: modifierUnity}, x)).toBeCloseTo(x, 6);
      expect(modifierScale(plain, {route: 0, source: S.Velocity, curve: 0, depth: -modifierUnity}, x)).toBeCloseTo(1 - x, 6);
      expect(modifierScale(plain, {route: 0, source: S.Velocity, curve: 1, depth: 16383}, x)).toBe(modifierScale(plain, {route: 0, source: S.Velocity, curve: 0, depth: 16383}, x));
    }
    const p = withMatrix(), up = modifierScale(p, {route: 0, source: S.TiltX, curve: 1, depth: modifierUnity}, .5);
    expect(up).toBeCloseTo(curveAt(p.curves[0], .5), 6);
    expect(modifierScale(p, {route: 0, source: S.TiltX, curve: 1, depth: modifierUnity}, -.5)).toBeCloseTo(-up, 6);
  });
  it('charges a modifier like a route, twice through a curve', () => {
    const p = initialWavetable();
    p.modifiers[0] = {route: 0, source: S.Velocity, curve: 0, depth: 9000};
    p.modifiers[1] = {route: 0, source: S.TiltX, curve: 2, depth: -4000};
    p.modifiers[2] = {route: 9, source: S.Pedal, curve: 0, depth: 30000};  // No route there: not charged.
    expect(wavetableCost({...p, effects: defaultFx()}).us).toBe(1081 + 3 * 8);
  });
  it('keeps a bypassed route\'s depth and modifiers, on the board too', () => {
    const p = withMatrix(), off = withBypass(p, P.Cutoff, S.Velocity, true)!.patch;
    expect(off.routes[1]).toEqual({source: S.Velocity, destination: P.Cutoff, depth: 30000, bypassed: true});
    expect(routeActive(off.routes[1])).toBe(false);
    expect(off.modifiers[1].source).toBe(S.Pressure);
    expect(validWavetable(off)).toBe(true);
    const words = wavetableWords(off);
    expect(words[editCount + 2]).toBe(S.Velocity << 8 | P.Cutoff | 1 << 12);
    expect(wavetableFromWords(words)).toEqual(off);
    // A depth edit keeps the bypass; bringing it back restores it whole.
    expect(withRoute(off, P.Cutoff, S.Velocity, 12000)!.patch.routes[1]).toEqual({source: S.Velocity, destination: P.Cutoff, depth: 12000, bypassed: true});
    expect(withBypass(off, P.Cutoff, S.Velocity, false)!.patch).toEqual(p);
    expect(pruneModifiers(off).modifiers).toEqual(off.modifiers);
    // It moves nothing and costs nothing, and neither do its modifiers.
    expect(wavetableCost({...off, effects: defaultFx()}).us).toBe(wavetableCost({...p, routes: p.routes.map((r, i) => i === 1 ? {...r, depth: 0, source: sourceCount, destination: 0} : r), modifiers: p.modifiers.map((m, i) => i === 1 ? unusedModifier() : m), effects: defaultFx()}).us);
    expect(validWavetable({...p, routes: p.routes.map((r, i) => i === 5 ? {...r, bypassed: true} : r)})).toBe(false);
  });
  it('lets a modifier scale an FX connection from a global source', () => {
    const cutoff = rackConnectionOf(20, 7);  // Filter cutoff, joystick.
    expect(cutoff).toBe(rackConnection + 11 * fxSourceCount + 3);
    expect(rackConnectionTarget(cutoff)).toEqual({parameter: 20, source: 7});
    const p = withMatrix();
    p.modifiers[3] = {route: cutoff, source: S.Pedal, curve: 1, depth: -3000};
    expect(validWavetable(p)).toBe(true);
    const words = wavetableWords(p);
    expect(words[matrixBase + 6]).toBe(modifierKey(p.modifiers[3]));
    expect(words[matrixBase + 6]).toBe((cutoff & 63) | S.Pedal << 6 | 1 << 10 | (cutoff >> 6) << 13);
    expect(wavetableFromWords(words)).toEqual(p);
    for (const source of [S.TiltX, S.TiltY, S.Lfo1, S.Joystick, S.Pedal, S.Spring, S.Lfo2]) expect(validWavetable({...p, modifiers: p.modifiers.map((m, i) => i === 3 ? {...m, source} : m)})).toBe(true);
    for (const source of [S.Velocity, S.Pressure, S.Env1, S.Env2, S.KeyTracking]) expect(validWavetable({...p, modifiers: p.modifiers.map((m, i) => i === 3 ? {...m, source} : m)})).toBe(false);
    // Input gain runs in each voice and takes any source, charged like a route.
    for (const source of [S.Velocity, S.Pressure, S.Env2, S.KeyTracking]) expect(validWavetable({...p, modifiers: p.modifiers.map((m, i) => i === 3 ? {...m, source, route: rackConnection + rackInputTarget * fxSourceCount + 2} : m)})).toBe(true);
    {const gained = fxRoutePatch(defaultFx(), 32, 6, 12000), g = {...initialWavetable()};
     g.modifiers[0] = {route: rackConnectionOf(32, 6), source: S.Velocity, curve: 1, depth: 9000};
     expect(wavetableCost({...g, effects: gained}).us).toBe(wavetableCost({...initialWavetable(), effects: gained}).us + 2 * 8);}
    // Clearing the voice route that shares its low bits leaves it.
    expect(withRoute(p, P.Cutoff, S.Velocity, 0)!.patch.modifiers[3]).toEqual(p.modifiers[3]);
    // Charged 1 µs (2 through a curve) only while its connection has a depth.
    const base = {...initialWavetable()}, modified = {...base, modifiers: base.modifiers.map((m, i) => i === 0 ? {route: cutoff, source: S.Pedal, curve: 0, depth: 9000} : i === 1 ? {route: cutoff, source: S.TiltX, curve: 1, depth: 9000} : m)};
    const routed = fxRoutePatch(defaultFx(), 20, 7, 12000);
    expect(wavetableCost({...modified, effects: defaultFx()}).us).toBe(wavetableCost({...base, effects: defaultFx()}).us);
    expect(wavetableCost({...modified, effects: routed}).us).toBe(wavetableCost({...base, effects: routed}).us + 3);
  });
  it('saves a sound as it plays: bypass is left out', () => {
    const p = withMatrix(), cutoff = rackConnectionOf(20, 7), pedal = rackConnectionOf(24, 8);
    p.modifiers[3] = {route: cutoff, source: S.Pedal, curve: 0, depth: 4000};
    p.modifiers[4] = {route: pedal, source: S.TiltX, curve: 0, depth: 4000};
    const preset = {...wavetablePreset('Baked', withBypass(p, P.Cutoff, S.Velocity, true)!.patch), effects: fxRoutePatch(defaultFx(), 24, 8, 9000),
      bypassed: {'fx:20:7': 12000, [`p:${P.Sub}`]: 30000}};
    const baked = bakedWavetable(preset);
    expect(baked.routes.some(r => r.destination === P.Cutoff && r.source === S.Velocity)).toBe(false);
    expect(baked.modifiers[1]).toEqual(unusedModifier());  // On the bypassed route.
    expect(baked.modifiers[3]).toEqual(unusedModifier());  // On the bypassed FX connection.
    expect(baked.modifiers[4].route).toBe(pedal);
    expect(baked.modifiers[5].source).toBe(S.Lfo1);
    expect('bypassed' in baked).toBe(false);
    expect(validWavetable(baked)).toBe(true);
    expect(bakedSound(preset)).toEqual(baked);
    expect(bakedWavetable(baked)).toEqual(baked);
  });
  it('turns an earlier bypass record into bypassed routes', () => {
    const p = withMatrix(), old = {...JSON.parse(JSON.stringify(wavetablePreset('Old', {...p, modifiers: emptyMatrix().modifiers}))), format: 'hexboard.wavetable.v14',
      routes: p.routes.map((r, i) => i === 1 ? {source: sourceCount, destination: 0, depth: 0} : r), bypassed: {[`m:${P.Cutoff}:${S.Velocity}`]: 30000, [`fx:20:7`]: 9000}};
    delete old.modifiers; delete old.curves;
    const read = wavetableFromUnknown(old);
    expect(read.routes.find(r => r.destination === P.Cutoff && r.source === S.Velocity)).toEqual({source: S.Velocity, destination: P.Cutoff, depth: 30000, bypassed: true});
    expect(read.bypassed).toEqual({'fx:20:7': 9000});
  });
  it('reads earlier sounds with an empty matrix and keeps it from v15', () => {
    const preset = wavetablePreset('Matrix', withMatrix());
    expect(preset.format).toBe('hexboard.wavetable.v16');
    expect(wavetableFromUnknown(JSON.parse(JSON.stringify(preset)))).toEqual(preset);
    const {modifiers: _m, curves: _c, ...v14} = {...JSON.parse(JSON.stringify(wavetablePreset('Old', initialWavetable()))), format: 'hexboard.wavetable.v14'};
    const read = wavetableFromUnknown(v14);
    expect({modifiers: read.modifiers, curves: read.curves}).toEqual(emptyMatrix());
    expect(() => wavetableFromUnknown({...preset, modifiers: preset.modifiers.slice(1)})).toThrow();
  });
});
