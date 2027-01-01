// What a HexBoard Classic plays for a sampler sound, sample for sample: the
// firmware's reader, envelopes, voice stealing and output stage in the same
// whole-number arithmetic. The firmware is the authority:
//   CompactSamplerCodec.h    reader and region choice
//   CompactSampler.cpp       envelopes' parameters, voice mix
//   SynthEnvelopes.cpp       envelope stages
//   SynthVoiceAllocation.cpp which voice a new note takes
//   SynthAudio.cpp           gain by voice count, clipping, 10-bit output
// It plays in Poly mode from the jack at full volume, with the wheels at rest.
// This file runs on the audio thread, so it imports nothing, and nothing called
// while rendering allocates memory.

/** Samples per second at the board's output: 250 MHz / 1024 / 6, without the fraction. */
export const boardRate = 40690;
export const boardVoices = 8;

const fullLevel = 65535 << 7; // Envelopes count in 1/128 of their 16-bit audible level.
const fullOutput = 511;       // The output has 10 bits around a resting level of 512.
const masterGain = 127;       // The board's volume control at its maximum.
const stealFadeSamples = 64;
const stopFadeSamples = 512;
const keyVelocity = 127;      // HexBoard keys always play at full strength.
const fastestStep = 64 * 65536;

// Recording modes: 0 plays to its end, 1 loops, 2 plays to its end whatever the
// key does, 3 loops until the key is released.
const loops = 1, ignoresRelease = 2, loopsWhileHeld = 3;

const idle = 0, attack = 1, hold = 2, decay = 3, sustain = 4, release = 5;

// Gain for 0 to 8 full voices, 64 = unchanged. The last entry is repeated so
// that reading the next entry for eight full voices stays inside the table.
const gainForVoices = Uint8Array.of(64, 24, 17, 14, 12, 11, 10, 9, 8, 8);

// Times the Amp Env settings of a sound choose from.
const ampEnvelopeMicroseconds = [
  0, 5000, 10000, 15000, 20000, 30000, 50000, 75000, 100000, 150000,
  200000, 300000, 500000, 750000, 1000000, 1500000, 2000000, 2500000,
  3000000, 4000000, 3000
];

const fround = Math.fround;
const midiHz = midi => 440 * 2 ** ((midi - 69) / 12);
const samplesFromMilliseconds = ms => Math.floor((ms * boardRate + 999) / 1000);
const samplesFromMicroseconds = us => Math.floor((us * boardRate + 999999) / 1000000);

// ---------------------------------------------------------------- the sound

function regionEnvelope(zone) {
  return {
    attackSamples: samplesFromMilliseconds(Math.round(zone.attack ?? 0)),
    holdSamples: samplesFromMilliseconds(Math.round(zone.hold ?? 0)),
    decaySamples: samplesFromMilliseconds(Math.round(zone.decay ?? 0)),
    sustainLevel: Math.round((zone.sustain ?? 1) * 65535) << 7,
    releaseSamples: samplesFromMilliseconds(Math.max(4, Math.round(zone.release ?? 0)))
  };
}

// Amp Env stages a sound sets itself replace the recording's own. The mask has
// one bit per stage, attack first.
function overrideEnvelope(envelope, values, mask) {
  const time = index => samplesFromMicroseconds(ampEnvelopeMicroseconds[index] ?? ampEnvelopeMicroseconds[19]);
  if (mask & 1) envelope.attackSamples = time(values.EnvelopeAttackIndex);
  if (mask & 2) envelope.holdSamples = time(values.EnvelopeHoldIndex);
  if (mask & 4) envelope.decaySamples = time(values.EnvelopeDecayIndex);
  if (mask & 8) envelope.sustainLevel = Math.floor(Math.min(127, values.EnvelopeSustainLevel) * fullLevel / 127);
  if (mask & 16) envelope.releaseSamples = Math.max(samplesFromMilliseconds(4), time(values.EnvelopeReleaseIndex));
}

