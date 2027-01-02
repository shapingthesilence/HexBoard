#include "../src/firmware/storage/SettingsMigration.h"
#include <array>
#include <cassert>
#include <iterator>
#include <vector>

int main() {
  // Layouts that released or development firmware has written. Add to this
  // list with each settings version; never change an entry.
  static_assert(persistedSettingsWidth(31) == 0);
  static_assert(persistedSettingsWidth(32) == 57 && keptSettingsWidth(32) == 57);
  static_assert(persistedSettingsWidth(33) == 60 && keptSettingsWidth(33) == 60);
  static_assert(persistedSettingsWidth(34) == 60 && keptSettingsWidth(34) == 60);
  static_assert(persistedSettingsWidth(35) == 60 && keptSettingsWidth(35) == 60);
  static_assert(persistedSettingsWidth(36) == 61 && keptSettingsWidth(36) == 60);
  static_assert(persistedSettingsWidth(37) == 60 && keptSettingsWidth(37) == 60);
  constexpr size_t profiles = 9, widest = MAX_PERSISTED_SETTINGS_WIDTH;
  constexpr uint8_t defaultValue = 0xd7;
  // Every version must load into this firmware's profiles, and into the wider
  // ones of a later version with more settings.
  for (const PersistedSettingsLayout& layout : PERSISTED_SETTINGS_LAYOUTS) {
    for (size_t current : {size_t(std::end(PERSISTED_SETTINGS_LAYOUTS)[-1].width), widest + 3}) {
      std::vector<uint8_t> source(profiles * layout.width), destination(profiles * current + 2, defaultValue);
      for (size_t i = 0; i < source.size(); ++i) source[i] = (i * 31 + 5) % 200;
      destination.front() = 0xa5; destination.back() = 0x5a;
      expandPersistedSettings(destination.data() + 1, current, source.data(), layout.version, profiles);
      for (size_t profile = 0; profile < profiles; ++profile) {
        for (size_t key = 0; key < current; ++key) {
          // A setting this version did not have keeps its factory default.
          const uint8_t expected = key < layout.kept ? source[profile * layout.width + key] : defaultValue;
          assert(destination[1 + profile * current + key] == expected);
        }
      }
      assert(destination.front() == 0xa5 && destination.back() == 0x5a);
    }
  }
  // As above, for the files sounds are stored in.
  static_assert(persistedSynthPresetWidth(10) == 0);
  static_assert(persistedSynthPresetWidth(11) == 212);
  static_assert(persistedSynthPresetWidth(12) == 213);
  static_assert(persistedSynthPresetWidth(13) == 246);
  static_assert(persistedSynthPresetWidth(14) == 310);  // Only for sounds of synth apps.
  const size_t currentValues = std::end(PERSISTED_SYNTH_PRESET_LAYOUTS)[-1].values;
  for (const PersistedSynthPresetLayout& layout : PERSISTED_SYNTH_PRESET_LAYOUTS) {
    for (size_t values : {currentValues, currentValues + 1, currentValues + 40}) {
      const size_t stored = synthPresetWidth(layout), width = SYNTH_PRESET_VALUES_OFFSET + values + SYNTH_PRESET_SAMPLER_BYTES + SYNTH_PRESET_APP_BYTES;
      std::vector<uint8_t> source(width), destination(width + 2, 0xee), defaults(values);
      for (size_t i = 0; i < stored; ++i) source[i] = (i * 7 + 1) & 255;
      for (size_t i = 0; i < values; ++i) defaults[i] = 200 - i;
      destination.front() = 0xa5; destination.back() = 0x5a;
      expandPersistedSynthPreset(destination.data() + 1, values, source.data(), layout, defaults.data());
      const uint8_t* record = destination.data() + 1;
      for (size_t i = 0; i < SYNTH_PRESET_VALUES_OFFSET + layout.values; ++i) assert(record[i] == source[i]);
      for (size_t i = layout.values; i < values; ++i) assert(record[SYNTH_PRESET_VALUES_OFFSET + i] == defaults[i]);
      // Older records become wavetable sounds with no sampler name or overrides.
      for (size_t i = 0; i < SYNTH_PRESET_SAMPLER_BYTES; ++i) {
        assert(record[SYNTH_PRESET_VALUES_OFFSET + values + i]
               == (layout.sampler ? source[SYNTH_PRESET_VALUES_OFFSET + layout.values + i] : 0));
      }
      for (size_t i = 0; i < SYNTH_PRESET_APP_BYTES; ++i) {
        assert(record[SYNTH_PRESET_VALUES_OFFSET + values + SYNTH_PRESET_SAMPLER_BYTES + i]
               == (layout.app ? source[SYNTH_PRESET_VALUES_OFFSET + layout.values + layout.sampler + i] : 0));
      }
      assert(destination.front() == 0xa5 && destination.back() == 0x5a);
      // The firmware reads a file into the record it expands.
      expandPersistedSynthPreset(source.data(), values, source.data(), layout, defaults.data());
      assert(memcmp(source.data(), record, width) == 0);
    }
  }
}
