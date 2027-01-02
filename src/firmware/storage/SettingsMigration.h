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

// How preset files (.hsp) have stored a sound, by file version: a valid mark, a
// favorite mark, the object id, four names, the synth settings, then what a
// sampler sound and a synth app's sound add. Never edit an old row: boards still
// have files like it. Two versions are in use, and only a synth app's sounds have
// the last part. To add a synth setting, give both the next two version numbers, and
// add a row for each with one more value.
struct PersistedSynthPresetLayout {
  uint8_t version;
  uint8_t values;   // Synth settings, in the order of synthPresetKeys.
  uint8_t sampler;  // Bytes for the instrument name and envelope override.
  uint8_t app;      // Bytes for the synth app's id, name and settings.
};
constexpr uint8_t SYNTH_PRESET_SAMPLER_BYTES = 33;
constexpr uint8_t SYNTH_PRESET_APP_BYTES = 64;
constexpr PersistedSynthPresetLayout PERSISTED_SYNTH_PRESET_LAYOUTS[] = {
  {11, 34, 0, 0},
  {12, 35, 0, 0},
  {13, 35, SYNTH_PRESET_SAMPLER_BYTES, 0},
  {14, 35, SYNTH_PRESET_SAMPLER_BYTES, SYNTH_PRESET_APP_BYTES},
};
constexpr size_t SYNTH_PRESET_VALUES_OFFSET = 178;
constexpr size_t synthPresetWidth(const PersistedSynthPresetLayout& layout) {
  return SYNTH_PRESET_VALUES_OFFSET + layout.values + layout.sampler + layout.app;
}
// Null for a version this firmware cannot read.
constexpr const PersistedSynthPresetLayout* persistedSynthPresetLayout(uint8_t version) {
  for (const PersistedSynthPresetLayout& layout : PERSISTED_SYNTH_PRESET_LAYOUTS) {
    if (layout.version == version) return &layout;
  }
  return nullptr;
}
// Zero for a version this firmware cannot read.
constexpr size_t persistedSynthPresetWidth(uint8_t version) {
  const PersistedSynthPresetLayout* layout = persistedSynthPresetLayout(version);
  return layout ? synthPresetWidth(*layout) : 0;
}

// Turns a stored record into the current one, which has `values` settings.
// Settings the record lacks take their defaults, and the parts it lacks are empty. The source may be the destination itself.
inline void expandPersistedSynthPreset(uint8_t* destination, size_t values, const uint8_t* source,
                                       const PersistedSynthPresetLayout& layout, const uint8_t* defaults) {
  const size_t kept = layout.values < values ? layout.values : values;
  uint8_t* const sampler = destination + SYNTH_PRESET_VALUES_OFFSET + values;
  uint8_t* const app = sampler + SYNTH_PRESET_SAMPLER_BYTES;
  // The last part moves first: the one before it takes its place.
  memmove(app, source + SYNTH_PRESET_VALUES_OFFSET + layout.values + layout.sampler, layout.app);
  memmove(sampler, source + SYNTH_PRESET_VALUES_OFFSET + layout.values, layout.sampler);
  memset(app + layout.app, 0, SYNTH_PRESET_APP_BYTES - layout.app);
  memset(sampler + layout.sampler, 0, SYNTH_PRESET_SAMPLER_BYTES - layout.sampler);
  memmove(destination, source, SYNTH_PRESET_VALUES_OFFSET + kept);
  memcpy(destination + SYNTH_PRESET_VALUES_OFFSET + kept, defaults + kept, values - kept);
}
