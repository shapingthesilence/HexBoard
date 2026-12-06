import {validateAttack,validAttackDescriptor,attackDescriptor,sampleChecksum,factoryAttackSamples,attackPitchCents,attackPitchWord,attackPitchCentre,attackPitchRange,attackRootHz,builtInAttackRootHz,type AttackSample} from './wavetableAttack.ts';
import {validateMono, type MonoConfig} from './mono.ts';
import {curveBend, curveWord, envelopeCurve, linearCurveWord} from './envelopeCurve.ts';
import {defaultFx,validateFx,fxSharedRow,fxShared,type FxRack,modulationSeconds} from './schema.ts';
import {validBypassed, type BypassedRoutes} from './schema.ts';
import tableManifest from './wavetable/factory.json';
import {fxRoutePatch} from './fxRouting.ts';
import {signedCents} from './valueEntry.ts';
// Wavetable patch: mirrors Advanced src/synth/wavetable_patch.h. Normalized U16
// parameters, two envelope/LFO banks in the Physical Strings layout and sparse
// source -> parameter routes, carried on the generic engine transport.
export const wavetableEngine = 7, wavetableSchema = 16;
export const P = {
  Frame: 0, FrameSpread: 1, Unison: 2, Detune: 3, Width: 4, WarpMode: 5, WarpAmount: 6, WarpBias: 7, Brightness: 8,
  Noise: 9, Transient: 10, TransientShape: 11, Sub: 12, SubReserved: 13, SubShape: 14,
  Cutoff: 15, Resonance: 16, FilterMode: 17, KeyTrack: 18, FilterStereo: 19,
  AmpAttack: 20, AmpDecay: 21, AmpSustain: 22, AmpRelease: 23,
  Resonator: 24, ResonatorMix: 25, ResonatorTune: 26, ResonatorDecay: 27,
  Level: 28, Osc2Frame: 29, EdgeBlend: 30, PhaseMode: 31, TableLow: 32, TableHigh: 33,
  // Amp envelope segment curves: 32768 is a straight line (envelopeCurve.ts).
  AmpAttackCurve: 34, AmpDecayCurve: 35, AmpReleaseCurve: 36,
  // Pitch: offset +-2400 cents, fine +-100 cents (32768 unchanged).
  Coarse: 37, Fine: 38, SubCoarse: 39, SubFine: 40,
  // Second oscillator and its phase modulation of the wavetable (0..1 cycle).
  Osc2Shape: 41, Osc2Level: 42, Osc2Coarse: 43, Osc2Fine: 44, PhaseMod: 45,
  // Every pitched layer is a ratio of the played note plus a cents offset.
  // Reserved words held schema 11's interval units and unison stack; they stay 0.
  CarrierReserved:46, CarrierRatioNum:47, CarrierRatioDen:48, SubRatioNum:49, SubRatioDen:50,
  Osc2Reserved:51, Osc2RatioNum:52, Osc2RatioDen:53, UnisonMode:54, BeatRate:55,
  FilterGain:56, UnisonReserved2:57, UnisonReserved3:58, UnisonReserved4:59,
  BodyLevel:60, NaturalTuned:61, BodyMotion:62, BodyAir:63,
  Partial1Reserved:64, Partial1Interval:65, Partial1Num:66, Partial1Den:67, Partial1Level:68, Partial1Decay:69, Partial1Pan:70,
  Partial2Reserved:71, Partial2Interval:72, Partial2Num:73, Partial2Den:74, Partial2Level:75, Partial2Decay:76, Partial2Pan:77,
  Partial3Reserved:78, Partial3Interval:79, Partial3Num:80, Partial3Den:81, Partial3Level:82, Partial3Decay:83, Partial3Pan:84,
  Partial4Reserved:85, Partial4Interval:86, Partial4Num:87, Partial4Den:88, Partial4Level:89, Partial4Decay:90, Partial4Pan:91,
  AttackFrames:92,AttackCrcLow:93,AttackCrcHigh:94,AttackPitch:95,AttackPlayback:96,
  // Per-voice drive ahead of the filter, and the filter switch (0 = filter in use).
  DriveMode:97, Drive:98, FilterBypass:99,
  Osc1Level:100, AmpVelocity:101,
  // Drawn curves: a node count, then eight nodes of x, y and the bend of the
  // segment that ends there.
  WarpCurve: 102, DriveCurve: 127
} as const;
export const curveNodes = 8, curveWords = 1 + 3 * curveNodes;
export const parameterCount = 152, modSettingCount = 18, legacyRouteCount = 16;
export const wavetableCapacityUs = 2873, wavetableRouteUs = 8;
export const wavetableFixedControlUs = 460;
const routeCapacity = legacyRouteCount+Math.floor((wavetableCapacityUs-wavetableFixedControlUs)/wavetableRouteUs);
/** Parameters a sound had before the drawn curves (v13 and earlier). */
const curvelessCount = 102;
export const isCurveWord = (id: number) => id >= P.WarpCurve && id < parameterCount;
export const editCount = parameterCount + 2 * modSettingCount, wordCount = editCount + 2 * legacyRouteCount, maxWordCount = editCount + 2 * routeCapacity;
export const S = {Velocity: 0, Pressure: 1, Release: 2, TiltX: 3, TiltY: 4, Env1: 5, Lfo1: 6, Env2: 7, Lfo2: 8, Joystick: 9, Pedal: 10, Spring: 12, KeyTracking: 13} as const;
// 11 marks an unused route, as it has in every stored sound; Mod Spring was
// numbered after it. The lists below keep an empty entry at 11 so a source's
// id is its index.
export const sourceCount = 11, sourceEnd = 14;
/** A source a route can use (not the unused marker). */
export const activeSource = (source: number) => source >= 0 && source < sourceEnd && source !== sourceCount;
export const wavetableSources = ['Velocity', 'Pressure', 'Release', 'X tilt', 'Y tilt', 'Env 1', 'LFO 1', 'Env 2', 'LFO 2', 'Joystick', 'Expression', '', 'Mod Spring', 'Key tracking'] as const;
export const wavetableSourceShort: readonly string[] = wavetableSources.map(name => name === 'Mod Spring' ? 'Spring' : name);
/** Source ids in the order the editor lists them. */
export const wavetableSourceIds = wavetableSources.flatMap((name, i) => name ? [i] : []);
// Shared sources keep Physical Strings colors; the second envelope/LFO get their own.
export const wavetableSourceColors = ['#efb86b', '#5cdac6', '#b29aff', '#70b8ff', '#ef8eb8', '#f3cf6e', '#91aaff', '#ff9f73', '#62d6ec', '#f39cce', '#a7dc82', '', '#e9e2a6', '#f3aba1'];
// Bend, Mirror and Custom remap the phase through a curve by Warp amount; PWM
// and Sync have their own kernels. v13 had Off, Fold, Poly, Duty and Sync.
export const warpNames = ['Off', 'Bend +', 'Bend −', 'Bend ±', 'Mirror', 'PWM', 'Sync', 'Custom'] as const;
export const Warp = {Off: 0, BendUp: 1, BendDown: 2, Squeeze: 3, Mirror: 4, Pwm: 5, Sync: 6, Custom: 7} as const;
export const warpCurved = (mode: number) => (mode >= Warp.BendUp && mode <= Warp.Mirror) || mode === Warp.Custom;
export const subNames = ['Sine', 'Triangle', 'Square', 'Saw'] as const;
export const resonatorNames = ['Off', 'Bell', 'Wood', 'Custom'] as const;
export const filterNames = ['Low-pass', 'Band-pass', 'High-pass', 'Notch', 'Bell', 'Hollow low-pass', 'High shelf', 'Low shelf'] as const;
/** The bell and the two shelves take an amount: 12 dB of boost or cut around 32768. */
export const filterHasAmount = (mode: number) => mode === 4 || mode >= 6;
export const filterGainCentre = 32768, defaultFilterGain = 58735;
export const filterGainDb = (word: number) => Math.max(-1, Math.min(1, 2 * word / 65535 - 1)) * 12.0412;
export const filterGain = (word: number) => 4 ** Math.max(-1, Math.min(1, 2 * word / 65535 - 1));
export const driveNames = ['Off', 'Soft', 'Hard', 'Fold', 'Custom'] as const;
export const driveCustom = 4;
/** Drive pre-gain 2^(4 v) and the makeup that holds a loud note near its clean level. */
export const driveGain = (v: number) => 2 ** (4 * v);
export const driveMakeup = (v: number) => driveGain(v) ** -.25;
/** The board's drive curves: unity-slope cubic to +-1, hard clip, triangle fold,
 * or the sound's drawn curve (odd, level beyond +-1). */
