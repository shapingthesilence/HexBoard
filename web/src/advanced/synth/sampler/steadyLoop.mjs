// Where a held note's recording starts to repeat itself.
//
// Many sustained sounds settle into a pattern that then only repeats: one pass of the source's own
// loop, a beat, a turn of a tremolo. Everything recorded after the first pass is that pass again,
// so the recording can end there and loop it. A loop is offered only when playing it round and
// round gives back the rest of the recording:
//
//  - A repeat is rarely a whole number of frames long. The loop is one pass of it, read a touch
//    faster or slower so that it is: less than half a frame over the whole pass, which is a
//    difference of pitch, and that must stay within `cents`, the limit the encoder holds a loop's
//    tuning to. Its end then meets its start as the recording itself went on, with no crossfade.
//  - Against the recording read at that same speed, the loop played round and round differs from
//    every later stretch by no more than `difference` of the recording's level there (root mean
//    square over `window` frames), and in no single frame by more than `peak` of it. At -60 dB the
//    difference is about as loud as the noise that storing the recording in sixteen bits adds, and
//    tens of decibels under what the sound itself hides. The level is that of what can be heard
//    of the recording, each side of a stereo one by itself: a steady offset is not sound, and a
//    difference may not shelter under it, under the very top of the range, or under the other side.
//  - Every part of the loop has been heard to come round at least once, and the comparison covers
//    at least the last `rest` frames, which is the stretch a recording loops when it does not settle.
//    (It stops `reach` frames and a few short of the recording's end, where there is nothing more
//    to read an in-between value from: half a millisecond.)
export const steadyLimits = { difference: 0.001, peak: 0.01, cents: 0.01, window: 1024 };

const reach = 24, // frames each side that an in-between value is worked out from
  taps = 2 * reach,
  box = 8, // the search for repeats looks at an eight-frame sum, which half a frame barely moves
  points = 256,
  stride = 32, // frames read with one set of weights while the reading speed differs from 1
  centsPerRatio = 1200 / Math.LN2;

function bessel(x) {
  let sum = 1,
    term = 1;
  for (let n = 1; n < 32; n++) {
    term *= (x * x) / (4 * n * n);
    sum += term;
  }
  return sum;
}
// A Kaiser window (8), finely tabulated: exact to about -80 dB up to 19.7 kHz at 44.1 kHz.
const fine = 256,
  shape = Float64Array.from({ length: reach * fine + 2 }, (_, i) => {
    const u = i / (reach * fine);
    return u >= 1 ? 0 : bessel(8 * Math.sqrt(1 - u * u)) / bessel(8);
  });
/** Fills `w` with the weights that read a recording `fraction` of a frame after a frame. */
function weigh(w, fraction) {
  if (fraction < 1e-9 || fraction > 1 - 1e-9) {
    w.fill(0);
    w[fraction < 0.5 ? reach - 1 : reach] = 1;
    return w;
  }
  const sine = Math.sin(Math.PI * fraction) / Math.PI;
  let sum = 0;
  for (let j = 0; j < taps; j++) {
    const d = j - reach + 1 - fraction,
      at = Math.abs(d) * fine,
      low = Math.floor(at),
      window = shape[low] + (shape[low + 1] - shape[low]) * (at - low),
      // sin(pi d) / (pi d), with the sine taken once: its sign turns with each frame.
      v = (((j - reach + 1) & 1 ? 1 : -1) * sine * window) / d;
    w[j] = v;
    sum += v;
  }
  for (let j = 0; j < taps; j++) w[j] /= sum;
  return w;
}
/** Frames spread unevenly over [from, to), the same every time. */
function spread(from, to, count) {
  const out = new Int32Array(count);
  let seed = 0x2545f491;
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out[i] = from + Math.min(to - from - 1, Math.floor(((i + seed / 4294967296) * (to - from)) / count));
  }
  return out;
}
/**
 * `x` read from `from` at `speed` frames a frame: frames `low` to `high` of that reading, into the
 * same places of `out`. The weights are renewed every `stride` frames, by when the place read has
 * moved a few ten-thousandths of a frame.
 */
function read(x, from, speed, low, high, out) {
  const w = new Float64Array(taps);
  for (let n = low; n < high; n += stride) {
    const end = Math.min(high, n + stride),
      // Frame i is read at from + i * speed, which is i frames on and this much more.
      more = from + ((n + end) / 2) * (speed - 1),
      whole = Math.floor(more);
    weigh(w, more - whole);
    for (let i = n; i < end; i++) {
      const base = i + whole - reach + 1;
      let v = 0;
      for (let j = 0; j < taps; j++) v += x[base + j] * w[j];
      out[i] = v;
    }
  }
  return out;
}

