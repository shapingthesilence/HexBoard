#pragma once
#include <cstdint>
// The key matrix as the scan reads it: selecting a row, then reading the columns.
void simulatedMatrixSelect(uint32_t mask, bool set);
uint32_t simulatedMatrixRead();
struct SimulatedSio {
  struct Set { void operator=(uint32_t mask) { simulatedMatrixSelect(mask, true); } } gpio_set;
  struct Clear { void operator=(uint32_t mask) { simulatedMatrixSelect(mask, false); } } gpio_clr;
  struct In { operator uint32_t() const { return simulatedMatrixRead(); } } gpio_in;
  uint32_t cpuid = 0;
};
extern SimulatedSio simulatedSio;
#define sio_hw (&simulatedSio)