export function driveCurve(mode: number, x: number, drawn?: number[]) {
  if (mode === driveCustom) return drawn ? Math.sign(x) * curveAt(drawn, Math.min(1, Math.abs(x))) : x;
  if (mode === 3) { const u = x + 1 - 4 * Math.floor((x + 1) / 4); return u < 2 ? u - 1 : 3 - u; }
  const a = Math.abs(x);
  if (mode === 2) return a < 1 ? x : Math.sign(x);
  return mode === 1 ? a < 1.5 ? x * (1 - 4 / 27 * a * a) : Math.sign(x) : x;
}
export const transientNames = ['Click', 'Tonal pop', 'Air puff', 'Custom sample'] as const;
export const shapeNames = ['Sine', 'Triangle', 'Saw', 'Square'] as const;
const optionCounts: Record<number, number> = {[P.Unison]: 7, [P.WarpMode]: 8, [P.TransientShape]: 4,[P.AttackPlayback]:2,[P.DriveMode]:5,[P.FilterBypass]:2, [P.SubShape]: 4, [P.FilterMode]: filterNames.length, [P.Resonator]: 4, [P.PhaseMode]:3,[P.Osc2Shape]:6};
export const unisonNames = ['Cents', 'Beats / second'] as const;
export const bodyMotionNames = ['Continuous sweep', 'Snapped pitches', 'Crossfaded pitches', 'Partial levels'] as const;
export const partialField = (id:number) => id >= P.Partial1Reserved && id < P.AttackFrames ? (id-P.Partial1Reserved)%7 : -1;
/** The first word of partial j (0..3); its fields follow in order. */
export const partialBase = (j:number) => P.Partial1Reserved+7*j;
const reservedIds=new Set<number>([P.CarrierReserved,P.SubReserved,P.Osc2Reserved,P.UnisonReserved2,P.UnisonReserved3,P.UnisonReserved4]);
export const isReserved = (id:number) => reservedIds.has(id) || partialField(id)===0;
const ratioIds=new Set<number>([P.CarrierRatioNum,P.CarrierRatioDen,P.SubRatioNum,P.SubRatioDen,P.Osc2RatioNum,P.Osc2RatioDen]);
export const isRatioWord = (id:number) => ratioIds.has(id) || partialField(id)===2 || partialField(id)===3;
export const options = (id: number) => id===P.BodyMotion?4:id===P.UnisonMode?2:optionCounts[id] ?? 0;
export const discrete = (id: number) => options(id) !== 0;
// The selector's order: low-pass, notch, bell, band-pass, hollow, high shelf,
// low shelf, high-pass. v12 and earlier chose among seven (no low shelf).
const filterFromSlot = [0, 3, 4, 1, 5, 6, 7, 2];
const fixedFilterFromSlot = [0, 3, 4, 1, 5, 6, 2];
export const osc2IndependentTable = 65533, osc2LinkedTable = 65534;
export function option(id: number, value: number) {
  const n = options(id);
  if (id === P.Osc2Shape) return (value === osc2LinkedTable || value === osc2IndependentTable) ? 5 : Math.floor((value*4+32767)/65535);
  const slot = n < 2 ? 0 : Math.floor((value * (n - 1) + 32767) / 65535);
  return id === P.FilterMode ? filterFromSlot[slot] : slot;
}
export function optionValue(id: number, choice: number) {
  const n = options(id);
  if (id === P.Osc2Shape) return choice === 5 ? osc2LinkedTable : Math.floor(choice*65535/4);
  const slot = id === P.FilterMode ? filterFromSlot.indexOf(choice) : choice;
  return n < 2 || slot < 0 || slot >= n ? 0 : Math.floor(slot * 65535 / (n - 1));
}
export const modulatable = (id: number, _source?: number) => id >= 0 && (id < P.TableLow || (id >= P.Coarse && id < parameterCount)) && !discrete(id) && !isRatioWord(id) && !isReserved(id) && !isCurveWord(id) && !(id>=P.AttackFrames&&id<=P.AttackPitch);
export const osc2Names = ['Sine', 'Triangle', 'Saw', 'Square', 'Noise', 'Current wavetable'] as const;
export const validModSetting = (id: number, v: number) => Number.isInteger(v) && v >= 0 && v <= 65535 && ((id !== 7 && id !== 10 && id !== 14) || v === 0 || v === 65535) && (id !== 9 || v % 13107 === 0);
/** Bipolar: signed sources move the target both ways around its base value. */
/** A tilt source swings both ways unless the sound's rack makes it unipolar. */
export const bipolarSource = (source: number, p?: WavetablePatch & {effects?: FxRack}) => ((source === S.TiltX || source === S.TiltY) && !p?.effects?.values[fxSharedRow]?.[source === S.TiltX ? fxShared.tiltX : fxShared.tiltY]) || source === S.Joystick || source === S.Spring || source === S.KeyTracking || ((source === S.Lfo1 || source === S.Lfo2) && !p?.mod[source === S.Lfo1 ? 0 : 1][14]);