/**
 * The earliest loop that gives back the rest of a held recording, or nothing when there is none.
 * `channels` in the result are the recording up to the loop's end, the loop being one pass of the
 * repeat read at `speed`; `drift` is how many frames longer than the loop the repeat was;
 * `difference` and `peak` are the largest found, as shares of the recording's level.
 */
export function steadyLoop(channels, rate, options = {}) {
  const frames = channels[0].length,
    rest = options.rest ?? 2 * rate,
    limits = { ...steadyLimits, ...options.limits },
    longest = Math.min(frames >> 1, frames - rest) - reach - 2,
    shortest = Math.max(4, options.shortest ?? 64),
    from = Math.max(frames - rest, longest + box + 2),
    to = frames - reach - 2;
  if (longest < shortest || to - from < 4 * points) return undefined;
  // The level every difference is held against is that of what can be heard. A steady offset, or
  // anything else under about 30 Hz, can be far larger than the sound riding on it and hides
  // nothing; nor does the very top, which is weighed down here a little more than the board's own
  // reading of a recording lets it through (6 dB down at a quarter of the rate, 22 dB at 18 kHz,
  // nothing at half the rate).
  const heard = channels.map((x) => {
    const y = new Float32Array(frames),
      keep = Math.exp((-2 * Math.PI * 30) / rate);
    // The change from one frame to the next of (x[t] + 2 x[t - 1] + x[t - 2]) / 4, with the offset let go.
    for (let t = 3; t < frames; t++) y[t] = keep * (y[t - 1] + (x[t] + x[t - 1] - x[t - 2] - x[t - 3]) / 4);
    return y;
  });
  let level = 0;
  for (const y of heard) for (let t = frames - rest; t < frames; t++) level += y[t] * y[t];
  level /= rest * channels.length;
  if (!(level > 0)) return undefined;
  // The least any stretch is taken to have: 26 dB under the level of the last `rest` frames.
  const least = 0.0025 * level;

  // 1. Lags at which the end of the recording comes close to repeating, on the eight-frame sum.
  const smooth = channels.map((x) => {
    const y = new Float32Array(frames);
    let sum = 0;
    for (let t = 0; t < frames; t++) {
      sum += x[t];
      if (t >= box) sum -= x[t - box];
      y[t] = sum;
    }
    return y;
  });
  const at = spread(from, frames, points);
  let power = 0;
  for (const y of smooth) for (const t of at) power += y[t] * y[t];
  if (!(power > 0)) return undefined;
  // How far apart the recording and itself `lag` frames earlier are at those frames; past `limit`
  // the count stops, which is after a frame or two for nearly every lag.
  const [one, two] = smooth;
  const apart = (lag, limit) => {
    let sum = 0;
    for (let i = 0; i < points && sum <= limit; i++) {
      const t = at[i],
        e = one[t] - one[t - lag];
      sum += e * e;
      if (two) {
        const f = two[t] - two[t - lag];
        sum += f * f;
      }
    }
    return sum;
  };
  // Half a frame out of step leaves up to about this much, so nothing closer can be asked here.
  const near = 0.03 * power,
    found = [];
  let before = Infinity,
    here = apart(shortest, near);
  for (let lag = shortest; lag <= longest; lag++) {
    const after = apart(lag + 1, near);
    if (here <= near && here <= before && here < after) {
      const a = apart(lag - 1, Infinity),
        c = apart(lag + 1, Infinity),
        bend = a - 2 * here + c,
        // The lowest point between whole lags, and what is left there.
        offset = bend > 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0,
        left = bend > 0 ? Math.max(0, here - ((a - c) * (a - c)) / (8 * bend)) : here;
      if (left <= 0.001 * power) found.push({ lag, offset, left });
    }
    before = here;
    here = after;
  }
  if (!found.length) return undefined;
  // The few that repeat best, shortest first: the shortest loop ends the recording soonest.
  const candidates = found
    .sort((a, b) => a.left - b.left)
    .slice(0, 12)
    .sort((a, b) => a.lag - b.lag);

  // What is left between the recording and itself `lag + shift` frames earlier, at a few frames.
  const sampled = spread(frames - rest, to, 2 * points),
    w = new Float64Array(taps);
  const leftAt = (lag, shift) => {
    const whole = Math.floor(-shift);
    weigh(w, -shift - whole);
    let sum = 0,
      all = 0;
    channels.forEach((x, c) => {
      for (const t of sampled) {
        const base = t - lag + whole - reach + 1;
        let v = 0;
        for (let j = 0; j < taps; j++) v += x[base + j] * w[j];
        sum += (x[t] - v) * (x[t] - v);
        all += heard[c][t] * heard[c][t];
      }
    });
    return sum / (all || 1);
  };
  const lowest = (lag, middle, step) => {
    const a = leftAt(lag, middle - step),
      b = leftAt(lag, middle),
      c = leftAt(lag, middle + step),
      bend = a - 2 * b + c;
    return bend > 0 ? middle + Math.max(-2 * step, Math.min(2 * step, ((a - c) * step) / (2 * bend))) : middle;
  };

  for (const { lag, offset } of candidates) {
    // 2. How far from a whole number of frames the repeat is. A lag that is nowhere near a repeat
    // at the first guess, or after the first correction, is not looked into further.
    if (leftAt(lag, offset) > 0.01) continue;
    const first = lowest(lag, offset, 0.1);
    if (leftAt(lag, first) > 0.001) continue;
    const drift = lowest(lag, lowest(lag, first, 0.01), 0.001);
    if (Math.abs(drift) > 0.5 || (Math.abs(drift) / lag) * centsPerRatio > limits.cents) continue;
    if (leftAt(lag, drift) > 4 * limits.difference * limits.difference) continue;
    // 3. From the end backwards, how far each stretch is the one a repeat before it: every
    // fourth frame is enough to say where to try, since step 4 then looks at every frame.
    const whole = Math.floor(-drift),
      size = limits.window;
    weigh(w, -drift - whole);
    let start = frames - reach - 2;
    for (;;) {
      const low = start - size;
      if (low - lag + whole - reach + 1 < 0) break;
      // Each side by itself: a difference on one may not shelter under the other.
      const within = channels.every((x, c) => {
        let sum = 0,
          all = 0,
          worst = 0;
        for (let t = low; t < start; t += 4) {
          const base = t - lag + whole - reach + 1;
          let v = 0;
          for (let j = 0; j < taps; j++) v += x[base + j] * w[j];
          const e = Math.abs(x[t] - v);
          sum += e * e;
          all += heard[c][t] * heard[c][t];
          if (e > worst) worst = e;
        }
        const n = size / 4,
          held = Math.max(all / n, least);
        return sum / n <= limits.difference * limits.difference * held && worst * worst <= limits.peak * limits.peak * held;
      });
      if (!within) break;
      start = low;
    }
    // 4. The loop itself, round and round, against everything after it.
    const step = Math.max(size, lag >> 2);
    for (let loopStart = Math.max(reach + 1, start - lag), tries = 0; tries < 3; loopStart += step, tries++) {
      if (loopStart + lag > frames - rest || loopStart + 2 * lag > frames) break;
      const result = replayed(channels, heard, loopStart, lag, drift, limits, least);
      if (result) return { loopStart, loopEnd: loopStart + lag, drift, speed: 1 + drift / lag, ...result };
    }
  }
  return undefined;
}

