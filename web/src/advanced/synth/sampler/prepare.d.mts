import type {Motion} from "./motion.mjs";
export interface Recording {
  id?: string;
  name?: string;
  channels: Float32Array[];
  rate: number;
  rootMidi: number;
  pitchSource?: "metadata" | "analysis" | "name" | "fallback" | "manual";
  /** Note written in the source file name (C4 = 60), kept as a cross-check. */
  namedMidi?: number;
  pitchConfidence?: number;
  pitchVariation?: number;
  pitchSuggestion?: number;
  mode?: 0 | 1 | 2 | 3;
  normalize?: boolean;
  start?: number;
  end?: number;
  loopStart?: number;
  loopEnd?: number;
  crossfade?: number;
  source?: string;
}
export interface Zone {
  motion?:Partial<Motion>;
  resonance?:number;
  fixedVelocity?:number;
  fixedNote?:number;
  tuneCents?:number;
  damper?:0|1|2;
  asset: number;
  lowMidi?: number;
  highMidi?: number;
  key?: number;
  velocityLow?: number;
  velocityHigh?: number;
  gain?: number;
  pan?: number;
  /** The group this region's notes belong to, 0 to 255; 0 is none. */
  choke?: number;
  /** The group whose notes silence this region; its own group when left out. */
  cutBy?: number;
  /** Its place among regions that overlap it, 0 to 15: they play in turn, lowest first. */
  roundRobin?: number;
  fixed?: boolean;
  color?: string;
  /**
   * Decay and release fall in a straight line in decibels, as a SoundFont plays them: `decay`
   * and `release` are then how long a 100 dB fall takes, and the decay ends at the sustain
   * level. Firmware before 1.0.14 plays the nearest curved stages instead.
   */
  straight?: boolean;
  attack?: number;
  decay?: number;
  sustain?: number;
  release?: number;
  delay?: number;
  hold?: number;
  cutoff?: number;
  keyTrack?: number;
  velocityCurve?: number;
}
export interface Settings {
  attack?: number;
  decay?: number;
  sustain?: number;
  release?: number;
  cutoff?: number;
  resonance?: number;
  pressure?: number;
  pressureGain?: number;
  space?: number;
  roomDecay?:number;
  roomTone?:number;
  roomWidth?:number;
  ensemble?:number;
  drive?:number;
  velocityCutoff?:number;
  /** How strongly loudness follows velocity: 1 plays the regions' own curves. */
  velocitySensitivity?:number;
  fastRelease?: number;
  releaseResponse?: number;
  releaseCurve?: number;
  pedalRelease?: number;
  pianoDamper?: number;
  /** Glide as one word: see glide.mjs. */
  glide?: number;
  /** 1 while glide is switched off; the word is kept. */
  glideOff?: number;
  pianoKeyNoise?: number;
  pianoPedalNoise?: number;
  pianoStringRelease?: number;
  pianoResonance?: number;
  /** Amp envelope segment bends, -1..1 (0 straight); shared Modulators curve. */
  attackShape?: number;
  decayShape?: number;
  releaseShape?: number;
}
export interface Performance {
  format: "hexboard.performance.v1";
  values: number[];
  steps: {
    on: boolean;
    tie: boolean;
    velocity: number;
    probability: number;
    ratchets: number;
  }[];
}
export interface Patch {
  motion?:Partial<Motion>;
  playback?: { voices: number; tails: number };
  name?: string;
  assets: Recording[];
  zones?: Zone[];
  settings?: Settings;
  velocityEngine?: number;
  performance?: Performance;
  /** How Dynamic JI moves the sound's notes; absent at the defaults. */
  dynamicJi?: import("../jiSettings.mjs").JiSettings;
  /** The sound's effects rack. Stored only when it changes the sound; a sound with one needs firmware that hosts the rack in EmberTape. */
  rack?: import("../schema.ts").FxRack;
  /** Records of the sound file that this editor does not know, kept to be written back. */
  more?: { label: string; version: number; flags?: number; body: Uint8Array }[];
  storage?: "auto" | "resident" | "streaming";
  pitchQuality?: "balanced" | "clean" | "character";
  provenance?: string;
  preparedSource?: Uint8Array;
}
export interface Progress {
  label: string;
  asset: number;
  total: number;
  level: number;
}
export interface Prepared {
  auditionPatch?: Patch;
  bytes: Uint8Array;
  assets: { name?: string; frames: number; levels: number; channels: number }[];
  sourceBytes: number;
  residentBytes: number;
  streaming: boolean;
  warnings: string[];
}
export const rate: number;
export function crc32(bytes: Uint8Array): number;
export function wav(bytes: ArrayBuffer): {
  channels: Float32Array[];
  rate: number;
  loopStart?: number;
  loopEnd?: number;
  rootMidi?: number;
};
export function suggestRoot(
  channels: Float32Array[],
): { midi: number; confidence: number } | undefined;
export function resample(
  channels: Float32Array[],
  inputRate: number,
  periodic?: boolean,
): Float32Array[];
export function downsample(
  channels: Float32Array[],
  periodic?: boolean,
): Float32Array[];
export function preparePatch(
  patch: Patch,
  onProgress?: (progress: Progress) => void,
): Promise<Prepared>;
