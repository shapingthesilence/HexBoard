#pragma once
#include <cstdint>
// The audio outputs. The simulator is silent.
inline void pwm_set_chan_level(unsigned, unsigned, uint16_t) {}
inline void pwm_set_wrap(unsigned, uint16_t) {}
inline void pwm_set_phase_correct(unsigned, bool) {}
inline void pwm_set_enabled(unsigned, bool) {}
inline void pwm_set_clkdiv(unsigned, float) {}
inline unsigned pwm_get_dreq(unsigned) { return 0; }
