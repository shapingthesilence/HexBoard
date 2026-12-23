#pragma once
#include <cstdint>
inline void irq_set_enabled(unsigned, bool) {}
inline void irq_set_priority(unsigned, uint8_t) {}
using irq_handler_t = void (*)();
inline void irq_set_exclusive_handler(unsigned, irq_handler_t) {}
inline void irq_add_shared_handler(unsigned, irq_handler_t, uint8_t) {}
