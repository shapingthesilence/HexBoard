// Drum kits: every key is its own sound, and there are usually more sounds than the board has recordings,
// regions or memory for. The most useful ones are kept; the others borrow the closest of those.
import { menu, share, heard, mirror } from "./menu.mjs";
import { MOMENTS, PER_OCTAVE, STEP, STEPS, bandsAt, loudest, toneGap } from "./listen.mjs";
import { compactLimits } from "../compact.mjs";
import { drumName } from "./drumNames.mjs";

const COUNTS = [16, 13, 10, 8, 6, 4, 2, 1]; // recordings to try
const LOOK = [1, 3, 5, 7, 9]; // moments at which two drums are compared
const BORROWED = 0.35; // what playing another drum's recording costs, before any difference
const SHIFTS = [-7, -3, 0, 3, 7]; // semitones to try when borrowing
const KICKS_SNARES_HATS = [36, 38, 42, 46];
const SECONDS_RIDE_CRASH_CLAP = [35, 39, 40, 44, 49, 51];

/** How much a General MIDI drum key matters. */
const importance = (key) =>
  KICKS_SNARES_HATS.includes(key) ? 6 : SECONDS_RIDE_CRASH_CLAP.includes(key) ? 4 : key >= 35 && key <= 59 ? 2 : 1;
const sum = (values) => values.reduce((a, b) => a + b, 0);
const isPianoKey = (key) => key >= 21 && key <= 108;

/** What to call the sound on each of a kit's keys: its General MIDI name, or its sample's name in a kit that
 * does not follow that list. A kit without a kick or snare in its place does not. */
function namesFor(source, keys) {
  const standard = source.standardDrums && [35, 36, 38, 40].some((key) => keys.includes(key));
  return keys.map((key) => (standard && drumName(key)) || source.sampleName(key) || `Key ${key}`);
}

/** Drum kits, flagged or not: most keys have a sound of their own. */
export function isKit(source) {
  if (source.drums) return true;
  const signs = source.keys.filter(isPianoKey).map(source.sign);
  const runs = signs.filter((sign, i) => !i || sign !== signs[i - 1]).length;
  return signs.length > 7 && runs > signs.length * 0.5;
}

const SILENT = -45; // dB below its top at which a drum no longer counts
/** A note's loudness `t` seconds in, in dB below its top. */
const levelAt = (note, t) => Math.max(SILENT, note.loud[Math.min(STEPS - 1, Math.floor(t / STEP))] - (note.top ??= loudest(note.loud)));
const allBands = mirror(1e9); // a recording kept at a rate so high that nothing is lost

/** How far key `to` would be from its own sound if it played the recording of key `from`, and how many semitones to shift it. */
function borrow(source, from, to) {
  const a = source.note(from);
  const b = source.note(to);
  if (source.sign(from) === source.sign(to)) {
    const shift = source.pitch(to) - source.pitch(from);
    const ratio = 2 ** (shift / 12);
    // An envelope can shorten a recording but never make it ring longer, so only missing ring counts.
    let missing = 0;
    for (const t of MOMENTS) missing += Math.max(0, levelAt(b, t) - levelAt(a, t * ratio)) / MOMENTS.length;
    return { cost: 0.01 * Math.abs(shift) + Math.max(0, missing - 1) / 8, shift, same: true };
  }
  let best = { cost: Infinity };
  for (const shift of SHIFTS) {
    const ratio = 2 ** (shift / 12);
    let tone = 0;
    let loud = 0;
    for (const m of LOOK) tone += toneGap(b.tone[m], heard(bandsAt(a.bands, m), allBands, (shift * PER_OCTAVE) / 12)) / LOOK.length;
    for (const t of MOMENTS) loud += Math.abs(levelAt(b, t) - levelAt(a, t * ratio)) / MOMENTS.length;
    const cost = BORROWED + tone / 10 + loud / 8 + 0.01 * Math.abs(shift);
    if (cost < best.cost) best = { cost, shift };
  }
  return best;
}

/** Every useful span of neighboring keys playing one recording, grouped by its first key.
 * own[e] is the key recording e comes from; costs[k][e] is for key number k playing recording e;
 * gaps[k] is the cost of a span that reaches from key number k - 1 to k. thrifty: leave out long spans at a great cost. */
