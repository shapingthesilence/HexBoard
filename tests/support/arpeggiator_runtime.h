#pragma once

// Host boundary for the unmodified SynthVoiceAllocation.cpp. Voices, stealing and
// release are the firmware's own; only the renderer, MIDI and settings are replaced.
#include <algorithm>
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <limits>
#include <string>
#include <vector>

using byte = uint8_t;
#define RAM_FUNC(name) name
#define WAVE_FUNC(name) name
#define __not_in_flash(group)
#define sendToLog(message) do {} while (0)
#include "synth/SynthDefaults.h"

constexpr byte BTN_COUNT = 160, UNUSED_NOTE = 255;
constexpr byte SYNTH_PREVIEW_SLOT_START = 141, SYNTH_PREVIEW_SLOT_COUNT = BTN_COUNT - SYNTH_PREVIEW_SLOT_START;
constexpr uint16_t SYNTH_STEAL_FADE_SAMPLES = 64;
constexpr int16_t NO_SYNTH_OWNER = -1;
constexpr uint8_t releaseRetryLimit = 2, releaseRetryDelayLoops = 2, SYNTH_FX_ENVELOPE_COUNT = 2;

struct Key {
  float frequency = 0, midiPitch = 0, jiRetuneCents = 0, jiFrequencyMultiplier = 1;
  int midiNoteIndex = 0;
  int16_t stepsFromC = 0, jiRetune = 0, activePitchBend = 0;
  uint64_t timePressed = 0;
  byte note = UNUSED_NOTE, activeMidiNote = UNUSED_NOTE, MIDIch = 0, mappedMidiChannel = 0, synthCh = 0;
  uint8_t externalNoteDepth = 0;
  bool isCmd = false, animate = false;
};
inline Key h[BTN_COUNT];
inline uint64_t runTime = 0;
inline byte playbackMode = SYNTH_POLY, synthBPM = 120, arpeggiatorDivision = 32, arpeggiatorNoteLength = 100;
inline byte arpeggiatorDirection = ARP_DIRECTION_UP, currWave = 0, programChange = 0, defaultMidiChannel = 1;
inline uint32_t synthPortamentoTicks = 0;
inline struct { bool active = false; } delegatedControlState;
inline struct { int curValue = 0; } pbWheel;
inline struct {
  std::array<bool, BTN_COUNT> active = {};
  bool contains(byte key) const { return active[key]; }
  void clear() { active = {}; }
} pressedKeyIDs;

// What the renderer and metronome were told, in order.
struct Event {
  uint64_t at;
  char what;  // + attack, = fade into a new attack, - release, f frequency, 0 reset, m metronome
  int key;
  uint8_t channel;
  float frequency;
  bool resetPhase, glide;
  bool operator==(const Event& o) const {
    return at == o.at && what == o.what && key == o.key && channel == o.channel && frequency == o.frequency
        && resetPhase == o.resetPhase && glide == o.glide;
  }
};
inline std::vector<Event> events;

class SynthChannelQueue {
 public:
  bool empty() const { return channels.empty(); }
  void clear() { channels.clear(); }
  void push(byte channel) {
    if (std::find(channels.begin(), channels.end(), channel) == channels.end()) channels.push_back(channel);
  }
  byte front() const { return channels.front(); }
  void pop() { channels.erase(channels.begin()); }
  std::vector<byte> channels;
};

