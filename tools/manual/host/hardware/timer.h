#pragma once
#include "../pico/time.h"
struct SimulatedTimer {
  struct High { operator uint32_t() const { return static_cast<uint32_t>(simulatedClock() >> 32); } } timerawh;
  struct Low { operator uint32_t() const { return static_cast<uint32_t>(simulatedClock()); } } timerawl;
};
extern SimulatedTimer simulatedTimer;
#define timer_hw (&simulatedTimer)
