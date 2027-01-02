// The smallest useful app: a pressed key lights up and plays its note. Copy this
// folder to start your own, then change the name and the object ID at the end.
// src/firmware/engine/AppInterface.h lists everything an app can use.
#include "AppInterface.h"

namespace {

const HbHost* host;      // The firmware's functions, such as host->set_light().
volatile uint32_t step;  // Written by event() on Core 0, read by makeSound() on Core 1.

// Called once. Return 0 when ready.
int32_t start(const HbHost* firmware) {
  host = firmware;
  host->screen_clear();
  host->screen_text(34, 28, "My App", 1);
  host->screen_text(10, 122, "Hold knob: leave", 0);
  host->screen_show();
  return 0;
}

// Called all the time. Return quickly: move things on by the time that has passed.
void tick(uint32_t /*now*/) {}

// Called for each key and encoder action.
void event(const HbEvent* input) {
  if (input->type == HB_EVENT_KEY_DOWN) {
    const uint64_t pitch = host->key_pitch(input->key);  // in thousandths of a hertz
    step = static_cast<uint32_t>((pitch << 32) / (1000 * host->sample_rate));
    host->set_light(input->key, 200, 255, 255);  // hue, saturation, brightness
  } else if (input->type == HB_EVENT_KEY_UP) {
    step = 0;
    host->set_light(input->key, 0, 0, 0);
  }
}

// Called on Core 1 for every block of sound: fill it with samples, -32768 to 32767.
void makeSound(int16_t* samples, uint32_t frames) {
  static uint32_t phase;
  for (uint32_t i = 0; i < frames; ++i) {
    phase += step;
    samples[i] = step == 0 ? 0 : phase < 0x80000000u ? 6000 : -6000;  // a square wave
  }
}

}  // namespace

HB_APP(templateApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  // Your app's own random ID. Make one with: python3 -c "import os; print(', '.join(map(hex, os.urandom(16))))"
  { 0xb1, 0x6e, 0x03, 0x5d, 0x8a, 0x47, 0x4c, 0x19, 0xa2, 0xf0, 0x66, 0xdb, 0x31, 0x7c, 0x95, 0x0a },
  "My App", 1, start, tick, event, nullptr, makeSound, nullptr, nullptr, {}
};
