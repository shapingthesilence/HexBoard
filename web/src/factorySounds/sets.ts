// The factory sounds a HexBoard Advanced has been given, in the order they came
// out. To offer owners new ones, add the sounds to factory-wavetable-pack.json
// and list them here as one more set: every board that was not offered that set
// then gets a card in Sync. A sound's folder and name must match the pack's.
// Kept apart from the pack, which is large, so the top bar can load this alone.

export type FactorySoundName = readonly [folder: string, name: string];

export const factorySoundSets: readonly (readonly FactorySoundName[])[] = [
  // 1: the launch set, on every board when it ships.
  [
    ["BELLS", "Ice Mallet"],
    ["PLUCKS", "Nostalgic Nylon"],
    ["LEADS", "Small Talk"],
    ["KEYS", "Brass Attack"],
    ["PLUCKS", "Nostalgic Steelstring"],
    ["LEADS", "2Much Confidence"],
    ["ARPS", "Getting Tilted"],
    ["SYNTHS", "Forbidden Echoes"],
    ["BELLS", "Digital Homestead"],
    ["LEADS", "Speedy Beach"],
    ["BASSES", "StationX"],
    ["PLUCKS", "Ascension"],
    ["BELLS", "Accidental Island"],
    ["BELLS", "Block Games"],
    ["KEYS", "Electric Piano"],
    ["BELLS", "Snowmelt"],
    ["Init Folder", "Init Patch"],
    ["PADS", "Titanium Tunnel"],
    ["SYNTHS", "Idiomas"],
    ["PADS", "ThornDream"],
    ["PLUCKS", "The 80's Called"],
    ["SYNTHS", "SuperSawce"],
    ["BELLS", "Icicle Tears"],
    ["PADS", "Wishful Trees"],
    ["LEADS", "Bob The Ripper"],
    ["BELLS", "Bedtime Story"],
    ["PADS", "Astral Antenna"],
    ["BASSES", "Mariel's Castle"],
    ["SYNTHS", "Lonely Planet"],
    ["PLUCKS", "Dwarf Planet"],
    ["LEADS", "Look Mom I Skillex"],
    ["SYNTHS", "Shadowaver"]
  ]
];

/** The sounds a board has not been offered. `offered` is its own count: 0 before anyone asked, null when it does not keep one. */
export function soundsSince(offered: number | null | undefined, sets = factorySoundSets): FactorySoundName[] {
  return offered == null ? [] : sets.slice(Math.max(offered, 1)).flat();
}

/** Sent when a board was given every factory sound some other way. */
export const factorySoundsGiven = "hexboard-factory-sounds-given";
