// The smallest useful synth app: a square wave with one setting. The HexBoard plays
// the notes, applies volume, envelope, glide and vibrato, and puts the settings on its
// Synth menu. Copy this folder to start your own, then change the name and the object
// ID at the end. src/firmware/engine/AppInterface.h lists everything an app can use.
#include "AppInterface.h"

namespace {

const HbHost* host;
uint32_t phases[8];  // Where each of the eight voices is in its cycle; 2^32 is a whole one.

// Called once. Return 0 when ready.
int32_t start(const HbHost* firmware) {
  host = firmware;
  return 0;
}

// A voice starts a new note.
void noteOn(uint32_t voice, uint32_t /*pitch*/, uint32_t /*velocity*/) { phases[voice] = 0; }

// Fill in the voice's next samples, -32768 to 32767. Pitch is how far one sample is
// through a cycle. Return 0 once the note has died away by itself, else 1.
uint32_t render(uint32_t voice, uint32_t pitch, int16_t* samples, uint32_t frames) {
  // The first setting, 0 to 8: how much of the cycle is high, from half down to a tenth.
  const uint32_t high = 0x80000000u - host->parameters[0] * 0x0CCCCCCCu;
  uint32_t phase = phases[voice];
  for (uint32_t i = 0; i < frames; ++i) {
    samples[i] = phase < high ? 16000 : -16000;
    phase += pitch;
  }
  phases[voice] = phase;
  return 1;
}

const HbParameter parameters[] = {
  // name, highest setting, first setting, 0, the settings' names or nullptr for numbers
  { "Width", 8, 0, 0, nullptr },
};
const HbSynth synth = { sizeof(parameters) / sizeof(parameters[0]), parameters, noteOn, render };

}  // namespace

HB_APP(synthTemplateApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  // Your app's own random ID. Make one with: python3 -c "import os; print(', '.join(map(hex, os.urandom(16))))"
  { 0x4f, 0xd2, 0x88, 0x1b, 0x60, 0xe9, 0x45, 0x37, 0x9c, 0x0e, 0xb5, 0x23, 0xfa, 0x71, 0x16, 0xcd },
  "My Synth", 1, start, nullptr, nullptr, nullptr, nullptr, nullptr, &synth, {}
};