/**
 * The recording up to the end of a loop that is one pass of its repeat read at the loop's speed,
 * if the loop played round and round stays within the limits of the recording read at that same
 * speed from the loop's start to its own end. Nothing otherwise.
 */
function replayed(channels, heard, loopStart, lag, drift, limits, least) {
  const frames = channels[0].length,
    size = limits.window,
    speed = 1 + drift / lag,
    // The last frame that can be compared: reading at `speed` must stay inside the recording.
    last = Math.floor(loopStart + (frames - reach - 3 - loopStart) / Math.max(1, speed)),
    count = last - loopStart;
  if (count < 2 * lag) return undefined;
  // The recording from the loop's start, read at the loop's speed: its first pass is the loop.
  const moved = channels.map((x) => read(x, loopStart, speed, 0, lag, new Float32Array(count)));
  let difference = 0,
    peak = 0;
  // From the end backwards: a loop that wanders from the recording is furthest from it there.
  for (let high = count, low; high > lag; high = low) {
    low = high - size;
    // What is left over next to the loop is too short to judge alone and joins the stretch beside it.
    if (low - lag < size / 4) low = lag;
    channels.forEach((x, c) => read(x, loopStart, speed, low, high, moved[c]));
    // Each side by itself: a difference on one may not shelter under the other.
    for (let c = 0; c < moved.length; c++) {
      const y = moved[c];
      let sum = 0,
        all = 0,
        worst = 0;
      for (let n = low; n < high; n++) {
        const e = Math.abs(y[n % lag] - y[n]),
          // The level there: where frame n was read from is within a frame or two of this.
          h = heard[c][loopStart + n];
        sum += e * e;
        all += h * h;
        if (e > worst) worst = e;
      }
      const n = high - low,
        held = Math.max(all / n, least),
        d = sum / n / held,
        p = (worst * worst) / held;
      if (d > limits.difference * limits.difference || p > limits.peak * limits.peak) return undefined;
      difference = Math.max(difference, d);
      peak = Math.max(peak, p);
    }
  }
  return {
    channels: channels.map((x, c) => {
      const out = new Float32Array(loopStart + lag);
      out.set(x.subarray(0, loopStart));
      out.set(moved[c].subarray(0, lag), loopStart);
      return out;
    }),
    difference: Math.sqrt(difference),
    peak: Math.sqrt(peak),
  };
}
