import {describe, expect, it} from 'vitest';
import {P, S, curveAt, curveWordsOf, curveBase, emptyMatrix, initialWavetable, matrixBase, modifierScale, modifierUnity, sourceCount, unusedModifier, validWavetable,
  wavetableFromUnknown, wavetableFromWords, wavetablePreset, wavetableWords, withRoute, type WavetablePatch} from './wavetableSchema.ts';
import {wavetableCost} from './wavetableBudget.ts';
import {defaultFx} from './schema.ts';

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
  it('scales a route like the firmware', () => {
    const plain = initialWavetable();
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
  it('reads earlier sounds with an empty matrix and keeps it in v15', () => {
    const preset = wavetablePreset('Matrix', withMatrix());
    expect(preset.format).toBe('hexboard.wavetable.v15');
    expect(wavetableFromUnknown(JSON.parse(JSON.stringify(preset)))).toEqual(preset);
    const {modifiers: _m, curves: _c, ...v14} = {...JSON.parse(JSON.stringify(wavetablePreset('Old', initialWavetable()))), format: 'hexboard.wavetable.v14'};
    const read = wavetableFromUnknown(v14);
    expect({modifiers: read.modifiers, curves: read.curves}).toEqual(emptyMatrix());
    expect(() => wavetableFromUnknown({...preset, modifiers: preset.modifiers.slice(1)})).toThrow();
  });
});
