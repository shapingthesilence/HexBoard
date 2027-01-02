// Plays the Echo app against a stand-in for the firmware's host table.
#include "../apps/echo/echo.cpp"
#include "support/FakeAppHost.h"
#include <algorithm>

namespace {
using fake::brightness;
using fake::now;
using fake::shown;

// The pad that is lit, or PADS. Every key of the pad must agree.
uint32_t litNow() {
  uint32_t lit = PADS;
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) if (brightness[key] == 255) lit = padOfKey[key];
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) assert((brightness[key] == 255) == (lit < PADS && padOfKey[key] == lit));
  return lit;
}

void run(uint32_t micros) { for (uint32_t i = 0; i < micros; i += 1000) { now += 1000; echoApp.tick(now); } }
void key(uint32_t pad, uint32_t finger, uint8_t type) {
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) if (padOfKey[key] == pad && finger-- == 0) {
    const HbEvent event = { sizeof(HbEvent), type, static_cast<uint8_t>(key), 0, now };
    echoApp.event(&event);
    return;
  }
  assert(false);
}

// A hand of `fingers` keys: they land over 60 ms, and the first lifts early.
void press(uint32_t pad, uint32_t fingers = 1) {
  for (uint32_t finger = 0; finger < fingers; ++finger) {
    key(pad, finger, HB_EVENT_KEY_DOWN);
    if (finger == 0 && fingers > 2) { now += 10000; key(pad, 0, HB_EVENT_KEY_UP); }
    if (fingers > 1) now += 50000 / fingers;
  }
  for (uint32_t finger = fingers > 2; finger < fingers; ++finger) key(pad, finger, HB_EVENT_KEY_UP);
}

// Watches the lights until it is the player's turn.
std::vector<uint32_t> watch() {
  std::vector<uint32_t> steps;
  uint32_t last = litNow();  // The last key pressed may still be lit.
  for (uint32_t i = 0; i < 60000 && shown.find("Your turn") == std::string::npos; ++i) {
    run(1000);
    const uint32_t lit = litNow();
    if (lit != PADS && last == PADS) steps.push_back(lit);
    last = lit;
  }
  assert(shown.find("Your turn") != std::string::npos);
  return steps;
}
}  // namespace

int main() {
  const HbHost table = fake::host();
  assert(echoApp.start(&table) == 0);
  for (uint32_t pad = 0; pad < PADS; ++pad) {
    uint32_t keys = 0;
    for (uint8_t value : padOfKey) keys += value == pad;
    assert(keys >= 15);
  }

  std::vector<uint32_t> previous;
  for (uint32_t round = 1; round <= LONGEST; ++round) {
    const auto steps = watch();
    assert(steps.size() == round);
    assert(std::equal(previous.begin(), previous.end(), steps.begin()));  // It grows; it never changes.
    for (uint32_t pad : steps) { press(pad, 1 + round % 5); run(150000); }
    previous = steps;
  }
  assert(shown.find("You won") != std::string::npos && shown.find("Best 99") != std::string::npos);
  assert(shown.find("Missed") == std::string::npos);
  const HbEvent knob = { sizeof(HbEvent), HB_EVENT_BUTTON_UP, 0, 0, now };
  echoApp.event(&knob);

  // A miss ends the game and keeps the best round; the knob starts again.
  const auto steps = watch();
  press((steps[0] + 1) % PADS);
  assert(shown.find("Missed") != std::string::npos && shown.find("Best 99") != std::string::npos);
  press(steps[0]);
  assert(shown.find("Missed") != std::string::npos);
  echoApp.event(&knob);
  assert(watch().size() == 1);

  // Sound: a tone near the right pitch that fades out.
  int16_t samples[64];
  {
    playTone(440000);
    uint32_t crossings = 0;
    int32_t loudest = 0, before = 0;
    for (uint32_t block = 0; block < 318; ++block) {  // half a second
      echoApp.audio_block(samples, 64);
      for (int16_t sample : samples) {
        crossings += before < 0 && sample >= 0;
        loudest = std::max<int32_t>(loudest, std::abs(sample));
        before = sample;
      }
    }
    assert(crossings >= 218 && crossings <= 222);
    assert(loudest > 15000 && loudest <= 20000);
    for (uint32_t block = 0; block < 3000; ++block) echoApp.audio_block(samples, 64);
    for (int16_t sample : samples) assert(sample == 0);

    // A note that cuts off another does not jump.
    before = 0;
    for (uint32_t block = 0; block < 400; ++block) {
      if (block % 80 == 0) playTone(block % 160 ? MISS_MILLIHERTZ : 440000);
      echoApp.audio_block(samples, 64);
      for (int16_t sample : samples) {
        assert(std::abs(sample - before) < 2200);
        before = sample;
      }
    }
  }
}
