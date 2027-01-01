#include "SynthAudioInternal.h"
#include "VolumeEnvelopeModulation.h"

void RAM_FUNC(resetEnvelopeState)(EnvelopeState& env) {
  env.level = 0;
  env.releaseIncrement = 0;
  env.holdTicksRemaining = 0;
  env.stage = EnvelopeStage::Idle;
}

std::array<EnvelopeState, POLYPHONY_LIMIT> envelopeStates;
std::array<std::array<EnvelopeState, POLYPHONY_LIMIT>, SYNTH_FX_ENVELOPE_COUNT> WAVE_DATA effectEnvelopeStates;
std::array<uint16_t, ENVELOPE_RELEASE_INCREMENT_BUCKETS> WAVE_ZEROED envelopeReleaseIncrementByLevel;
std::array<std::array<uint16_t, ENVELOPE_RELEASE_INCREMENT_BUCKETS>, SYNTH_FX_ENVELOPE_COUNT> WAVE_ZEROED effectEnvelopeReleaseIncrementByLevel;
int16_t WAVE_ZEROED cachedEffectEnvelopeModValues[SYNTH_FX_ENVELOPE_COUNT][POLYPHONY_LIMIT];

// Core 0 publishes the latest envelope command for each voice, and the audio
// ISR on core 1 consumes it. The sequence byte tells the consumer whether a
// newer command has arrived since the last poll.
volatile uint8_t envelopeCommandValues[POLYPHONY_LIMIT] = {};
volatile uint8_t envelopeCommandPublishedSeq[POLYPHONY_LIMIT] = {};
std::array<uint8_t, POLYPHONY_LIMIT> envelopeCommandConsumedSeq = {};

// The opposite direction is simpler: core 1 only needs to tell core 0 that a
// voice has fully finished and can return to the free list. A sequence byte is
// enough because "voice finished" is an idempotent event.
volatile uint8_t voiceFreedPublishedSeq[POLYPHONY_LIMIT] = {};
std::atomic<uint32_t> voiceFreedGeneration[POLYPHONY_LIMIT];
uint32_t synthRenderGenerations[POLYPHONY_LIMIT] = {};
std::array<uint8_t, POLYPHONY_LIMIT> voiceFreedConsumedSeq = {};
// Publish the newest command for one voice. The command byte is written first,
// then a memory barrier makes sure core 1 cannot observe the new sequence
// number before the matching command value is visible.
void RAM_FUNC(publishEnvelopeCommand)(uint8_t channel, EnvelopeCommand command) {
  envelopeCommandValues[channel] = static_cast<uint8_t>(command);
  __dmb();
  envelopeCommandPublishedSeq[channel] = static_cast<uint8_t>(envelopeCommandPublishedSeq[channel] + 1);
}

// Read the newest command once. Returning None means nothing new arrived since
// the last ISR iteration for this voice.
EnvelopeCommand RAM_FUNC(consumeEnvelopeCommand)(uint8_t channel) {
  uint8_t publishedSeq = envelopeCommandPublishedSeq[channel];
  if (publishedSeq == envelopeCommandConsumedSeq[channel]) {
    return EnvelopeCommand::None;
  }
  __dmb();
  EnvelopeCommand command = static_cast<EnvelopeCommand>(envelopeCommandValues[channel]);
  envelopeCommandConsumedSeq[channel] = publishedSeq;
  return command;
}

// Core 1 uses this when a release truly reaches zero. Core 0 later consumes
// the event and pushes the voice back into the available-channel queue.
void RAM_FUNC(publishVoiceFreed)(uint8_t channel, uint32_t generation) {
  voiceFreedGeneration[channel].store(generation ? generation : synthRenderGenerations[channel], std::memory_order_relaxed);
  __dmb();
  voiceFreedPublishedSeq[channel] = static_cast<uint8_t>(voiceFreedPublishedSeq[channel] + 1);
}

// Core 0 checks whether core 1 has published a newer "voice finished" event.
bool RAM_FUNC(consumeVoiceFreed)(uint8_t channel) {
  uint8_t publishedSeq = voiceFreedPublishedSeq[channel];
  if (publishedSeq == voiceFreedConsumedSeq[channel]) {
    return false;
  }
  __dmb();
  const uint32_t generation = voiceFreedGeneration[channel].load(std::memory_order_relaxed);
  voiceFreedConsumedSeq[channel] = publishedSeq;
  return generation != 0 && generation == voiceGenerations[channel].load(std::memory_order_relaxed);
}

