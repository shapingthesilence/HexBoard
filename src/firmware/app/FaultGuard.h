#pragma once

#include <stdint.h>

// A hard fault on either core records where it happened and reboots, instead
// of leaving the board hung with stuck notes until its power is cycled. The
// record survives the reboot in the watchdog scratch registers. After three
// faults in a row without reaching stable play the next one leaves the board
// in its USB bootloader instead of rebooting again.
namespace FaultGuard {
struct Record {
  bool valid = false;
  bool app = false;  // an app was running
  uint8_t core = 0;
  uint8_t service = 0;  // LoopStats::Service + 1 when core 0 was in one, else 0
  uint8_t repeats = 0;  // consecutive faulting runs, this one included
  uint32_t pc = 0, lr = 0, sp = 0;  // pc and lr are zero when no frame was readable
};

// The core-0 loop service now running (LoopStats::Service + 1), or 0.
extern volatile uint8_t service;
// Set while an app runs. Somebody chose it on the board and a restart does not
// start it again, so its faults never count towards stopping in the bootloader.
extern volatile bool appRunning;

void arm();          // First call in setup: takes the previous run's record.
void markHealthy();  // Play has been stable: the next fault counts as the first.
const Record& previous();

// Fills the unused part of the calling core's stack so stackFree() can report
// the least headroom that core has had. Call once per core, early in setup.
void paintStack();
// Bytes of a core's stack never used since paintStack(), and the stack's size.
// False when that core's stack was not where the linker script puts it.
bool stackFree(unsigned core, uint32_t& freeBytes, uint32_t& sizeBytes);
}  // namespace FaultGuard