function addEnvelopeSteps(envelope) {
  const { attackSamples, decaySamples, sustainLevel } = envelope;
  envelope.attackStep = attackSamples ? Math.max(1, Math.floor(fullLevel / attackSamples)) : fullLevel;
  envelope.decayStep = decaySamples ? Math.max(1, Math.floor((fullLevel - sustainLevel) / decaySamples)) : fullLevel;
  return envelope;
}

/**
 * The sound in the board's own units, from a patch already prepared for Classic:
 * readCompactPatch(bytes), or prepareCompactPatch's auditionPatch. Every number
 * is rounded as the file stores it, so both give the same instrument.
 * preset carries the settings saved around the recordings (Drive and Amp Env);
 * without it the sound plays as a newly sent one does.
 */
export function boardInstrument(patch, preset = {}) {
  if (!patch?.assets?.length || !patch.zones?.length || patch.assets.some(asset => asset.channels.length !== 1)) {
    throw Error("This sound is not ready for a HexBoard Classic yet.");
  }
  const values = preset.values ?? {}, overrides = preset.sampler?.envelopeOverride ?? 0;
  const samples = new Int16Array(patch.assets.reduce((total, asset) => total + asset.channels[0].length, 0));
  let offset = 0;
  const recordings = patch.assets.map(asset => {
    const audio = asset.channels[0], recording = {
      offset, frames: audio.length, mode: asset.mode ?? 0,
      loopStart: asset.loopStart ?? 0, loopEnd: asset.loopEnd ?? 0,
      rate: fround(asset.rate), rootHz: fround(midiHz(asset.rootMidi))
    };
    for (const value of audio) samples[offset++] = Math.max(-32768, Math.min(32767, Math.round(value * 32767)));
    return recording;
  });
  const regions = patch.zones.map(zone => {
    const envelope = regionEnvelope(zone);
    overrideEnvelope(envelope, values, overrides);
    return {
      recording: recordings[zone.asset],
      low: fround(midiHz(zone.lowMidi)), high: fround(midiHz(zone.highMidi)),
      velocityLow: zone.velocityLow ?? 1, velocityHigh: zone.velocityHigh ?? 127,
      gain: Math.min(65535, Math.round((zone.gain ?? 1) * 32768)),
      keyTrack: Math.round((zone.keyTrack ?? 1) * 256),
      delaySamples: samplesFromMilliseconds(Math.round(zone.delay ?? 0)),
      envelope: addEnvelopeSteps(envelope)
    };
  });
  return { samples, regions, drive: values.SynthDrive ?? 0 };
}

// --------------------------------------------------------------- the voices

class Voice {
  // Which key has the voice, and since when. A released note keeps its voice
  // until it has faded.
  inUse = false; held = false; key = 0; startedAt = 0; releasedAt = 0;
  // The note being read. It keeps its own samples, so loading another sound
  // never changes what a sounding note reads.
  ended = true; released = false; samples = null; region = null;
  step = 0; position = 0; delay = 0;
  stage = idle; level = 0; holdLeft = 0; releaseStep = 0;
  // A short fade before the voice stops or passes to the next note.
  fade = 0; fadeLength = stealFadeSamples;
  startsNext = false; nextSamples = null; nextRegion = null; nextStep = 0;
}

/** Frames per output sample in 1/65536, or 0 when the board cannot play this pitch. */
function readerStep(region, hz) {
  const { rate, rootHz } = region.recording, interval = fround(hz / rootHz);
  const ratio = region.keyTrack === 256 ? interval : fround(Math.pow(interval, region.keyTrack / 256));
  const step = fround(fround(ratio * rate) * fround(65536 / boardRate));
  return step >= 1 && step <= fastestStep ? Math.floor(fround(step + .5)) : 0;
}

