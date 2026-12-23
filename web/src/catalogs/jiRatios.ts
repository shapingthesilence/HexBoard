/** The ratios Dynamic JI may tune to in a tuning (HexBoard Advanced): the
 * choice it starts with and its own tables, as UserTuning field 0x2D keeps
 * them. docs: preset-sync-sysex.md, User Tuning Object. */
export type Ratio = readonly [numerator: number, denominator: number];
export interface RatioTable {
  name: string;
  /** Where the ratios repeat: the octave (2/1), or 3/1 for tunings without octaves such as Bohlen–Pierce. */
  repeat: 2 | 3;
  ratios: Ratio[];
}
export interface TuningRatios {
  /** A prime limit, or `ratioTableChoice` + the index of one of the tables. */
  choice: number;
  tables: RatioTable[];
}
export const primeLimits = [3, 5, 7, 11, 13] as const;
export const defaultPrimeLimit = 5;
export const ratioTableChoice = 0x80;
export const ratioLimits = { tables: 8, ratios: 64, name: 12, term: 16384, bytes: 1024 } as const;

const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
export function reduceRatio([a, b]: Ratio): Ratio {
  const divisor = gcd(a, b);
  return [a / divisor, b / divisor];
}
export const ratioText = ([a, b]: Ratio) => `${a}/${b}`;
export const ratioCents = ([a, b]: Ratio) => 1200 * Math.log2(a / b);
export const ratioTableName = (value: string) => value.replace(/[^\x20-\x7e]/g, "").trim().slice(0, ratioLimits.name);

/** Ratios typed as 3/2 or 3:2, separated by spaces or commas. */
export function parseRatios(text: string): Ratio[] {
  const parts = text.split(/[\s,;]+/).filter(Boolean), ratios: Ratio[] = [];
  if (!parts.length) throw Error("Add at least one ratio, such as 3/2.");
  for (const part of parts) {
    const match = /^(\d+)[/:](\d+)$/.exec(part), ratio = match ? [Number(match[1]), Number(match[2])] as const : undefined;
    if (!ratio || !ratio[0] || !ratio[1]) throw Error(`“${part}” is not a ratio. Write it like 3/2.`);
    const reduced = reduceRatio(ratio);
    if (Math.max(...reduced) > ratioLimits.term) throw Error(`${part} is too large. Use numbers up to ${ratioLimits.term}.`);
    if (!ratios.some((known) => known[0] === reduced[0] && known[1] === reduced[1])) ratios.push(reduced);
  }
  if (ratios.length > ratioLimits.ratios) throw Error(`A table holds up to ${ratioLimits.ratios} ratios.`);
  return ratios;
}

const whole = (value: unknown, low: number, high: number): value is number => Number.isInteger(value) && Number(value) >= low && Number(value) <= high;
const fieldBytes = (tables: RatioTable[]) => tables.reduce((sum, table) => sum + 3 + table.name.length + 4 * table.ratios.length, 1);
const choiceExists = (choice: number, tables: number) => (primeLimits as readonly number[]).includes(choice) || (choice >= ratioTableChoice && choice < ratioTableChoice + tables);
/** Checks a tuning's ratios. Undefined for those every tuning has without any. */
export function validateTuningRatios(value: unknown): TuningRatios | undefined {
  if (value === undefined || value === null) return undefined;
  const source = value as TuningRatios, bad = Error("Invalid Dynamic JI ratios.");
  if (!Array.isArray(source.tables) || source.tables.length > ratioLimits.tables || !whole(source.choice, 0, 255) || !choiceExists(source.choice, source.tables.length)) throw bad;
  const tables = source.tables.map((table): RatioTable => {
    if (!table || typeof table.name !== "string" || !table.name || ratioTableName(table.name) !== table.name || (table.repeat !== 2 && table.repeat !== 3) ||
        !Array.isArray(table.ratios) || !table.ratios.length || table.ratios.length > ratioLimits.ratios ||
        table.ratios.some((ratio) => !Array.isArray(ratio) || ratio.length !== 2 || !ratio.every((term) => whole(term, 1, ratioLimits.term)))) throw bad;
    return { name: table.name, repeat: table.repeat, ratios: table.ratios.map(([a, b]) => [a, b] as const) };
  });
  if (fieldBytes(tables) > ratioLimits.bytes) throw Error("These tables hold more ratios than a HexBoard can keep. Remove some.");
  return !tables.length && source.choice === defaultPrimeLimit ? undefined : { choice: source.choice, tables };
}
export function encodeTuningRatios(value: TuningRatios | undefined): Uint8Array | undefined {
  const ratios = validateTuningRatios(value);
  if (!ratios) return undefined;
  const bytes = [ratios.choice];
  for (const table of ratios.tables) {
    bytes.push(table.name.length, ...Array.from(table.name, (c) => c.charCodeAt(0)), table.repeat, table.ratios.length);
    for (const ratio of table.ratios) for (const term of ratio) bytes.push(term & 255, term >> 8);
  }
  return Uint8Array.from(bytes);
}
export function decodeTuningRatios(bytes: Uint8Array | undefined): TuningRatios | undefined {
  if (!bytes) return undefined;
  const tables: RatioTable[] = [];
  for (let at = 1; at < bytes.length;) {
    const length = bytes[at++], name = String.fromCharCode(...bytes.slice(at, at += length)), repeat = bytes[at++] as 2 | 3, count = bytes[at++];
    if (!count || at + 4 * count > bytes.length) throw Error("Invalid Dynamic JI ratios.");
    tables.push({ name, repeat, ratios: Array.from({ length: count }, (_, i) => [bytes[at + 4 * i] | bytes[at + 4 * i + 1] << 8, bytes[at + 4 * i + 2] | bytes[at + 4 * i + 3] << 8] as const) });
    at += 4 * count;
  }
  return validateTuningRatios({ choice: bytes[0], tables });
}