/** Resonance: Q 0.3 to 8 on an exponential knob (linear from Q 0.5 before v14).
 * An open low-pass at or below Q 0.5 is bypassed. */
export const resonanceQ = (word: number) => .3 * 2 ** (4.736966 * Math.max(0, Math.min(1, word / 65535)));
export const resonanceFromLinear = (word: number) => Math.round(65535 * Math.max(0, Math.min(1, Math.log2((.5 + 7.5 * word / 65535) / .3) / 4.736966)));
export const openResonance = 10486, defaultResonance = 27446;

// Drawn curves (mirrors wavetable_patch.h). A curve starts at (0, 0); its last
// node ends it at x = 1; each segment bends like an envelope segment.
export interface CurveNode {x: number; y: number; bend: number}
export const straightCurve = (): number[] => [1, 65535, 65535, linearCurveWord, ...Array(curveWords - 4).fill(0)];
const validCurve = (words: number[], at: number) => words[at] >= 1 && words[at] <= curveNodes;
/** The nodes of the curve whose words start at `at`: x and y 0..1, bend -1..1. */
export function curveNodesOf(words: number[], at = 0): CurveNode[] {
  return Array.from({length: Math.max(1, Math.min(curveNodes, words[at]))}, (_, i) => ({x: words[at + 1 + 3 * i] / 65535, y: words[at + 2 + 3 * i] / 65535, bend: curveBend(words[at + 3 + 3 * i])}));
}
/** The 25 words for up to eight nodes, kept left to right with the last at x = 1. */
export function curveWordsOf(nodes: CurveNode[]): number[] {
  const sorted = [...nodes].sort((a, b) => a.x - b.x).slice(0, curveNodes), unit = (v: number) => Math.round(65535 * Math.max(0, Math.min(1, v)));
  if (!sorted.length) return straightCurve();
  const words = [sorted.length, ...sorted.flatMap((n, i) => [i + 1 === sorted.length ? 65535 : unit(n.x), unit(n.y), curveWord(n.bend)])];
  return [...words, ...Array(curveWords - words.length).fill(0)];
}
/** y for x in 0..1, as the board reads the curve. */
export function curveAt(words: number[], x: number, at = 0): number {
  let x0 = 0, y0 = 0; const count = Math.max(1, Math.min(curveNodes, words[at]));
  for (let i = 0; i < count; ++i) {
    const last = i + 1 === count, x1 = last ? 1 : Math.max(x0, words[at + 1 + 3 * i] / 65535), y1 = words[at + 2 + 3 * i] / 65535;
    if (x <= x1 || last) { const span = x1 - x0, t = span > 0 ? Math.max(0, Math.min(1, (x - x0) / span)) : 1; return y0 + (y1 - y0) * envelopeCurve(t, curveBend(words[at + 3 + 3 * i])); }
    x0 = x1; y0 = y1;
  }
  return x;
}
/** The phase remap a curve warp applies at full Warp amount: 0..1 to 0..1. */
export function warpShape(mode: number, x: number, drawn?: number[]): number {
  const u = 1 - x;
  return mode === Warp.BendUp ? 1 - u * u * u : mode === Warp.BendDown ? x * x * x : mode === Warp.Squeeze ? (x < .5 ? 4 * x * x * x : 1 - 4 * u * u * u)
    : mode === Warp.Mirror ? 1 - Math.abs(2 * x - 1) : mode === Warp.Custom && drawn ? curveAt(drawn, x) : x;
}

export interface WavetableRoute {source: number; destination: number; depth: number}
export interface WavetablePatch {parameters: number[]; mod: [number[], number[]]; routes: WavetableRoute[]}
const legacyWavetableFormat = 'hexboard.wavetable.v8';
const olderWavetableFormat = 'hexboard.wavetable.v9';
// v10 kept a unit per pitched layer and the unison interval stack.
const previousWavetableFormat = 'hexboard.wavetable.v10';
// v11 stored the attack's root in Hz instead of a pitch offset from middle C.
const rootWavetableFormat = 'hexboard.wavetable.v11';
// v12 had a fixed +9.5 dB bell and a "bright shelf" that cut the lows 12 dB.
const fixedFilterFormat = 'hexboard.wavetable.v12';
// v13 had Fold and Poly warps, two sub shapes, four drive modes, resonance
// linear from Q 0.5 and no drawn curves.
const foldPolyFormat = 'hexboard.wavetable.v13';
export const wavetableFormat = 'hexboard.wavetable.v14';
const readableFormats: (string | undefined)[] = [wavetableFormat, foldPolyFormat, fixedFilterFormat, rootWavetableFormat, previousWavetableFormat, olderWavetableFormat, legacyWavetableFormat];
/** Formats whose pitched layers are already ratio + cents. */
const ratioFormats: (string | undefined)[] = [wavetableFormat, foldPolyFormat, fixedFilterFormat, rootWavetableFormat];
/** Formats whose attack pitch is already an offset from middle C. */
const offsetFormats: (string | undefined)[] = [wavetableFormat, foldPolyFormat, fixedFilterFormat];
/** Formats whose bell and shelves already take an amount. */
const amountFormats: (string | undefined)[] = [wavetableFormat, foldPolyFormat];
const defaultOsc1Level = 65535, defaultAmpVelocity = 65535;
/** mono: Physical Strings' shared voice mode, priority and glide. */
export interface WavetablePreset extends WavetablePatch {bypassed?: BypassedRoutes; format: typeof wavetableFormat; name: string; effects: FxRack; table?: {id:string;name:string}; mono?: MonoConfig; attack?:AttackSample}
/** New wavetable sounds start with the two-voice Ensemble in the shared FX rack. */
export const wavetableDefaultFx = (): FxRack => ({...defaultFx(), order: [6]});
const unused = (): WavetableRoute => ({source: sourceCount, destination: 0, depth: 0});

