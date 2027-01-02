#include "SynthAppEngine.h"

#include "SynthAudioInternal.h"
#include "../app/FaultGuard.h"

static_assert(HB_SYNTH_VOICES == POLYPHONY_LIMIT, "Synth apps play every voice");
static_assert(HB_SYNTH_PARAMETERS == sizeof(SynthAppReference::values), "Sounds save every setting of a synth app");

std::atomic<const HbSynth*> playingSynthApp{nullptr};

namespace {
constexpr uint32_t FRAMES = AUDIO_DMA_BUFFER_SAMPLE_COUNT;
constexpr uint32_t MAX_PITCH = 0x7FFFFFFF;  // Half a cycle for each sample.
constexpr uint32_t MIN_RELEASE_SAMPLES = (4 * AUDIO_SAMPLE_RATE_HZ + 999) / 1000;  // Shorter ones click.

SynthAppReference requested;
bool held = false;
volatile uint8_t liveValues[HB_SYNTH_PARAMETERS];

// Core 0 writes a note. `generation` comes last, and says whose the rest is.
struct Note {
  std::atomic<uint32_t> pitch{0}, generation{0};
  uint32_t glideBlocks = 0;
  uint8_t velocity = 127, gain = 128;
};
Note notes[POLYPHONY_LIMIT];

// Only Core 1 uses these while the app plays.
struct Voice {
  uint32_t generation = 0;  // The note it has, or had last.
  uint32_t pitch = 0, target = 0;
  int32_t glideStep = 0;
  uint32_t glideBlocks = 0;
  uint32_t level = 0;  // At the end of the last block.
  uint8_t gain = 128;
  bool sounding = false;
  bool release = false;  // Asked for, and not yet begun.
};
Voice voices[POLYPHONY_LIMIT];
int32_t mix[FRAMES];
uint32_t position = FRAMES;  // In `mix`. At its end the next block is made.
uint32_t levelBefore = 0, levelAfter = 0;  // All voices' levels at the ends of the block.
uint8_t soundingVoices = 0;

void RAM_FUNC(setTarget)(Voice& voice, uint32_t pitch, uint32_t glideBlocks) {
  voice.target = pitch;
  voice.glideBlocks = glideBlocks;
  if (glideBlocks) voice.glideStep = static_cast<int32_t>(pitch - voice.pitch) / static_cast<int32_t>(glideBlocks);
}

void RAM_FUNC(movePitch)(Voice& voice) {
  if (voice.glideBlocks) {
    voice.pitch = --voice.glideBlocks ? voice.pitch + voice.glideStep : voice.target;
  } else if (voice.pitch != voice.target) {  // Bends arrive in steps; this smooths them.
    const int32_t step = static_cast<int32_t>(voice.target - voice.pitch) / 8;
    voice.pitch = step ? voice.pitch + step : voice.target;
  }
}

void RAM_FUNC(beginNote)(const HbSynth& app, uint8_t i, uint32_t generation) {
  Voice& voice = voices[i];
  const Note& note = notes[i];
  EnvelopeState& envelope = envelopeStates[i];
  voice.generation = generation;
  clearSynthStealFade(i);
  resetEnvelopeState(envelope);
  const uint32_t pitch = note.pitch.load(std::memory_order_acquire);
  if (!pitch) { publishVoiceFreed(i, generation); return; }
  const uint32_t glideBlocks = voice.pitch ? note.glideBlocks : 0;
  if (!glideBlocks) voice.pitch = pitch;
  setTarget(voice, pitch, glideBlocks);
  voice.gain = note.gain;
  voice.level = 0;
  const EnvelopeParams& params = voiceVolumeEnvelopeParams[i] = envelopeParams;
  envelope.stage = EnvelopeStage::Attack;
  if (!params.attackTicks) {
    advanceEnvelopeFromAttackPeak(params, envelope);
    voice.level = envelopeAudioLevel(envelope.level);
  }
  voice.sounding = true;
  app.note_on(i, voice.pitch, note.velocity);
}

void RAM_FUNC(renderVoice)(const HbSynth& app, uint8_t i, int32_t vibrato) {
  Voice& voice = voices[i];
  Note& note = notes[i];
  EnvelopeState& envelope = envelopeStates[i];
  // Core 0 publishes a start before the new generation, so any command seen with
  // that generation is the new note's own.
  const uint32_t newest = note.generation.load(std::memory_order_acquire);
  const EnvelopeCommand command = consumeEnvelopeCommand(i);
  if (command == EnvelopeCommand::Reset) {
    voice.sounding = voice.release = false;
    voice.generation = newest;
    resetEnvelopeState(envelope);
    clearSynthStealFade(i);
    return;
  }
  if (command != EnvelopeCommand::None) voice.release = command == EnvelopeCommand::StartRelease;

  // After a panic the newest note is no longer anybody's.
  const bool start = newest != voice.generation && newest == voiceGenerations[i].load(std::memory_order_relaxed);
  const bool begin = start && !voice.sounding;
  const bool fadeOut = start && voice.sounding;  // The new note begins in the next block.
  if (begin) beginNote(app, i, newest);

  if (!start) {
    const uint32_t pitch = note.pitch.load(std::memory_order_acquire);
    // Read after the pitch: a stolen voice fades out at its own pitch.
    if (voice.generation == voiceGenerations[i].load(std::memory_order_relaxed)) {
      if (pitch && pitch != voice.target) setTarget(voice, pitch, note.glideBlocks);
      if (voice.release) {
        voice.release = false;
        releaseRetries[i] = releaseRetryCountdown[i] = 0;
        if (!voice.sounding) {
          publishVoiceFreed(i, voice.generation);
        } else if (envelope.stage != EnvelopeStage::Release) {
          envelope.stage = EnvelopeStage::Release;
          const uint32_t samples = std::max<uint32_t>(MIN_RELEASE_SAMPLES, voiceVolumeEnvelopeParams[i].releaseTicks);
          envelope.releaseIncrement = std::min<uint32_t>(65535, std::max<uint32_t>(1, envelope.level / samples));
        }
      }
    }
  }
  if (!voice.sounding) return;

  movePitch(voice);
  // The same depth as the wavetable engine: the pitch changes by vibrato / 2^18.
  const uint32_t pitch = std::min<uint32_t>(MAX_PITCH, voice.pitch + ((static_cast<int32_t>(voice.pitch >> 15) * vibrato) >> 3));
  const bool rings = app.render(i, pitch, appSamples, FRAMES);
  updateAmpEnvelopeState(envelope, voiceVolumeEnvelopeParams[i], FRAMES);
  const bool ended = !rings || envelope.stage == EnvelopeStage::Idle
    || (envelope.stage == EnvelopeStage::Sustain && !envelope.level);
  const uint32_t level = fadeOut || ended ? 0 : envelopeAudioLevel(envelope.level);
  levelBefore += voice.level;
  levelAfter += level;
  ++soundingVoices;
  // The level moves evenly through the block. `gain` has 24 bits, of which 16 count.
  int32_t gain = static_cast<int32_t>(voice.level * voice.gain) * 2;
  const int32_t step = (static_cast<int32_t>(level - voice.level) * voice.gain) >> 5;
  for (uint32_t n = 0; n < FRAMES; ++n) {
    mix[n] += (appSamples[n] * (gain >> 8)) >> 16;
    gain += step;
  }
  voice.level = level;
  if (fadeOut || ended) {
    voice.sounding = false;
    resetEnvelopeState(envelope);
    if (!fadeOut) publishVoiceFreed(i, voice.generation);
  }
}

// Odd while the app makes a block. Written by Core 1 alone.
volatile uint32_t appBlocks = 0;

void stopVoices() {
  for (uint8_t i = 0; i < POLYPHONY_LIMIT; ++i) {
    voices[i] = Voice{};
    notes[i].pitch.store(0, std::memory_order_relaxed);
    notes[i].generation.store(0, std::memory_order_relaxed);
    resetEnvelopeState(envelopeStates[i]);
    clearPendingVoiceFreed(i);
    consumeEnvelopeCommand(i);
  }
  position = FRAMES;
}
}  // namespace

