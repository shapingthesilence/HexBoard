// Plays the Pluck app as the synth engine does, against a stand-in for the host table.
#include "../apps/pluck/pluck.cpp"
#include "support/FakeAppHost.h"
#include <algorithm>
#include <cstdio>

namespace {
using fake::centsFrom;
using fake::loudest;
using fake::settings;
using fake::strengthAt;
constexpr double RATE = fake::RATE;

uint32_t pitchOf(double hertz) { return fake::pitch(hertz); }
std::vector<int16_t> sound(uint32_t voice, double hertz, double seconds) { return fake::play(synth, voice, hertz, seconds); }
// Seconds until the app says the note is over.
double lengthOf(uint32_t voice, double hertz) {
  int16_t block[64];
  for (int blocks = 1; blocks < 40 * RATE / 64; ++blocks)
    if (!synth.render(voice, pitchOf(hertz), block, 64)) return blocks * 64 / RATE;
  return 1000;
}
// How strong the overtones are beside the note itself.
double edge(const std::vector<int16_t>& samples, double hertz) {
  double high = 0;
  for (int n = 8; n < 24; ++n) high += strengthAt(samples, hertz * n);
  return high / strengthAt(samples, hertz);
}
}  // namespace

int main() {
  constexpr uint32_t needed = VOICES * LOOP * 2;
  HbHost table = fake::host(needed - 1);
  assert(pluckApp.start(&table) != 0);  // Too little memory.
  table = fake::host(needed);
  fake::start(pluckApp, table);
  assert(sizeof(DECAY_NAMES) / sizeof(*DECAY_NAMES) == parameters[DECAY].maximum + 1u);
  assert(sizeof(DECAY_MILLISECONDS) / sizeof(*DECAY_MILLISECONDS) == parameters[DECAY].maximum + 1u);

  // In tune everywhere, for every voice.
  double worst = 0;
  uint32_t voice = 0;
  for (double hertz = 27.5; hertz < 4200; hertz *= std::pow(2, 5 / 19.0)) {
    voice = (voice + 1) % VOICES;
    synth.note_on(voice, pitchOf(hertz), 100);
    assert(loudest(sound(voice, hertz, 0.1)) > 4000);
    const auto note = sound(voice, hertz, 0.4);
    const double error = centsFrom(note, hertz);
    assert(std::abs(centsFrom(note, hertz * std::pow(2, 10 / 1200.0)) - error + 10) <= 1);  // It can tell.
    worst = std::max(worst, std::abs(error));
  }
  printf("worst tuning error %.1f cents\n", worst);
  assert(worst <= 3);

  // A bend moves a sounding string.
  synth.note_on(0, pitchOf(220), 100);
  sound(0, 220, 0.2);
  sound(0, 246.94, 0.1);
  assert(std::abs(centsFrom(sound(0, 246.94, 0.5), 246.94)) <= 3);

  // Voices do not disturb each other.
  for (uint32_t i = 0; i < VOICES; ++i) synth.note_on(i, pitchOf(110 * (i + 2)), 100);
  std::vector<int16_t> blocks[VOICES];
  for (int round = 0; round < 300; ++round)
    for (uint32_t i = 0; i < VOICES; ++i) {
      const auto block = sound(i, 110 * (i + 2), 65 / RATE);
      blocks[i].insert(blocks[i].end(), block.begin(), block.end());
    }
  for (uint32_t i = 0; i < VOICES; ++i) assert(std::abs(centsFrom(blocks[i], 110 * (i + 2))) <= 4);

  // Brightness and velocity both sharpen the pluck.
  const auto edgeWith = [](uint8_t brightness, uint32_t velocity) {
    settings[BRIGHTNESS] = brightness;
    double total = 0;
    for (int i = 0; i < 8; ++i) { synth.note_on(1, pitchOf(110), velocity); total += edge(sound(1, 110, 0.2), 110); }
    return total;
  };
  assert(edgeWith(7, 100) > 1.5 * edgeWith(1, 100));
  assert(edgeWith(4, 127) > 1.1 * edgeWith(4, 1));

  // Decay changes how long a note lasts, and every note ends.
  double last = 0;
  for (uint8_t decay = 0; decay <= parameters[DECAY].maximum; ++decay) {
    settings[DECAY] = decay;
    synth.note_on(2, pitchOf(110), 127);
    const double length = lengthOf(2, 110);
    assert(length > last && length < 30);
    last = length;
  }
  // Any pitch the HexBoard can ask for, and any settings, stay inside the loop.
  for (const uint32_t pitch : { 1u, 1000u, 2000000u, 0x10000000u, 0x7FFFFFFFu })
    for (uint8_t decay = 0; decay <= parameters[DECAY].maximum; ++decay) {
      settings[DECAY] = decay;
      int16_t block[64];
      synth.note_on(7, pitch, 127);
      for (int i = 0; i < 100; ++i) synth.render(7, i % 2 ? pitch : 0x7FFFFFFFu - pitch / 2, block, 64);
    }
}
