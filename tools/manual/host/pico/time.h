#pragma once
#include <cstdint>
// The simulator's clock in microseconds. Reading it gives the simulated audio
// core a turn and moves time on by one, so a wait with a timeout always ends.
uint64_t simulatedClock();
using absolute_time_t = uint64_t;
// Core 0 calls this while it waits for the audio core, which the simulator does not run.
void simulatedOtherCore();
inline void tight_loop_contents() { simulatedOtherCore(); }
inline uint64_t time_us_64() { return simulatedClock(); }
inline uint32_t time_us_32() { return static_cast<uint32_t>(simulatedClock()); }
inline absolute_time_t get_absolute_time() { return simulatedClock(); }
inline uint64_t to_us_since_boot(absolute_time_t time) { return time; }
inline uint32_t to_ms_since_boot(absolute_time_t time) { return static_cast<uint32_t>(time / 1000); }
inline void busy_wait_us_32(uint32_t) {}
inline void busy_wait_us(uint64_t) {}
inline void sleep_us(uint64_t) {}
inline void sleep_ms(uint32_t) {}