// When core 0 immediately reuses a voice, any older pending "voice finished"
// event for that same channel must be ignored so it cannot free the new note.
void RAM_FUNC(clearPendingVoiceFreed)(uint8_t channel) {
  __dmb();
  voiceFreedConsumedSeq[channel] = voiceFreedPublishedSeq[channel];
}

// The sampler shares the envelope settings but not these tables, whose memory
// then holds recordings; loading the wavetable engine rebuilds them.
static void updateEnvelopeReleaseIncrementTable(const EnvelopeParams& params, std::array<uint16_t, ENVELOPE_RELEASE_INCREMENT_BUCKETS>& releaseTable) {
  if (!wavetableEngineLoaded.load(std::memory_order_relaxed)) return;
  for (size_t bucket = 0; bucket < releaseTable.size(); ++bucket) {
    uint32_t bucketLevel = static_cast<uint32_t>(bucket + 1) << ENVELOPE_RELEASE_INCREMENT_SHIFT;
    if (bucketLevel > envelopeMaxLevel) {
      bucketLevel = envelopeMaxLevel;
    }
    uint32_t increment = (params.releaseTicks == 0)
                           ? std::numeric_limits<uint16_t>::max()
                           : std::max<uint32_t>(
                               1,
                               (bucketLevel + (params.releaseTicks >> 1)) / params.releaseTicks);
    if (increment > std::numeric_limits<uint16_t>::max()) {
      increment = std::numeric_limits<uint16_t>::max();
    }
    releaseTable[bucket] = increment;
  }
}

void updateEnvelopeParamsFromValues(EnvelopeParams& params,
                                    uint8_t& attackIndex,
                                    uint8_t& holdIndex,
                                    uint8_t& decayIndex,
                                    uint8_t& sustainLevel,
                                    uint8_t& releaseIndex,
                                    std::array<uint16_t, ENVELOPE_RELEASE_INCREMENT_BUCKETS>& releaseTable) {
  auto clampIndex = [](uint8_t& index) {
    if (index >= envelopeTimeMicrosOptions.size()) {
      index = 19;
    }
  };

  clampIndex(attackIndex);
  clampIndex(holdIndex);
  clampIndex(decayIndex);
  clampIndex(releaseIndex);

  uint32_t attackMicros = envelopeTimeMicrosOptions[attackIndex];
  params.attackTicks = ticksFromMicros(attackMicros);
  params.attackIncrement = (params.attackTicks == 0)
                             ? envelopeMaxLevel
                             : std::max<uint32_t>(1, (envelopeMaxLevel + params.attackTicks - 1) / params.attackTicks);

  uint32_t holdMicros = envelopeTimeMicrosOptions[holdIndex];
  params.holdTicks = ticksFromMicros(holdMicros);

  sustainLevel = std::min<uint8_t>(127, sustainLevel);
  params.sustainLevel = (static_cast<uint32_t>(sustainLevel) * envelopeMaxLevel) / 127;

  uint32_t decayMicros = envelopeTimeMicrosOptions[decayIndex];
  params.decayTicks = ticksFromMicros(decayMicros);
  if (params.decayTicks == 0 || params.sustainLevel >= envelopeMaxLevel) {
    params.decayIncrement = envelopeMaxLevel;
  } else {
    uint32_t difference = envelopeMaxLevel - params.sustainLevel;
    params.decayIncrement = std::max<uint32_t>(1, (difference + params.decayTicks - 1) / params.decayTicks);
  }

  uint32_t releaseMicros = envelopeTimeMicrosOptions[releaseIndex];
  params.releaseTicks = ticksFromMicros(releaseMicros);
  updateEnvelopeReleaseIncrementTable(params, releaseTable);
}

void updateEnvelopeParamsFromSettings() {
  updateEnvelopeParamsFromValues(envelopeParams,
                                 envelopeAttackIndex,
                                 envelopeHoldIndex,
                                 envelopeDecayIndex,
                                 envelopeSustainLevel,
                                 envelopeReleaseIndex,
                                 envelopeReleaseIncrementByLevel);
  refreshVolumeEnvelopeModulation(true);
}

