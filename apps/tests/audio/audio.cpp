// Board test: audio_block on Core 1 at the promised rate, one call at a time.
#include "AppInterface.h"

namespace {
const HbHost* host;
volatile uint32_t frameCount, overlaps;
volatile uint32_t inside;
uint32_t started, startFrames;
bool counting;

void number(char* out, uint32_t value) {
  for (int shift = 28; shift >= 0; shift -= 4) *out++ = "0123456789abcdef"[(value >> shift) & 15];
}
int32_t start(const HbHost* table) { host = table; return 0; }
void tick(uint32_t now) {
  if (!counting) { counting = true; started = now; startFrames = frameCount; return; }
  if (now - started < 500000) return;
  static char line[] = "audio frames=00000000 micros=00000000 rate=00000000 overlaps=00000000";
  const uint32_t frames = frameCount - startFrames;
  number(line + 13, frames);
  number(line + 29, now - started);
  number(line + 43, host->sample_rate);
  number(line + 61, overlaps);
  host->log(line);
  host->exit();
}
void audio(int16_t* samples, uint32_t frames) {
  static uint32_t phase;
  if (inside) overlaps = overlaps + 1;
  inside = 1;
  for (uint32_t i = 0; i < frames; ++i) {
    phase += 46444000u;  // 440 Hz square, quiet
    samples[i] = phase & 0x80000000u ? 300 : -300;
  }
  frameCount = frameCount + frames;
  inside = 0;
}
}  // namespace

HB_APP(testApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 'H', 'B', 't', 'e', 's', 't', 2 }, "Test audio", 1, start, tick, nullptr, nullptr, audio, nullptr, nullptr, {}
};
