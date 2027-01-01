import { pagedLimits } from "./limits.mjs";
import { fitEnvelopes, longestFall } from "./soundFontEnvelope.mjs";
import { mixLayers } from "./soundFontLayers.mjs";
import {motionSettings, motionActive} from "./motion.mjs";
import {
  BasicSoundBank,
  BasicSample,
  BasicInstrument,
  BasicPreset,
  SoundBankLoader,
  GeneratorTypes as G,
  SpessaSynthProcessor,
} from "spessasynth_core";
import { wav, rate } from "./prepare.mjs";
import { defaults, defaultPerformance, trimRecording } from "./encode.mjs";
import { steadyLoop } from "./steadyLoop.mjs";
import { cutByOf, groupOf } from "./moreRecords.mjs";
const tick = () => new Promise((r) => setTimeout(r, 0)),
  clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const noteName = (n) => {
  const k = Math.round(n);
  return (
    ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"][
      ((k % 12) + 12) % 12
    ] +
    (Math.floor(k / 12) - 1)
  );
};
export function validateRIFF(buffer) {
  const v = new DataView(buffer),
    text = (p, n = 4) => String.fromCharCode(...new Uint8Array(buffer, p, n));
  if (
    v.byteLength < 12 ||
    text(0) !== "RIFF" ||
    text(8) !== "sfbk" ||
    v.getUint32(4, true) + 8 !== v.byteLength
  )
    throw Error("Choose a complete SF2 or SF3 SoundFont.");
  const walk = (start, end) => {
    for (let p = start; p < end; ) {
      if (p + 8 > end) throw Error("Truncated SoundFont chunk.");
      const n = v.getUint32(p + 4, true),
        next = p + 8 + n;
      if (next > end) throw Error("SoundFont chunk exceeds its container.");
      if (text(p) === "LIST") {
        if (n < 4) throw Error("Invalid SoundFont list.");
        walk(p + 12, next);
      }
      p = next + (n & 1);
      if (p > end) throw Error("Truncated SoundFont padding.");
    }
  };
  walk(12, v.byteLength);
}
// General MIDI's instruments, by program, and its drum kits.
const generalMidi = `Acoustic Grand Piano|Bright Acoustic Piano|Electric Grand Piano|Honky-tonk Piano|Electric Piano 1|Electric Piano 2|Harpsichord|Clavinet|Celesta|Glockenspiel|Music Box|Vibraphone|Marimba|Xylophone|Tubular Bells|Dulcimer|Drawbar Organ|Percussive Organ|Rock Organ|Church Organ|Reed Organ|Accordion|Harmonica|Tango Accordion|Nylon Guitar|Steel Guitar|Jazz Guitar|Clean Guitar|Muted Guitar|Overdriven Guitar|Distortion Guitar|Guitar Harmonics|Acoustic Bass|Finger Bass|Pick Bass|Fretless Bass|Slap Bass 1|Slap Bass 2|Synth Bass 1|Synth Bass 2|Violin|Viola|Cello|Contrabass|Tremolo Strings|Pizzicato Strings|Orchestral Harp|Timpani|String Ensemble 1|String Ensemble 2|Synth Strings 1|Synth Strings 2|Choir Aahs|Voice Oohs|Synth Voice|Orchestra Hit|Trumpet|Trombone|Tuba|Muted Trumpet|French Horn|Brass Section|Synth Brass 1|Synth Brass 2|Soprano Sax|Alto Sax|Tenor Sax|Baritone Sax|Oboe|English Horn|Bassoon|Clarinet|Piccolo|Flute|Recorder|Pan Flute|Blown Bottle|Shakuhachi|Whistle|Ocarina|Square Lead|Sawtooth Lead|Calliope Lead|Chiff Lead|Charang Lead|Voice Lead|Fifths Lead|Bass and Lead|New Age Pad|Warm Pad|Polysynth Pad|Choir Pad|Bowed Pad|Metallic Pad|Halo Pad|Sweep Pad|Rain|Soundtrack|Crystal|Atmosphere|Brightness|Goblins|Echoes|Sci-fi|Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai|Tinkle Bell|Agogo|Steel Drums|Woodblock|Taiko Drum|Melodic Tom|Synth Drum|Reverse Cymbal|Guitar Fret Noise|Breath Noise|Seashore|Bird Tweet|Telephone Ring|Helicopter|Applause|Gunshot`.split("|");
const drumKits = { 0: "Standard", 8: "Room", 16: "Power", 24: "Electronic", 25: "Analog", 32: "Jazz", 40: "Brush", 48: "Orchestra", 56: "Sound effects" };
/**
 * What a preset is called. A file may leave its presets unnamed or only number them; such a
 * preset takes General MIDI's name for its program, so it can be found and told apart.
 */