function spansFor(source, keys, own, costs, weights, gaps, thrifty) {
  const spans = keys.map(() => []);
  own.forEach((ownKey, e) => {
    for (let a = 0; a < keys.length; a++) {
      const like = source.exact(keys[a]);
      for (const slope of [1, 0]) {
        // slope: semitones per key within the span. natural: the shift an ordinary keyboard would give.
        const natural = slope && keys[a] - ownKey;
        const start = slope && Math.abs(natural - costs[a][e].shift) < 0.3 ? natural : costs[a][e].shift;
        let total = 0;
        for (let b = a; b < keys.length; b++) {
          if (b > a) total += gaps[b];
          const { cost, same, shift } = costs[b][e];
          const offPitch = Math.abs(start + slope * (keys[b] - keys[a]) - shift);
          total += weights[b] * (cost + (source.exact(keys[b]) === like ? 0 : 0.1) + Math.min(1, (same ? 0.25 : 0.03) * offPitch));
          spans[a].push({ recording: e, first: a, last: b, slope: b === a ? null : slope, start, total });
          if ((slope && start !== natural) || (thrifty && total > 6 * weights[a] + 4)) break;
        }
      }
    }
  });
  return spans;
}
/** Covers the keys with at most 32 spans at the least total cost. */
function bestSpans(source, keys, own, costs, weights, gaps, thrifty = true) {
  const count = keys.length;
  const spans = spansFor(source, keys, own, costs, weights, gaps, thrifty);
  // best[r][n]: the cheapest way to cover the first n keys with r spans.
  const best = Array.from({ length: compactLimits.zones + 1 }, () => Array(count + 1).fill(null));
  best[0][0] = { total: 0 };
  for (let r = 1; r <= compactLimits.zones; r++) {
    for (let a = 0; a < count; a++) {
      const before = best[r - 1][a];
      if (!before) continue;
      for (const span of spans[a]) {
        const total = before.total + span.total + 0.004;
        const end = span.last + 1;
        if (!best[r][end] || total < best[r][end].total) best[r][end] = { total, span };
      }
    }
  }
  let r = 1;
  for (let i = 2; i <= compactLimits.zones; i++) {
    if (best[i][count] && (!best[r][count] || best[i][count].total < best[r][count].total - 1e-9)) r = i;
  }
  // Many keys far from all of these recordings need long spans. With those there is always a way.
  if (!best[r][count]) return bestSpans(source, keys, own, costs, weights, gaps, false);
  const { total } = best[r][count];
  const chosen = [];
  for (let end = count; end; r--) {
    const { span } = best[r][end];
    chosen.unshift(span);
    end = span.first;
  }
  return { spans: chosen, total };
}

/** The keys to record from: for each group of keys that share samples the middle one, and the one that rings
 * longest when that is much longer, because an envelope cannot lengthen a recording. */
function exemplarsOf(source, keys) {
  const groups = new Map();
  for (const key of keys) {
    const sign = source.sign(key);
    if (!groups.has(sign)) groups.set(sign, []);
    groups.get(sign).push(key);
  }
  const ring = (key) => {
    const { loud } = source.note(key);
    const top = loudest(loud);
    let steps = STEPS;
    while (steps > 1 && loud[steps - 1] < top - 35) steps--;
    return steps;
  };
  return [...groups.values()].flatMap((group) => {
    const middle = group[group.length >> 1];
    const longest = group.reduce((a, key) => (ring(key) > ring(a) ? key : a), middle);
    return ring(longest) > 1.6 * ring(middle) ? [middle, longest] : [middle];
  });
}
/** Exemplars in order of use: each is the one that then improves the kit most. */
function rank(exemplars, costs, weights) {
  const order = [];
  const now = costs.map(() => 2);
  while (order.length < Math.min(compactLimits.assets, exemplars.length)) {
    let pick;
    let most = -1;
    exemplars.forEach((_, e) => {
      if (order.includes(e)) return;
      const gain = sum(now.map((cost, k) => weights[k] * Math.max(0, cost - costs[k][e].cost)));
      if (gain > most) {
        most = gain;
        pick = e;
      }
    });
    order.push(pick);
    now.forEach((cost, k) => {
      now[k] = Math.min(cost, costs[k][pick].cost);
    });
  }
  return order;
}

