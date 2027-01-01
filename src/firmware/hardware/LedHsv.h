#pragma once

// Hue, saturation and value, and the named levels the lights are built from.
// No Arduino dependencies, so the color rules can run in host tests.
#include <algorithm>
#include <cstdint>

// How bright: 0 to 255.
constexpr uint8_t VALUE_BLACK = 0;
constexpr uint8_t VALUE_LOW = 80;
constexpr uint8_t VALUE_SHADE = 164;
constexpr uint8_t VALUE_NORMAL = 180;
constexpr uint8_t VALUE_FULL = 255;

// How colorful: 0 is white, 255 a pure color.
constexpr uint8_t SAT_BW = 0;
constexpr uint8_t SAT_TINT = 32;
constexpr uint8_t SAT_DULL = 85;
constexpr uint8_t SAT_MODERATE = 120;
constexpr uint8_t SAT_VIVID = 255;

// Which color, in degrees around the color wheel.
constexpr float HUE_NONE = 0.0;
constexpr float HUE_RED = 0.0;
constexpr float HUE_ORANGE = 36.0;
constexpr float HUE_YELLOW = 72.0;
constexpr float HUE_LIME = 108.0;
constexpr float HUE_GREEN = 144.0;
constexpr float HUE_CYAN = 180.0;
constexpr float HUE_BLUE = 216.0;
constexpr float HUE_INDIGO = 252.0;
constexpr float HUE_PURPLE = 288.0;
constexpr float HUE_MAGENTA = 324.0;

// Keeps fractions, unlike the stored colorDef (ScalePalettePreset.h).
struct LedHsv {
  float hue = 0, sat = 0, val = 0;
  LedHsv() = default;
  template <typename S, typename V>
  LedHsv(float h, S s, V v) : hue(h), sat(static_cast<float>(s)), val(static_cast<float>(v)) {}
  // The brighter, paler color of a pressed button.
  LedHsv tint() const { return {hue, std::min(sat, float(SAT_MODERATE)), VALUE_FULL}; }
  // The darker, paler color of a button outside the scale.
  LedHsv shade() const { return {hue, std::min(sat, float(SAT_MODERATE)), VALUE_LOW}; }
};
