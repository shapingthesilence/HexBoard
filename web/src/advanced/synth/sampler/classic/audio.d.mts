export const BOARD_RATE: number;
/** A recording as the board reads it: step is how far it moves per output sample. */
export function board(x: Float32Array, loop: number[] | null, step: number, count: number): Float32Array;
