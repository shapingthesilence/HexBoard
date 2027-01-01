#pragma once
#include "../pico/time.h"
struct SimulatedTimer {
  struct High { operator uint32_t() const { return static_cast<uint32_t>(simulatedClock() >> 32); } } timerawh;
  struct Low { operator uint32_t() const { return static_cast<uint32_t>(simulatedClock()); } } timerawl;
  uint32_t alarm[4] = {}, intr = 0, inte = 0;
};
extern SimulatedTimer simulatedTimer;
#define timer_hw (&simulatedTimer)
enum { TIMER_IRQ_0 };
inline int hardware_alarm_claim_unused(bool) { return 0; }
inline void hw_set_bits(uint32_t* target, uint32_t bits) { *target |= bits; }
