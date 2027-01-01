#include "SettingBindings.h"

#include "../app/PlatformCommon.h"
#include "../synth/SynthDefaults.h"

#include <algorithm>

int SettingBinding::value() const {
  switch (type) {
    case Type::Bool: return *static_cast<const bool*>(variable);
    case Type::Int: return *static_cast<const int*>(variable);
    default: return *static_cast<const uint8_t*>(variable);
  }
}

void SettingBinding::setValue(int value) const {
  switch (type) {
    case Type::Bool: *static_cast<bool*>(variable) = value != 0; break;
    case Type::Int: *static_cast<int*>(variable) = value; break;
    default: *static_cast<uint8_t*>(variable) = static_cast<uint8_t>(value); break;
  }
}

void SettingBinding::load() const {
  const uint8_t saved = settingValue(key);
  setValue(fromSaved ? fromSaved(saved) : saved);
}

bool SettingBinding::store() const {
  const uint8_t saved = toSaved ? toSaved(value()) : static_cast<uint8_t>(value());
  uint8_t& stored = settings[static_cast<uint8_t>(key)];
  if (stored == saved) return false;
  stored = saved;
  return true;
}

int validPlaybackMode(uint8_t saved) {
  return normalizeSynthPlaybackMode(saved);
}

int validSynthDrive(uint8_t saved) {
  return saved > SYNTH_DRIVE_DIRTY ? SYNTH_DRIVE_OFF : saved;
}

int validArpeggiatorNoteLength(uint8_t saved) {
  return std::clamp<int>(saved, 1, 100);
}

int validMpeMode(uint8_t saved) {
  return saved > MPE_MODE_FORCE ? MPE_MODE_AUTO : saved;
}

int validMidiChannel(uint8_t saved) {
  return isValidMidiChannel(saved) ? saved : MIDI_CHANNEL_MIN;
}

int validNoteDisplayMode(uint8_t saved) {
  return normalizeNoteDisplayMode(saved);
}

int validWheelSpeed(uint8_t saved) {
  return std::min<int>(saved, 127);
}

int atLeastOne(uint8_t saved) {
  return std::max<int>(saved, 1);
}

int zeroOrOne(uint8_t saved) {
  return saved != 0;
}

// The pitch wheel speed is saved as a power of two, from 2^6 to 2^14.
int pbWheelSpeedFromSaved(uint8_t exponent) {
  return 1 << std::clamp<int>(exponent, 6, 14);
}

uint8_t pbWheelSpeedToSaved(int speed) {
  uint8_t exponent = 6;
  while (exponent < 14 && (2 << exponent) <= speed) ++exponent;
  return exponent;
}

int buzzerFromSaved(uint8_t saved) {
  return decodeStoredBuzzerEnabled(saved);
}

uint8_t buzzerToSaved(int enabled) {
  return encodeStoredBuzzerEnabled(enabled != 0);
}

// The lowest channel can't be above the highest: choosing one may move the other.
uint8_t mpeLowestChannelToSaved(int /*channel*/) {
  clampMPEChannelRange();
  return mpeLowestChannel;
}

uint8_t mpeHighestChannelToSaved(int /*channel*/) {
  clampMPEChannelRange();
  return mpeHighestChannel;
}