function leaveAttack(voice, envelope) {
  voice.level = fullLevel;
  if (envelope.holdSamples) { voice.stage = hold; voice.holdLeft = envelope.holdSamples; }
  else leaveHold(voice, envelope);
}
function leaveHold(voice, envelope) {
  if (envelope.decaySamples && envelope.sustainLevel < fullLevel) voice.stage = decay;
  else { voice.stage = sustain; voice.level = envelope.sustainLevel; }
}

function advanceEnvelope(voice) {
  const envelope = voice.region.envelope;
  switch (voice.stage) {
    case attack:
      if (voice.level + envelope.attackStep >= fullLevel) leaveAttack(voice, envelope);
      else voice.level += envelope.attackStep;
      break;
    case hold:
      if (voice.holdLeft > 1) voice.holdLeft--;
      else leaveHold(voice, envelope);
      break;
    case decay:
      voice.level -= envelope.decayStep;
      if (voice.level <= envelope.sustainLevel) { voice.level = envelope.sustainLevel; voice.stage = sustain; }
      break;
    case release:
      if (voice.level <= voice.releaseStep) { voice.level = 0; voice.stage = idle; }
      else voice.level -= voice.releaseStep;
      break;
  }
}

/** The next sample of the recording between its two nearest frames. Sets ended past the end. */
function readRecording(voice) {
  const { offset, frames, loopStart, loopEnd, mode } = voice.region.recording;
  const looping = mode === loops || (mode === loopsWhileHeld && !voice.released);
  const boundary = looping ? loopEnd : frames;
  let index = voice.position >>> 16;
  if (index >= boundary) {
    if (!looping) { voice.ended = true; return 0; }
    const start = loopStart * 65536;
    voice.position = start + (voice.position - start) % ((loopEnd - loopStart) * 65536);
    index = voice.position >>> 16;
  }
  let next = index + 1;
  if (next >= boundary) next = looping ? loopStart : index;
  const from = voice.samples[offset + index], to = voice.samples[offset + next];
  const value = from + (((to - from) * ((voice.position >>> 8) & 255)) >> 8);
  voice.position += voice.step;
  return value;
}

// ---------------------------------------------------------------- the board

// Drive curves for Warm, Edge and Dirty, by output level.
function driveCurve(gain) {
  return Int16Array.from({ length: fullOutput + 1 }, (_, level) => {
    const x = Math.min(fullOutput, (level * gain) >> 8);
    const cube = (((x * x) >> 9) * x) >> 9;
    return Math.min(fullOutput, (3 * x - cube) >> 1);
  });
}

/** Eight voices in the board's Poly mode, one output sample at a time. */
export class BoardEngine {
  constructor() {
    this.voices = Array.from({ length: boardVoices }, () => new Voice());
    this.driveCurves = [null, driveCurve(256), driveCurve(384), driveCurve(640)];
    this.instrument = null;
    this.events = 0; // Orders note starts and releases, in place of the board's clock.
  }

  /** Later notes play this sound. Notes already sounding finish with the one they started with. */
  load(instrument) { this.instrument = instrument; }

  noteOn(key) {
    if (!this.instrument) return;
    this.noteOff(key); // A key cannot be pressed twice without being released.
    const voice = this.voiceFor(key);
    if (!voice) return; // The board drops the note too.
    const hz = fround(midiHz(key));
    voice.inUse = voice.held = true;
    voice.key = key;
    voice.startedAt = ++this.events;
    voice.nextSamples = this.instrument.samples;
    voice.nextRegion = this.regionAt(hz);
    voice.nextStep = voice.nextRegion ? readerStep(voice.nextRegion, hz) : 0;
    if (voice.fade) voice.startsNext = true;
    else this.start(voice);
  }

  noteOff(key) {
    for (const voice of this.voices) {
      if (!voice.held || voice.key !== key) continue;
      voice.held = false;
      voice.releasedAt = ++this.events;
      voice.startsNext = false; // Released before the fade made room for it.
      if (voice.ended || voice.released || voice.region.recording.mode === ignoresRelease) continue;
      voice.released = true;
      voice.stage = release;
      // The same number of samples to silence from any level, but at most 65535 a sample.
      voice.releaseStep = Math.min(65535, Math.max(1, Math.floor(voice.level / voice.region.envelope.releaseSamples)));
    }
  }

