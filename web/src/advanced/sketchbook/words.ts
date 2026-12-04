// Name words, with the same rules as the HexBoard (sketchbook_core.h).
export const MAX_WORDS = 256;
export const MAX_LETTERS = 7;
export const MAX_NAME = 19;
export const RECENT = 8;
export const DEFAULT_ADJECTIVES = "Amber Azure Bold Brassy Breezy Bright Calm Clever Cobalt Copper Coral Cosmic Crimson Crisp Curious Dreamy Dusky Early Fuzzy Gentle Giant Glassy Golden Hazel Hidden Hollow Humming Hushed Indigo Ivory Jade Jolly Lazy Lofty Lucky Lunar Mellow Merry Misty Mossy Neon Nimble Pastel Polar Quiet Rainy Rusty Sandy Secret Silky Silver Sleepy Snowy Solar Starry Stormy Sunny Swift Tidal Tiny Velvet Violet Wild Woolly".split(" ");
export const DEFAULT_NOUNS = "Acorn Badger Balloon Beetle Bison Bubble Button Cactus Candle Canyon Castle Clover Comet Compass Crane Dolphin Ember Feather Fern Finch Firefly Fox Galaxy Garden Gecko Glacier Hare Heron Island Kettle Kite Koala Lagoon Lantern Lark Lynx Maple Marble Meadow Moth Nebula Newt Orbit Orchid Otter Owl Panda Pebble Pelican Planet Prism Quartz Raven Ribbon River Robin Rocket Swan Teacup Thistle Tulip Walrus Willow Wren".split(" ");

export function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}
export function splitWords(input: string): string[] {
  return input.split(/[\s,;]+/).filter(Boolean);
}
export interface AddResult { words: string[]; added: string[]; refused: string[]; errors: string[] }
/** Adds typed or pasted words to a list, refusing each invalid word with its reason. */
export function addWords(list: readonly string[], input: string, label: string): AddResult {
  const words = [...list], added: string[] = [], refused: string[] = [], errors: string[] = [];
  const seen = new Set(words.map(w => w.toLowerCase()));
  for (const part of splitWords(input)) {
    const word = capitalise(part);
    let error = "";
    if (!/^[A-Za-z]+$/.test(part)) error = `“${part}” has characters the screen can't show. Use letters A to Z.`;
    else if (part.length > MAX_LETTERS) error = `“${word}” has ${part.length} letters. Words fit the screen at ${MAX_LETTERS} or fewer.`;
    else if (seen.has(word.toLowerCase())) error = `“${word}” is already in ${label}.`;
    else if (words.length >= MAX_WORDS) error = `${label} is full at ${MAX_WORDS} words.`;
    if (error) { refused.push(part); errors.push(error); continue; }
    words.push(word); added.push(word); seen.add(word.toLowerCase());
  }
  return { words, added, refused, errors };
}
export function sortWords(words: readonly string[]): string[] {
  return [...words].sort((a, b) => a.localeCompare(b, "en"));
}
export function sameLists(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((w, i) => w === b[i]);
}
/** Names: letters, digits and single spaces, starting with a letter. */
export function validName(name: string): boolean {
  return name.length > 0 && name.length <= MAX_NAME && /^[A-Za-z][A-Za-z0-9]*( [A-Za-z0-9]+)*$/.test(name);
}
/** A few names the board could pick next: no word repeats between them. */
export function sampleNames(adjectives: readonly string[], nouns: readonly string[], count: number, random = Math.random): string[] {
  if (!adjectives.length || !nouns.length) return [];
  const names: string[] = [];
  const usedA = new Set<string>(), usedN = new Set<string>();
  for (let tries = 0; names.length < count && tries < count * 20; tries += 1) {
    const a = adjectives[Math.floor(random() * adjectives.length)], n = nouns[Math.floor(random() * nouns.length)];
    const fresh = (!usedA.has(a) || usedA.size >= adjectives.length) && (!usedN.has(n) || usedN.size >= nouns.length);
    if (!fresh && tries < count * 10) continue;
    usedA.add(a); usedN.add(n); names.push(`${a} ${n}`);
  }
  return names;
}
