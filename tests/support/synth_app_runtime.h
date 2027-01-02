#pragma once

// Host boundary for SynthAppEngine.cpp with the firmware's own voice allocation and
// envelopes. Both cores run on one thread: before and after each use of an atomic, and
// at memory barriers, the test may let the other core run.
#include <algorithm>
#include <array>
#include <atomic>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <random>
#include <string>
#include <vector>

void otherCore();
namespace std {
template <typename T>
class SharedByCores {
 public:
  constexpr SharedByCores() = default;
  constexpr SharedByCores(T value) : value_(value) {}
  T load(memory_order = memory_order_seq_cst) const { otherCore(); const T value = value_; otherCore(); return value; }
  void store(T value, memory_order = memory_order_seq_cst) { otherCore(); value_ = value; otherCore(); }
  T exchange(T value, memory_order = memory_order_seq_cst) { otherCore(); const T old = value_; value_ = value; otherCore(); return old; }
  T fetch_add(T value, memory_order = memory_order_seq_cst) { otherCore(); const T old = value_; value_ = old + value; otherCore(); return old; }
  T operator=(T value) { store(value); return value; }
  operator T() const { return load(); }
 private:
  T value_{};
};
}  // namespace std
#define atomic SharedByCores

#define REAL_ENVELOPES
#define WAVE_DATA
#define WAVE_ZEROED
#include "arpeggiator_runtime.h"

constexpr uint32_t AUDIO_SAMPLE_RATE_HZ = 40690, AUDIO_DMA_BUFFER_SAMPLE_COUNT = 64;
constexpr uint8_t ENVELOPE_LEVEL_SCALE_SHIFT = 7, ENVELOPE_RELEASE_INCREMENT_SHIFT = 15;
constexpr uint32_t envelopeMaxLevel = 65535u << ENVELOPE_LEVEL_SCALE_SHIFT;
constexpr uint16_t ENVELOPE_RELEASE_INCREMENT_BUCKETS = 256;
constexpr std::array<uint32_t, 21> envelopeTimeMicrosOptions = {};
enum class EnvelopeStage : uint8_t { Idle, Attack, Hold, Decay, Sustain, Release };
enum class EnvelopeCommand : uint8_t { None, StartAttack, StartRelease, StartStealFade, Reset };
struct EnvelopeState {
  uint32_t level = 0;
  uint16_t releaseIncrement = 0;
  uint32_t holdTicksRemaining = 0;
  EnvelopeStage stage = EnvelopeStage::Idle;
};
struct EnvelopeParams {
  uint32_t attackTicks = 0, holdTicks = 0, decayTicks = 0, releaseTicks = 0;
  uint32_t attackIncrement = envelopeMaxLevel, decayIncrement = envelopeMaxLevel, sustainLevel = envelopeMaxLevel;
};
struct VolumeEnvelopeSettings { EnvelopeParams params; uint32_t releaseReciprocalQ32 = 0; bool modulatedRelease = false; };
struct SynthAppReference { uint8_t objectId[16] = {}; char name[32] = {}; uint8_t values[16] = {}; };
constexpr uint8_t SYNTH_APP_VALUE_UNSET = 0xFF;
#define __dmb() otherCore()

inline volatile bool wavetableEngineLoaded = false;
inline EnvelopeParams envelopeParams;
inline std::array<EnvelopeParams, SYNTH_FX_ENVELOPE_COUNT> effectEnvelopeParams;
inline byte envelopeAttackIndex, envelopeHoldIndex, envelopeDecayIndex, envelopeSustainLevel, envelopeReleaseIndex;
inline byte effectEnvelopeAttackIndex[2], effectEnvelopeHoldIndex[2], effectEnvelopeDecayIndex[2], effectEnvelopeSustainLevel[2],
  effectEnvelopeReleaseIndex[2], effectEnvelopeAmount[2], synthModTarget;
inline struct { int curValue = 0; } modWheel;
inline int constrain(int value, int low, int high) { return std::clamp(value, low, high); }
inline int16_t scaleSynthModAmount(uint8_t) { return 0; }
inline uint32_t ticksFromMicros(uint32_t micros) { return static_cast<uint32_t>(static_cast<uint64_t>(micros) * AUDIO_SAMPLE_RATE_HZ / 1000000); }
inline uint32_t envelopeAudioLevel(uint32_t level) { return std::min(level, envelopeMaxLevel) >> ENVELOPE_LEVEL_SCALE_SHIFT; }
void refreshVolumeEnvelopeModulation(bool force = false);

extern std::array<EnvelopeState, POLYPHONY_LIMIT> envelopeStates;
extern std::array<std::array<EnvelopeState, POLYPHONY_LIMIT>, SYNTH_FX_ENVELOPE_COUNT> effectEnvelopeStates;
extern std::array<EnvelopeParams, POLYPHONY_LIMIT> voiceVolumeEnvelopeParams;
extern std::array<bool, SYNTH_FX_ENVELOPE_COUNT> synthEffectEnvelopeActive;
extern uint32_t synthRenderGenerations[POLYPHONY_LIMIT];
extern std::array<uint8_t, POLYPHONY_LIMIT> releaseRetries, releaseRetryCountdown;
extern std::array<byte, SYNTH_PREVIEW_SLOT_COUNT> synthPreviewGainForSlot, synthPreviewVelocityForSlot;
const VolumeEnvelopeSettings& pendingVolumeEnvelopeSettings();
void resetEnvelopeState(EnvelopeState& env);
void publishEnvelopeCommand(uint8_t channel, EnvelopeCommand command);
EnvelopeCommand consumeEnvelopeCommand(uint8_t channel);
void publishVoiceFreed(uint8_t channel, uint32_t generation = 0);
bool consumeVoiceFreed(uint8_t channel);
void clearPendingVoiceFreed(uint8_t channel);
void advanceEnvelopeFromAttackPeak(const EnvelopeParams& params, EnvelopeState& env);
void updateAmpEnvelopeState(EnvelopeState& env, const EnvelopeParams& params, uint8_t elapsedTicks);
inline void resetCachedEffectEnvelopeModValue(uint8_t, uint8_t) {}
inline void startEffectEnvelopeAttack(uint8_t, EnvelopeState&) {}
void clearSynthStealFade(uint8_t channel);
bool synthStealFadeInProgress(uint8_t channel);
bool synthStealHandoffPending(uint8_t channel);
uint16_t synthStealFadeGainQ8(uint8_t channel);

inline int16_t appSamples[AUDIO_DMA_BUFFER_SAMPLE_COUNT];
inline int32_t vibratoNow = 0;
inline int32_t nextWheelVibrato(uint8_t) { return vibratoNow; }
void prepareSynthAppNote(uint8_t channel, uint32_t increment, bool start, uint32_t glideSamples);
int32_t nextSynthAppSample(uint32_t& levels, uint8_t& voiceCount);
// As the firmware's does for a synth app, without tuning.
inline void setSynthFreq(float frequency, byte channel, bool resetPhase = false, bool glide = false) {
  otherCore();
  prepareSynthAppNote(channel - 1, static_cast<uint32_t>(frequency * 4294967296.0 / AUDIO_SAMPLE_RATE_HZ), resetPhase,
                      glide ? synthPortamentoTicks : 0);
  otherCore();
}
namespace FaultGuard { inline volatile bool synthAppLoaded = false; }
