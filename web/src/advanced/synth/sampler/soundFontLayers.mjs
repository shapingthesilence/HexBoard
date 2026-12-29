// A SoundFont may sound several regions for one note. The board plays one region per note, so
// regions that sound together are mixed here into one recording wherever that plays exactly as
// the layers did: one envelope, one filter and one velocity curve shape the sum just as they
// shaped each part, and each part's level and position are written into the mixed audio.
import { pagedLimits } from "./limits.mjs";

// What a region may differ in and still be mixed: where it sits, how loud, how far to one side,
// and which recording it plays. Everything else about it has to match its partners.
const own = new Set(["asset", "lowMidi", "highMidi", "velocityLow", "velocityHigh", "gain", "pan"]);
const shared = (z) => JSON.stringify(Object.keys(z).filter((k) => !own.has(k) && z[k] !== undefined).sort().map((k) => [k, z[k]]));

// A mixed recording longer than this many frames (over six minutes) is left to be rendered.
const longest = 1 << 24;

const half = 32, phases = 1024;
let kernel;
/** Rows of a windowed sinc, one per fraction of a frame, each summing to one. */
function interpolator() {
  if (kernel) return kernel;
  kernel = new Float64Array((phases + 1) * 2 * half);
  for (let p = 0; p <= phases; p++) {
    let sum = 0;
    for (let t = 0; t < 2 * half; t++) {
      const d = p / phases + half - 1 - t, x = Math.PI * d, w = d / half;
      const v = (Math.abs(d) < 1e-9 ? 1 : Math.sin(x) / x) * (0.35875 + 0.48829 * Math.cos(Math.PI * w) + 0.14128 * Math.cos(2 * Math.PI * w) + 0.01168 * Math.cos(3 * Math.PI * w));
      kernel[p * 2 * half + t] = v; sum += v;
    }
    for (let t = 0; t < 2 * half; t++) kernel[p * 2 * half + t] /= sum;
  }
  return kernel;
}
/**
 * The recording read `ratio` source frames per output frame, so that it plays at the speed of a
 * partner whose frames pass that much faster. `ratio` is at most one: frames are only ever added.
 */
function stretch(data, ratio) {
  if (ratio === 1) return data;
  const table = interpolator(), taps = 2 * half, out = new Float32Array(Math.ceil(data.length / ratio));
  for (let n = 0; n < out.length; n++) {
    const at = n * ratio, whole = Math.floor(at), phase = (at - whole) * phases, row = Math.floor(phase), u = phase - row;
    const a = row * taps, b = a + taps, first = whole - half + 1;
    let sum = 0;
    for (let t = Math.max(0, -first), end = Math.min(taps, data.length - first); t < end; t++)
      sum += data[first + t] * (table[a + t] + (table[b + t] - table[a + t]) * u);
    out[n] = sum;
  }
  return out;
}

/** How many of `a`'s frames pass for each of `b`'s when regions with this key tracking play them. */
const pace = (a, b, keyTrack) => 2 ** (((b.rootMidi - a.rootMidi) * keyTrack) / 12) * (a.rate / b.rate);

/** Why these recordings cannot share one mixed recording, or nothing when they can. */
function obstacle(recordings) {
  const first = recordings[0];
  if (recordings.every((a) => !a.mode)) return undefined;
  // Looped recordings stay in step only when they turn at the same frames at the same speed.
  // Past the loop's end each may run on for its own length: silence stands in for one that ended.
  if (recordings.some((a) => a.mode !== first.mode)) return "looped and unlooped recordings";
  if (recordings.some((a) => a.rate !== first.rate || a.rootMidi !== first.rootMidi)) return "looped recordings tuned apart";
  if (recordings.some((a) => a.loopStart !== first.loopStart || a.loopEnd !== first.loopEnd)) return "different loops";
  return undefined;
}

/**
 * One recording for parts that sound together. `parts` are `{ asset, gain, pan }`; the result has
 * the mixed `recording` and the `gain` its region needs, or `blocked` when a region would have to
 * be louder than the board allows.
 */
function mix(parts, assets, keyTrack) {
  const recordings = parts.map((p) => assets[p.asset]);
  // The part whose frames pass fastest sets the pace, so no part loses its top end.
  let lead = recordings[0];
  for (const a of recordings) if (pace(a, lead, keyTrack) > 1) lead = a;
  const ratios = recordings.map((a) => Math.min(1, pace(a, lead, keyTrack)));
  const frames = Math.max(...recordings.map((a, i) => Math.ceil(a.channels[0].length / ratios[i])));
  if (frames > longest) return { blocked: "a mix too long to keep" };
  // The board's own positions: a side is lowered only as a region moves away from it.
  const stereo = parts.some((p, i) => p.pan !== 0 || recordings[i].channels.length === 2);
  const level = Math.max(...parts.map((p) => p.gain)) || 1;
  const channels = stereo ? [new Float32Array(frames), new Float32Array(frames)] : [new Float32Array(frames)];
  parts.forEach((p, i) => {
    const source = recordings[i].channels.map((c) => stretch(c, ratios[i]));
    channels.forEach((out, side) => {
      const data = source[side] ?? source[0], amount = (Math.min(1, side ? 1 + p.pan : 1 - p.pan) * p.gain) / level;
      if (amount) for (let n = 0; n < data.length; n++) out[n] += data[n] * amount;
    });
  });
  // Audio is stored up to full scale; whatever the sum needs beyond that is the region's level.
  let peak = 0;
  for (const c of channels) for (let n = 0; n < frames; n++) peak = Math.max(peak, Math.abs(c[n]));
  const gain = level * Math.max(1, peak);
  if (!(gain < 2)) return { blocked: "a mix louder than a region can be" };
  if (peak > 1) for (const c of channels) for (let n = 0; n < frames; n++) c[n] /= peak;
  // The same sound on both sides, such as one recording placed hard left and hard right, is one channel.
  if (stereo && channels[0].every((x, n) => x === channels[1][n])) channels.pop();
  const names = [...new Set(recordings.map((a) => a.name))];
  return {
    gain,
    recording: {
      name: names.length > 2 ? `${names[0]} + ${names.length - 1} more` : names.join(" + "),
      channels,
      rate: lead.rate,
      rootMidi: lead.rootMidi,
      mode: lead.mode,
      loopStart: lead.loopStart,
      loopEnd: lead.loopEnd,
    },
  };
}