  /** Silences every voice. The board cuts them off; a short fade avoids the click. */
  allNotesOff() {
    for (const voice of this.voices) {
      voice.held = voice.startsNext = false;
      if (voice.inUse && !voice.fade) voice.fade = voice.fadeLength = stopFadeSamples;
    }
  }

  get silent() {
    for (let i = 0; i < boardVoices; i++) if (this.voices[i].inUse) return false;
    return true;
  }

  /** The next output level, -511 to 511, at boardRate. */
  next() {
    let mix = 0, levels = 0;
    for (let i = 0; i < boardVoices; i++) {
      const voice = this.voices[i];
      if (!voice.ended) {
        if (voice.delay) voice.delay--;
        else {
          advanceEnvelope(voice);
          const value = readRecording(voice);
          if (voice.ended || voice.stage === idle || (voice.stage === sustain && !voice.level)) this.finish(voice);
          else {
            const level = voice.level >> 7, fade = fadeGain(voice);
            const sample = (((value * level) >> 16) * voice.region.gain) >> 15;
            mix += (sample * fade) >> 8;
            levels += (level * fade) >> 8;
          }
        }
      }
      if (voice.fade && !--voice.fade) {
        if (voice.startsNext) this.start(voice);
        else this.finish(voice);
      }
    }
    return this.outputLevel(mix, levels);
  }

  /** Fills output with the sound at boardRate, 1 = the loudest the board can go. */
  render(output) {
    if (this.silent) output.fill(0);
    else for (let i = 0; i < output.length; i++) output[i] = this.next() / 512;
  }

  // The more the voices sound together, the more the board turns them down.
  // It follows their envelopes, so one fading note is turned up as it fades.
  outputLevel(mix, levels) {
    const voices = (levels + 128) >> 8, whole = voices >> 8;
    const gain = gainForVoices[whole] + (((gainForVoices[whole + 1] - gainForVoices[whole]) * (voices & 255)) >> 8);
    const level = clampOutput((((mix * gain) >> 6) * masterGain) >> 7 >> 6);
    const curve = this.driveCurves[this.instrument?.drive ?? 0];
    if (!curve) return level;
    return level < 0 ? -curve[-level] : curve[level];
  }

  regionAt(hz) {
    for (const region of this.instrument.regions) {
      if (hz >= region.low && hz < region.high
          && keyVelocity >= region.velocityLow && keyVelocity <= region.velocityHigh) return region;
    }
    return null;
  }

  voiceFor(key) {
    for (const voice of this.voices) if (!voice.inUse) return voice;
    // After allNotesOff() every voice may still be fading: the note waits for one.
    for (const voice of this.voices) if (voice.fade && voice.fadeLength === stopFadeSamples && !voice.startsNext) return voice;
    const stolen = this.voiceToSteal(key);
    if (stolen) stolen.fade = stolen.fadeLength = stealFadeSamples;
    return stolen;
  }

  // The same note first, then the note released longest ago, then the oldest
  // held one. The lowest held note is never taken, so a bass line survives.
  // Left out: on the board, releasing a key whose own voice was already taken can
  // protect an earlier, still ringing note of that key from being taken.
  voiceToSteal(key) {
    let lowest = null, same = null, released = null, oldest = null;
    for (const voice of this.voices) {
      if (!voice.fade && voice.held && (!lowest || voice.key < lowest.key)) lowest = voice;
    }
    for (const voice of this.voices) {
      if (voice.fade || voice === lowest) continue;
      if (voice.key === key && (!same || voice.startedAt < same.startedAt)) same = voice;
      if (!voice.held) { if (!released || voice.releasedAt < released.releasedAt) released = voice; }
      else if (!oldest || voice.startedAt < oldest.startedAt) oldest = voice;
    }
    return same ?? released ?? oldest;
  }

