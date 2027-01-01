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
  static_assert(persistedSynthPresetWidth(11) == 212);
  static_assert(persistedSynthPresetWidth(12) == 213);
  static_assert(persistedSynthPresetWidth(13) == 246);
  static_assert(persistedSynthPresetWidth(10) == 0);
  static_assert(persistedSynthPresetWidth(14) == 0);
  for (size_t width : {size_t(212), size_t(213), size_t(246)}) {
    std::array<uint8_t, 246> source{};
    std::array<uint8_t, 248> destination{};
    for (size_t i = 0; i < source.size(); ++i) source[i] = (i * 7 + 1) & 255;
    destination.fill(0xee);
    destination.front() = 0xa5; destination.back() = 0x5a;
    assert(expandPersistedSynthPreset(destination.data() + 1, 246, source.data(), width, 100));
    for (size_t i = 0; i < width; ++i) assert(destination[i + 1] == source[i]);
    if (width == 212) assert(destination[213] == 100);
    // Older records become wavetable presets with no sampler name or overrides.
    if (width < 246) for (size_t i = 213; i < 246; ++i) assert(destination[i + 1] == 0);
    assert(destination.front() == 0xa5 && destination.back() == 0x5a);
    auto inPlace = source;
    assert(expandPersistedSynthPreset(inPlace.data(), 246, inPlace.data(), width, 100));
    if (width == 212) assert(inPlace[212] == 100);
    assert(!expandPersistedSynthPreset(destination.data(), 246, source.data(), 211, 100));
    assert(!expandPersistedSynthPreset(destination.data(), 213, source.data(), width, 100));
  }
}
