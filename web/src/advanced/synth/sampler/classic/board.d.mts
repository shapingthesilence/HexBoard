import type { SynthPresetInput } from "../../../../catalogs/synthPresets.ts";
import type { Patch } from "../prepare.mjs";

/** The settings saved around a sound's recordings. Only Drive and Amp Env change the sampler. */
export type BoardPreset = Partial<Pick<SynthPresetInput, "values" | "sampler">>;

interface BoardRecording {
  offset: number;
  frames: number;
  mode: number;
  loopStart: number;
  loopEnd: number;
  rate: number;
  rootHz: number;
}
interface BoardEnvelope {
  attackSamples: number;
  holdSamples: number;
  decaySamples: number;
  sustainLevel: number;
  releaseSamples: number;
  attackStep: number;
  decayStep: number;
}
interface BoardRegion {
  recording: BoardRecording;
  low: number;
  high: number;
  velocityLow: number;
  velocityHigh: number;
  gain: number;
  keyTrack: number;
  delaySamples: number;
  envelope: BoardEnvelope;
}
/** A sound in the board's own units. Plain data, so it can be posted to the audio thread. */
export interface BoardInstrument {
  samples: Int16Array;
  regions: BoardRegion[];
  drive: number;
}

export const boardRate: number;
export const boardVoices: number;
export function boardInstrument(patch: Patch, preset?: BoardPreset): BoardInstrument;
export class BoardEngine {
  load(instrument: BoardInstrument): void;
  /** key: a MIDI note number, which may have a fraction. */
  noteOn(key: number): void;
  noteOff(key: number): void;
  allNotesOff(): void;
  readonly silent: boolean;
  next(): number;
  render(output: Float32Array): void;
}
export class BoardResampler {
  constructor(engine: BoardEngine, rate: number);
  render(output: Float32Array): void;
}