export const attackCrc=(p:WavetablePatch)=>(p.parameters[P.AttackCrcLow]|p.parameters[P.AttackCrcHigh]<<16)>>>0;
export function validWavetable(p: WavetablePatch): boolean {
  if (!Array.isArray(p.parameters) || p.parameters.length !== parameterCount || p.parameters.some((v,i) => !Number.isInteger(v) || v < 0 || v > 65535 || (isRatioWord(i)&&v===0) || (isReserved(i)&&v!==0))) return false;
  const descriptor=p.parameters[P.AttackFrames];
  if(!validAttackDescriptor(descriptor)||(!descriptor&&(attackCrc(p)||option(P.TransientShape,p.parameters[P.TransientShape])===3)))return false;
  if (!validCurve(p.parameters, P.WarpCurve) || !validCurve(p.parameters, P.DriveCurve)) return false;
  if (!Array.isArray(p.mod) || p.mod.length !== 2 || p.mod.some(m => !Array.isArray(m) || m.length !== modSettingCount || m.some((v, i) => !validModSetting(i, v)))) return false;
  if (!Array.isArray(p.routes) || p.routes.length < legacyRouteCount || p.routes.length > routeCapacity) return false;
  return p.routes.every(r => Number.isInteger(r.source) && Number.isInteger(r.destination) && Number.isInteger(r.depth) && (r.source === sourceCount ? r.depth === 0 : activeSource(r.source) && modulatable(r.destination, r.source) && r.depth >= -65536 && r.depth <= 65536));
}
// Times use Modulators::seconds: 0 = instant, else 1 ms * e^(9.9 v).
const defaultMod = [30000, 42000, 32768, 40000, 0, 0, 32768, 0, 26000, 0, 65535, 0, 0, 0, 0, 0, 32768, 32768];
export function initialWavetable(): WavetablePatch {
  const routes = Array.from({length: legacyRouteCount}, unused);
  routes[0] = {source: S.Pressure, destination: P.Frame, depth: 26000};
  routes[1] = {source: S.Velocity, destination: P.Cutoff, depth: 0};
  const parameters = [22000, 8000, optionValue(P.Unison, 2), 23600, 65535, 0, 0, 65535, 65535,
      0, 0, 0, 0, 0, 0,
      65535, defaultResonance, 0, 0, 32768,
      10650, 37740, 52428, 37740,
      0, 26000, 0, 40000,
      46000, 0, 65535, 0, 0, 0,
      32768, 32768, 32768,
      32768, 32768, 32768, 32768, 0, 0, 32768, 32768, 0];
  parameters.push(...Array(parameterCount-parameters.length).fill(0));
  for(const id of [P.CarrierRatioNum,P.CarrierRatioDen,P.SubRatioNum,P.Osc2RatioNum,P.Osc2RatioDen])parameters[id]=1;
  parameters[P.SubRatioDen]=2;
  parameters[P.AttackPitch]=attackPitchCentre;
  parameters[P.Osc1Level]=defaultOsc1Level;
  parameters[P.AmpVelocity]=defaultAmpVelocity;
  parameters[P.FilterGain]=defaultFilterGain;
  parameters[P.BeatRate]=16384;parameters[P.BodyLevel]=21845;parameters[P.NaturalTuned]=65535;parameters[P.BodyAir]=26000;
  const nums=[1,689,1351,8933],dens=[1,250,250,1000],weights=[19661,22937,14418,8519],decays=[65535,45875,29491,18350],pans=[27852,42925,17367,53411];
  for(let j=0;j<4;++j)parameters.splice(partialBase(j),7,0,32768,nums[j],dens[j],weights[j],decays[j],pans[j]);
  parameters.splice(P.WarpCurve,2*curveWords,...straightCurve(),...straightCurve());
  return {parameters,mod:[[...defaultMod],[...defaultMod]],routes};
}
function validTableRef(value:unknown):{id:string;name:string}|undefined {if(value===undefined)return undefined;const v=value as {id?:unknown;name?:unknown};if(!v||typeof v.id!=='string'||!v.id||v.id.length>100||typeof v.name!=='string'||!v.name||v.name.length>80)throw Error('Invalid table reference.');return {id:v.id,name:v.name};}
/** Mirrors WavetableSynth::retireIntervalUnits: v10 and earlier units and stacks
 * become ratio + cents. Cents and ratios are exact, periods become octave
 * ratios and steps become 100-cent steps; stacks become cents unison. */
export function retireIntervalUnits(p: WavetablePatch) {
  const w = p.parameters;
  const convert = (unitId: number, amountId: number, numId: number, denId: number) => {
    const unit = Math.floor((w[unitId] * 3 + 32767) / 65535), offset = Math.max(-1, Math.min(1, (w[amountId] - 32768) / 32767));
    if (unit === 0 || unit === 2) w[numId] = w[denId] = 1;
    if (unit === 2) w[amountId] = Math.round(32768 + Math.max(-2400, Math.min(2400, Math.round(32 * offset) * 100)) / 2400 * 32767);
    if (unit === 3) { const n = Math.round(2 * offset); w[numId] = n > 0 ? 2 ** n : 1; w[denId] = n < 0 ? 2 ** -n : 1; w[amountId] = 32768; }
    w[unitId] = 0;
  };
  convert(P.CarrierReserved, P.Coarse, P.CarrierRatioNum, P.CarrierRatioDen);
  convert(P.SubReserved, P.SubCoarse, P.SubRatioNum, P.SubRatioDen);
  convert(P.Osc2Reserved, P.Osc2Coarse, P.Osc2RatioNum, P.Osc2RatioDen);
  for (let j = 0; j < 4; ++j) { const at = partialBase(j); convert(at, at + 1, at + 2, at + 3); }
  w[P.UnisonMode] = Math.floor((w[P.UnisonMode] * 2 + 32767) / 65535) === 1 ? optionValue(P.UnisonMode, 1) : 0;
  // FilterGain's word held the stack's first setting.
  for (const id of [P.FilterGain, P.UnisonReserved2, P.UnisonReserved3, P.UnisonReserved4]) w[id] = 0;
  p.routes = p.routes.map(r => r.source !== sourceCount && (isReserved(r.destination) || r.destination === P.FilterGain) ? unused() : r);
}
/** Mirrors WavetableSynth::retireFixedFilterShapes: v12 and earlier chose among
 * seven filters. The bell keeps its +9.5 dB, and the bright shelf, which turned
 * the lows down 12 dB, becomes a low shelf at -12 dB. */
export function retireFixedFilterShapes(p: WavetablePatch) {
  const w = p.parameters;
  let mode = fixedFilterFromSlot[Math.floor((w[P.FilterMode] * 6 + 32767) / 65535)];
  w[P.FilterGain] = defaultFilterGain;
  if (mode === 6) { mode = 7; w[P.FilterGain] = 1; }
  w[P.FilterMode] = optionValue(P.FilterMode, mode);
}
/** Mirrors WavetableSynth::retireAttackRoot: v11 and earlier stored the attack's
 * root as 20 Hz to 2 kHz, used only by Follow note. The same root becomes an
 * offset from middle C (or from a built-in attack's own pitch); Fixed attacks
 * stay unshifted. */
export function retireAttackRoot(p: WavetablePatch) {
  const w = p.parameters, shape = option(P.TransientShape, w[P.TransientShape]);
  const rootHz = 20 * 2 ** (w[P.AttackPitch] * 6.64385619 / 65535), reference = shape < 3 ? builtInAttackRootHz[shape] : attackRootHz;
  w[P.AttackPitch] = option(P.AttackPlayback, w[P.AttackPlayback]) ? attackPitchWord(1200 * Math.log2(reference / rootHz)) : attackPitchCentre;
}
/** Mirrors WavetableSynth::retireFoldAndPoly: v13 and earlier had Fold and Poly
 * warps, which are gone (the sound keeps its settings with Warp off), two sub
 * shapes, four drive modes and resonance linear from Q 0.5. */
