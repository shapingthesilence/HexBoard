// Board test: Core 1 never returns, so the firmware has to restart the board.
#include "AppInterface.h"

namespace {
const HbHost* host;
uint32_t started;
int32_t start(const HbHost* table) { host = table; started = host->time_us(); return 0; }
void tick(uint32_t now) { if (now - started >= 200000) host->exit(); }
void core1() { while (true) {} }
}  // namespace

HB_APP(testApp) = {
  HB_APP_INTERFACE,
  .object_id = { 'H', 'B', 't', 'e', 's', 't', 4 },
  .name = "Test hang",
  .app_version = 1,
  .start = start,
  .tick = tick,
  .core1_run = core1,
};
