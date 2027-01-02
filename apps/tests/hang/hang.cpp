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
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 'H', 'B', 't', 'e', 's', 't', 4 }, "Test hang", 1, start, tick, nullptr, nullptr, nullptr, core1, nullptr, {}
};