/** only: source keys to keep, or nothing for all. Returns null if nothing fits. */
export function planKit(source, budget, only) {
  const all = source.keys;
  const asked = only ? all.filter((key) => only.includes(key)) : all;
  const keys = asked.length ? asked : all;
  const weights = keys.map(importance);
  const allWeights = sum(weights);
  const exemplars = exemplarsOf(source, keys);
  const costs = keys.map((key) => exemplars.map((exemplar) => borrow(source, exemplar, key)));
  // A region across a drum that was left out would play that key after all.
  const gaps = keys.map((key, k) => (k && all.some((other) => other > keys[k - 1] && other < key) ? 4 : 0));
  const order = rank(exemplars, costs, weights);

  const menus = new Map();
  const menuOf = (key) => {
    if (!menus.has(key)) menus.set(key, menu(source.materials(key), [{ key, note: source.note(key) }]));
    return menus.get(key);
  };
  let best;
  for (const count of COUNTS) {
    // Skip counts that would all mean "every exemplar".
    if (count > order.length && count !== 1 && count / 2 >= order.length) continue;
    const chosen = order.slice(0, count);
    const own = chosen.map((e) => exemplars[e]);
    const map = bestSpans(source, keys, own, costs.map((row) => chosen.map((e) => row[e])), weights, gaps);
    const used = [...new Set(map.spans.map((span) => span.recording))];
    const lists = used.map((i) => menuOf(own[i]));
    if (lists.some((list) => !list.length)) continue;
    const load = used.map(
      (i) => sum(map.spans.map((s) => (s.recording === i ? sum(weights.slice(s.first, s.last + 1)) : 0))) / allWeights,
    );
    const shared = share(lists, load, budget);
    if (!shared) continue;
    const error = shared.error + map.total / allWeights;
    if (!best || error < best.error) best = { error, spans: map.spans, used, chosen: shared.chosen, own: used.map((i) => own[i]) };
  }
  if (!best) return null;

  const recordings = best.chosen.map((option, i) => {
    const own = best.own[i];
    const spans = best.spans.filter((span) => span.recording === best.used[i]);
    const root = sharedRoot(own, spans, keys);
    return { ...option, own, root, rateScale: 2 ** ((root - own) / 12) };
  });
  const regions = best.spans.map((span) => {
    const recording = best.used.indexOf(span.recording);
    const { own, root, material } = recordings[recording];
    const first = keys[span.first];
    const last = keys[span.last];
    const track = isNatural(span, own, keys)
      ? 1
      : Math.max(0, Math.min(2, first === root ? 0 : (span.start + own - root) / (first - root)));
    return {
      recording,
      low: first,
      high: last,
      keys: [...new Set([first, last])],
      track,
      ratio: (key) => 2 ** ((track * (key - root) - own + root) / 12) * 2 ** (((own - material.root) * material.track) / 12),
    };
  });
  const names = namesFor(source, all);
  const drums = all.map((key, i) => {
    const region = regions.find(({ low, high }) => keys.includes(key) && key >= low && key <= high);
    const drum = { key, name: names[i], kept: !!region };
    const own = region && recordings[region.recording].own;
    if (region && source.sign(own) !== source.sign(key)) drum.borrows = own;
    return drum;
  });
  return { recordings, regions, drums };
}

/** A span that follows the keyboard from its recording's own key, like any pitched sound. */
const isNatural = (span, own, keys) => span.slope === 1 && span.start === keys[span.first] - own;
/** One recording has one root, but each region may follow the keyboard at its own rate. A root low enough for
 * every region lets that rate tune each of them separately. */
function sharedRoot(own, spans, keys) {
  if (spans.some((span) => span.slope === 0 && Math.abs(span.start) < 0.3)) return own;
  const limits = spans
    .filter((span) => !isNatural(span, own, keys))
    .flatMap((span) => {
      const key = keys[span.first];
      return [2 * key - own - span.start, span.start + own, key - 1];
    });
  return Math.max(own - 36, -20, Math.min(own - 1, ...limits));
}
