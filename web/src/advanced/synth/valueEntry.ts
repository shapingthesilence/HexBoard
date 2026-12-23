/** Typed knob values. A typed entry is read in the units the readout shows, and
 * the knob moves to the setting whose readout matches it best, so every knob's
 * own formatting decides what it accepts. A bare number uses the readout's unit;
 * a unit may be added (7¢, 1 st, 2.5 kHz, 300 ms, -6 dB, 3/2). */

type Dimension = 'pitch' | 'frequency' | 'time' | 'level' | 'percent' | 'ratio' | 'angle' | 'tempo' | 'rate';
const units: Record<string, [Dimension, number]> = {
  '¢': ['pitch', 1], c: ['pitch', 1], ct: ['pitch', 1], cent: ['pitch', 1], cents: ['pitch', 1],
  st: ['pitch', 100], semi: ['pitch', 100], semis: ['pitch', 100], semitone: ['pitch', 100], semitones: ['pitch', 100],
  oct: ['pitch', 1200], octave: ['pitch', 1200], octaves: ['pitch', 1200],
  hz: ['frequency', 1], khz: ['frequency', 1000], k: ['frequency', 1000],
  ms: ['time', .001], s: ['time', 1], sec: ['time', 1], secs: ['time', 1], second: ['time', 1], seconds: ['time', 1],
  db: ['level', 1], '%': ['percent', 1], '×': ['ratio', 1], x: ['ratio', 1],
  '°': ['angle', 1], deg: ['angle', 1], bpm: ['tempo', 1], '/s': ['rate', 1],
};
const unitPattern = /^\s*(khz|hz|ms|bpm|db|cents?|ct|semitones?|semis?|st|octaves?|oct|seconds?|secs?|sec|deg|\/s|[%×°¢xksc])(?![a-z])/;
/** Words that give a readout its sign: Fast/Slow curves, L/R offsets. */
const signs: Record<string, number> = {fast: -1, slow: 1, l: -1, left: -1, r: 1, right: 1};

export interface Reading {
  /** Normalised text, for exact matches such as Off or Straight. */
  text: string;
  /** The number in the dimension's base unit (cents, Hz, seconds…). */
  value?: number;
  dimension?: Dimension;
  /** Base units per written unit, so a bare typed number can borrow it. */
  scale: number;
  words: string;
}

const normalise = (text: string) => text.toLowerCase().replace(/[−–]/g, '-').replace(/±/g, '').replace(/\s+/g, ' ').trim();

export function parseReading(input: string): Reading {
  const text = normalise(input);
  let sign = 1;
  const kept = text.split(' ').filter(token => { const s = signs[token]; if (s === undefined) return true; sign *= s; return false; }).join(' ');
  // 1,200 is a thousand; 1,5 is one and a half.
  const plain = kept.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/,/g, '.');
  const number = /([+-]?)\s*(∞|inf(?:inity)?|\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(plain);
  if (!number) return {text, scale: 1, words: words(plain)};
  let before = plain.slice(0, number.index), after = plain.slice(number.index + number[0].length), unit: [Dimension, number] | undefined;
  const suffix = unitPattern.exec(after);
  if (suffix) { unit = units[suffix[1]]; after = after.slice(suffix[0].length); }
  else if (/(×|\bx)\s*$/.test(before)) { unit = units['×']; before = before.replace(/(×|\bx)\s*$/, ''); }
  const magnitude = /^[∞i]/.test(number[2]) ? Infinity : Number(number[2] + (number[3] ?? ''));
  const value = sign * (number[1] === '-' ? -1 : 1) * magnitude * (unit?.[1] ?? 1);
  return {text, value, dimension: unit?.[0], scale: unit?.[1] ?? 1, words: words(`${before} ${after}`)};
}
const words = (text: string) => text.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

/** How far a readout is from what was typed; Infinity when it cannot match. */
function distance(typed: Reading, reading: Reading) {
  if (typed.text === reading.text) return 0;
  if (typed.value === undefined || reading.value === undefined) return Infinity;
  if (typed.dimension && reading.dimension !== typed.dimension) return Infinity;
  if (typed.words && !reading.words.includes(typed.words)) return Infinity;
  if (typed.value === reading.value) return 0;
  const d = Math.abs(typed.value - reading.value);
  return Number.isNaN(d) ? Infinity : d;
}