/**
 * Mixes regions that sound together into one recording per group. The key and velocity plane is
 * cut along every region's edges; each piece keeps its one region, or gets the mix of the regions
 * covering it, and neighbouring pieces with the same regions are joined again.
 *
 * Returns new `assets` and `zones` with `mixed` counting the mixed recordings. When nothing
 * overlaps, or when any group cannot be mixed exactly (`blocked` says why), the lists are returned
 * as they came and `mixed` is 0.
 */
export function mixLayers(assets, zones, limits = pagedLimits) {
  const same = { assets, zones, mixed: 0 };
  const edges = (values) => [...new Set(values)].sort((a, b) => a - b), softest = (z) => z.velocityLow ?? 1, hardest = (z) => z.velocityHigh ?? 127;
  const keys = edges(zones.flatMap((z) => [z.lowMidi, z.highMidi])), velocities = edges(zones.flatMap((z) => [softest(z), hardest(z) + 1]));
  // Each column of keys, bottom velocity to top, as runs of pieces covered by the same regions.
  const groups = new Map(), columns = [];
  let layered = false;
  for (let k = 0; k + 1 < keys.length; k++) {
    const over = zones.map((z, i) => i).filter((i) => zones[i].lowMidi <= keys[k] && zones[i].highMidi >= keys[k + 1]), runs = [];
    for (let v = 0; v + 1 < velocities.length; v++) {
      const members = over.filter((i) => softest(zones[i]) <= velocities[v] && hardest(zones[i]) >= velocities[v + 1] - 1);
      if (!members.length) continue;
      const id = members.join(","), last = runs.at(-1);
      if (members.length > 1) layered = true;
      groups.set(id, members);
      if (last && last.id === id && last.velocityHigh === velocities[v] - 1) last.velocityHigh = velocities[v + 1] - 1;
      else runs.push({ id, velocityLow: velocities[v], velocityHigh: velocities[v + 1] - 1 });
    }
    columns.push(runs);
  }
  if (!layered) return same;
  // Every group has to be playable by one voice before any audio is mixed.
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const settings = shared(zones[members[0]]);
    if (members.some((i) => shared(zones[i]) !== settings)) return { ...same, blocked: "different envelopes, filters or motion" };
    const blocked = obstacle(members.map((i) => assets[zones[i].asset]));
    if (blocked) return { ...same, blocked };
  }
  // Runs that continue across neighbouring columns become one region.
  const pieces = [];
  let open = new Map();
  columns.forEach((runs, k) => {
    const next = new Map();
    for (const run of runs) {
      const at = `${run.id}:${run.velocityLow}:${run.velocityHigh}`, piece = open.get(at) ?? { ...run, lowMidi: keys[k] };
      piece.highMidi = keys[k + 1];
      if (!open.has(at)) pieces.push(piece);
      next.set(at, piece);
    }
    open = next;
  });
  if (pieces.length > limits.zones) return { ...same, blocked: "more regions than a sound holds" };
  // The same parts at the same levels and positions are mixed once, however many groups use them.
  const mixes = new Map(), outAssets = [], kept = new Map(), outZones = [];
  for (const piece of pieces) {
    const members = groups.get(piece.id), model = zones[members[0]], range = { lowMidi: piece.lowMidi, highMidi: piece.highMidi, velocityLow: piece.velocityLow, velocityHigh: piece.velocityHigh };
    if (members.length === 1) {
      if (!kept.has(model.asset)) kept.set(model.asset, outAssets.push(assets[model.asset]) - 1);
      outZones.push({ ...model, ...range, asset: kept.get(model.asset) });
      continue;
    }
    const parts = members.map((i) => ({ asset: zones[i].asset, gain: zones[i].gain ?? 1, pan: zones[i].pan ?? 0 })).sort((a, b) => a.asset - b.asset || a.gain - b.gain || a.pan - b.pan);
    const keyTrack = model.keyTrack ?? 1, id = `${keyTrack}|${parts.map((p) => `${p.asset}:${p.gain}:${p.pan}`).join("|")}`;
    let made = mixes.get(id);
    if (!made) {
      made = mix(parts, assets, keyTrack);
      if (made.blocked) return { ...same, blocked: made.blocked };
      made.asset = outAssets.push(made.recording) - 1;
      mixes.set(id, made);
    }
    outZones.push({ ...model, ...range, asset: made.asset, gain: made.gain, pan: 0 });
  }
  if (outAssets.length > limits.recordings) return { ...same, blocked: "more recordings than a sound holds" };
  outZones.sort((a, b) => a.lowMidi - b.lowMidi || a.velocityLow - b.velocityLow);
  return { assets: outAssets, zones: outZones, mixed: mixes.size };
}