const SynthAppReference& requestedSynthApp() { return requested; }
void requestSynthApp(const SynthAppReference* app) {
  requested = app ? *app : SynthAppReference{};
  requested.name[sizeof(requested.name) - 1] = '\0';
  held = false;
}
bool requestedSynthAppIs(const SynthAppReference& app) {
  if (memcmp(requested.objectId, app.objectId, sizeof(app.objectId)) || strcmp(requested.name, app.name)) return false;
  // A setting that the sound does not have is at the app's first value.
  const auto value = [](const SynthAppReference& sound, uint8_t i) {
    return sound.values[i] == SYNTH_APP_VALUE_UNSET && i < synthAppParameterCount() ? synthAppParameter(i).initial : sound.values[i];
  };
  for (uint8_t i = 0; i < HB_SYNTH_PARAMETERS; ++i) if (value(requested, i) != value(app, i)) return false;
  return true;
}
void holdSynthApp() { held = true; }
bool synthAppHeld() { return held; }

uint8_t synthAppParameterCount() {
  const HbSynth* app = playingSynthApp.load(std::memory_order_acquire);
  return app && synthAppRequested() ? app->parameter_count : 0;
}
const HbParameter& synthAppParameter(uint8_t index) {
  return playingSynthApp.load(std::memory_order_acquire)->parameters[index];
}
uint8_t synthAppValue(uint8_t index) { return liveValues[index]; }
void setSynthAppValue(uint8_t index, uint8_t value) {
  if (index >= synthAppParameterCount()) return;
  requested.values[index] = liveValues[index] = std::min(value, synthAppParameter(index).maximum);
}

