// Board test: a hard fault in a note restarts the board without the app.
#include "AppInterface.h"

namespace {
int32_t start(const HbHost*) { return 0; }
void noteOn(uint32_t, uint32_t, uint32_t) {}
uint32_t render(uint32_t, uint32_t, int16_t*, uint32_t) { __builtin_trap(); }
const HbSynth synth = { 0, nullptr, noteOn, render };
}  // namespace

HB_APP(testApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 'H', 'B', 't', 'e', 's', 't', 6 }, "Synth crash", 1, start, nullptr, nullptr, nullptr, nullptr, nullptr, &synth, {}
};