export function presetName(preset) {
  const name = (preset.name ?? "").trim();
  if (/[^\d\s._#:-]/.test(name)) return name;
  if (preset.isDrum) return drumKits[preset.program] ? `${drumKits[preset.program]} kit` : `Drum kit ${preset.program}`;
  const bank = (preset.bankMSB ?? 0) * 128 + (preset.bankLSB ?? 0);
  return `${generalMidi[preset.program] ?? `Program ${preset.program}`}${bank ? ` · bank ${bank}` : ""}`;
}
export async function openSoundFont(buffer) {
  validateRIFF(buffer);
  // The compressed-sample decoder starts with the page. A bank read before it
  // is ready decodes to silence, and a bank has no promise of its own.
  await BasicSoundBank.ready;
  const bank = SoundBankLoader.fromArrayBuffer(buffer);
  if (!bank.presets.length) throw Error("This SoundFont has no presets.");
  return {
    bank,
    presets: bank.presets.map((p, id) => ({
      id,
      name: presetName(p),
      bank: p.bankMSB * 128 + p.bankLSB,
      program: p.program,
      drums: p.isDrum,
    })),
  };
}
const range = (r, low, high) => ({
  low: r.min < 0 ? low : r.min,
  high: r.max < 0 ? high : r.max,
});
const tc = (v, max) =>
  v <= -32768 ? 0 : clamp(1000 * 2 ** (v / 1200), 0, max);
// SoundFont players (the E-mu hardware, FluidSynth, SpessaSynth) take a decay or release time as
// that of a fall from full scale to silence at 96 dB; a region's fall time is that of 100 dB.
const fallTime = (timecents) => Math.min(longestFall, tc(timecents, longestFall) * (100 / 96));
const over = (a, b) =>
  a.lowMidi < b.highMidi &&
  b.lowMidi < a.highMidi &&
  a.velocityLow <= b.velocityHigh &&
  b.velocityLow <= a.velocityHigh;
const mixedLayers = "Layers that share an envelope and filter are mixed into one recording per key range, keeping the source samples.",
  renderedLayers = "Simultaneous source layers are combined into one recording per key/velocity region.";
/**
 * Numbers the groups a source's regions use from 1, as a sound file holds them. A group counts
 * only if its notes silence something: a region keeps its group when some region is cut by it.
 * Sources number their groups as they please, and a sound file has 255.
 */
export function compactGroups(zones, report) {
  const used = [...new Set(zones.map(cutByOf).filter((g) => g > 0))].sort((a, b) => a - b),
    number = new Map(used.map((g, i) => [g, Math.min(255, i + 1)]));
  if (used.length > 255) report?.add("The source has more than 255 groups that silence one another; those past the 255th share one.");
  for (const z of zones) {
    const group = number.get(groupOf(z)) ?? 0,
      cut = number.get(cutByOf(z)) ?? 0;
    z.choke = group;
    if (cut === group) delete z.cutBy;
    else z.cutBy = cut;
  }
  return zones;
}
export function directSoundFont(bank, id, { mix = true } = {}) {
  const preset = bank.presets[id];
  if (!preset) throw Error("Preset no longer exists.");
  const input = preset.toFlattenedInstrument().zones,
    assets = [],
    zones = [],
    report = new Set(),
    cache = new Map(),
    sampleForAsset = [],
    velocityCutoffs = [];
  let complex = false,
    bakeRequired = false;
  const g = (z, k, d = 0) => z.getGenerator(G[k], d);
  for (const z of input) {
    const s = z.sample;
    if (s.sampleType & 0x8000)
      throw Error("ROM SoundFont samples require external ROM data.");
    const data = s.getAudioData(),
      keys = range(z.keyRange, 0, 127),
      vel = range(z.velRange, 0, 127);
    if (keys.low > keys.high || vel.low > vel.high || vel.high === 0) continue;
    let start =
        g(z, "startAddrsOffset") + 32768 * g(z, "startAddrsCoarseOffset"),
      end =
        data.length +
        g(z, "endAddrOffset") +
        32768 * g(z, "endAddrsCoarseOffset"),
      ls =
        s.loopStart +
        g(z, "startloopAddrsOffset") +
        32768 * g(z, "startloopAddrsCoarseOffset"),
      le =
        s.loopEnd +
        g(z, "endloopAddrsOffset") +
        32768 * g(z, "endloopAddrsCoarseOffset");
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end > data.length ||
      end - start < 4
    )
      throw Error(`Invalid sample bounds in ${s.name ?? s.sampleName}.`);
    const mode = g(z, "sampleModes") & 3,
      loop = mode === 1 || mode === 3;
    // A start offset may sit inside the loop or after its start: the note
    // begins there and still returns to the loop's start. A recording begins
    // at its first frame, so such a region is rendered instead.
    const entersLoop = loop && ls < start && ls >= 0 && le <= end && le - ls >= 4 && le - start >= 4;
    if (loop && !entersLoop && (ls < start || le > end || le - ls < 4))
      throw Error("SoundFont loop exceeds the sample.");
    if (entersLoop) {
      complex = bakeRequired = true;
      report.add("A region that starts partway through its loop is rendered to keep the source's start.");
    }
    const root = g(z, "overridingRootKey", s.originalKey);
    if (root < 0 || root > 127)
      throw Error("SoundFont sample has no usable root pitch.");
    const cents =
        g(z, "coarseTune") * 100 + g(z, "fineTune") + s.pitchCorrection,
      track = g(z, "scaleTuning", 100) / 100,
      fixedKey = g(z, "keyNum", -1),
      fixedVel = g(z, "velocity", -1),
      sampleRate =
        s.sampleRate *
        2 **
          ((cents + (fixedKey >= 0 ? (fixedKey - root) * track * 100 : 0)) /
            1200);
    const cacheKey = [
      bank.samples.indexOf(s),
      start,
      end,
      ls,
      le,
      mode,
      root,
      sampleRate,
    ].join(":");
    let asset = cache.get(cacheKey);
    if (asset === undefined) {
      asset = assets.length;
      cache.set(cacheKey, asset);
      sampleForAsset.push(s);
      assets.push({
        name: s.name ?? s.sampleName ?? `Sample ${asset + 1}`,
        channels: [data.slice(start, end)],
        rate: sampleRate,
        rootMidi: root,
        mode: loop ? mode : 0,
        loopStart: loop ? Math.max(0, ls - start) : 0,
        loopEnd: loop ? le - start : 0,
      });
    }
    const zone = {
      asset,
      lowMidi: keys.low - 0.5,
      highMidi: keys.high + 0.5,
      velocityLow: Math.max(1, vel.low),
      velocityHigh: vel.high,
      // Players of SoundFonts apply four tenths of the written attenuation, and the files are balanced for that.
      gain: 10 ** (-0.4 * g(z, "initialAttenuation") / 200),
      pan: clamp(g(z, "pan") / 500, -1, 1),
      attack: tc(g(z, "attackVolEnv", -12000), 10000),
      // The region falls straight in decibels (fitEnvelopes), and its times are those of a 100 dB fall.
      decay: fallTime(g(z, "decayVolEnv", -12000)),
      sustain: 10 ** (-g(z, "sustainVolEnv") / 200),
      release: fallTime(g(z, "releaseVolEnv", -12000)),
      delay: tc(g(z, "delayVolEnv", -12000), 10000),
      hold: tc(g(z, "holdVolEnv", -12000), 20000),
      cutoff: clamp(
        8.176 * 2 ** (g(z, "initialFilterFc", 13500) / 1200),
        40,
        20000,
      ),
      keyTrack: fixedKey >= 0 ? 0 : track,
      velocityCurve: 1,
      // A note of an exclusive class silences the others of its class; the classes are numbered from 1 below.
      choke: Math.max(0, Math.round(g(z, "exclusiveClass"))),
    };
    if(fixedKey>=0)zone.fixedNote=clamp(Math.round(fixedKey),0,127);
    if(fixedVel>=0)zone.fixedVelocity=clamp(Math.round(fixedVel),1,127);
    const q=10**(g(z,"initialFilterQ")/200);zone.resonance=clamp(q,.5,4);if(q>4)report.add("Filter resonance above Q=4 is limited to the device range.");
    try{zone.motion=motionSettings({shape:1,delay:tc(g(z,"delayModEnv",-12000),20000),attack:tc(g(z,"attackModEnv",-12000),20000),hold:tc(g(z,"holdModEnv",-12000),20000),decay:tc(g(z,"decayModEnv",-12000),20000)*clamp(g(z,"sustainModEnv")/1000,0,1),sustain:clamp(1-g(z,"sustainModEnv")/1000,0,1),release:tc(g(z,"releaseModEnv",-12000),20000),pitch:g(z,"modEnvToPitch"),filter:g(z,"modEnvToFilterFc"),vibratoRate:8.176*2**(g(z,"freqVibLFO")/1200),vibratoDepth:Math.abs(g(z,"vibLfoToPitch")),vibratoDelay:tc(g(z,"delayVibLFO",-12000),20000),lfoRate:8.176*2**(g(z,"freqModLFO")/1200),lfoDelay:tc(g(z,"delayModLFO",-12000),20000),lfoPitch:g(z,"modLfoToPitch"),lfoFilter:g(z,"modLfoToFilterFc"),lfoVolume:g(z,"modLfoToVolume")/10,volHoldKey:g(z,"keyNumToVolEnvHold"),volDecayKey:g(z,"keyNumToVolEnvDecay"),modHoldKey:g(z,"keyNumToModEnvHold"),modDecayKey:g(z,"keyNumToModEnvDecay")});}catch{complex=true;report.add("Source motion exceeds the bounded live modulation range and requires adaptation.");}
    if (zone.gain >= 2 || track < 0 || track > 2)
      complex = bakeRequired = true;
    if(g(z,"modEnvToPitch")||g(z,"modEnvToFilterFc"))report.add("Source modulation envelope curves and times are fitted to the bounded linear DAHDSR model.");
    // What the file's own modulators ask for: played by the board where it has the control, rendered where it has not.
    for (const m of z.modulators) {
      const from = m.primarySource, scaled = m.secondarySource, velocity = !from.isCC && from.index === 2, plain = !scaled.isCC && scaled.index === 0;
      // Velocity to attenuation at zero: the region plays at one level however it is struck.
      if (velocity && plain && m.destination === G.initialAttenuation && !m.transformAmount) { zone.velocityCurve = 2; continue; }
      // Any other amount of zero switches a default off and does nothing more; the sends have no bus to go to.
      if (!m.transformAmount || m.destination === G.reverbEffectsSend || m.destination === G.chorusEffectsSend) continue;
      if (velocity && plain && !m.transformType && !from.isBipolar && from.isNegative && m.destination === G.initialAttenuation && m.transformAmount > 0 && m.transformAmount <= 960) {
        // The default of 960 is velocity squared; a smaller amount is a smaller power.
        const power = 2 * m.transformAmount / 960;
        zone.velocityCurve = power === 2 ? 1 : 3 + Math.round(50 * power);
      } else if (velocity && plain && !m.transformType && !from.isBipolar && from.isNegative && m.destination === G.initialFilterFc && m.transformAmount < 0) {
        // Cents the filter closes at the softest strike: the sound's Velocity to cutoff.
        velocityCutoffs.push({ cents: -m.transformAmount, weight: Math.max(1, keys.high - keys.low + 1) });
      } else if (from.isCC && !from.isNegative && !from.isBipolar && plain) {
        // A controller at rest adds nothing, and the board has no such controller to move.
        report.add("Source controller modulation is omitted: the sound plays as it does with the controller at rest.");
      } else {
        complex = true; report.add("Custom SoundFont MIDI modulators require adaptation; supported envelope and LFO generators remain live.");
      }
    }
    if (g(z, "chorusEffectsSend") || g(z, "reverbEffectsSend"))
      report.add(
        "Source chorus/reverb sends are omitted. Add effects on the sound.",
      );
    zones.push(zone);
  }
  const removed = new Set();
  for (let i = 0; i < zones.length; i++) {
    if (removed.has(i)) continue;
    const a = zones[i],
      sample = sampleForAsset[a.asset];
    if (!sample.linkedSample) continue;
    const other = zones.findIndex(
      (b, j) =>
        j > i &&
        !removed.has(j) &&
        sampleForAsset[b.asset] === sample.linkedSample &&
        [
          "lowMidi",
          "highMidi",
          "velocityLow",
          "velocityHigh",
          "gain",
          "attack",
          "decay",
          "sustain",
          "release",
          "delay",
          "hold",
          "cutoff",
          "keyTrack",
        ].every((k) => a[k] === b[k]) &&
        JSON.stringify(a.motion)===JSON.stringify(b.motion)&&a.resonance===b.resonance&&a.fixedVelocity===b.fixedVelocity&&a.fixedNote===b.fixedNote&&
        Math.abs(a.pan) === 1 &&
        b.pan === -a.pan,
    );
    if (other < 0) continue;
    const b = zones[other],
      left = a.pan < 0 ? a : b,
      right = a.pan > 0 ? a : b,
      l = assets[left.asset],
      r = assets[right.asset];
    if (
      l.rate !== r.rate ||
      l.rootMidi !== r.rootMidi ||
      l.channels[0].length !== r.channels[0].length ||
      l.mode !== r.mode ||
      l.loopStart !== r.loopStart ||
      l.loopEnd !== r.loopEnd
    )
      continue;
    const id = assets.length;
    assets.push({ ...l, channels: [l.channels[0], r.channels[0]] });
    sampleForAsset.push(sample);
    zones[i] = { ...a, asset: id, pan: 0 };
    removed.add(other);
  }
  for (let i = zones.length - 1; i >= 0; i--)
    if (removed.has(i)) zones.splice(i, 1);
  const used = [...new Set(zones.map((z) => z.asset))],
    compact = used.map((i) => assets[i]);
  for (const z of zones) z.asset = used.indexOf(z.asset);
  assets.splice(0, assets.length, ...compact);
  if (!zones.length) throw Error("This preset has no playable regions.");
  // How many regions the source has and the keys they cover, before any are mixed or cut.
  const sourceRegions = zones.length,
    sourceKeys = zones.reduce((n, z) => n + Math.max(1, z.highMidi - z.lowMidi), 0);
  // Layers one voice can play as they are keep their samples. A preset that is rendered anyway is left alone.
  if (mix && !bakeRequired) {
    const layers = mixLayers(assets, zones);
    if (layers.mixed) {
      assets.splice(0, assets.length, ...layers.assets);
      zones.splice(0, zones.length, ...layers.zones);
      report.add(mixedLayers);
    }
  }
  // Stereo SoundFonts often contain independent left/right zones. Baking these
  // together also preserves stacked orchestral layers without spending readers.
  if (zones.some((z, i) => zones.slice(0, i).some((other) => over(z, other)))) {
    complex = bakeRequired = true;
    report.add(renderedLayers);
  }
  if (assets.length > pagedLimits.recordings || zones.length > pagedLimits.zones) {
    complex = bakeRequired = true;
    report.add(
      `The source map is consolidated to fit ${pagedLimits.recordings} recordings and ${pagedLimits.zones} regions.`,
    );
  }
  // The SoundFont's times stand for a fall of 100 dB along a straight line in decibels, and the regions keep them.
  const shapes = fitEnvelopes(zones);
  // One Velocity to cutoff for the sound: the regions' own amounts, weighed by the keys they cover.
  let velocityCutoff = 0;
  if (velocityCutoffs.length) {
    const weight = velocityCutoffs.reduce((n, v) => n + v.weight, 0);
    velocityCutoff = Math.min(4800, Math.round(velocityCutoffs.reduce((n, v) => n + v.cents * v.weight, 0) / Math.max(weight, sourceKeys)));
    if (new Set(velocityCutoffs.map(v => v.cents)).size > 1 || velocityCutoffs.length < sourceRegions)
      report.add("Regions open their filters with velocity by different amounts; the sound uses one amount for all of them.");
  }
  compactGroups(zones, report);
  return {
    patch: {
      name: presetName(preset),
      assets,
      zones,
      settings: { ...defaults, releaseResponse: 0, ...shapes, velocityCutoff },
      velocityEngine: 0,
      performance: defaultPerformance(),
      provenance: `SoundFont preset ${preset.bankMSB}:${preset.bankLSB}:${preset.program} — ${preset.name}`,
    },
    complex,
    bakeRequired,
    report: [...report],
  };
}
// Two signals are taken as one when what separates them stays under this share of the peak (-80 dB).
const alike = 1e-4;
// The reference synth rounds each source layer's level to a whole centibel (0.1 dB), so two
// strikes that differ only in loudness may still differ by one such step in any layer.
const levelStep = 10 ** (1 / 200) - 1;
// The most pitches a rendered sound holds when every recording runs its full length.
const mostPitches = 32;
/**
 * What the file's own modulators do in each source region. Velocity that sets the level along the
 * usual curve is left out. `level` marks velocity setting the level in any other way, `tone`
 * velocity reaching anything else, and `moves` any other modulation.
 */
function sourceModulators(preset) {
  const struck = (source) => !source.isCC && source.index === 2;
  return preset.toFlattenedInstrument().zones.map((z) => {
    let level = false,
      tone = false,
      moves = false;
    for (const m of z.modulators) {
      const from = m.primarySource,
        scaled = m.secondarySource,
        plain = !scaled.isCC && scaled.index === 0;
      // An amount of zero does nothing, and the sends have no bus to go to.
      if (!m.transformAmount || m.destination === G.reverbEffectsSend || m.destination === G.chorusEffectsSend) continue;
      // Velocity to attenuation along the concave curve is a power of the velocity.
      if (struck(from) && plain && m.destination === G.initialAttenuation && !m.transformType && !from.isBipolar && from.isNegative && from.curveType === 1 && m.transformAmount > 0 && m.transformAmount <= 960) continue;
      if (struck(from) && plain && m.destination === G.initialAttenuation) level = true;
      else if (struck(from) || struck(scaled)) tone = true;
      // A controller at rest adds nothing.
      else if (!(from.isCC && !from.isNegative && !from.isBipolar && plain)) moves = true;
    }
    return { ...range(z.keyRange, 0, 127), level, tone, moves };
  });
}
/**
 * Whether a recording of this region, made at one pitch and played at another, is what the source
 * plays there. The source moves only its sample with the key; its envelope, filter and wobble keep
 * their own times and frequencies, so a region that uses any of them is recorded near every key.
 */
const still = (z) =>
  z.keyTrack === 1 &&
  z.fixedNote === undefined &&
  z.delay <= 1 &&
  z.attack <= 1 &&
  z.sustain === 1 &&
  z.cutoff >= 19900 &&
  z.resonance === 1 &&
  !!z.motion &&
  !motionActive(z.motion);
/**
 * The pitches to record and the keys each recording plays. Keys that sound the same source regions
 * are one range, and no recording plays keys of another range while the sound can be kept within
 * the recording time of `most` recordings of full length.
 *
 * Within a range there is a recording for every `spacing` keys, made at the middle of the keys it
 * plays so that none is far from it. When that asks for too much, recordings first play more keys,
 * as long as none is further than `spacing - 1` semitones from its recording; only then do
 * neighbouring ranges share recordings. Below a recording of regions that are `still` there is no
 * limit: the board slows the recording just as the source slows its samples.
 */
function pitchPlan(zones, assets, modulators, lo, hi, spacing, most, seconds) {
  const sounding = (key) => zones.filter((z) => key >= z.lowMidi && key < z.highMidi),
    groups = [];
  for (let key = lo; key <= hi; key++) {
    const members = sounding(key),
      last = groups.at(-1);
    if (!members.length) continue;
    if (last && last.high === key - 1 && last.members.length === members.length && last.members.every((z, i) => z === members[i])) {
      last.high = key;
      continue;
    }
    const recordings = members.map((z) => assets[z.asset]),
      free = !modulators.some((m) => key >= m.low && key <= m.high && (m.level || m.tone || m.moves));
    groups.push({
      low: key,
      high: key,
      members,
      still: free && members.every(still),
      // The highest key at which no sample is read faster than it was recorded, so nothing of it is lost.
      unstretched: Math.round(Math.min(...recordings.map((a) => a.rootMidi + 12 * Math.log2(rate / a.rate)))),
      // How long a recording of the range can last: a sample that does not loop ends by itself.
      seconds: recordings.some((a) => a.mode === 1 || a.mode === 3) ? seconds : Math.min(seconds, Math.max(0.25, ...recordings.map((a) => a.channels[0].length / a.rate))),
    });
  }
  // `width` is how many keys one recording plays.
  const parts = (g, width) => (g.still ? 1 + Math.ceil((g.high - clamp(g.unstretched, g.low, g.high)) / width) : Math.ceil((g.high - g.low + 1) / width)),
    cost = (g, width) => (parts(g, width) * g.seconds) / seconds,
    total = (width) => groups.reduce((n, g) => n + cost(g, width), 0),
    joined = (a, b) => ({ low: a.low, high: b.high, still: false, seconds: Math.max(a.seconds, b.seconds) });
  // As few keys to a recording as fit, and no more than keep every key within reach.
  let width = spacing;
  while (width < 2 * (spacing - 1) && total(width) > most) width++;
  // Still too much to record: neighbouring ranges share recordings. The narrowest pair that saves
  // a recording by it is joined first.
  while (groups.length > 1 && total(width) > most) {
    let at = -1,
      saves = false;
    for (let i = 0; i + 1 < groups.length; i++) {
      const a = groups[i],
        b = groups[i + 1],
        saving = cost(a, width) + cost(b, width) - cost(joined(a, b), width) > 1e-9;
      if (at < 0 || (saving && !saves) || (saving === saves && b.high - a.low < groups[at + 1].high - groups[at].low)) {
        at = i;
        saves = saving;
      }
    }
    groups.splice(at, 2, joined(groups[at], groups[at + 1]));
  }
  const pitches = [],
    add = (low, high, root) => {
      // A recording is made where the source sounds, and plays only keys the source plays.
      const keys = [];
      for (let key = low; key <= high; key++) if (sounding(key).length) keys.push(key);
      if (!keys.length) return;
      const runs = [];
      for (const key of keys) {
        if (runs.at(-1)?.high === key - 1) runs.at(-1).high = key;
        else runs.push({ low: key, high: key });
      }
      pitches.push({ root: keys.reduce((best, key) => (Math.abs(key - root) < Math.abs(best - root) ? key : best)), runs });
    },
    // Equal parts, each recorded at its middle, or just above it.
    divide = (low, high) => {
      const count = Math.ceil((high - low + 1) / width);
      for (let i = 0; i < count; i++) {
        const from = low + Math.round((i * (high - low + 1)) / count),
          to = low + Math.round(((i + 1) * (high - low + 1)) / count) - 1;
        add(from, to, from + ((to - from + 1) >> 1));
      }
    };
  for (const g of groups) {
    if (!g.still) {
      divide(g.low, g.high);
      continue;
    }
    const top = clamp(g.unstretched, g.low, g.high);
    add(g.low, top, top);
    if (top < g.high) divide(top + 1, g.high);
  }
  return pitches;
}
/** `count` velocity layers of equal width, each recorded at its middle. */
const evenLayers = (count) =>
  Array.from({ length: count }, (_, layer) => ({
    low: Math.floor((layer * 127) / count) + 1,
    high: Math.floor(((layer + 1) * 127) / count),
    scaled: false,
  }));
/**
 * The source's own velocity layers for the regions sounding at one key, so that no recording is
 * played where the source changes samples. There are at most four; beyond that the narrowest join
 * a neighbour.
 *
 * A `scaled` layer is one source layer in which a strike of any velocity is the same sound at
 * another level, along one curve. With `shifting` levels, or where regions that sound together
 * follow velocity differently so that their balance shifts with the strike, no layer is `scaled`,
 * and the widest are halved until there are four, each standing for a narrow band of strikes.
 */
function sourceLayers(source, shifting) {
  const edges = [...new Set(source.flatMap((z) => [z.velocityLow, z.velocityHigh + 1]))].sort((a, b) => a - b),
    width = (l) => l.high - l.low,
    layers = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const low = edges[i],
      high = edges[i + 1] - 1,
      playing = source.filter((z) => z.velocityLow <= low && z.velocityHigh >= high);
    if (!playing.length) continue;
    if (playing.some((z) => z.velocityCurve !== playing[0].velocityCurve || z.fixedVelocity !== playing[0].fixedVelocity)) shifting = true;
    layers.push({ low, high, scaled: true });
  }
  while (layers.length > 4) {
    let at = 0;
    for (let i = 1; i < layers.length; i++) if (width(layers[i]) < width(layers[at])) at = i;
    if (at === layers.length - 1 || (at > 0 && width(layers[at - 1]) <= width(layers[at + 1]))) at--;
    layers.splice(at, 2, { low: layers[at].low, high: layers[at + 1].high, scaled: false });
  }
  if (!shifting) return layers;
  while (layers.length < 4) {
    let at = 0;
    for (let i = 1; i < layers.length; i++) if (width(layers[i]) > width(layers[at])) at = i;
    const { low, high } = layers[at],
      middle = Math.ceil((low + high) / 2);
    if (low === high) break;
    layers.splice(at, 1, { low, high: middle - 1 }, { low: middle, high });
  }
  return layers.map((l) => ({ ...l, scaled: false }));
}
/** The lowest key a rendered preset is recorded at when lower keys only stretch the same samples: A0. */
const lowestRecorded = 21;
/** The group and the silencing group that every one of `zones` with either has, if they all agree. */
function sharedGroups(zones) {
  const grouped = zones.filter((z) => groupOf(z) || cutByOf(z));
  if (!grouped.length || grouped.some((z) => groupOf(z) !== groupOf(grouped[0]) || cutByOf(z) !== cutByOf(grouped[0]))) return {};
  const group = groupOf(grouped[0]),
    cut = cutByOf(grouped[0]);
  return { ...(group ? { choke: group } : {}), ...(cut !== group ? { cutBy: cut } : {}) };
}
/**
 * A held recording made to loop its last `length` frames, or a little less, without a step where
 * the loop turns: the `fade` frames before its end are blended into the `fade` frames before its
 * start, so the end leads into the start as the recording itself did.
 *
 * The start is chosen, within 46 ms, where the two stretches are most alike: a tone blended with
 * itself half a wave out of step would all but vanish. Where they are still unlike (noise, a
 * chorus, layers beating), a plain blend of two would be up to 3 dB quieter in the middle, so the
 * blend is raised by what it would lose there.
 */
