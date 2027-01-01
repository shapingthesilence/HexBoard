// What a conversion gave up, as codes and numbers. The editor owns the words. Every entry is derived from the
// finished plan and the source, so nothing is listed that did not happen.
import { HOLD } from "./source.mjs";
import { pace } from "./menu.mjs";
import { BOARD_RATE } from "./audio.mjs";
import { BANDS, STEP, bandHz, loudest } from "./listen.mjs";

const round = (seconds) => Math.round(seconds * 100) / 100;

/** Seconds of a held note that stay within `range` dB of its top, or Infinity when the end of the test note still does. */
function audibleSeconds(source, key, range) {
  const { loud } = source.note(key);
  const quiet = loudest(loud) - range;
  let end = Math.round(HOLD / STEP);
  if (loud[end - 1] > quiet) return Infinity;
  while (end && loud[end - 1] <= quiet) end--;
  return end * STEP;
}

/** The highest frequency that stands out from the rest of a note while it is loud enough to matter. */
function highestHz(source, key) {
  const { tone } = source.note(key);
  let highest = 0;
  for (const { own, mask } of tone) {
    for (let band = highest; band < BANDS; band++) if (own[band] > -45 && own[band] > mask[band]) highest = band;
  }
  return bandHz(highest);
}

const share = (part, whole) => part.length / (whole.length || 1);

/** The share of the keys from which on a loss is worth mentioning. */
const MANY = 0.2;
// Times and frequencies are those of notes near middle C, where the screen's keyboard is.
const MIDDLE = 60;
const MIDDLE_KEYS = [48, 54, 60, 66, 72];
const middleOf = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];
const fromMiddle = ({ keys }) => Math.min(...keys.map((key) => Math.abs(key - MIDDLE)));
/** Of several recordings the one played closest to middle C. */
const central = (details) => details.reduce((a, b) => (fromMiddle(b) < fromMiddle(a) ? b : a));

/** The highest frequencies of typical notes, in the source and as kept. keys: always the same ones for a source, so that
 * what is said about the source does not depend on the plan. */
function highsOf(source, plan, keys) {
  const original = [];
  const kept = [];
  for (const key of keys) {
    const region = plan.regions.find(({ low, high }) => key >= low && key <= high);
    const { material, rate } = plan.recordings[region.recording];
    const highs = Math.min(highestHz(source, key), source.highest(key), 0.47 * BOARD_RATE);
    original.push(highs);
    // Half the sample rate, less the little the reduction needs to fade out.
    kept.push(rate < material.rate ? Math.min(highs, 0.47 * rate * (region.ratio?.(key) ?? pace(material, key))) : highs);
  }
  return { original: middleOf(original), kept: middleOf(kept) };
}

/** What happened to one recording, at the key it was made from. regions: those that play it. */
function describe(source, { material, start, length, exact, own }, regions) {
  const speed = pace(material, own);
  const stored = (start + length) / speed;
  const audible = audibleSeconds(source, own, 55);
  const original = Math.min(source.seconds(own), audible);
  const rendered = material.kind !== "original";
  const hasNewLoop = length > 0 && !exact;
  // A loop within a sound that was already steady there changes nothing.
  const sustained = regions.filter((region) => region.sustained);
  const wasAlive = original > stored || source.moving(own) || source.filterMoves(own);
  return {
    rendered,
    stereo: material.stereo,
    filterMoves: source.filterMoves(own),
    moving: source.moving(own),
    layers: source.recordings(own).length,
    strengths: source.strengths(own),
    length: { seconds: stored, original, looped: length > 0 },
    steadyAfter: hasNewLoop && wasAlive && sustained.length && audible > start / speed ? start / speed : null,
    endsAfter: length ? null : stored,
    // Nobody misses the last faint moments.
    endsEarly: !length && audibleSeconds(source, own, 40) > 1.15 * stored + 0.3,
    keys: regions.flatMap((region) => region.own),
    outlasting: regions.filter((region) => region.outlasts).flatMap((region) => region.own),
  };
}

/** plan: the recordings and regions the converter chose. patch: the map of recordings it came from, if any.
 * Entries about recordings say how many of the `total` stored ones they apply to. */
export function describeChanges(source, plan, patch) {
  const changes = [];
  const add = (code, numbers = {}) => changes.push({ code, ...numbers });
  const details = plan.recordings.map((recording, i) => describe(source, recording, plan.regions.filter((region) => region.recording === i)));
  const addFor = (affected, code, numbers) => {
    if (affected.length) add(code, { ...numbers?.(), recordings: affected.length, total: details.length });
  };

  const drums = plan.drums?.filter((drum) => drum.kept);
  if (drums && drums.length < plan.drums.length) add("drums", { kept: drums.length, total: plan.drums.length });
  const borrowing = drums?.filter((drum) => drum.borrows !== undefined).length;
  if (borrowing) add("sharedDrums", { drums: borrowing });
  const keys = drums ? drums.map((drum) => drum.key) : source.keys;
  const from = new Set(keys.flatMap(source.recordings)).size;
  if (plan.recordings.length < from) add("recordings", { from, to: plan.recordings.length });

  const blended = details.filter((d) => d.layers > 1);
  addFor(blended, "layersBlended", () => ({ layers: Math.max(...blended.map((d) => d.layers)) }));
  const choices = details.map((d) => d.strengths).filter((strength) => strength.layers > 1);
  addFor(choices, "strengths", () => ({
    layers: Math.max(...choices.map((c) => c.layers)),
    hardest: choices.every((c) => c.hardest),
  }));
  const alternates = patch?.zones.filter((zone) => zone.roundRobin).length;
  if (alternates) add("alternates", { dropped: alternates });

  const middle = MIDDLE_KEYS.filter((key) => plan.useful?.includes(key));
  const highs = highsOf(source, plan, drums ? keys : middle.length ? middle : plan.useful);
  if (highs.kept < 0.85 * highs.original) add("highsReduced", { kept: Math.round(highs.kept), original: Math.round(highs.original) });
  // The greatest loss of length.
  const cut = details.map((d) => d.length).filter(({ seconds, original }) => seconds < 0.9 * original - 0.02);
  cut.sort((a, b) => b.original - b.seconds - (a.original - a.seconds));
  addFor(cut, "shortened", () => ({ seconds: round(cut[0].seconds), original: round(cut[0].original), looped: cut[0].looped }));
  if (!drums) {
    // Drums are not held, and every drum ends on its own.
    const steady = details.filter((d) => d.steadyAfter !== null);
    addFor(steady, "steadyTone", () => ({ after: round(central(steady).steadyAfter) }));
    const ending = details.filter((d) => d.endsAfter !== null);
    addFor(ending, "endsOnItsOwn", () => ({
      after: round(central(ending).endsAfter),
      // A few keys at the edge of the keyboard do not make it a loss.
      early: share(ending.filter((d) => d.endsEarly).flatMap((d) => d.keys), details.flatMap((d) => d.keys)) > MANY,
    }));
    if (share(details.flatMap((d) => d.outlasting), details.flatMap((d) => d.keys)) > MANY) add("outlasts");
  }

  addFor(details.filter((d) => d.stereo), "stereoToMono");
  addFor(details.filter((d) => d.filterMoves), "filterBaked");
  addFor(details.filter((d) => d.moving && d.rendered), "motionBaked");
  addFor(details.filter((d) => d.moving && !d.rendered), "motionDropped");
  return changes;
}