std::array<bool, SYNTH_FX_ENVELOPE_COUNT> synthEffectEnvelopeActive = { false, false };

int16_t synthEffectAmountDepth(uint8_t amountSetting) {
  return static_cast<int16_t>(amountSetting) - static_cast<int16_t>(SYNTH_FX_AMOUNT_OFF);
}

void RAM_FUNC(advanceEnvelopeFromAttackPeak)(const EnvelopeParams& params, EnvelopeState& env) {
  env.level = envelopeMaxLevel;
  if (params.holdTicks != 0) {
    env.stage = EnvelopeStage::Hold;
    env.holdTicksRemaining = params.holdTicks;
  } else if (params.decayTicks == 0 || params.sustainLevel >= envelopeMaxLevel) {
    env.stage = EnvelopeStage::Sustain;
    env.level = params.sustainLevel;
    env.holdTicksRemaining = 0;
  } else {
    env.stage = EnvelopeStage::Decay;
    env.holdTicksRemaining = 0;
  }
}

void RAM_FUNC(updateEnvelopeHoldStage)(const EnvelopeParams& params, EnvelopeState& env) {
  env.level = envelopeMaxLevel;
  if (env.holdTicksRemaining > 1) {
    --env.holdTicksRemaining;
    return;
  }
  env.holdTicksRemaining = 0;
  if (params.decayTicks == 0 || params.sustainLevel >= envelopeMaxLevel) {
    env.stage = EnvelopeStage::Sustain;
    env.level = params.sustainLevel;
  } else {
    env.stage = EnvelopeStage::Decay;
  }
}

void RAM_FUNC(updateAmpEnvelopeState)(EnvelopeState& env, const EnvelopeParams& params, uint8_t elapsedTicks) {
  if (elapsedTicks == 0) {
    return;
  }

  uint32_t tickScale = elapsedTicks;
  switch (env.stage) {
    case EnvelopeStage::Attack: {
      uint32_t increment = params.attackIncrement * tickScale;
      uint32_t nextLevel = env.level + increment;
      if (env.level >= envelopeMaxLevel || nextLevel >= envelopeMaxLevel) {
        advanceEnvelopeFromAttackPeak(params, env);
      } else {
        env.level = nextLevel;
      }
      break;
    }
    case EnvelopeStage::Hold:
      env.level = envelopeMaxLevel;
      if (env.holdTicksRemaining > tickScale) {
        env.holdTicksRemaining -= tickScale;
      } else {
        env.holdTicksRemaining = 0;
        if (params.decayTicks == 0 || params.sustainLevel >= envelopeMaxLevel) {
          env.stage = EnvelopeStage::Sustain;
          env.level = params.sustainLevel;
        } else {
          env.stage = EnvelopeStage::Decay;
        }
      }
      break;
    case EnvelopeStage::Decay:
      if (params.decayTicks == 0 || params.sustainLevel >= envelopeMaxLevel) {
        env.stage = EnvelopeStage::Sustain;
        env.level = params.sustainLevel;
      } else if (env.level > params.sustainLevel) {
        uint32_t decrement = params.decayIncrement * tickScale;
        uint32_t nextLevel = (env.level > decrement) ? (env.level - decrement) : 0;
        if (nextLevel <= params.sustainLevel) {
          env.level = params.sustainLevel;
          env.stage = EnvelopeStage::Sustain;
        } else {
          env.level = nextLevel;
        }
      } else {
        env.level = params.sustainLevel;
        env.stage = EnvelopeStage::Sustain;
      }
      break;
    case EnvelopeStage::Sustain:
      env.level = params.sustainLevel;
      break;
    case EnvelopeStage::Release: {
      uint32_t releaseDecrement = static_cast<uint32_t>(env.releaseIncrement) * tickScale;
      if (env.releaseIncrement == 0 || env.level <= releaseDecrement) {
        resetEnvelopeState(env);
      } else {
        env.level -= releaseDecrement;
      }
      break;
    }
    case EnvelopeStage::Idle:
    default:
      env.level = 0;
      break;
  }
}

