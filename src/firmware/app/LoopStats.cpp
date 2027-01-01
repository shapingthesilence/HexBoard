#include "LoopStats.h"

namespace LoopStats {
bool measuring = false;
Window services[ServiceCount];
Window passes;

const char* serviceName(uint8_t service) {
  static const char* const names[ServiceCount] = {
    "usb midi", "display", "debug", "transfer", "envelopes", "scan", "sequencer", "performance",
    "midi in", "leds", "rotary", "menu", "overlays", "auto-save", "app"
  };
  return service < ServiceCount ? names[service] : "none";
}

void reset() {
  for (Window& window : services) window = Window{};
  passes = Window{};
}

void setMeasuring(bool on) {
  measuring = on;
  reset();
}
}  // namespace LoopStats
