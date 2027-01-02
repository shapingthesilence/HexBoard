#pragma once
// A stand-in for the firmware's side of an app, for tests on a computer. Include the
// app's own .cpp file first, then this one.
#include <cassert>
#include <cstdint>
#include <cstdlib>
#include <cmath>
#include <string>
#include <vector>
#include "../../src/firmware/engine/AppInterface.h"

namespace fake {

constexpr double RATE = 40690;  // Samples per second.

inline uint32_t now = 0xFFF00000u;  // The clock in microseconds. It wraps during a longer test.
inline uint32_t brightness[HB_KEY_COUNT];
inline std::string drawing, shown;  // The texts on the screen, each followed by |.
inline std::vector<std::string> midi;
inline bool left = false;  // The app asked to leave.
inline volatile uint8_t settings[HB_SYNTH_PARAMETERS];
alignas(8) inline uint8_t memory[81920];

// The table that start() receives, with `memoryBytes` of memory.
inline HbHost host(uint32_t memoryBytes = 65536) {
  HbHost table = {};
  table.size = sizeof(table);
  table.abi_major = HB_APP_ABI_MAJOR;
  table.abi_minor = HB_APP_ABI_MINOR;
  table.hardware_version = 12;
  table.key_count = HB_KEY_COUNT;
  table.screen_width = table.screen_height = 128;
  table.sample_rate = static_cast<uint32_t>(RATE);
  table.seed = 12345;
  table.memory = memory;
  table.memory_bytes = memoryBytes;
  table.time_us = [] { return now; };
  table.stop_requested = [] { return uint32_t{left}; };
  table.exit = [] { left = true; };
  table.log = [](const char*) {};
  table.set_light = [](uint32_t key, uint32_t hue, uint32_t saturation, uint32_t value) {
    assert(key < HB_KEY_COUNT && hue < 360 && saturation <= 255 && value <= 255);
    brightness[key] = value;
  };
  table.key_position = [](uint32_t key, int32_t* column, int32_t* row) -> uint32_t {
    *row = key / 10;
    *column = 2 * (key % 10) + (*row & 1);
    return key % 20 != 0;  // The seven command buttons are in the first column.
  };
  table.screen_clear = [] { drawing.clear(); };
  table.screen_text = [](int32_t x, int32_t y, const char* text, uint32_t large) {
    // Every text must fit: y is the baseline, and capitals rise 9 or 13 pixels above it.
    assert(x >= 0 && x + static_cast<int32_t>(std::string(text).size()) * (large ? 10 : 6) <= 128);
    assert(y >= (large ? 13 : 9) && y <= 127);
    drawing += text;
    drawing += '|';
  };
  table.screen_box = [](int32_t, int32_t, int32_t, int32_t, uint32_t) {};
  table.screen_show = [] { shown = drawing; };
  table.midi_send = [](const uint8_t* message, uint32_t length) { midi.emplace_back(message, message + length); };
  // An equal-tempered layout with A4 in the middle.
  table.key_pitch = [](uint32_t key) -> uint32_t {
    return key % 20 == 0 ? 0 : static_cast<uint32_t>(440000 * std::pow(2, (static_cast<int>(key) - 70) / 12.0) + 0.5);
  };
  table.parameters = settings;
  return table;
}

// Starts a synth app with its own first settings.
inline void start(const HbAppHeader& app, const HbHost& table) {
  for (uint32_t i = 0; i < app.synth->parameter_count; ++i) settings[i] = app.synth->parameters[i].initial;
  assert(app.start(&table) == 0);
}

inline HbEvent event(uint8_t type, uint8_t key = 0, int32_t value = 0) { return { sizeof(HbEvent), type, key, value, now }; }

// A frequency as note_on() and render() receive it.
inline uint32_t pitch(double hertz) { return static_cast<uint32_t>(hertz / RATE * 4294967296.0 + 0.5); }

// What a voice plays next, in the firmware's blocks of 64 samples.
inline std::vector<int16_t> play(const HbSynth& synth, uint32_t voice, double hertz, double seconds) {
  std::vector<int16_t> samples(static_cast<size_t>(seconds * RATE / 64) * 64);
  for (size_t i = 0; i < samples.size(); i += 64) synth.render(voice, pitch(hertz), &samples[i], 64);
  return samples;
}

inline int32_t loudest(const std::vector<int16_t>& samples) {
  int32_t most = 0;
  for (const int32_t sample : samples) most = std::abs(sample) > most ? std::abs(sample) : most;
  return most;
}

// How much of a frequency there is in some samples. Only for comparing.
inline double strengthAt(const std::vector<int16_t>& samples, double hertz) {
  constexpr double PI = 3.14159265358979323846;
  double real = 0, imaginary = 0;
  for (size_t i = 0; i < samples.size(); ++i) {
    const double window = 0.5 - 0.5 * std::cos(2 * PI * i / samples.size());
    real += samples[i] * window * std::cos(2 * PI * hertz * i / RATE);
    imaginary += samples[i] * window * std::sin(2 * PI * hertz * i / RATE);
  }
  return std::hypot(real, imaginary);
}

// How far some samples are from a pitch, in cents, up to 40.
inline double centsFrom(const std::vector<int16_t>& samples, double hertz) {
  double best = 0, strongest = 0;
  for (double cents = -40; cents <= 40; cents += 0.5) {
    const double strength = strengthAt(samples, hertz * std::pow(2, cents / 1200));
    if (strength > strongest) { strongest = strength; best = cents; }
  }
  return best;
}

}  // namespace fake
