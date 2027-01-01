#pragma once

// The color modes of the Colors menu: what color a note gets.
//
// To add one:
//   1. Give it the next number in ColorMode. The number is saved in settings
//      and in tunings, so never change or reuse one.
//   2. Write a function in ColorModes.cpp that turns a ColorNote into a color.
//   3. Add a line to COLOR_MODES there. That puts it in the menu.
//   4. Add it to ColorMode and colorForDefaultMode() in
//      web/src/catalogs/layoutsCatalog.ts, so Sync can draw it, and to the
//      limit of defaultColorMode in scripts/build_factory_library.py.
//
// Brightness, dimming and the pressed color are applied afterward by
// setLEDcolorCodes() (LedRender.cpp).

#include <cstddef>
#include <cstdint>

#include "LedHsv.h"

namespace ColorMode {
constexpr uint8_t Rainbow = 0;
constexpr uint8_t Custom = 1;
constexpr uint8_t Alt = 2;
constexpr uint8_t Fifths = 3;
constexpr uint8_t AltPiano = 4;
constexpr uint8_t Piano = 5;
constexpr uint8_t Filament = 6;
constexpr uint8_t Diatonic = 7;
constexpr uint8_t Count = 8;
}  // namespace ColorMode

struct ColorNote {
  int steps;        // tuning steps above the note the colors start from; can be negative
  int degree;       // the same within one cycle of the tuning, 0 to cycleLength - 1
  int cycleLength;  // steps in a cycle: 12 in 12 EDO
  float stepCents;  // size of a step: 100 in 12 EDO
};

struct ColorModeEntry {
  const char* name;
  uint8_t mode;
  LedHsv (*color)(const ColorNote& note);  // null for Custom: LedRender.cpp has the painted colors
};

// In menu order.
constexpr size_t COLOR_MODE_COUNT = ColorMode::Count;
extern const ColorModeEntry COLOR_MODES[COLOR_MODE_COUNT];

// The function for a mode, or null for Custom and unknown numbers.
LedHsv (*colorFunctionForMode(uint8_t mode))(const ColorNote&);