export function retireFoldAndPoly(p: WavetablePatch) {
  const w = p.parameters;
  w[P.WarpMode] = optionValue(P.WarpMode, [Warp.Off, Warp.Off, Warp.Off, Warp.Pwm, Warp.Sync][Math.floor((w[P.WarpMode] * 4 + 32767) / 65535)]);
  w[P.SubShape] = optionValue(P.SubShape, w[P.SubShape] > 32767 ? 1 : 0);
  w[P.DriveMode] = optionValue(P.DriveMode, Math.floor((w[P.DriveMode] * 3 + 32767) / 65535));
  w[P.Resonance] = resonanceFromLinear(w[P.Resonance]);
  w.splice(P.WarpCurve, 2 * curveWords, ...straightCurve(), ...straightCurve());
}
export const tableCrc=(p:WavetablePatch)=>(p.parameters[P.TableLow]|p.parameters[P.TableHigh]<<16)>>>0;
export function wavetableFromUnknown(value: unknown): WavetablePreset {
  const p = value as (Partial<Omit<WavetablePreset, 'format'>> & {format?: string}) | undefined;
  if (!p || typeof p !== 'object' || !readableFormats.includes(p.format)) throw Error('Unsupported wavetable preset format.');
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80) throw Error('Give the preset a name.');
  const patch = {parameters: [...(p.parameters ?? [])], mod: [[...(p.mod?.[0] ?? [])], [...(p.mod?.[1] ?? [])]] as [number[], number[]], routes: (p.routes ?? []).map(r => ({...r}))};
  if (p.format === legacyWavetableFormat) {
    if (patch.parameters.length !== 100) throw Error('Invalid version 8 wavetable parameters.');
    patch.parameters.push(defaultOsc1Level, defaultAmpVelocity);
  }
  // The drawn curves follow every earlier parameter, so older sounds gain them
  // at the end and keep their other words in place.
  if (p.format !== wavetableFormat) {
    if (patch.parameters.length !== curvelessCount) throw Error('Invalid wavetable parameters.');
    patch.parameters.push(...straightCurve(), ...straightCurve());
    if (!ratioFormats.includes(p.format)) retireIntervalUnits(patch);
    if (!offsetFormats.includes(p.format)) retireAttackRoot(patch);
    if (!amountFormats.includes(p.format)) retireFixedFilterShapes(patch);
    retireFoldAndPoly(patch);
  }
  if (!validWavetable(patch)) throw Error('This wavetable preset has invalid settings or routes.');
  const attack=validateAttack(p.attack);
  if(!ratioFormats.includes(p.format)&&p.format!==previousWavetableFormat&&attack?.encoding)throw Error('Use the current format for 32 kHz attacks.');
  if(attackDescriptor(attack)!==patch.parameters[P.AttackFrames]||(attack?sampleChecksum(attack.frames):0)!==attackCrc(patch))throw Error('The attack sample does not match this sound.');
  const bypassed = validBypassed(p.bypassed);
  return {format: wavetableFormat, attack, name: p.name.trim(), table:validTableRef(p.table), effects:validateFx(p.effects ?? wavetableDefaultFx()), mono: validateMono(p.mono), ...patch, ...(bypassed ? {bypassed} : {})};
}
export const wavetablePreset = (name: string, patch: WavetablePatch & Partial<Pick<WavetablePreset,'attack'|'table'|'effects'|'mono'>>): WavetablePreset => ({format: wavetableFormat, attack:validateAttack('attack' in patch?patch.attack:undefined), name, table:validTableRef('table' in patch ? patch.table : undefined), effects:validateFx('effects' in patch ? patch.effects : wavetableDefaultFx()), mono: validateMono('mono' in patch ? patch.mono : undefined), parameters: [...patch.parameters], mod: [[...patch.mod[0]], [...patch.mod[1]]], routes: patch.routes.map(r => ({...r}))});
export const sameWavetable = (a: WavetablePreset, b: WavetablePreset) => a.name === b.name && JSON.stringify([a.parameters, a.mod, a.routes,a.effects,a.table,a.mono,a.attack,a.bypassed??{}]) === JSON.stringify([b.parameters, b.mod, b.routes,b.effects,b.table,b.mono,b.attack,b.bypassed??{}]);

// Word layout: parameters, Mod 1, Mod 2, then per route source << 8 | destination
// and depth + 65536.
export const routeKey = (source: number, destination: number) => source * 256 + destination;
export function wavetableWords(p: WavetablePatch): number[] {
  return [...p.parameters, ...p.mod[0], ...p.mod[1], ...p.routes.flatMap(r => [routeKey(r.source, r.destination), r.depth + 65536])];
}
export function wavetableFromWords(words: number[]): WavetablePatch {
  if (words.length < wordCount || words.length > maxWordCount || (words.length-editCount)%2) throw Error('Incomplete wavetable patch.');
  const patch: WavetablePatch = {parameters: words.slice(0, parameterCount), mod: [words.slice(parameterCount, parameterCount + modSettingCount), words.slice(parameterCount + modSettingCount, editCount)],
    routes: Array.from({length: (words.length-editCount)/2}, (_, i) => { const key = words[editCount + i * 2]; const r = {source: key >> 8, destination: key & 255, depth: words[editCount + 1 + i * 2] - 65536}; return activeSource(r.source) ? r : unused(); })};
  if (!validWavetable(patch)) throw Error('Invalid wavetable patch from the board.');
  return patch;
}

export function routeDepth(p: WavetablePatch, destination: number, source: number) { return p.routes.find(r => r.source === source && r.destination === destination)?.depth ?? 0; }
/** Set, change or clear one source -> destination depth. */
export function withRoute(p: WavetablePatch, destination: number, source: number, depth: number): {patch: WavetablePatch; index: number} | undefined {
  let index = p.routes.findIndex(r => r.source === source && r.destination === destination);
  if (index < 0 && depth === 0) return {patch: p, index: -1};
  // A zero-depth route is inert and its slot is free.
  if (index < 0) index = p.routes.findIndex(r => r.source === sourceCount || r.depth === 0);
  if (index < 0) index = p.routes.length;
  if (index >= routeCapacity) return undefined;
  const routes = [...p.routes];
  routes[index] = depth ? {source, destination, depth} : unused();
  while(routes.length>legacyRouteCount && routes.at(-1)?.source===sourceCount) routes.pop();
  return {patch: {...p, routes}, index};
}
export const routesUsed = (p: WavetablePatch) => p.routes.filter(r => r.source !== sourceCount && r.depth !== 0).length;
/** Values the board computes per voice: base + sum(source * depth), clamped. */
export function effectiveWavetable(p: WavetablePatch, sources: number[]): number[] {
  const values = p.parameters.map(v => v / 65535);
  for (const r of p.routes) if (activeSource(r.source) && r.destination < parameterCount) values[r.destination] += (sources[r.source] ?? 0) * r.depth / 65536;
  return values.map(v => Math.max(0, Math.min(1, v)));
}

