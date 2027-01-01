#!/usr/bin/env python3
"""Reserve the engine region at a fixed address at the bottom of RAM.

The region holds the wavetable engine, a sampler instrument's recordings, or an
app. The address must not move between firmware builds, because installed apps
are linked for it, so the region comes before all other firmware data.

The wavetable engine's code and initialized tables run at the region's start from
a copy in flash, followed by its zeroed tables and its samples. Startup code
neither loads nor clears any of it; the firmware does both when an engine loads.

Run as a pre-link hook on the generated linker script; see the Makefile.
"""
import re
import sys
from pathlib import Path

ANCHOR = "    .data : {\n"
CODEC = Path(__file__).resolve().parent.parent / "src/firmware/synth/CompactSamplerCodec.h"
REGION = """    .hb_wave (ORIGIN(RAM) + 0x100) : {
        __hb_region_begin = .;
        __hb_wave_begin = .;
        samplerRecordings = .;
        *(.hb_wave .hb_wave.*)
        . = ALIGN(4);
        *(.hb_wave_data)
        . = ALIGN(16);
        __hb_wave_end = .;
    } > RAM AT> FLASH
    __hb_wave_load = LOADADDR(.hb_wave);
    .hb_region (NOLOAD) : {
        *(.hb_wave_bss)
        . = ALIGN(16);
        __hb_wave_bss_end = .;
        KEEP(*(.hb_region))
        . = ALIGN(16);
        __hb_region_end = .;
    } > RAM
    ASSERT(ADDR(.ram_vector_table) + SIZEOF(.ram_vector_table) <= __hb_region_begin, "The vector table overlaps the engine region")
    ASSERT(ADDR(.hb_region) == __hb_wave_end, "The engine region is not contiguous")
    ASSERT(LOADADDR(.hb_wave) % 4 == 0, "The wavetable engine is not word aligned in flash")
    ASSERT(__hb_region_end - __hb_region_begin >= SAMPLE_BYTES, "The engine region is smaller than the sampler's kPcmBytes")

"""


def main() -> int:
    path = Path(sys.argv[1])
    text = path.read_text()
    sample_bytes = re.search(r"kPcmBytes = (\d+);", CODEC.read_text())[1]
    region = REGION.replace("SAMPLE_BYTES", sample_bytes)
    if region in text:
        return 0
    if text.count(ANCHOR) != 1 or ".hb_region" in text:
        print(f"{path}: expected one .data section and no engine region; the core's linker script changed", file=sys.stderr)
        return 1
    path.write_text(text.replace(ANCHOR, region + ANCHOR))
    return 0


if __name__ == "__main__":
    sys.exit(main())
