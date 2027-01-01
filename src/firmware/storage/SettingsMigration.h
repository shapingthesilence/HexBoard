#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

// How /settings.dat has stored one profile, by settings version. Never edit an
// old row: boards still have files like it. To add a setting, raise
// CURRENT_SETTINGS_VERSION and add a row for the new version.
struct PersistedSettingsLayout {
  uint8_t version;
  uint8_t width;  // Bytes stored for each profile.
  uint8_t kept;   // How many of them, from the start, still mean the same.
};
constexpr PersistedSettingsLayout PERSISTED_SETTINGS_LAYOUTS[] = {
  {32, 57, 57},
  {33, 60, 60},
  {34, 60, 60},
  {35, 60, 60},  // New negative wheel depths use byte values that had no meaning.
  {36, 61, 60},  // The last byte was a sampler slot; the synth preset now has it.
  {37, 60, 60},
};
// Zero for a version this firmware cannot read.
constexpr size_t persistedSettingsWidth(uint8_t version) {
  for (const PersistedSettingsLayout& layout : PERSISTED_SETTINGS_LAYOUTS) {
    if (layout.version == version) return layout.width;
  }
  return 0;
}
constexpr size_t keptSettingsWidth(uint8_t version) {
  for (const PersistedSettingsLayout& layout : PERSISTED_SETTINGS_LAYOUTS) {
    if (layout.version == version) return layout.kept;
  }
  return 0;
}
// The widest readable profile, for sizing read buffers.
constexpr size_t widestPersistedSettings() {
  size_t widest = 0;
  for (const PersistedSettingsLayout& layout : PERSISTED_SETTINGS_LAYOUTS) {
    if (layout.width > widest) widest = layout.width;
  }
  return widest;
}
constexpr size_t MAX_PERSISTED_SETTINGS_WIDTH = widestPersistedSettings();

// Copies the settings a file of an older version shares with this firmware. The
// caller first fills the destination with factory defaults, which settings added
// since then keep. Geometry and synth references follow the profile bytes in the
// file and are read separately, unchanged.
inline void expandPersistedSettings(uint8_t* destination, size_t destinationWidth,
                                    const uint8_t* source, uint8_t sourceVersion,
                                    size_t profileCount) {
  const size_t sourceWidth = persistedSettingsWidth(sourceVersion);
  const size_t kept = keptSettingsWidth(sourceVersion);
  const size_t copied = kept < destinationWidth ? kept : destinationWidth;
  for (size_t profile = 0; profile < profileCount; ++profile) {
    memmove(destination + profile * destinationWidth,
            source + profile * sourceWidth, copied);
  }
}

// Synth record v12 appends one value to the v11 record. v13 appends a 32-byte
// sampler instrument name (empty selects the wavetable engine) and the sampler
// envelope override mask. Profile references and the first 213 payload bytes
// retain their meaning; older records become wavetable presets.
constexpr size_t SYNTH_PRESET_RECORD_WIDTH = 246;
constexpr size_t persistedSynthPresetWidth(uint8_t version) {
  return version == 11 ? 212 : version == 12 ? 213 : version == 13 ? SYNTH_PRESET_RECORD_WIDTH : 0;
}
inline bool expandPersistedSynthPreset(uint8_t* destination, size_t destinationWidth,
                                      const uint8_t* source, size_t sourceWidth,
                                      uint8_t noteLengthDefault) {
  if (destinationWidth != SYNTH_PRESET_RECORD_WIDTH
      || (sourceWidth != 212 && sourceWidth != 213 && sourceWidth != SYNTH_PRESET_RECORD_WIDTH)) return false;
  memmove(destination, source, sourceWidth);
  if (sourceWidth == 212) destination[212] = noteLengthDefault;
  if (sourceWidth < SYNTH_PRESET_RECORD_WIDTH) memset(destination + 213, 0, SYNTH_PRESET_RECORD_WIDTH - 213);
  return true;
}