export function loopSeam(channels, length, fade, search = 2048) {
  const end = channels[0].length,
    first = end - length;
  if (first - fade < 0 || length < 2 * fade + search) return { channels, loopStart: Math.max(0, first), loopEnd: end };
  let start = first,
    least = Infinity;
  for (let at = first; at < first + search; at++) {
    let sum = 0;
    // Every third frame says as much, since only the best place is wanted.
    for (const c of channels) for (let i = 0; i < fade && sum < least; i += 3) sum += (c[at - fade + i] - c[end - fade + i]) ** 2;
    if (sum < least) {
      least = sum;
      start = at;
    }
  }
  return {
    loopStart: start,
    loopEnd: end,
    channels: channels.map((c) => {
      let both = 0,
        one = 0,
        other = 0;
      for (let i = 0; i < fade; i++) {
        const x = c[end - fade + i],
          y = c[start - fade + i];
        both += x * y;
        one += x * x;
        other += y * y;
      }
      // How alike the two stretches are: 1 when the same, 0 when they have nothing in common.
      const alike = one > 0 && other > 0 ? Math.max(0, Math.min(1, both / Math.sqrt(one * other))) : 1,
        out = c.slice();
      for (let i = 0; i < fade; i++) {
        const t = (i + 1) / (fade + 1),
          power = t * t + (1 - t) * (1 - t) + 2 * t * (1 - t) * alike;
        out[end - fade + i] = (c[end - fade + i] * (1 - t) + c[start - fade + i] * t) / Math.sqrt(power);
      }
      return out;
    }),
  };
}
export async function bakeSoundFont(
  bank,
  id,
  progress = () => {},
  options = {},
) {
  // Rendering reads the source's ranges and loops only, so nothing is mixed for it.
  const direct = options.direct ?? directSoundFont(bank, id, { mix: false }),
    all = direct.patch.zones,
    lo = Math.max(0, Math.ceil(Math.min(...all.map((z) => z.lowMidi)) + 0.5)),
    hi = Math.min(
      127,
      Math.floor(Math.max(...all.map((z) => z.highMidi)) - 0.5),
    ),
    // Below a piano's lowest A nothing is heard as a note, and most presets only stretch their
    // lowest samples down there. Where the same regions sound from the bottom up to that A, the
    // keys below it are not recorded: they play the lowest recording, slowed, as the source
    // slows its samples.
    sounding = (key) => all.filter((z) => key >= z.lowMidi && key < z.highMidi),
    bottom = sounding(lowestRecorded),
    from = lo < lowestRecorded && hi > lowestRecorded && bottom.length > 0 &&
      Array.from({ length: lowestRecorded - lo }, (_, i) => sounding(lo + i)).every((there) => there.length === bottom.length && there.every((z, i) => z === bottom[i]))
      ? lowestRecorded : lo,
    // A recording every `spacing` keys fits the whole keyboard into `mostPitches`. The keys left
    // unrecorded are a saving, not room for closer recordings.
    spacing = Math.max(1, Math.ceil((hi - lo + 1) / mostPitches)),
    seconds = options.seconds ?? 6,
    modulators = sourceModulators(bank.presets[id]),
    pitches = pitchPlan(all, direct.patch.assets, modulators, from, hi, spacing, Math.ceil((hi - from + 1) / spacing), seconds);
  if (from > lo && pitches[0]?.runs[0]?.low === from) pitches[0].runs[0].low = lo;
  const synth = new SpessaSynthProcessor(rate, {
    effectsEnabled: false,
    eventsEnabled: false,
    maxBufferSize: 128,
  });
  await synth.ready;
  // The processor owns and destroys its banks. Keep the source chooser and
  // subsequent conversions independent of that lifetime.
  const renderBank = SoundBankLoader.fromArrayBuffer(bank.writeSF2());
  const selected = renderBank.presets[id];
  await synth.soundBankManager.addSoundBank(renderBank, "import");
  synth.midiChannels[0].preset = selected;
  const assets = [],
    zones = [],
    // How many layers were recorded at each pitch that sounded.
    layerCounts = [];
  // Recordings that end early because the rest of the note only repeated.
  let early = 0;
  const render = (root, velocity, frames) => {
    synth.stopAll(true);
    synth.noteOn(0, root, velocity);
    const left = new Float32Array(frames),
      right = new Float32Array(frames);
    for (let at = 0; at < frames; at += 128)
      synth.process(left, right, at, Math.min(128, frames - at));
    return [left, right];
  };
  const loudness = ([left, right], frames) => {
    let sum = 0;
    for (let i = 0; i < frames; i++)
      sum += left[i] * left[i] + right[i] * right[i];
    return Math.sqrt(sum / (2 * frames || 1));
  };
  // Whether one strike is the other at a different level and nothing more.
  const scaledCopy = (other, recording, frames) => {
    let cross = 0,
      power = 0,
      peak = 0,
      apart = 0;
    for (let c = 0; c < 2; c++)
      for (let i = 0; i < frames; i++) {
        cross += other[c][i] * recording[c][i];
        power += recording[c][i] * recording[c][i];
      }
    const level = cross / (power || 1);
    for (let c = 0; c < 2; c++)
      for (let i = 0; i < frames; i++) {
        peak = Math.max(peak, Math.abs(other[c][i]));
        apart = Math.max(apart, Math.abs(other[c][i] - level * recording[c][i]));
      }
    return peak > 0 && apart <= levelStep * peak;
  };
  /** One layer's recording and region settings, or nothing when a layer taken as `scaled` is not. */
  const record = (root, source, layer) => {
    const playing = source.filter((z) => z.velocityLow <= layer.high && z.velocityHigh >= layer.low);
    if (!playing.length) return { silent: true };
    // The layer covers what the source plays, so a source that starts
    // above velocity 1 is not silent up to the next layer.
    const vlow = Math.max(layer.low, Math.min(...playing.map((z) => z.velocityLow))),
      vhigh = Math.min(layer.high, Math.max(...playing.map((z) => z.velocityHigh))),
      plays = (v) => playing.some((z) => v >= z.velocityLow && v <= z.velocityHigh),
      middle = Math.round((layer.low + layer.high) / 2),
      // A layer that only grows louder is recorded at its hardest strike, where it is furthest
      // above the floor; one whose tone changes, at its middle.
      velocity = layer.scaled
        ? vhigh
        : plays(middle)
          ? middle
          : playing
              .flatMap((z) => [clamp(z.velocityLow, vlow, vhigh), clamp(z.velocityHigh, vlow, vhigh)])
              .reduce((best, v) => (Math.abs(v - middle) < Math.abs(best - middle) ? v : best));
    const frames = Math.round(rate * seconds),
      [left, right] = render(root, velocity, frames);
    let tail = frames;
    while (
      tail > rate * 0.25 &&
      Math.abs(left[tail - 1]) + Math.abs(right[tail - 1]) < 0.00003
    )
      tail--;
    tail = Math.min(frames, tail + 256);
    // One recording holds the layer's tone. Its loudness follows the
    // strike the way the source does: measure the source at other
    // velocities of the layer and fit the sampler's power curve to it.
    let loudest = 0;
    for (let i = 1; i < tail; i++)
      if (Math.abs(left[i]) + Math.abs(right[i]) > Math.abs(left[loudest]) + Math.abs(right[loudest])) loudest = i;
    const measured = Math.min(tail, loudest + Math.round(rate * 0.25)),
      recorded = loudness([left, right], measured);
    let weight = 0,
      slope = 0;
    for (const v of new Set(layer.scaled ? [Math.max(vlow, Math.ceil(vhigh / 2)), Math.max(vlow, Math.ceil(vhigh / 8))] : [Math.max(vlow, Math.ceil(velocity / 2)), vhigh])) {
      if (v === velocity || !plays(v)) continue;
      const softer = render(root, v, measured),
        other = loudness(softer, measured);
      if (layer.scaled && !scaledCopy(softer, [left, right], measured)) return undefined;
      if (recorded < 1e-7 || other < 1e-7) continue;
      const x = Math.log(v / velocity);
      weight += x * x;
      slope += x * Math.log(other / recorded);
    }
    // Without a measurement, the SoundFont default: level follows velocity squared.
    const velocityCurve = 3 + Math.round(50 * (weight ? clamp(slope / weight, 0, 2) : 2)),
      full = (127 / velocity) ** ((velocityCurve - 3) * 0.02);
    let peak = 0,
      cross = 0,
      leftPower = 0,
      rightPower = 0;
    for (let i = 0; i < tail; i++) {
      left[i] *= full;
      right[i] *= full;
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
      cross += left[i] * right[i];
      leftPower += left[i] * left[i];
      rightPower += right[i] * right[i];
    }
    // The same sound on both sides, or the same but softer on one, is one channel: the board plays
    // a single channel in full on the side its region leans to and lowers only the other.
    const [louder, quieter] = leftPower >= rightPower ? [left, right] : [right, left],
      share = peak ? cross / Math.max(leftPower, rightPower) : 1;
    let apart = 0;
    for (let i = 0; i < tail; i++) apart = Math.max(apart, Math.abs(quieter[i] - share * louder[i]));
    const mono = share >= 0 && apart <= alike * peak,
      pan = mono ? (louder === left ? share - 1 : 1 - share) : 0;
    const sustained = source.some((z) => [1, 3].includes(direct.patch.assets[z.asset].mode)),
      // A note that died before the recording ended has nothing left to loop.
      looped = sustained && tail === frames && frames > rate * 5,
      kept = mono ? [louder] : [left, right],
      // A note that settles into a pattern which only repeats ends after the pattern's first pass,
      // and loops it: the pass meets its own start, so nothing is crossfaded.
      steady = looped ? steadyLoop(kept, rate, { rest: rate * 2 }) : undefined,
      // Otherwise it loops its last two seconds, blended over 40 ms where the loop turns.
      seam = looped && !steady ? loopSeam(kept.map((c) => c.subarray(0, tail)), rate * 2, Math.round(rate * 0.04)) : undefined,
      loop = steady ?? seam;
    return {
      early: !!steady,
      asset: {
        name: `${noteName(root)} · velocity ${vlow}–${vhigh}`,
        channels: loop ? loop.channels : kept.map((c) => c.subarray(0, tail)),
        rate,
        rootMidi: root,
        mode: looped ? 1 : 0,
        loopStart: loop ? loop.loopStart : 0,
        loopEnd: loop ? loop.loopEnd : 0,
        // Either loop already meets its own start.
        crossfade: 0,
      },
      region: {
        velocityLow: vlow,
        velocityHigh: vhigh,
        attack: 0,
        decay: 0,
        sustain: 1,
        // The recording holds the note's fall while held; letting go falls as the source's release does.
        release: Math.max(60, ...source.map((z) => z.release)),
        straight: true,
        velocityCurve,
        ...(pan ? { pan } : {}),
        // What the layers belonged to and were silenced by, when they agree: a rendered hi-hat still stops its open one.
        ...sharedGroups(source),
      },
    };
  };
  try {
    for (const { root, runs } of pitches) {
      const source = all.filter((z) => root >= z.lowMidi && root < z.highMidi);
      // Where the file makes velocity change the tone all the way up, four even layers stand for
      // it; a number of layers that is asked for is even too. Otherwise the source's own are recorded.
      const here = modulators.filter((m) => root >= m.low && root <= m.high);
      let layers = options.layers || here.some((m) => m.tone) ? evenLayers(options.layers ?? 4) : sourceLayers(source, here.some((m) => m.level)),
        recorded;
      for (;;) {
        let differs = false;
        recorded = [];
        for (const [index, layer] of layers.entries()) {
          const made = record(root, source, layer);
          if (!made) {
            differs = true;
            break;
          }
          if (!made.silent) recorded.push(made);
          progress({
            label: `Rendering ${bank.presets[id].name} · ${noteName(root)} · layer ${index + 1}/${layers.length}`,
          });
          await tick();
        }
        if (!differs) break;
        // The recordings showed velocity changing more than loudness here.
        layers = evenLayers(4);
      }
      if (recorded.length) layerCounts.push(recorded.length);
      for (const { asset, region, early: settled } of recorded) {
        if (settled) early++;
        assets.push(asset);
        for (const run of runs) zones.push({ asset: assets.length - 1, lowMidi: run.low - 0.5, highMidi: run.high + 0.5, ...region });
      }
    }
  } finally {
    synth.destroy();
  }
  if (!assets.length)
    throw Error("The source preset rendered no playable notes.");
  const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`,
    stereo = assets.filter((a) => a.channels.length === 2).length,
    fewest = Math.min(...layerCounts),
    most = Math.max(...layerCounts),
    held = assets.filter((a) => a.mode === 1).length,
    lastTwo = "a crossfaded final two-second loop; long evolving tails and continuous modulation are approximated.",
    // What the report says about how held notes carry on.
    loops = !early
      ? `Sustained recordings use ${lastTwo}`
      : `${early === held ? (held === 1 ? "The sustained recording settles" : `All ${held} sustained recordings settle`) : `${early} of the ${held} sustained recordings ${early === 1 ? "settles" : "settle"}`} into a pattern that only repeats: ${early === 1 ? "it ends" : "each ends"} after the first pass of its pattern and loops it, since the rest of the note was the same again.${early === held ? "" : ` The ${held - early === 1 ? "other uses" : "others use"} ${lastTwo}`}`;
  return {
    ...direct.patch,
    // Each recording already holds what velocity did to its filter: the board must not close it again.
    settings: { ...direct.patch.settings, velocityCutoff: 0 },
    assets,
    zones,
    report: [
      // A rendered sound's layers are in its rendered recordings, not in mixed source samples.
      ...direct.report.map((line) => (line === mixedLayers ? renderedLayers : line)),
      `Adapted by rendering ${count(layerCounts.length, "pitch", "pitches")} with ${fewest === most ? count(most, "velocity layer") : `${fewest} to ${most} velocity layers`} each, up to ${seconds} seconds per recording: ${count(assets.length, "recording")}, ${stereo === 0 ? "all mono" : stereo === assets.length ? "all stereo" : `${assets.length - stereo} mono and ${stereo} stereo`}. Each layer holds the tone of one strike, and its loudness follows the velocity as the source does. ${loops}`,
      ...(stereo < assets.length ? ["A recording that sounds the same on both sides, or the same but softer on one, is stored once and placed by its region."] : []),
      ...(stereo ? ["Stereo source layers are preserved for browser audition and Advanced SD export."] : []),
    ],
  };
}
export async function convertSoundFont(
  bank,
  id,
  progress = () => {},
  options = {},
) {
  const result = directSoundFont(bank, id);
  if (
    result.complex &&
    (options.adaptation !== "compact" || result.bakeRequired)
  )
    return bakeSoundFont(bank, id, progress, { direct: result });
  return {
    ...result.patch,
    report: [
      ...result.report,
      ...(result.complex
        ? [
            "Compact adaptation keeps the original recordings and loops. Supported LFO/envelope generators and bounded resonance remain live. Unsupported custom MIDI modulation is omitted.",
          ]
        : []),
    ],
  };
}
export function sfzNote(value) {
  const n = Number(value);
  if (Number.isFinite(n)) return n;
  const m = /^([a-g])([#b]?)(-?\d+)$/i.exec(value);
  if (!m) throw Error(`Invalid SFZ note: ${value}`);
  return (
    (+m[3] + 1) * 12 +
    { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] +
    { "": 0, "#": 1, b: -1 }[m[2]]
  );
}
export function normalizePath(path) {
  const parts = [];
  for (const p of path.replaceAll("\\", "/").split("/")) {
    if (p === "..") {
      if (!parts.length)
        throw Error("A sample path leaves the imported folder.");
      parts.pop();
    } else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}
export function sfzRegions(text) {
  text = text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/[^\n]*/g, "$1");
  const control = {},
    global = {},
    out = [];
  let master = {},
    group = {},
    region,
    section;
  const pattern =
    /<([^>]+)>|([a-zA-Z_][\w]*)\s*=\s*(.*?)(?=\s+[a-zA-Z_][\w]*\s*=|\s*<[^>]+>|$)/gs;
  const finish = () => {
    if (region)
      out.push({ ...control, ...global, ...master, ...group, ...region });
  };
  for (const m of text.matchAll(pattern)) {
    if (m[1]) {
      finish();
      region = undefined;
      section = m[1].trim();
      if (section === "global") {
        for (const k of Object.keys(global)) delete global[k];
        master = {};
        group = {};
      } else if (section === "master") {
        master = {};
        group = {};
      } else if (section === "group") group = {};
      else if (section === "region") region = {};
      else if (section !== "control")
        throw Error(`Unsupported SFZ section <${section}>.`);
    } else {
      const target =
        section === "control"
          ? control
          : section === "global"
            ? global
            : section === "master"
              ? master
              : section === "group"
                ? group
                : region;
      if (!target) throw Error("SFZ opcode outside a section.");
      target[m[2]] = m[3].trim().replace(/^"|"$/g, "");
    }
  }
  finish();
  if (!out.length) throw Error("SFZ has no regions.");
  return out;
}
export async function expandSFZ(
  path,
  files,
  stack = [],
  definitions = new Map(),
) {
  path = normalizePath(path);
  if (stack.includes(path) || stack.length > 16)
    throw Error("Recursive or excessive SFZ includes.");
  const f = files.get(path.toLowerCase());
  if (!f) throw Error(`Missing SFZ include: ${path}`);
  const text = await f.text(),
    parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
  let result = "";
  for (const line of text.split(/\r?\n/)) {
    const def = /^\s*#define\s+(\$\w+)\s+(.*)$/.exec(line),
      inc = /^\s*#include\s+"([^"]+)"/.exec(line);
    if (def) {
      definitions.set(def[1], def[2]);
      continue;
    }
    let expanded = line.replace(/\$\w+/g, (key) => {
      if (!definitions.has(key)) throw Error(`Undefined SFZ macro ${key}.`);
      return definitions.get(key);
    });
    if (inc) {
      const target = inc[1].replace(
        /\$\w+/g,
        (key) => definitions.get(key) ?? key,
      );
      result +=
        (await expandSFZ(
          parent + target,
          files,
          [...stack, path],
          definitions,
        )) + "\n";
    } else if (/^\s*#/.test(expanded))
      throw Error("Unsupported SFZ preprocessor directive.");
    else result += expanded + "\n";
  }
  return result;
}
export function mappedSoundFont(patch) {
  const bank = new BasicSoundBank(),
    inst = new BasicInstrument(),
    preset = new BasicPreset(bank);
  inst.name = patch.name ?? "Imported map";
  preset.name = inst.name;
  preset.createZone(inst);
  const samples = [];
  const time = (ms) =>
    ms <= 0 ? -32768 : Math.round(1200 * Math.log2(ms / 1000));
  // A recording of fewer than four frames, such as an empty placeholder, has nothing to play.
  const isEmpty = ({ channels, start = 0, end = channels[0].length }) => end - start < 4;
  for (const z of patch.zones.filter((z) => !z.roundRobin && !isEmpty(patch.assets[z.asset]))) {
    const a = trimRecording(patch.assets[z.asset]),
      root = Math.round(a.rootMidi);
    for (let channel = 0; channel < a.channels.length; channel++) {
      const sample = new BasicSample(
        a.name,
        a.rate,
        root,
        Math.round((root - a.rootMidi) * 100),
        1,
        a.loopStart,
        a.loopEnd,
      );
      sample.setAudioData(a.channels[channel], a.rate);
      samples.push(sample);
      const zone = inst.createZone(sample);
      zone.keyRange.min = Math.max(0, Math.ceil(z.lowMidi ?? -0.5));
      zone.keyRange.max = Math.min(127, Math.ceil(z.highMidi ?? 127.5) - 1);
      zone.velRange.min = z.velocityLow ?? 1;
      zone.velRange.max = z.velocityHigh ?? 127;
      const settings = {...defaults,...patch.settings},m=motionSettings({...patch.motion,...z.motion});
      const generators = {
        initialFilterQ:Math.round(200*Math.log10(z.resonance??settings.resonance)),
        vibLfoToPitch:m.vibratoDepth,freqVibLFO:Math.round(1200*Math.log2(Math.max(.01,m.vibratoRate)/8.176)),delayVibLFO:time(m.vibratoDelay),
        modLfoToPitch:m.lfoPitch,modLfoToFilterFc:m.lfoFilter,modLfoToVolume:Math.round(m.lfoVolume*10),freqModLFO:Math.round(1200*Math.log2(Math.max(.01,m.lfoRate)/8.176)),delayModLFO:time(m.lfoDelay),
        delayModEnv:time(m.delay),attackModEnv:time(m.attack),holdModEnv:time(m.hold),decayModEnv:time(m.decay),sustainModEnv:Math.round((1-m.sustain)*1000),releaseModEnv:time(m.release),modEnvToPitch:m.pitch,modEnvToFilterFc:m.filter,
        keyNumToVolEnvHold:m.volHoldKey,keyNumToVolEnvDecay:m.volDecayKey,keyNumToModEnvHold:m.modHoldKey,keyNumToModEnvDecay:m.modDecayKey,
        sampleModes: a.mode === 1 || a.mode === 3 ? a.mode : 0,
        initialAttenuation: Math.round(
          -200 * Math.log10(Math.max(1e-9, z.gain ?? 1)),
        ),
        pan:
          a.channels.length === 2
            ? channel === 0
              ? -500
              : 500
            : Math.round((z.pan ?? 0) * 500),
        scaleTuning: Math.round((z.keyTrack ?? 1) * 100),
        attackVolEnv: time(z.attack ?? settings.attack),
        // A straight region's times are those of 100 dB; a SoundFont's, of 96.
        decayVolEnv: time((z.decay ?? settings.decay) * (z.straight ? 0.96 : 1)),
        sustainVolEnv: Math.round(
          -200 * Math.log10(Math.max(1e-9, z.sustain ?? settings.sustain)),
        ),
        releaseVolEnv: time((z.release ?? settings.release) * (z.straight ? 0.96 : 1)),
        delayVolEnv: time(z.delay ?? 0),
        holdVolEnv: time(z.hold ?? 0),
        initialFilterFc: Math.round(
          1200 * Math.log2((z.cutoff ?? settings.cutoff) / 8.176),
        ),
      };
      for (const [key, value] of Object.entries(generators))
        zone.setGenerator(G[key], value);
      if(z.fixedVelocity)zone.setGenerator(G.velocity,z.fixedVelocity);else if (z.velocityCurve === 2) zone.setGenerator(G.velocity, 127);
      // A group that silences itself is an exclusive class, and comes back from the render as one.
      if (groupOf(z) && cutByOf(z) === groupOf(z)) zone.setGenerator(G.exclusiveClass, groupOf(z));
    }
  }
  bank.addSamples(...samples);
  bank.addInstruments(inst);
  bank.addPresets(preset);
  return bank;
}

/** keepLayers: return recordings that sound together as overlapping regions instead of rendering them into one. */
export async function importSFZ(path, files, progress = () => {}, { keepLayers = false } = {}) {
  const regions = sfzRegions(await expandSFZ(path, files)),
    assets = [],
    zones = [],
    report = new Set(),
    lookup = new Map(),
    parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
  const supported = new Set(
    "sample default_path lokey hikey key pitch_keycenter lovel hivel volume pan tune transpose offset end loop_mode loop_start loop_end ampeg_delay ampeg_attack ampeg_hold ampeg_decay ampeg_sustain ampeg_release amp_veltrack cutoff pitch_keytrack seq_length seq_position group off_by trigger label_key group_label label_cc7 fil_type width resonance pitchlfo_freq pitchlfo_depth pitchlfo_delay pitchlfo_fade amplfo_freq amplfo_depth amplfo_delay amplfo_fade fileg_delay fileg_attack fileg_hold fileg_decay fileg_sustain fileg_release fileg_depth".split(
      " ",
    ),
  );
  for (const r of regions) {
    for (const key of Object.keys(r))
      if (!supported.has(key))
        report.add(`SFZ ${key} is omitted; the original value is ${r[key]}.`);
    if (r.trigger && r.trigger !== "attack") {
      report.add(`Regions with trigger=${r.trigger} are omitted.`);
      continue;
    }
    if (!r.sample) throw Error("SFZ region has no sample.");
    const filePath = normalizePath(parent + (r.default_path ?? "") + r.sample),
      file = files.get(filePath.toLowerCase());
    if (!file)
      throw Error(
        `Missing recording: ${filePath}. Import the SFZ and its complete sample folder together.`,
      );
    let decoded = lookup.get(filePath);
    if (!decoded) {
      decoded = wav(await file.arrayBuffer());
      lookup.set(filePath, decoded);
    }
    const n = (key, fallback) => {
        const x = Number(r[key] ?? fallback);
        if (!Number.isFinite(x)) throw Error(`Invalid SFZ ${key}.`);
        return x;
      },
      start = n("offset", 0),
      end = n("end", decoded.channels[0].length - 1) + 1,
      mode = r.loop_mode ?? (decoded.loopEnd ? "loop_continuous" : "no_loop"),
      modeNumber = {
        no_loop: 0,
        loop_continuous: 1,
        one_shot: 2,
        loop_sustain: 3,
      }[mode];
    if (modeNumber === undefined) throw Error(`Unsupported loop mode ${mode}.`);
    const root =
        sfzNote(r.pitch_keycenter ?? r.key ?? "60") -
        n("transpose", 0) -
        n("tune", 0) / 100,
      asset = assets.length;
    assets.push({
      name: file.name.replace(/\.wav$/i, ""),
      ...decoded,
      rootMidi: root,
      mode: modeNumber,
      start,
      end,
      loopStart: n("loop_start", decoded.loopStart ?? start),
      loopEnd:
        r.loop_end === undefined
          ? (decoded.loopEnd ?? end)
          : n("loop_end", 0) + 1,
    });
    const seq = n("seq_length", 1),
      pos = n("seq_position", 1);
    if (seq > 16 || pos > seq || pos < 1)
      throw Error("SFZ round robin exceeds sixteen positions.");
    zones.push({
      asset,
      lowMidi: sfzNote(r.key ?? r.lokey ?? "0") - 0.5,
      highMidi: sfzNote(r.key ?? r.hikey ?? "127") + 0.5,
      velocityLow: Math.max(1, n("lovel", 0)),
      velocityHigh: n("hivel", 127),
      gain: 10 ** (n("volume", 0) / 20),
      pan: n("pan", 0) / 100,
      attack: n("ampeg_attack", 0.001) * 1000,
      decay: n("ampeg_decay", 0) * 1000,
      sustain: n("ampeg_sustain", 100) / 100,
      release: n("ampeg_release", 0.15) * 1000,
      delay: n("ampeg_delay", 0) * 1000,
      hold: n("ampeg_hold", 0) * 1000,
      cutoff: Math.min(20000, n("cutoff", 20000)),
      resonance:clamp(Math.SQRT1_2*10**(n("resonance",0)/20),.5,4),
      motion:motionSettings({vibratoRate:n("pitchlfo_freq",5),vibratoDepth:Math.abs(n("pitchlfo_depth",0)),vibratoDelay:1000*n("pitchlfo_delay",0),vibratoFade:1000*n("pitchlfo_fade",0),lfoRate:n("amplfo_freq",5),lfoVolume:n("amplfo_depth",0),lfoDelay:1000*n("amplfo_delay",0),lfoFade:1000*n("amplfo_fade",0),delay:1000*n("fileg_delay",0),attack:1000*n("fileg_attack",.005),hold:1000*n("fileg_hold",0),decay:1000*n("fileg_decay",.15),sustain:n("fileg_sustain",100)/100,release:1000*n("fileg_release",.3),filter:n("fileg_depth",0)}),
      keyTrack: n("pitch_keytrack", 100) / 100,
      velocityCurve:
        n("amp_veltrack", 100) === 0
          ? 2
          : 3 + Math.round(clamp(n("amp_veltrack", 100), 0, 100)),
      roundRobin: seq > 1 ? pos - 1 : 0,
      // A region belongs to its group and is silenced by notes of its off_by group, if it names one.
      choke: Math.max(0, Math.round(n("group", 0))),
      cutBy: Math.max(0, Math.round(n("off_by", 0))),
    });
    if (r.fil_type && r.fil_type !== "lpf_2p")
      report.add(`Filter ${r.fil_type} becomes a two-pole low-pass.`);
    if (r.width && +r.width !== 100)
      report.add("Stereo width control is omitted.");
  }
  compactGroups(zones, report);
  const overlap = zones.some((z, i) =>
    zones
      .slice(0, i)
      .some((o) => over(z, o) && !(z.roundRobin || o.roundRobin)),
  );
  const patch = {
    name: path
      .split("/")
      .at(-1)
      .replace(/\.sfz$/i, ""),
    assets,
    zones,
    settings: { ...defaults, releaseResponse: 0 },
    velocityEngine: 0,
    performance: defaultPerformance(),
    report: [...report],
    provenance: path,
  };
  if (overlap && !keepLayers) {
    if (zones.some((z) => cutByOf(z) !== groupOf(z))) report.add("Regions that one group silences and that belong to another lose that when layers are rendered.");
    patch.report = [...report];
    const baked = await bakeSoundFont(mappedSoundFont(patch), 0, progress);
    return {
      ...baked,
      provenance: path,
      report: [
        ...patch.report,
        ...baked.report,
        "Simultaneous SFZ layers are rendered into a bounded map. SFZ velocity behavior is approximated with captured layers; round-robin variations use their first position during layer rendering.",
      ],
    };
  }
  return patch;
}
