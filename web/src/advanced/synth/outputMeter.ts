/** The board's output level, as reported with each expression poll (about 16
 * times a second while an editor is open). The board sends the loudest output
 * and the lowest limiter gain since the previous poll, so short peaks between
 * polls are not missed. */
export interface MeterReading {
  /** Loudest output since the previous reading, 0…1 of full scale. */
  peak: number;
  /** Lowest limiter gain since the previous reading; 1 when it left the sound alone. */
  limiter: number;
  /** When the reading arrived (ms). */
  at: number;
}
let reading: MeterReading = {peak: 0, limiter: 1, at: 0};
const listeners = new Set<(reading: MeterReading) => void>();
export function publishMeter(peak: number, limiter: number, at = Date.now()) {
  reading = {peak, limiter, at};
  listeners.forEach(listener => listener(reading));
}
export function subscribeMeter(listener: (reading: MeterReading) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const meterReading = () => reading;

export const meterFloorDb = -48;
/** Level in dB for a 0…1 peak, limited to the meter's range. */
export const meterDb = (peak: number) => peak <= 0 ? meterFloorDb : Math.max(meterFloorDb, Math.min(0, 20 * Math.log10(peak)));
/** Bar length 0…1 for a peak. */
export const meterPosition = (peak: number) => (meterDb(peak) - meterFloorDb) / -meterFloorDb;
/** The limiter is working when it holds the level more than about half a dB down. */
export const meterLimiting = (limiter: number) => limiter < .94;

/** What the meter shows between readings: the bar falls back at a steady rate,
 * the peak mark holds for a moment and then follows, and a reading older than
 * the poll interval counts as silence. */
export interface MeterDisplay { level: number; hold: number; heldAt: number; limiting: boolean }
export const idleMeter = (): MeterDisplay => ({level: 0, hold: 0, heldAt: 0, limiting: false});
const fallPerSecond = 1.6, holdMs = 1200, staleMs = 400;
export function advanceMeter(display: MeterDisplay, latest: MeterReading, now: number, elapsedMs: number): MeterDisplay {
  const fresh = now - latest.at < staleMs;
  const target = fresh ? meterPosition(latest.peak) : 0;
  const level = Math.max(target, display.level - fallPerSecond * elapsedMs / 1000, 0);
  let {hold, heldAt} = display;
  if (level >= hold) { hold = level; heldAt = now; }
  else if (now - heldAt > holdMs) hold = Math.max(level, hold - fallPerSecond * elapsedMs / 1000);
  return {level, hold, heldAt, limiting: fresh && meterLimiting(latest.limiter)};
}
