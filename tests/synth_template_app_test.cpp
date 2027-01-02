// Plays the synth template without a HexBoard. To test your own synth app, copy this
// file to tests/my_synth_app_test.cpp, include your app instead, use the name from its
// HB_APP line, and run: python3 scripts/test_host.py my_synth
#include "../apps/synth-template/synth.cpp"
#include "support/FakeAppHost.h"
#include <cstdio>

int main() {
  const HbHost table = fake::host();
  const HbAppHeader& app = synthTemplateApp;
  const HbSynth& sound = *app.synth;
  fake::start(app, table);

  // Every voice plays, in tune.
  for (uint32_t voice = 0; voice < HB_SYNTH_VOICES; ++voice) {
    const double hertz = 110 * (voice + 1);
    sound.note_on(voice, fake::pitch(hertz), 100);
    const auto note = fake::play(sound, voice, hertz, 0.3);
    printf("%4.0f Hz: loudest sample %d, %.1f cents out of tune\n", hertz, fake::loudest(note), fake::centsFrom(note, hertz));
    assert(fake::loudest(note) > 4000);
    assert(std::abs(fake::centsFrom(note, hertz)) <= 3);
  }

  // Every setting can go from 0 to its maximum, at any pitch the HexBoard can ask for.
  for (uint32_t i = 0; i < sound.parameter_count; ++i)
    for (uint32_t value = 0; value <= sound.parameters[i].maximum; ++value) {
      fake::settings[i] = static_cast<uint8_t>(value);
      for (const uint32_t pitch : { 1u, 1000000u, 0x7FFFFFFFu }) {
        int16_t block[64];
        sound.note_on(0, pitch, 127);
        for (int repeat = 0; repeat < 20; ++repeat) sound.render(0, pitch, block, 64);
      }
    }
}
