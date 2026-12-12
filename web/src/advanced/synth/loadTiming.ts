// RP2350A 250 MHz / 44.1 kHz. Replace these estimates from the checked-in
// main-USB switching measurements; completion always requires device readiness.
export const engineNames: Record<number, string> = { 2: 'Physical Strings', 3: 'Physical Strings', 6: 'Sampler', 7: 'Wavetable' };
export const prepareTimeMs: Record<number, number> = { "2": 3050, "3": 3050, "7": 2600 };
export const prepareEstimate = (engine: number) => prepareTimeMs[engine] ?? 4000;
export function estimatedProgress(elapsed: number, expected: number) { const x = Math.max(0, elapsed) / Math.max(1, expected); return x <= 1 ? .95 * x : .95 + .04 * (1 - Math.exp(1 - x)); }