  start(voice) {
    voice.startsNext = false;
    voice.samples = voice.nextSamples;
    voice.region = voice.nextRegion;
    voice.step = voice.nextStep;
    if (!voice.step) { this.finish(voice); return; } // No region has this key: it is silent.
    voice.ended = voice.released = false;
    voice.position = voice.level = 0;
    voice.delay = voice.region.delaySamples;
    voice.stage = attack;
    if (!voice.region.envelope.attackSamples) leaveAttack(voice, voice.region.envelope);
  }

  finish(voice) {
    voice.ended = true;
    voice.stage = idle;
    voice.level = 0;
    if (!voice.fade) voice.inUse = voice.held = false;
  }
}

function fadeGain({ fade, fadeLength }) {
  return fade && fade < fadeLength ? Math.floor(fade * 256 / fadeLength) : 256;
}
function clampOutput(level) { return Math.max(-fullOutput, Math.min(fullOutput, level)); }

// ------------------------------------------------- other output sample rates

const filterPhases = 512;

/**
 * Plays an engine at a browser rate other than boardRate. Each output sample is a
 * weighted sum (a windowed sinc) of the board samples around it: flat to 17 kHz and
 * without the whistles that plain interpolation adds to high notes. 0.8 ms late.
 */
export class BoardResampler {
  constructor(engine, rate) {
    this.engine = engine;
    this.advance = boardRate / rate;
    // A slower output needs a lower, and so longer, filter.
    const narrowing = Math.max(1, this.advance);
    this.taps = 2 * Math.ceil(32 * narrowing);
    this.weights = filterWeights(this.taps, .95 / narrowing);
    // Every sample is written twice, half a buffer apart, so that the latest
    // ones can always be read in one run.
    this.history = new Float32Array(2 * this.taps);
    this.newest = 0;
    this.phase = 0;
    this.quiet = this.taps; // Silent samples in a row, to rest when nothing plays.
  }

  render(output) {
    const { engine, taps, weights, history } = this;
    if (engine.silent && this.quiet >= taps) { output.fill(0); return; }
    for (let i = 0; i < output.length; i++) {
      this.phase += this.advance;
      while (this.phase >= 1) {
        this.phase -= 1;
        const value = engine.next() / 512;
        this.quiet = value ? 0 : this.quiet + 1;
        history[this.newest] = history[this.newest + taps] = value;
        this.newest = (this.newest + 1) % taps;
      }
      const exact = this.phase * filterPhases, below = Math.floor(exact), blend = exact - below;
      const row = below * taps;
      let sum = 0;
      for (let tap = 0; tap < taps; tap++) {
        const weight = weights[row + tap];
        sum += history[this.newest + tap] * (weight + (weights[row + taps + tap] - weight) * blend);
      }
      output[i] = sum;
    }
  }
}

// One row of weights per position between two board samples, each adding up to 1.
function filterWeights(taps, cutoff) {
  const weights = new Float32Array((filterPhases + 1) * taps), half = taps / 2;
  for (let phase = 0; phase <= filterPhases; phase++) {
    const row = weights.subarray(phase * taps, (phase + 1) * taps);
    let total = 0;
    for (let tap = 0; tap < taps; tap++) {
      const distance = tap - (half - 1) - phase / filterPhases, x = Math.PI * cutoff * distance;
      const sinc = x ? Math.sin(x) / x : 1;
      row[tap] = Math.abs(distance) < half ? sinc * kaiser(distance / half) : 0;
      total += row[tap];
    }
    for (let tap = 0; tap < taps; tap++) row[tap] /= total;
  }
  return weights;
}
function kaiser(x) { return bessel0(8 * Math.sqrt(1 - x * x)) / bessel0(8); }
function bessel0(x) {
  let sum = 1, term = 1;
  for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) ** 2; sum += term; }
  return sum;
}