/** Reads typed text in the context of what the readout shows now. */
export function readTyped(input: string, shown: string): Reading {
  const now = parseReading(shown), typed = parseReading(input);
  // 3/2 on a ratio readout.
  const fraction = /^\s*×?\s*(\d+\.?\d*)\s*[/:]\s*(\d+\.?\d*)\s*×?\s*$/.exec(normalise(input));
  if (fraction && now.dimension === 'ratio') return {...typed, value: Number(fraction[1]) / Number(fraction[2]), dimension: 'ratio', scale: 1, words: ''};
  if (typed.value !== undefined && !typed.dimension && now.dimension) return {...typed, value: typed.value * now.scale, dimension: now.dimension, scale: now.scale};
  return typed;
}

/** The setting in [min, max] whose readout best matches the typed text, or undefined if none can.
 * A long run of settings with the same readout resolves to its middle. */
export function matchReadout(input: string, describe: (value: number) => string, min: number, max: number, shown = describe(min)): number | undefined {
  const seen = new Map<number, Reading>();
  const read = (v: number) => { let r = seen.get(v); if (!r) { r = parseReading(describe(v)); seen.set(v, r); } return r; };
  let typed = readTyped(input, shown);
  if (typed.value === undefined && !typed.text) return;
  // A bare 440 on a knob showing kHz means Hz: switch units only when the shown one
  // misses the range by more than tenfold and the other fits.
  const bare = parseReading(input).value, ends = [read(min).value, read(max).value];
  if (bare !== undefined && !parseReading(input).dimension && typed.dimension && alternateScales[typed.dimension] && ends.every(v => v !== undefined && Number.isFinite(v))) {
    const [low, high] = [Math.min(ends[0]!, ends[1]!), Math.max(ends[0]!, ends[1]!)], fits = (v: number) => v >= low && v <= high, v = typed.value!;
    const miss = v > high ? v / high : v < low ? (v > 0 ? low / v : Infinity) : 1;
    if (miss > 10) { const scale = alternateScales[typed.dimension]!.find(s => fits(bare * s)); if (scale) typed = {...typed, value: bare * scale, scale}; }
  }
  const stride = Math.max(1, Math.ceil((max - min) / 4096));
  let best = min, nearest = Infinity;
  const consider = (v: number) => { const d = distance(typed, read(v)); if (d < nearest) { best = v; nearest = d; } };
  for (let v = min; v < max; v += stride) consider(v);
  consider(max);
  if (nearest === Infinity) return;
  const around = best;
  for (let v = Math.max(min, around - 2 * stride); v <= Math.min(max, around + 2 * stride); ++v) consider(v);
  const text = read(best).text;
  let low = best, high = best;
  while (low > min && best - low < 8192 && read(low - 1).text === text) --low;
  while (high < max && high - best < 8192 && read(high + 1).text === text) ++high;
  // 100% means the end itself, not the middle of the settings that show 100%.
  return low === min ? min : high === max ? max : Math.round((low + high) / 2);
}
const alternateScales: Partial<Record<Dimension, number[]>> = {frequency: [1, 1000], time: [.001, 1]};

export type ValueParser = (input: string, shown: string) => number | undefined;
/** For knobs whose setting is an integer index or word: match the readout. */
export const readoutParser = (describe: (value: number) => string, min = 0, max = 65535): ValueParser =>
  (input, shown) => matchReadout(input, describe, min, max, shown);
/** Tries each parser in turn. */
export const eitherParser = (...parsers: ValueParser[]): ValueParser =>
  (input, shown) => { for (const parse of parsers) { const v = parse(input, shown); if (v !== undefined) return v; } };
/** For knobs whose value already is the quantity, in `unit` (cents, ms, Hz, dB or '' for 0…1). */
export function quantityParser(unit: string, min: number, max: number): ValueParser {
  const own = parseReading(`1 ${unit}`);
  return input => {
    const typed = parseReading(input);
    if (typed.value === undefined || typed.words) return;
    let value: number;
    if (!own.dimension) value = typed.dimension === 'percent' ? typed.value / 100 : typed.dimension ? NaN : typed.value;
    else value = !typed.dimension ? typed.value : typed.dimension === own.dimension ? typed.value / own.scale : NaN;
    if (Number.isNaN(value)) return;
    return Math.max(min, Math.min(max, value));
  };
}

/** Cents as whole numbers, with a tenth when the value sits between them. */
export function centsText(cents: number) {
  const tenths = Math.round(cents * 10) / 10 || 0;
  return Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1);
}
export const signedCents = (cents: number) => { const text = centsText(cents); return `${Number(text) > 0 ? '+' : ''}${text}¢`; };
/** A modulation depth (±65536 = the knob's whole range) as percent of the range. */
export const depthPercent = (depth: number) => `${Math.round(depth / 65536 * 100)}%`;
export const depthParser: ValueParser = readoutParser(depthPercent, -65536, 65536);