/** Pitch offsets: +-2400 cents around 32768. */
const offsetCents = (v: number) => signedCents(Math.max(-1, Math.min(1, (v - 32768) / 32767)) * 2400);
const cents = (v: number) => signedCents((v - 32768) / 32767 * 100);
const pct = (v: number) => `${Math.round(v / 65535 * 100)}%`;
/** Cents a pitch knob covers across its whole range (a full modulation depth); 0 for other knobs. */
export function pitchDepthSpan(id: number) {
  if (id === P.Coarse || id === P.SubCoarse || id === P.Osc2Coarse || (id >= P.Partial1Interval && id <= P.Partial4Interval && (id - P.Partial1Interval) % 7 === 0)) return 65535 / 32767 * 2400;
  if (id === P.Fine || id === P.SubFine || id === P.Osc2Fine) return 65535 / 32767 * 100;
  if (id === P.AttackPitch) return 65535 / 32767 * attackPitchRange;
  return id === P.Detune ? 50 : 0;
}
const seconds = (v: number) => { const t = modulationSeconds(v); return t === 0 ? '0 ms' : t < 1 ? `${Math.round(t * 1000)} ms` : `${t.toFixed(2)} s`; };
export const cutoffHz = (v: number) => 20 * 2 ** (9.813781 * v);
const hz = (f: number) => f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} kHz` : `${Math.round(f)} Hz`;
export function frameShape(position: number) {
  const x = 3 * position / 15, a = Math.min(2, Math.floor(x)), t = x - a;
  return t < .08 ? shapeNames[a] : t > .92 ? shapeNames[a + 1] : `${shapeNames[a]} → ${shapeNames[a + 1]}`;
}
export interface ParameterInfo {name: string; describe: (v: number) => string}
export const wavetableParameters: ParameterInfo[] = [
  {name: 'Frame', describe: v => `${(v / 65535 * 15 + 1).toFixed(1)} · ${frameShape(v / 65535 * 15)}`},
  {name: 'Frame spread', describe: v => `±${(v / 65535 * 4).toFixed(1)} frames`},
  {name: 'Voices', describe: v => `${option(P.Unison, v) + 1}`},
  {name: 'Detune', describe: v => `±${(v / 65535 * 50).toFixed(1)} cents`},
  {name: 'Width', describe: pct},
  {name: 'Warp', describe: v => warpNames[option(P.WarpMode, v)]},
  {name: 'Warp amount', describe: pct},
  {name: 'Alias guard', describe: pct},
  {name: 'Brightness', describe: v => { const n = Math.round(2 ** (8 * v / 65535)); return n <= 1 ? 'Fundamental' : `${n} harmonics`; }},
  {name: 'Noise', describe: pct},
  {name: 'Transient', describe: pct},
  {name: 'Transient shape', describe: v => transientNames[option(P.TransientShape, v)]},
  {name: 'Sub level', describe: pct},
  {name: 'Reserved', describe: v => String(v)},
  {name: 'Sub shape', describe: v => subNames[option(P.SubShape, v)]},
  {name: 'Cutoff', describe: v => hz(cutoffHz(v / 65535))},
  {name: 'Resonance', describe: v => `Q ${resonanceQ(v).toFixed(2)}`},
  {name: 'Filter mode', describe: v => filterNames[option(P.FilterMode, v)]},
  {name: 'Key track', describe: pct},
  // Right cutoff up and left down by this much (one octave each at full scale); negative swaps the sides.
  {name: 'Stereo offset', describe: v => { const d = (v / 65535 - .5) * 2; return Math.abs(d) < .005 ? 'Centered' : `${d > 0 ? 'R' : 'L'} +${Math.abs(d).toFixed(2)} oct`; }},
  {name: 'Attack', describe: seconds},
  {name: 'Decay', describe: seconds},
  {name: 'Sustain', describe: pct},
  {name: 'Release', describe: seconds},
  {name: 'Resonator', describe: v => resonatorNames[option(P.Resonator, v)]},
  {name: 'Resonator mix', describe: pct},
  {name: 'Pitch', describe: v => `×${(2 ** (3 * v / 65535)).toFixed(2)}`},
  {name: 'Ring', describe: v => `${(.12 * 2 ** (5 * v / 65535)).toFixed(2)} s`},
  {name: 'Level', describe: v => { const g = (v / 65535) ** 2; return g <= 0 ? '−∞ dB' : `${(20 * Math.log10(g)).toFixed(1)} dB`; }},
  {name: 'Osc 2 position', describe: v => `${(1+15*v/65535).toFixed(1)} / 16`},
  {name: 'Edge blend', describe: pct},
  {name: 'Start phase', describe: v => ['Random','Reset','Evenly spread'][option(P.PhaseMode,v)]},
  {name: 'Table identity', describe: v => String(v)},
  {name: 'Table identity', describe: v => String(v)},
  ...(['Attack', 'Decay', 'Release'] as const).map(name => ({name: `${name} curve`, describe: (v: number) => { const b = curveBend(v); return b === 0 ? 'Straight' : `${b < 0 ? 'Fast' : 'Slow'} ${Math.round(Math.abs(b) * 100)}%`; }})),
  {name: 'Offset', describe: offsetCents}, {name: 'Fine', describe: cents}, {name: 'Sub offset', describe: offsetCents}, {name: 'Sub fine', describe: cents},
  {name: 'Osc 2 shape', describe: v => osc2Names[option(P.Osc2Shape, v)]}, {name: 'Osc 2 level', describe: pct}, {name: 'Osc 2 offset', describe: offsetCents}, {name: 'Osc 2 fine', describe: cents},
  {name: 'Phase mod', describe: v => `${(v / 65535 * 360).toFixed(0)}° peak`},
  {name:'Reserved',describe:v=>String(v)},
  ...['Carrier numerator','Carrier denominator','Sub numerator','Sub denominator'].map(name=>({name,describe:(v:number)=>String(v)})),
  {name:'Reserved',describe:v=>String(v)},
  ...['Osc 2 numerator','Osc 2 denominator'].map(name=>({name,describe:(v:number)=>String(v)})),
  {name:'Unison mode',describe:v=>unisonNames[option(P.UnisonMode,v)]},
  {name:'Beat rate',describe:v=>`${((v/65535)**2*8).toFixed(2)} Hz between copies`},
  {name:'Filter amount',describe:v=>{const db=filterGainDb(v);return `${db>.05?'+':db<-.05?'−':''}${Math.abs(db).toFixed(1)} dB`;}},
  ...Array.from({length:3},()=>({name:'Reserved',describe:(v:number)=>String(v)})),
  {name:'Body level',describe:v=>`+${(v/65535*18).toFixed(1)} dB`},
  {name:'Natural → Tuned',describe:pct},
  {name:'Pitch movement',describe:v=>bodyMotionNames[option(P.BodyMotion,v)]},
  {name:'Excitation air',describe:pct},
  ...Array.from({length:4},(_,j)=>[
    {name:'Reserved',describe:(v:number)=>String(v)},
    {name:`Partial ${j+1} offset`,describe:offsetCents},
    {name:`Partial ${j+1} numerator`,describe:(v:number)=>String(v)},
    {name:`Partial ${j+1} denominator`,describe:(v:number)=>String(v)},
    {name:`Partial ${j+1} level`,describe:pct},{name:`Partial ${j+1} decay`,describe:pct},
    {name:`Partial ${j+1} pan`,describe:(v:number)=>`${Math.round((v/65535*2-1)*100)}%`}
  ]).flat(),
  {name:'Attack frames',describe:v=>String(v)},{name:'Attack CRC low',describe:v=>String(v)},{name:'Attack CRC high',describe:v=>String(v)},
  {name:'Attack pitch',describe:v=>signedCents(attackPitchCents(v))},
  {name:'Attack playback',describe:v=>option(P.AttackPlayback,v)?'Follow note':'Fixed pitch'},
  {name:'Drive shape',describe:v=>driveNames[option(P.DriveMode,v)]},
  {name:'Drive',describe:v=>`+${(24.08*v/65535).toFixed(1)} dB`},
  {name:'Filter',describe:v=>option(P.FilterBypass,v)?'Off':'On'},
  {name:'Osc 1 level',describe:pct},
  {name:'Amp velocity',describe:pct},
  ...Array.from({length:2*curveWords},(_,i)=>({name:i<curveWords?'Warp curve':'Drive curve',describe:(v:number)=>String(v)}))
];
export function warpAmountDescription(mode: number, v: number) { return mode === Warp.Sync ? `×${(1 + 7 * v / 65535).toFixed(2)} sync` : pct(v); }

// Factory sounds: each stays valid and within the measured combined workload.
const preset = (name: string, values: Record<number, number>, routes: WavetableRoute[] = [], mod?: [Record<number, number>?, Record<number, number>?], effects: FxRack = wavetableDefaultFx()): WavetablePreset => {
  const p: WavetablePatch & {effects: FxRack; table?: {id:string;name:string}} = {...initialWavetable(), effects};
  for (const [id, v] of Object.entries(values)) p.parameters[Number(id)] = v;
  p.routes = Array.from({length: legacyRouteCount}, (_, i) => routes[i] ? {...routes[i]} : unused());
  mod?.forEach((m, bank) => { if (m) for (const [id, v] of Object.entries(m)) p.mod[bank][Number(id)] = v; });
  return wavetablePreset(name, p);
};
const o = optionValue;
// Ensemble rack: voices 0 Duo / 1 Quad, at the default mix and rate.
const ensembleRack = (voices: number, width = 52000): FxRack => { const f = wavetableDefaultFx(); f.values[6] = [32768, width, voices, 32768]; return f; };
const tableSound=(sound:WavetablePreset,file:string)=>{const table=tableManifest.find(t=>t.file===file)!;const parameters=[...sound.parameters];parameters[P.TableLow]=table.crc&65535;parameters[P.TableHigh]=table.crc>>>16;return {...sound,parameters,table:{id:table.id,name:table.name}};};
const centsValue=(cents:number)=>Math.round(32768+Math.max(-1,Math.min(1,cents/2400))*32767);
const partialRatios=(ratios:[number,number][])=>Object.fromEntries(ratios.flatMap(([n,d],j)=>[[P.Partial1Num+j*7,n],[P.Partial1Den+j*7,d]]));
function attackSound(sound:WavetablePreset,attack:AttackSample):WavetablePreset{
 const parameters=[...sound.parameters],crc=sampleChecksum(attack.frames);parameters[P.AttackFrames]=attackDescriptor(attack);parameters[P.AttackCrcLow]=crc&65535;parameters[P.AttackCrcHigh]=crc>>>16;parameters[P.TransientShape]=optionValue(P.TransientShape,3);return {...sound,parameters,attack};
}
export const factoryWavetablePresets: WavetablePreset[] = [
  wavetablePreset('Pressure Scan', initialWavetable()),
  attackSound(preset('Grain Keys',{[P.Unison]:0,[P.Level]:38000,[P.Frame]:7000,[P.Transient]:27000,[P.AmpAttack]:0,[P.AmpDecay]:39000,[P.AmpSustain]:24000},[{source:S.Pressure,destination:P.Frame,depth:26000},{source:S.Velocity,destination:P.Transient,depth:14000}]),factoryAttackSamples[0]),
  attackSound(preset('Digital Edge',{[P.Unison]:o(P.Unison,1),[P.Level]:37000,[P.Frame]:28000,[P.Transient]:32000,[P.Osc2RatioNum]:3,[P.Osc2RatioDen]:2,[P.PhaseMod]:3500,[P.AmpAttack]:0},[{source:S.Pressure,destination:P.Frame,depth:16000},{source:S.Pressure,destination:P.PhaseMod,depth:9000}]),factoryAttackSamples[1]),
  attackSound(preset('Shimmer Bloom',{[P.Unison]:o(P.Unison,1),[P.Level]:36000,[P.Frame]:21000,[P.Transient]:34000,[P.Resonator]:o(P.Resonator,1),[P.BodyMotion]:o(P.BodyMotion,3),[P.ResonatorMix]:22000,[P.ResonatorTune]:20000,[P.AmpAttack]:27000},[{source:S.Pressure,destination:P.Frame,depth:24000},{source:S.Lfo1,destination:P.ResonatorTune,depth:10000}]),factoryAttackSamples[2]),
  tableSound(preset('Pressure Prism',{[P.Level]:37000,[P.Unison]:o(P.Unison,1),[P.UnisonMode]:o(P.UnisonMode,1),[P.BeatRate]:14000,[P.Frame]:16000,[P.Brightness]:49000,[P.Osc2RatioNum]:2,[P.PhaseMod]:2500,[P.Resonator]:o(P.Resonator,1),[P.BodyMotion]:o(P.BodyMotion,3),[P.ResonatorTune]:20000,[P.ResonatorMix]:30000,[P.BodyLevel]:18000,[P.BodyAir]:36000,[P.NaturalTuned]:56000,[P.AmpAttack]:6500,[P.AmpDecay]:39000,[P.AmpSustain]:14000,[P.AmpRelease]:39000},
    [{source:S.Pressure,destination:P.Frame,depth:16000},{source:S.Pressure,destination:P.ResonatorTune,depth:19000},{source:S.Pressure,destination:P.ResonatorDecay,depth:10000}]),'harshdigitalbois'),
  tableSound(preset('Wood Circuit',{[P.Level]:38000,[P.Unison]:0,[P.Frame]:7000,[P.Brightness]:38000,[P.Resonator]:o(P.Resonator,2),[P.ResonatorMix]:36000,[P.BodyLevel]:11000,[P.BodyAir]:24000,[P.NaturalTuned]:56000,[P.ResonatorDecay]:38000,[P.AmpAttack]:0,[P.AmpDecay]:33000,[P.AmpSustain]:4000,[P.AmpRelease]:30000},
    [{source:S.Pressure,destination:P.Frame,depth:14000},{source:S.Pressure,destination:P.ResonatorDecay,depth:12000},{source:S.Velocity,destination:P.ResonatorMix,depth:5000}],undefined,defaultFx()),'rustyblade'),
  tableSound(preset('Liquid Intervals',{[P.Level]:34000,[P.Unison]:o(P.Unison,2),[P.UnisonMode]:o(P.UnisonMode,1),[P.BeatRate]:18000,[P.Frame]:7000,[P.Brightness]:53000,[P.Resonator]:o(P.Resonator,3),[P.BodyMotion]:o(P.BodyMotion,2),[P.ResonatorMix]:36000,[P.BodyLevel]:35000,[P.BodyAir]:29000,[P.NaturalTuned]:65535,[P.ResonatorTune]:6000,[P.ResonatorDecay]:51000,[P.AmpAttack]:36500,[P.AmpSustain]:53000,[P.AmpRelease]:46500,...partialRatios([[1,1],[159,100],[273,100],[463,100]])},
    [{source:S.Pressure,destination:P.Frame,depth:30000},{source:S.Pressure,destination:P.ResonatorDecay,depth:7000},{source:S.Lfo1,destination:P.ResonatorTune,depth:3500}],[{8:18000}]),'vowels'),
  preset('Ratio Cloud',{[P.Level]:36000,[P.Frame]:25000,[P.Unison]:o(P.Unison,2),[P.UnisonMode]:o(P.UnisonMode,1),[P.BeatRate]:22000,[P.Resonator]:o(P.Resonator,3),[P.BodyMotion]:o(P.BodyMotion,3),[P.ResonatorMix]:25000,[P.BodyLevel]:18000,[P.ResonatorTune]:16000,[P.NaturalTuned]:65535,...partialRatios([[1,1],[3,2],[3,1],[6,1]])},
    [{source:S.Pressure,destination:P.Frame,depth:22000},{source:S.Lfo1,destination:P.ResonatorTune,depth:9000}],[{8:15000}]),
  preset('Ratio FM Keys',{[P.Level]:37000,[P.Unison]:0,[P.Frame]:5000,[P.Osc2RatioNum]:3,[P.Osc2RatioDen]:2,[P.PhaseMod]:7000,[P.AmpAttack]:0,[P.AmpDecay]:40000,[P.AmpSustain]:10000,[P.AmpRelease]:34000},
    [{source:S.Pressure,destination:P.PhaseMod,depth:13000},{source:S.Pressure,destination:P.Frame,depth:12000}],undefined,defaultFx()),
  preset('Glass Pad', {[P.Frame]: 9000, [P.FrameSpread]: 26000, [P.Unison]: o(P.Unison, 4), [P.Detune]: 30000, [P.Brightness]: 52000, [P.Cutoff]: 52000, [P.Resonance]: resonanceFromLinear(9000), [P.AmpAttack]: 40000, [P.AmpRelease]: 48000},
    [{source: S.Pressure, destination: P.Frame, depth: 30000}, {source: S.Lfo1, destination: P.FrameSpread, depth: 12000}], [{8: 15000}],
    fxRoutePatch(ensembleRack(1, 62000), 25, 3, 20000)),
  preset('Bend Lead', {[P.Frame]: 30000, [P.Unison]: o(P.Unison, 2), [P.Detune]: 14000, [P.WarpMode]: o(P.WarpMode, Warp.BendUp), [P.WarpAmount]: 22000, [P.Cutoff]: 47000, [P.Resonance]: resonanceFromLinear(22000), [P.AmpAttack]: 0, [P.AmpSustain]: 56000},
    [{source: S.Pressure, destination: P.WarpAmount, depth: 38000}, {source: S.Lfo1, destination: P.WarpAmount, depth: 6000}, {source: S.Velocity, destination: P.Cutoff, depth: 9000}, {source: S.Env1, destination: P.Cutoff, depth: 22464}], [{0: 0, 1: 30000, 2: 0, 3: 26000, 8: 33000}]),
  preset('Sync Bass', {[P.Frame]: 44000, [P.Unison]: 0, [P.WarpMode]: o(P.WarpMode, Warp.Sync), [P.WarpAmount]: 9000, [P.Sub]: 42000, [P.Cutoff]: 38000, [P.Resonance]: resonanceFromLinear(16000), [P.KeyTrack]: 30000, [P.AmpAttack]: 0, [P.AmpDecay]: 34000, [P.AmpSustain]: 46000, [P.AmpRelease]: 26000},
    [{source: S.Pressure, destination: P.WarpAmount, depth: 36000}, {source: S.Env1, destination: P.WarpAmount, depth: 14000}, {source: S.Env1, destination: P.Cutoff, depth: 38464}], [{0: 0, 1: 31000, 2: 0, 3: 28000}], defaultFx()),
  preset('Bell Keys', {[P.AmpDecayCurve]: curveWord(-.5), [P.AmpReleaseCurve]: curveWord(-.4), [P.Frame]: 6000, [P.Unison]: o(P.Unison, 1), [P.Detune]: 9000, [P.Transient]: 30000, [P.TransientShape]: o(P.TransientShape, 1), [P.Resonator]: o(P.Resonator, 1), [P.ResonatorMix]: 34000, [P.ResonatorDecay]: 42000, [P.AmpAttack]: 0, [P.AmpDecay]: 46000, [P.AmpSustain]: 12000, [P.AmpRelease]: 44000},
    [{source: S.Velocity, destination: P.Transient, depth: 24000}, {source: S.Pressure, destination: P.ResonatorDecay, depth: 18000}, {source: S.Pressure, destination: P.Frame, depth: 16000}]),
  preset('Breath Choir', {[P.Frame]: 3000, [P.FrameSpread]: 14000, [P.Unison]: o(P.Unison, 4), [P.Detune]: 20000, [P.Noise]: 15000, [P.Transient]: 20000, [P.TransientShape]: o(P.TransientShape, 2), [P.FilterMode]: o(P.FilterMode, 1), [P.Cutoff]: 41000, [P.Resonance]: resonanceFromLinear(26000), [P.AmpAttack]: 43000, [P.AmpRelease]: 46000},
    [{source: S.Pressure, destination: P.Cutoff, depth: 14000}, {source: S.Lfo1, destination: P.Cutoff, depth: 3500}, {source: S.Pressure, destination: P.Noise, depth: 12000}], [{8: 31000}], ensembleRack(1)),
];
