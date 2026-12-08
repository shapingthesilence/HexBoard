import {attackEncoding,AttackEncoding} from './wavetableAttack.ts';
import {effectDspCost} from './dspBudget.ts';
import {fxRoutingUsage} from './fxRouting.ts';
import {fxBypassed, type FxRack} from './schema.ts';
import {P, S, Warp, openResonance, option, legacyRouteCount, routesUsed, modifiersCharged, rackModifiersUs, routeActive, unusedModifier, wavetableCapacityUs, wavetableFixedControlUs, wavetableRouteUs, sourceCount, type WavetablePatch} from './wavetableSchema.ts';
// DSP estimate for eight held voices plus two tails. Advanced enforces the
// same model in src/synth/wavetable_budget.h; both suites pin common fixtures.
// Stereo bodies measured 212.5 / 359 added cycles per voice-sample (four modes /
// dual-bank crossfade) before they cached their tuning; the December 7
// recalibration reserves 200 / 335. Rack costs use the shared model.
export {wavetableCapacityUs};
const usPerCycle = 2.56 * 1.036;
export type WavetableStage = 'oscillator' | 'osc2' | 'warp' | 'unison' | 'layers' | 'sub' | 'resonator' | 'drive' | 'filter' | 'amp' | 'fx' | 'output';
export interface WavetableCost {us: number; stages: Record<WavetableStage, number>; fits: boolean}
const routed = (p: WavetablePatch, id: number) => p.routes.some(r => routeActive(r) && r.destination === id);
export const wavetableAmountActive = (p: WavetablePatch, id: number) => p.parameters[id] > 0 || routed(p, id);
/** True when the filter is bypassed: switched off, or an open low-pass with no resonance or movement. */
export function filterOpen(p: WavetablePatch) {
  return option(P.FilterBypass, p.parameters[P.FilterBypass]) === 1 || option(P.FilterMode, p.parameters[P.FilterMode]) === 0 && p.parameters[P.Cutoff] >= 65470 && p.parameters[P.Resonance] < openResonance &&
    p.parameters[P.KeyTrack] === 0 && p.parameters[P.FilterStereo] === 32768 && ![P.Cutoff, P.Resonance, P.KeyTrack, P.FilterStereo].some(id => routed(p, id));
}
export function wavetableCost(p: WavetablePatch & {effects?: FxRack}): WavetableCost {
  const copies = option(P.Unison, p.parameters[P.Unison]) + 1, warp = option(P.WarpMode, p.parameters[P.WarpMode]);
  // Warp sweeps cross spectral levels at full Brightness too, including live knob edits.
  const blend = p.parameters[P.Brightness] < 65470 || routed(p, P.Brightness) || warp !== 0;
  // A body at Mix 0 is skipped unless something moves its Mix.
  const resonator = wavetableAmountActive(p, P.ResonatorMix) ? option(P.Resonator, p.parameters[P.Resonator]) : 0;
  const stereoAttack=option(P.TransientShape,p.parameters[P.TransientShape])===3&&attackEncoding(p.parameters[P.AttackFrames])===AttackEncoding.Stereo32;
  const cycles = {
    oscillator: 20 + (blend ? 82 : 52),  // Copy cost includes the per-sample pitch ramp.
    // Each further copy: December 7 measurements of the default sounds ran 21-25%
    // over the first copy's rate on the five- and seven-copy sounds.
    unison: (copies - 1) * (blend ? 103 : 65),
    intervals: option(P.UnisonMode,p.parameters[P.UnisonMode]) ? copies*4 : 0,
    warp: warp === 0 ? 0 : copies * (warp === Warp.Sync ? 17 : 12),
    warpControl: warp === Warp.Sync ? 20 : warp === Warp.Pwm ? 40 : warp ? 5 : 0,
    layers: (wavetableAmountActive(p, P.Noise) ? 8 : 0) + (wavetableAmountActive(p, P.Transient) ? 24+(stereoAttack?24:0)+(option(P.AttackPlayback,p.parameters[P.AttackPlayback])?4:0) : 0),
    sub: wavetableAmountActive(p, P.Sub) ? [10, 10, 30, 16][option(P.SubShape, p.parameters[P.SubShape])] : 0,  // Sine, triangle, square, saw.
    // Bodies retune only when their pitch or settings move (December 7): 200 / 335.
    resonator: resonator === 0 ? 0 : option(P.BodyMotion,p.parameters[P.BodyMotion])===2 ? 335 : 200,
    // Stereo offset: measured +16 to +23 µs peak at 8+2 voices (November 15).
    // Mixed filter responses add up to 124 µs in the matched full-rack bench.
    filter: filterOpen(p) ? 0 : 32 + (option(P.FilterMode, p.parameters[P.FilterMode]) >= 3 ? 48 : 0) + (p.parameters[P.FilterStereo] !== 32768 || routed(p, P.FilterStereo) ? 9 : 0),
    // Stereo antiderivative shaper: measured +204 to +292 µs at 8+2 voices (November 14).
    drive: [0, 90, 90, 110, 110][option(P.DriveMode, p.parameters[P.DriveMode])],
    // Second oscillator: once per voice when heard or phase-modulating.
    osc2: wavetableAmountActive(p, P.Osc2Level) || wavetableAmountActive(p, P.PhaseMod) ? [30,30,34,34,30,85][option(P.Osc2Shape,p.parameters[P.Osc2Shape])] + (wavetableAmountActive(p, P.PhaseMod) ? 36 : 0) : 0
  };
  const stages: Record<WavetableStage, number> = {
    oscillator: Math.round(cycles.oscillator * usPerCycle + wavetableFixedControlUs), osc2: Math.round(cycles.osc2 * usPerCycle), warp: Math.round(cycles.warp * usPerCycle)+Math.round(cycles.warpControl*usPerCycle), unison: Math.round(cycles.unison * usPerCycle)+Math.round(cycles.intervals*usPerCycle),
    // Attack & noise and Sub are one stage on the board: rounded together, so the total stays the board's.
    layers: Math.round((cycles.layers + cycles.sub) * usPerCycle) - Math.round(cycles.sub * usPerCycle), sub: Math.round(cycles.sub * usPerCycle), resonator: Math.round(cycles.resonator * usPerCycle), drive: Math.round(cycles.drive * usPerCycle), filter: Math.round(cycles.filter * usPerCycle),
    amp: (Math.max(0,routesUsed(p)-legacyRouteCount)+modifiersCharged(p))*wavetableRouteUs, fx: (p.effects ? p.effects.order.reduce((sum,id)=>sum+(id&&fxBypassed(p.effects!,id)?0:effectDspCost(id)),fxRoutingUsage(p.effects).cost)+rackModifiersUs(p,p.effects) : 0), output: 0
  };
  const us = Object.values(stages).reduce((a, b) => a + b, 0);
  return {us, stages, fits: us <= wavetableCapacityUs};
}
/** Share of the estimate attributable to one modulation source's routes. */
export function wavetableSourceCost(p: WavetablePatch, source: number) {
  const without = {...p, routes: p.routes.map(r => r.source === source ? {source: sourceCount, destination: 0, depth: 0} : r), modifiers: p.modifiers.map(m => m.source === source ? unusedModifier() : m)};
  return wavetableCost(p).us - wavetableCost(without).us;
}
export const generatedSources = [S.Env1, S.Lfo1, S.Env2, S.Lfo2];