const volatile uint8_t* prepareSynthAppValues(const HbSynth& app) {
  for (uint32_t i = 0; i < app.parameter_count; ++i) {
    const HbParameter& parameter = app.parameters[i];
    const uint8_t saved = requested.values[i];
    liveValues[i] = saved == SYNTH_APP_VALUE_UNSET ? parameter.initial : std::min(saved, parameter.maximum);
  }
  return liveValues;
}

void startSynthAppEngine(const HbSynth& app) {
  FaultGuard::synthAppLoaded = true;
  stopVoices();
  playingSynthApp.store(&app, std::memory_order_release);
}

void stopSynthAppEngine() {
  FaultGuard::synthAppLoaded = false;
  if (!synthAppActive()) return;
  playingSynthApp.store(nullptr, std::memory_order_release);
  stopVoices();
}

bool synthAppHangs(uint32_t nowMicros) {
  constexpr uint32_t LIMIT_MICROS = 1000000;  // A block lasts 1,573.
  static uint32_t seen = 0, since = 0;
  const uint32_t blocks = appBlocks;
  if (!(blocks & 1) || blocks != seen) {
    seen = blocks;
    since = nowMicros;
  }
  return nowMicros - since > LIMIT_MICROS;
}

// Core 0, before the command that starts a note, and for each change of pitch.
void RAM_FUNC(prepareSynthAppNote)(uint8_t channel, uint32_t increment, bool start, uint32_t glideSamples) {
  if (channel >= POLYPHONY_LIMIT) return;
  Note& note = notes[channel];
  note.glideBlocks = (glideSamples + FRAMES - 1) / FRAMES;
  if (start) {
    const int16_t owner = synthChannelOwners[channel].load(std::memory_order_relaxed);
    const bool preview = owner >= SYNTH_PREVIEW_SLOT_START && owner < BTN_COUNT;
    note.velocity = preview ? synthPreviewVelocityForSlot[owner - SYNTH_PREVIEW_SLOT_START] : 127;
    note.gain = preview ? synthPreviewGainForSlot[owner - SYNTH_PREVIEW_SLOT_START] : 128;
  }
  note.pitch.store(std::min(increment, MAX_PITCH), std::memory_order_release);
  if (start) {
    // Replaces a release of the voice's last note that Core 1 has not seen.
    publishEnvelopeCommand(channel, EnvelopeCommand::StartAttack);
    note.generation.store(voiceGenerations[channel].load(std::memory_order_relaxed), std::memory_order_release);
  }
}

int32_t RAM_FUNC(nextSynthAppSample)(uint32_t& levels, uint8_t& voiceCount) {
  if (position == FRAMES) {
    position = 0;
    levelBefore = levelAfter = soundingVoices = 0;
    for (int32_t& sample : mix) sample = 0;
    const HbSynth& app = *playingSynthApp.load(std::memory_order_relaxed);
    const int32_t vibrato = nextWheelVibrato(FRAMES);
    appBlocks = appBlocks + 1;
    for (uint8_t i = 0; i < POLYPHONY_LIMIT; ++i) renderVoice(app, i, vibrato);
    appBlocks = appBlocks + 1;
  }
  levels = (levelBefore * (FRAMES - position) + levelAfter * position) / FRAMES;
  voiceCount = soundingVoices;
  return mix[position++];
}
