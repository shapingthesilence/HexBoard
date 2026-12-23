// Pressure sensor smoothing: the board's per-frame trace of one key and the
// numbers a player needs to tune the filter. The board filters every scanner
// frame (893 µs) before the response curve; audio engines separately ramp the
// 8 ms updates it sends. These helpers only describe; the board does the work.
export const FRAME_US = 893;
export const SEND_INTERVAL_US = 8000;
export const SMOOTHING_MAX_US = 100000;
export const THRESHOLD_MAX = 6554;
// The board's fixed sensor smoothing: 12 ms and about one ADC count.
export const DEFAULT_SMOOTHING = [12000, 192] as const;
// Developer tuner, hidden: the board's smoothing is fixed and not saved. Set
// true to tune it live (unsaved) under Calibration → Pressure.
export const SHOW_PRESSURE_SMOOTHING = false;

export interface TraceFrame { frame: number; input: number; smoothed: number; sent: number }

const digits = (text: string, at: number) =>
  ((text.charCodeAt(at) - 48) << 12) | ((text.charCodeAt(at + 1) - 48) << 6) | (text.charCodeAt(at + 2) - 48);

/**
 * Frames of `key` from a live reply. `ptrace,key,firstFrame,` carries six
 * characters per frame: unsmoothed then smoothed pressure, each three 6-bit
 * digits ('0' + value). `psent,key,frame,value` marks the value sent changing.
 * `sent` carries over between replies; pass the last frame's.
 */
export function parseTrace(lines: string[], key: number, previousSent = 0): { frames: TraceFrame[]; dropped: number | null } {
  const frames: TraceFrame[] = [];
  let dropped: number | null = null, sent = previousSent;
  for (const line of lines) {
    if (line.startsWith("ptrace_dropped,")) { const n = Number(line.slice(15)); if (Number.isInteger(n) && n >= 0) dropped = n; continue; }
    const change = /^psent,(\d+),(\d+),(\d+)$/.exec(line);
    if (change) { if (Number(change[1]) === key) sent = Math.min(65535, Number(change[3])); continue; }
    const match = /^ptrace,(\d+),(\d+),((?:[0-o]{6})+)$/.exec(line);
    if (!match || Number(match[1]) !== key) continue;
    const first = Number(match[2]), data = match[3];
    for (let i = 0; i < data.length; i += 6) {
      const input = digits(data, i), smoothed = digits(data, i + 3);
      if (input > 65535 || smoothed > 65535) break;
      frames.push({ frame: first + i / 6, input, smoothed, sent });
    }
  }
  return { frames, dropped };
}

/** Keep the most recent `limit` frames in frame order, dropping any from before a restart. */
export function appendTrace(previous: TraceFrame[], incoming: TraceFrame[], limit = 2800): TraceFrame[] {
  if (!incoming.length) return previous;
  const kept = previous.length && incoming[0].frame <= previous[previous.length - 1].frame ? [] : previous;
  const next = kept.concat(incoming);
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** Per-frame coefficient for a time constant, as the board computes it. */
export function smoothingAlpha(timeUs: number) {
  return timeUs <= 0 ? 1 : 1 - Math.exp(-FRAME_US / timeUs);
}
/** Time for a step to reach 90% after the sensor filter (the 8 ms send gate and audio ramp come on top). */
export function riseMs(timeUs: number) {
  if (timeUs <= 0) return 0;
  return Math.ceil(Math.log(.1) / Math.log(1 - smoothingAlpha(timeUs))) * FRAME_US / 1000;
}
/** How much white sensor noise the filter leaves (standard deviation ratio). */
export function noiseRatio(timeUs: number) {
  const alpha = smoothingAlpha(timeUs);
  return Math.sqrt(alpha / (2 - alpha));
}

export interface TraceStats { held: boolean; noise: number; residual: number; sendsPerSecond: number; seconds: number }
/**
 * Noise from frame-to-frame differences (white noise: difference SD = √2 × SD),
 * which ignores slow hand movement; residual applies the filter's measured
 * reduction. Values are 0–100%. Only frames with pressure (key held) count.
 */
export function traceStats(frames: TraceFrame[], timeUs: number, window = 1120): TraceStats {
  const recent = frames.slice(-window).filter(f => f.input > 0 && f.input < 65535);
  const seconds = frames.length > 1 ? Math.min(window, frames.length) * FRAME_US / 1e6 : 0;
  let sends = 0;
  const span = frames.slice(-window);
  for (let i = 1; i < span.length; i++) if (span[i].sent !== span[i - 1].sent) sends++;
  if (recent.length < 32) return { held: false, noise: 0, residual: 0, sendsPerSecond: seconds ? sends / seconds : 0, seconds };
  let sum = 0, count = 0;
  for (let i = 1; i < recent.length; i++) if (recent[i].frame === recent[i - 1].frame + 1) {
    const d = recent[i].input - recent[i - 1].input; sum += d * d; count++;
  }
  const noise = count ? Math.sqrt(sum / count / 2) / 65535 * 100 : 0;
  return { held: true, noise, residual: noise * noiseRatio(timeUs), sendsPerSecond: seconds ? sends / seconds : 0, seconds };
}
