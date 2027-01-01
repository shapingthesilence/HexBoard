#pragma once

#include <cstddef>
#include <cstdint>

// Fixed-address RAM that belongs to whatever produces sound: the wavetable
// engine's samples and tables, a sampler instrument, or an app. Reserved by
// scripts/place_engine_region.py, without which the firmware does not link.
// Startup leaves it uninitialized.
constexpr uintptr_t ENGINE_REGION_ADDRESS = 0x20000100;
#define ENGINE_REGION __attribute__((section(".hb_region,\"aw\",%nobits@")))

extern "C" uint8_t __hb_region_begin[];
extern "C" uint8_t __hb_region_end[];
inline size_t engineRegionBytes() { return static_cast<size_t>(__hb_region_end - __hb_region_begin); }
