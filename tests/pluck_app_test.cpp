// Plays the Pluck app against a stand-in for the firmware's host table.
#include "../apps/pluck/pluck.cpp"
#include <cassert>
#include <cmath>
#include <cstdlib>
#include <string>
#include <vector>

namespace {
constexpr double RATE = 40690;
constexpr double PI = 3.14159265358979323846;
alignas(8) uint8_t memory[STRINGS * LONGEST * 2];
uint32_t pitches[HB_KEY_COUNT];
uint32_t brightnessOf[HB_KEY_COUNT], hueOf[HB_KEY_COUNT];
std::string shown;

void send(uint8_t type, uint8_t key, int32_t value = 0) {
  const HbEvent event = { sizeof(HbEvent), type, key, value, 0 };
  pluckApp.event(&event);
}
std::vector<int16_t> sound(double seconds) {
  std::vector<int16_t> out(static_cast<size_t>(seconds * RATE / 64) * 64);
  for (size_t i = 0; i < out.size(); i += 64) pluckApp.audio_block(&out[i], 64);
  return out;
}
int32_t loudest(const std::vector<int16_t>& samples, size_t from = 0) {
  int32_t most = 0;
  for (size_t i = from; i < samples.size(); ++i) most = std::max<int32_t>(most, std::abs(samples[i]));
  return most;
}
double strengthAt(const std::vector<int16_t>& samples, double hertz) {
  double real = 0, imaginary = 0;
  for (size_t i = 0; i < samples.size(); ++i) {
    const double window = 0.5 - 0.5 * std::cos(2 * PI * i / samples.size());
    real += samples[i] * window * std::cos(2 * PI * hertz * i / RATE);
    imaginary += samples[i] * window * std::sin(2 * PI * hertz * i / RATE);
  }
  return std::hypot(real, imaginary);
}
// How far the sound is from this pitch, in cents.
double centsFrom(const std::vector<int16_t>& samples, double hertz) {
  double best = 0, strongest = 0;
  for (double cents = -40; cents <= 40; cents += 0.5) {
    const double strength = strengthAt(samples, hertz * std::pow(2, cents / 1200));
    if (strength > strongest) { strongest = strength; best = cents; }
  }
  return best;
}
void silence() {
  for (int i = 0; i < 40 && loudest(sound(0.25)); ++i) {}
  assert(loudest(sound(0.1)) == 0);
}
}  // namespace

int main() {
  // A microtonal tuning: 19 steps to the octave from 27 Hz, and some keys without a pitch.
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key)
    pitches[key] = key % 20 == 0 ? 0 : static_cast<uint32_t>(27000 * std::pow(2, key / 19.0) + 0.5);
  HbHost table = {};
  table.size = sizeof(table);
  table.key_count = HB_KEY_COUNT;
  table.sample_rate = static_cast<uint32_t>(RATE);
  table.seed = 12345;
  table.memory = memory;
  table.memory_bytes = sizeof(memory) - 1;
  table.set_light = [](uint32_t key, uint32_t hue, uint32_t, uint32_t value) {
    assert(key < HB_KEY_COUNT && hue < 360);
    hueOf[key] = hue;
    brightnessOf[key] = value;
  };
  table.key_pitch = [](uint32_t key) { assert(key < HB_KEY_COUNT); return pitches[key]; };
  table.screen_clear = [] { shown.clear(); };
  table.screen_text = [](int32_t x, int32_t y, const char* text, uint32_t large) {
    assert(x >= 0 && x + static_cast<int32_t>(std::string(text).size()) * (large ? 10 : 6) <= 128 && y <= 127);
    shown += text;
  };
  table.screen_box = [](int32_t x, int32_t y, int32_t width, int32_t height, uint32_t) {
    assert(x >= 0 && y >= 0 && width >= 0 && height > 0 && x + width <= 128 && y + height <= 128);
  };
  table.screen_show = [] {};
  assert(pluckApp.start(&table) != 0);  // Too little memory.
  ++table.memory_bytes;
  assert(pluckApp.start(&table) == 0);
  assert(shown.find("Pluck") != std::string::npos);
  assert(brightnessOf[0] == 0 && brightnessOf[1] > 0);
  assert(std::abs(static_cast<int>(hueOf[10]) - static_cast<int>(hueOf[29])) <= 1);  // An octave apart.

  // Every key is in tune, in its own tuning.
  double worst = 0;
  for (uint32_t key = 1; key < HB_KEY_COUNT; key += 9) {
    if (!pitches[key]) continue;
    send(HB_EVENT_KEY_DOWN, static_cast<uint8_t>(key));
    assert(brightnessOf[key] == 255);
    assert(loudest(sound(0.1)) > 1000);
    const auto note = sound(0.4);
    const double error = centsFrom(note, pitches[key] / 1000.0);
    assert(std::abs(centsFrom(note, pitches[key] / 1000.0 * std::pow(2, 10 / 1200.0)) - error + 10) <= 1);  // It can tell.
    worst = std::max(worst, std::abs(error));
    send(HB_EVENT_KEY_UP, static_cast<uint8_t>(key));
    silence();
  }
  assert(worst <= 3);

  // A held note rings; letting go ends it soon.
  send(HB_EVENT_KEY_DOWN, 90);
  sound(1);
  assert(loudest(sound(0.2)) > 300);
  send(HB_EVENT_KEY_UP, 90);
  sound(0.4);
  assert(loudest(sound(0.2)) < 60);
  silence();

  // MIDI plays too, louder with velocity. A note-on without velocity lets go.
  int32_t levels[2];
  for (int i = 0; i < 2; ++i) {
    send(HB_EVENT_MIDI, 0, 0x90 | 69 << 8 | (i ? 120 : 20) << 16);
    sound(0.1);
    const auto note = sound(0.6);
    levels[i] = loudest(note);
    assert(std::abs(centsFrom(note, 440)) <= 3);
    send(HB_EVENT_MIDI, 0, 0x90 | 69 << 8);
    silence();
  }
  assert(levels[1] > 2 * levels[0]);
  send(HB_EVENT_MIDI, 0, 0xF8);
  send(HB_EVENT_MIDI, 0, 0xB0 | 64 << 8 | 127 << 16);
  assert(loudest(sound(0.1)) == 0);
  // The ends of the MIDI range stay inside a loop.
  for (int note : { 0, 1, 126, 127 }) send(HB_EVENT_MIDI, 0, 0x90 | note << 8 | 100 << 16);
  assert(loudest(sound(0.1)) > 1000);
  for (int note : { 0, 1, 126, 127 }) send(HB_EVENT_MIDI, 0, 0x80 | note << 8);
  silence();

  // Brightness stops at both ends and changes the pluck.
  for (int i = 0; i < 20; ++i) send(HB_EVENT_TURN, 0, -1);
  assert(brightness == 1);
  for (int i = 0; i < 20; ++i) send(HB_EVENT_TURN, 0, 1);
  assert(brightness == BRIGHTEST);

  // More keys than strings, and more presses at once than the list holds.
  for (int round = 0; round < 20; ++round) {
    for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) send(HB_EVENT_KEY_DOWN, static_cast<uint8_t>(key));
    sound(0.02);
    for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) { send(HB_EVENT_KEY_UP, static_cast<uint8_t>(key)); if (key % 16 == 0) sound(0.002); }
  }
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) { send(HB_EVENT_KEY_UP, static_cast<uint8_t>(key)); if (key % 16 == 0) sound(0.002); }
  silence();
}
