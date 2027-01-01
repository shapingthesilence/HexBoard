#pragma once
#include <cstdint>
uint8_t simulatedPin(uint8_t pin);
inline bool gpio_get(unsigned pin) { return simulatedPin(static_cast<uint8_t>(pin)) != 0; }
inline void gpio_put(unsigned, bool) {}
inline void gpio_init(unsigned) {}
inline void gpio_set_dir(unsigned, bool) {}
inline void gpio_set_function(unsigned, unsigned) {}
inline void gpio_pull_up(unsigned) {}
inline void gpio_disable_pulls(unsigned) {}
constexpr unsigned GPIO_FUNC_PWM = 4, GPIO_FUNC_SIO = 5, GPIO_FUNC_PIO0 = 6, GPIO_FUNC_PIO1 = 7, GPIO_OUT = 1, GPIO_IN = 0;