void updateEffectEnvelopeParamsFromSettings(uint8_t envelopeIndex) {
  if (envelopeIndex >= SYNTH_FX_ENVELOPE_COUNT) {
    return;
  }
  updateEnvelopeParamsFromValues(effectEnvelopeParams[envelopeIndex],
                                 effectEnvelopeAttackIndex[envelopeIndex],
                                 effectEnvelopeHoldIndex[envelopeIndex],
                                 effectEnvelopeDecayIndex[envelopeIndex],
                                 effectEnvelopeSustainLevel[envelopeIndex],
                                 effectEnvelopeReleaseIndex[envelopeIndex],
                                 effectEnvelopeReleaseIncrementByLevel[envelopeIndex]);
  bool envelopeShapeActive = (effectEnvelopeAttackIndex[envelopeIndex] != 0)
                          || (effectEnvelopeHoldIndex[envelopeIndex] != 0)
                          || (effectEnvelopeDecayIndex[envelopeIndex] != 0)
                          || (effectEnvelopeSustainLevel[envelopeIndex] != 0)
                          || (effectEnvelopeReleaseIndex[envelopeIndex] != 0);
  synthEffectEnvelopeActive[envelopeIndex] = envelopeShapeActive && synthEffectAmountDepth(effectEnvelopeAmount[envelopeIndex]) != 0;
}

void rebuildEnvelopeReleaseTables() {
  updateEnvelopeReleaseIncrementTable(envelopeParams, envelopeReleaseIncrementByLevel);
  for (size_t i = 0; i < SYNTH_FX_ENVELOPE_COUNT; ++i) {
    updateEnvelopeReleaseIncrementTable(effectEnvelopeParams[i], effectEnvelopeReleaseIncrementByLevel[i]);
  }
}

void updateEffectEnvelopeParamsFromSettings() {
  for (uint8_t envelopeIndex = 0; envelopeIndex < SYNTH_FX_ENVELOPE_COUNT; ++envelopeIndex) {
    updateEffectEnvelopeParamsFromSettings(envelopeIndex);
  }
}

std::array<EnvelopeParams, POLYPHONY_LIMIT> voiceVolumeEnvelopeParams;
namespace {
std::array<VolumeEnvelopeSettings, 2> pendingVolumeEnvelopes;
std::atomic<uint8_t> publishedVolumeEnvelope = 0;
uint64_t lastVolumeEnvelopePoll = 0;
uint8_t previousEnvelopeWheelTarget = 255;
int16_t previousEnvelopeWheelAmount = 255;
}

const VolumeEnvelopeSettings& WAVE_FUNC(pendingVolumeEnvelopeSettings)() {
  return pendingVolumeEnvelopes[publishedVolumeEnvelope.load(std::memory_order_acquire)];
}

// Core 0 only: slow performance controls do not belong in the audio ISR.
void refreshVolumeEnvelopeModulation(bool force) {
  if (!force && runTime - lastVolumeEnvelopePoll < 50000) return;
  lastVolumeEnvelopePoll = runTime;
  const int16_t amount = synthModTarget >= SYNTH_MOD_TARGET_AMP_ATTACK
      && synthModTarget <= SYNTH_WHEEL_TARGET_MAX
      ? scaleSynthModAmount(static_cast<uint8_t>(constrain(modWheel.curValue, 0, 127))) : 0;
  if (!force && previousEnvelopeWheelTarget == synthModTarget && previousEnvelopeWheelAmount == amount) return;
  previousEnvelopeWheelTarget = synthModTarget;
  previousEnvelopeWheelAmount = amount;
  const uint8_t next = publishedVolumeEnvelope.load(std::memory_order_relaxed) ^ 1u;
  VolumeEnvelopeSettings& settings = pendingVolumeEnvelopes[next];
  settings.params = envelopeParams;
  constexpr uint32_t maximumTicks = (4000000ULL * AUDIO_SAMPLE_RATE_HZ + 999999ULL) / 1000000ULL;
  applyVolumeEnvelopeModulation(settings.params, synthModTarget, amount, maximumTicks, envelopeMaxLevel);
  settings.modulatedRelease = synthModTarget == SYNTH_MOD_TARGET_AMP_RELEASE && amount != 0;
  settings.releaseReciprocalQ32 = settings.params.releaseTicks == 0 ? 0
      : static_cast<uint32_t>((1ULL << 32) / settings.params.releaseTicks);
  publishedVolumeEnvelope.store(next, std::memory_order_release);
}
