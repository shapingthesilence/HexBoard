#pragma once

#include <stdint.h>
#include <hardware/timer.h>
#include "FaultGuard.h"

// Timing for each group of core-0 loop work, in microseconds. Measuring is off
// until the HBSYS? serial command asks for it; naming the running service for
// the fault record is always on.
namespace LoopStats {
enum Service : uint8_t {
  UsbMidi, Display, Debug, Transfer, Envelopes, Scan, Sequencer, Performance,
  MidiIn, Leds, Rotary, Menu, Overlays, AutoSave, App, ServiceCount
};
const char* serviceName(uint8_t service);

struct Window {
  uint32_t calls = 0, maximum = 0;
  uint64_t total = 0;
  void add(uint32_t elapsed) {
    ++calls;
    total += elapsed;
    if (elapsed > maximum) maximum = elapsed;
  }
  uint32_t mean() const { return calls ? static_cast<uint32_t>(total / calls) : 0; }
};

extern bool measuring;
extern Window services[ServiceCount];
extern Window passes;  // whole loop passes

void setMeasuring(bool on);  // Also clears the windows.
void reset();

// Times the enclosing block as one service.
class Scope {
 public:
  explicit Scope(Service service) : service_(service), outer_(FaultGuard::service) {
    FaultGuard::service = static_cast<uint8_t>(service + 1);
    if (measuring) {
      timed_ = true;
      start_ = time_us_32();
    }
  }
  ~Scope() {
    // A block that turned timing on itself has no start to measure from.
    if (timed_ && measuring) services[service_].add(time_us_32() - start_);
    FaultGuard::service = outer_;
  }
  Scope(const Scope&) = delete;
  Scope& operator=(const Scope&) = delete;

 private:
  Service service_;
  uint8_t outer_;
  uint32_t start_ = 0;
  bool timed_ = false;
};
}  // namespace LoopStats
