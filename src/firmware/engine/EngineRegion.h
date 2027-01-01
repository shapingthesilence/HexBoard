#pragma once

#include <cstddef>
#include <cstdint>

// Fixed-address RAM that belongs to whatever produces sound. It holds one of:
//   - the wavetable engine: its code and tables, then its samples
//   - a sampler instrument's recordings, from the start of the region
//   - an app, which takes the whole region
// Reserved by scripts/place_engine_region.py, without which the firmware does
// not link. Startup neither loads nor clears it.
//
// Replace the contents only while audio is paused or not yet started, and load
// an engine before the pause ends: ending it renders two blocks on Core 0. Code
// outside the wavetable engine may use WAVE_ items only while wavetableEngineLoaded
// is true; scripts/check_engine_image.py lists the places that do.
constexpr uintptr_t ENGINE_REGION_ADDRESS = 0x20000100;
#if defined(ARDUINO_ARCH_RP2040)
#define ENGINE_REGION __attribute__((section(".hb_region,\"aw\",%nobits@")))
// RAM_FUNC for code only the wavetable engine runs. Use it on the declaration too.
#define WAVE_FUNC(name) __attribute__((section(".hb_wave." #name))) name
// Initialized and zeroed data, both reset every time the engine loads.
#define WAVE_DATA __attribute__((section(".hb_wave_data")))
#define WAVE_ZEROED __attribute__((section(".hb_wave_bss,\"aw\",%nobits@")))
#else
#define ENGINE_REGION
#define WAVE_FUNC(name) name
#define WAVE_DATA
#define WAVE_ZEROED
#endif

extern "C" uint8_t __hb_region_begin[];
extern "C" uint8_t __hb_region_end[];
inline size_t engineRegionBytes() { return static_cast<size_t>(__hb_region_end - __hb_region_begin); }
