// Board test: a note that never returns restarts the board without the app.
#include "AppInterface.h"

namespace {
int32_t start(const HbHost*) { return 0; }
void noteOn(uint32_t, uint32_t, uint32_t) {}
uint32_t render(uint32_t, uint32_t, int16_t*, uint32_t) { while (true) {} }
const HbSynth synth = { 0, nullptr, noteOn, render };
}  // namespace

HB_APP(testApp) = {
  HB_APP_INTERFACE,
  .object_id = { 'H', 'B', 't', 'e', 's', 't', 7 },
  .name = "Synth hang",
  .app_version = 1,
  .start = start,
  .synth = &synth,
};
