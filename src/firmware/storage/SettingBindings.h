#pragma once

#include "../app/RuntimeDefaults.h"
#include "../hardware/LedRender.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/PlayedNotesOverlay.h"
#include "../midi/MidiRouting.h"
#include "../midi/MidiTransport.h"
#include "../model/PitchAssignment.h"
#include "../synth/SynthAudio.h"
#include "PersistentDataModels.h"
#include "Settings.h"
#include <iterator>

// Connects each saved setting to the variable the firmware uses for it. Loading
// a profile or sound, the menu and Sync all work from these two tables, so a
// setting needs one row here. Core 0 only: none of this runs while rendering.
struct SettingBinding {
  enum class Type : uint8_t { Byte, Bool, Int };
  using Changed = void (*)();
  using FromSaved = int (*)(uint8_t saved);
  using ToSaved = uint8_t (*)(int value);

  SettingKey key;
  Type type;
  void* variable;
  Changed changed;      // Puts a new value into effect; none if reading the variable is enough.
  FromSaved fromSaved;  // Turns a saved byte into a valid value; none if every byte is valid.
  ToSaved toSaved;      // The byte to save; none if it is the value itself.

  constexpr SettingBinding(SettingKey key, uint8_t& variable, Changed changed = nullptr,
                           FromSaved fromSaved = nullptr, ToSaved toSaved = nullptr)
    : key(key), type(Type::Byte), variable(&variable), changed(changed), fromSaved(fromSaved), toSaved(toSaved) {}
  constexpr SettingBinding(SettingKey key, bool& variable, Changed changed = nullptr,
                           FromSaved fromSaved = nullptr, ToSaved toSaved = nullptr)
    : key(key), type(Type::Bool), variable(&variable), changed(changed), fromSaved(fromSaved), toSaved(toSaved) {}
  constexpr SettingBinding(SettingKey key, int& variable, Changed changed = nullptr,
                           FromSaved fromSaved = nullptr, ToSaved toSaved = nullptr)
    : key(key), type(Type::Int), variable(&variable), changed(changed), fromSaved(fromSaved), toSaved(toSaved) {}

  int value() const;
  void setValue(int value) const;
  // Sets the variable from settings[] without calling changed().
  void load() const;
  // Copies the variable to settings[]. True if that changed the saved byte.
  bool store() const;
  void apply() const { if (changed) changed(); }
};

// Valid values for saved bytes that older firmware or Sync could have out of range.
int validPlaybackMode(uint8_t saved);
int validSynthDrive(uint8_t saved);
int validArpeggiatorNoteLength(uint8_t saved);
int validMpeMode(uint8_t saved);
int validMidiChannel(uint8_t saved);
int validNoteDisplayMode(uint8_t saved);
int validWheelSpeed(uint8_t saved);
int atLeastOne(uint8_t saved);
int zeroOrOne(uint8_t saved);
// Settings saved in another form than they are used in.
int pbWheelSpeedFromSaved(uint8_t exponent);
uint8_t pbWheelSpeedToSaved(int speed);
int buzzerFromSaved(uint8_t saved);
uint8_t buzzerToSaved(int enabled);
uint8_t mpeLowestChannelToSaved(int channel);
uint8_t mpeHighestChannelToSaved(int channel);

// Saved with each profile. Settings that are not listed need more than one
// variable or the current tuning; syncSettingsToRuntime() loads those.
inline constexpr SettingBinding profileSettings[] = {
  { SettingKey::AutoSave, autoSave },
  { SettingKey::RotaryInvert, rotaryInvertPreference, updateEffectiveRotaryInvert },
  { SettingKey::CommandEncoder, commandEncoder },
  { SettingKey::DisplayPlayedNotes, noteDisplayMode, onToggleDisplayPlayedNotes, validNoteDisplayMode },
  { SettingKey::BootAnimationEnabled, bootAnimationEnabled },

  { SettingKey::DefaultMIDIChannel, defaultMidiChannel, refreshMidiRouting, validMidiChannel },
  { SettingKey::ProgramChange, programChange, sendProgramChange },
  { SettingKey::MPEMode, mpeUserMode, refreshMidiRouting, validMpeMode },
  { SettingKey::MPELowestChannel, mpeLowestChannel, resetTuningMIDI, nullptr, mpeLowestChannelToSaved },
  { SettingKey::MPEHighestChannel, mpeHighestChannel, resetTuningMIDI, nullptr, mpeHighestChannelToSaved },
  { SettingKey::MPELowPriority, mpeLowPriorityMode, resetTuningMIDI },
  { SettingKey::MPEpitchBend, MPEpitchBendSemis, assignPitches },
  { SettingKey::ExtraMPE, extraMPE },
  { SettingKey::CC74Value, CC74value },

  { SettingKey::WheelAltMode, wheelMode, nullptr, zeroOrOne },
  { SettingKey::PBSticky, pbSticky, nullptr, zeroOrOne },
  { SettingKey::ModSticky, modSticky, nullptr, zeroOrOne },
  { SettingKey::PBWheelSpeed, pbWheelSpeed, nullptr, pbWheelSpeedFromSaved, pbWheelSpeedToSaved },
  { SettingKey::ModWheelSpeed, modWheelSpeed, nullptr, validWheelSpeed },
  { SettingKey::VelWheelSpeed, velWheelSpeed, nullptr, validWheelSpeed },

  { SettingKey::ColorMode, colorMode, setLEDcolorCodes },
  { SettingKey::PaletteCenterOnKey, paletteBeginsAtKeyCenter, setLEDcolorCodes },
  { SettingKey::AnimationType, animationType },
  { SettingKey::GlobalBrightness, globalBrightness, setLEDcolorCodes },
  { SettingKey::RestLedBrightness, ledRestBrightness, setLEDcolorCodes },
  { SettingKey::DimLedBrightness, ledDimBrightness, setLEDcolorCodes },
  { SettingKey::LedCurrentLimitMode, ledCurrentLimitMode, syncLedCurrentLimit },
  { SettingKey::ColorDithering, colorDithering, updateLedDitherMenuVisibility },

  { SettingKey::AudioDestination, synthBuzzerEnabled, audioDestinationChanged, buzzerFromSaved, buzzerToSaved },
  { SettingKey::MetronomeMode, metronomeMode, metronomeModeChanged },
  { SettingKey::MetronomeSignature, metronomeSignatureIndex, updateMetronomeTiming },
};

