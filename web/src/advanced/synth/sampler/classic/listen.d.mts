/** Centre of a spectrum band in Hz. */
export function bandHz(band: number): number;
/** Power in each band at one moment of a recording. */
export function spectrumAt(x: Float32Array, seconds: number, rate: number): Float64Array;
/** How many cents b is above a. Each is a left and a right side. */
export function centsBetween(a: Float32Array[], b: Float32Array[], rate: number): number;