#ifndef REAL_ENVELOPES  // synth_app_runtime.h uses the firmware's own.
enum class EnvelopeStage : uint8_t { Idle, Attack };
enum class EnvelopeCommand : uint8_t { None, StartAttack, StartRelease, Reset, StartStealFade };
struct EnvelopeState { uint32_t level, releaseIncrement, holdTicksRemaining; EnvelopeStage stage; };
struct EnvelopeParams { uint32_t attackTicks = 0; };
struct VolumeEnvelopeSettings { EnvelopeParams params; };
#endif
struct SynthPreviewNoteHandle { bool active = false; int16_t slot = -1; };
struct oscillator { uint32_t increment, targetIncrement, counter; };
inline oscillator synth[POLYPHONY_LIMIT];
extern std::array<std::atomic<uint32_t>, POLYPHONY_LIMIT> voiceGenerations;
extern std::array<std::atomic<int16_t>, POLYPHONY_LIMIT> synthChannelOwners;
inline void resetSynthVoiceRenderCache(uint8_t) {}
inline void clearSynthPortamento(uint8_t) {}
#ifndef REAL_ENVELOPES
inline uint32_t synthRenderGenerations[POLYPHONY_LIMIT];
inline std::array<EnvelopeParams, POLYPHONY_LIMIT> voiceVolumeEnvelopeParams;
inline EnvelopeState envelopeStates[POLYPHONY_LIMIT], effectEnvelopeStates[SYNTH_FX_ENVELOPE_COUNT][POLYPHONY_LIMIT];
inline bool synthEffectEnvelopeActive[SYNTH_FX_ENVELOPE_COUNT];
inline const VolumeEnvelopeSettings& pendingVolumeEnvelopeSettings() { static VolumeEnvelopeSettings s; return s; }
inline void advanceEnvelopeFromAttackPeak(const EnvelopeParams&, EnvelopeState&) {}
inline void resetCachedEffectEnvelopeModValue(uint8_t, uint8_t) {}
inline void startEffectEnvelopeAttack(uint8_t, EnvelopeState&) {}
inline void resetEnvelopeState(EnvelopeState& state) { state = {}; }

// A voice ends `releaseMicros` after its release, or when a test ends it.
inline uint64_t releaseMicros = 50000;
inline std::array<uint64_t, POLYPHONY_LIMIT> voiceEndsAt = {};
inline std::array<uint32_t, POLYPHONY_LIMIT> freedGeneration = {};
inline std::array<int, POLYPHONY_LIMIT> voiceKey = {};
inline void publishVoiceFreed(uint8_t channel, uint32_t generation) { freedGeneration[channel] = generation; }
inline void clearPendingVoiceFreed(uint8_t channel) { freedGeneration[channel] = 0; }
inline bool consumeVoiceFreed(uint8_t channel) {
  const uint32_t generation = freedGeneration[channel];
  freedGeneration[channel] = 0;
  return generation && generation == voiceGenerations[channel];
}
inline void publishEnvelopeCommand(uint8_t channel, EnvelopeCommand command) {
  char what = '0';
  if (command == EnvelopeCommand::StartRelease) {
    what = '-';
    voiceEndsAt[channel] = runTime + releaseMicros;
  } else {
    voiceEndsAt[channel] = 0;
    if (command != EnvelopeCommand::Reset) {
      what = command == EnvelopeCommand::StartAttack ? '+' : '=';
      voiceKey[channel] = synthChannelOwners[channel];
    }
  }
  events.push_back({ runTime, what, what == '0' ? 0 : voiceKey[channel], channel, 0, false, false });
}
inline void setSynthFreq(float frequency, byte channel, bool resetPhase = false, bool glide = false) {
  events.push_back({ runTime, 'f', synthChannelOwners[channel - 1], static_cast<uint8_t>(channel - 1), frequency, resetPhase, glide });
}
#endif
inline void updateMetronomeTiming() { events.push_back({ runTime, 'm', synthBPM, 0, 0, false, false }); }

inline uint8_t currentSynthVoiceLimit() { return synthPlaybackVoiceLimit(playbackMode); }
#ifndef REAL_ENVELOPES
inline volatile bool wavetableEngineLoaded = true;
#endif
inline bool useWavetableEngine() { return true; }
inline uint8_t perceptualAudioGain7(uint8_t value) { return value; }
inline void loadSelectedSynthWaveform() {}
inline void recomputePitchBendFactor() {}
inline byte primaryMIDIChannel() { return 1; }
inline void releaseAllMappedButtonActions() {}
inline void forgetSharedMidiNotes() {}
inline void refreshMidiRouting() {}
inline void clearLEDs() {}
namespace sequencer { inline void releasePlaybackNotesForPanic() {} }
struct MidiStub {
  void sendControlChange(int, int, int) {}
  void sendProgramChange(int, int) {}
  void sendPitchBend(int, int) {}
};
template <class F> void withMIDI(F&& send) { MidiStub midi; send(midi); }
void trySynthNoteOn(byte x);
void trySynthNoteOff(byte x);