// Saved with each sound, in the order of synthPresetKeys.
inline constexpr SettingBinding synthSettings[] = {
  { SettingKey::PlaybackMode, playbackMode, playbackModeChanged, validPlaybackMode },
  { SettingKey::Waveform, currWave, synthWaveformChanged },
  { SettingKey::SynthDrive, synthDrive, nullptr, validSynthDrive },
  { SettingKey::SynthModTarget, synthModTarget, updateSynthModulationParams },
  { SettingKey::SynthModAmount, synthModAmount, updateSynthModulationParams },
  { SettingKey::SynthVibratoSpeed, synthVibratoSpeed, updateSynthModulationParams },
  { SettingKey::ArpeggiatorDivision, arpeggiatorDivision, updateArpeggiatorTiming, atLeastOne },
  { SettingKey::SynthBPM, synthBPM, updateArpeggiatorTiming, atLeastOne },
  { SettingKey::EnvelopeAttackIndex, envelopeAttackIndex, updateEnvelopeParamsFromSettings },
  { SettingKey::EnvelopeHoldIndex, envelopeHoldIndex, updateEnvelopeParamsFromSettings },
  { SettingKey::EnvelopeDecayIndex, envelopeDecayIndex, updateEnvelopeParamsFromSettings },
  { SettingKey::EnvelopeSustainLevel, envelopeSustainLevel, updateEnvelopeParamsFromSettings },
  { SettingKey::EnvelopeReleaseIndex, envelopeReleaseIndex, updateEnvelopeParamsFromSettings },
  { SettingKey::EffectEnvelopeTarget, effectEnvelopeTarget[0], updateEffectEnvelopes },
  { SettingKey::EffectEnvelopeAmount, effectEnvelopeAmount[0], updateEffectEnvelopes },
  { SettingKey::EffectEnvelopeAttackIndex, effectEnvelopeAttackIndex[0], updateEffectEnvelopes },
  { SettingKey::EffectEnvelopeHoldIndex, effectEnvelopeHoldIndex[0], updateEffectEnvelopes },
  { SettingKey::EffectEnvelopeDecayIndex, effectEnvelopeDecayIndex[0], updateEffectEnvelopes },
  { SettingKey::EffectEnvelopeSustainLevel, effectEnvelopeSustainLevel[0], updateEffectEnvelopes },
  { SettingKey::EffectEnvelopeReleaseIndex, effectEnvelopeReleaseIndex[0], updateEffectEnvelopes },
  { SettingKey::EffectEnvelope2Target, effectEnvelopeTarget[1], updateEffectEnvelopes },
  { SettingKey::EffectEnvelope2Amount, effectEnvelopeAmount[1], updateEffectEnvelopes },
  { SettingKey::EffectEnvelope2AttackIndex, effectEnvelopeAttackIndex[1], updateEffectEnvelopes },
  { SettingKey::EffectEnvelope2HoldIndex, effectEnvelopeHoldIndex[1], updateEffectEnvelopes },
  { SettingKey::EffectEnvelope2DecayIndex, effectEnvelopeDecayIndex[1], updateEffectEnvelopes },
  { SettingKey::EffectEnvelope2SustainLevel, effectEnvelopeSustainLevel[1], updateEffectEnvelopes },
  { SettingKey::EffectEnvelope2ReleaseIndex, effectEnvelopeReleaseIndex[1], updateEffectEnvelopes },
  { SettingKey::SynthPortamentoTimeIndex, synthPortamentoTimeIndex, updateSynthPortamentoSettings },
  { SettingKey::ArpeggiatorDirection, arpeggiatorDirection, updateArpeggiatorDirection },
  { SettingKey::SynthWavetablePosition, synthWavetablePosition, updateSynthModulationParams },
  { SettingKey::SynthLfoTarget, synthLfoTarget, updateSynthModulationParams },
  { SettingKey::SynthLfoAmount, synthLfoAmount, updateSynthModulationParams },
  { SettingKey::SynthLfoWave, synthLfoWave, updateSynthModulationParams },
  { SettingKey::SynthLfoSpeed, synthLfoSpeed, updateSynthModulationParams },
  { SettingKey::ArpeggiatorNoteLength, arpeggiatorNoteLength, nullptr, validArpeggiatorNoteLength },
};

constexpr bool synthSettingsMatchPresetKeys() {
  if (std::size(synthSettings) != synthPresetKeys.size()) return false;
  for (size_t i = 0; i < synthPresetKeys.size(); ++i) {
    if (synthSettings[i].key != synthPresetKeys[i]) return false;
  }
  return true;
}
static_assert(synthSettingsMatchPresetKeys(),
              "synthSettings needs one row for each key in synthPresetKeys, in the same order");

// The row for a key, or nullptr if the key has none.
constexpr const SettingBinding* findSettingBinding(SettingKey key) {
  for (const SettingBinding& setting : synthSettings) {
    if (setting.key == key) return &setting;
  }
  for (const SettingBinding& setting : profileSettings) {
    if (setting.key == key) return &setting;
  }
  return nullptr;
}
