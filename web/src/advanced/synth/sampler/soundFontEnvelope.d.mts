export function boardCurve(x: number, bend: number): number;
export function fitStage(depth: number, bend?: number): { scale: number; bend: number; error: number };
export function fitEnvelopes(regions: { decay?: number; release?: number; sustain?: number; lowMidi: number; highMidi: number }[]): { decayShape: number; releaseShape: number };
