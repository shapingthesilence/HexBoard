// Board test: both cores use the whole free region at once; Core 1 is exclusive.
#include "AppInterface.h"

namespace {
const HbHost* host;
uint32_t* words;
uint32_t half;
volatile uint32_t core1Passes, core1Errors;
uint32_t passes, errors, started;

uint32_t check(uint32_t* at, uint32_t count, uint32_t seed) {
  uint32_t wrong = 0;
  for (uint32_t i = 0; i < count; ++i) at[i] = seed + i * 2654435761u;
  for (uint32_t i = 0; i < count; ++i) wrong += at[i] != seed + i * 2654435761u;
  return wrong;
}
void number(char* out, uint32_t value) {
  for (int shift = 28; shift >= 0; shift -= 4) *out++ = "0123456789abcdef"[(value >> shift) & 15];
}
int32_t start(const HbHost* table) {
  host = table;
  words = static_cast<uint32_t*>(host->memory);
  half = host->memory_bytes / 8;
  for (uint32_t i = 0; i < half * 2; ++i) errors += words[i] != 0;
  started = host->time_us();
  return 0;
}
void tick(uint32_t now) {
  errors += check(words, half, ++passes);
  if (now - started >= 300000) host->exit();
}
void core1() {
  while (!host->stop_requested()) {
    core1Errors = core1Errors + check(words + half, half, 0x80000000u + core1Passes);
    core1Passes = core1Passes + 1;
  }
}
void stop() {
  static char line[] = "core1 bytes=00000000 passes=00000000 core1_passes=00000000 errors=00000000";
  number(line + 12, host->memory_bytes);
  number(line + 28, passes);
  number(line + 50, core1Passes);
  number(line + 66, errors + core1Errors);
  host->log(line);
}
}  // namespace

HB_APP(testApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 'H', 'B', 't', 'e', 's', 't', 1 }, "Test core1", 1, start, tick, nullptr, stop, nullptr, core1, nullptr, {}
};
