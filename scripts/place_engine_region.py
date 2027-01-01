#!/usr/bin/env python3
"""Reserve the engine region at a fixed address at the bottom of RAM.

The loaded sound engine keeps its samples and tables here, and an app takes the
whole region when it replaces the engine. The address must not move between
firmware builds, because installed apps are linked for it, so the region comes
before all other firmware data. Startup code neither loads nor clears it: its
owner must initialize everything it uses.

Run as a pre-link hook on the generated linker script; see the Makefile.
"""
import sys
from pathlib import Path

ANCHOR = "    .data : {\n"
REGION = """    .hb_region (ORIGIN(RAM) + 0x100) (NOLOAD) : {
        __hb_region_begin = .;
        KEEP(*(.hb_region .hb_region.*))
        . = ALIGN(16);
        __hb_region_end = .;
    } > RAM
    ASSERT(ADDR(.ram_vector_table) + SIZEOF(.ram_vector_table) <= __hb_region_begin, "The vector table overlaps the engine region")

"""


def main() -> int:
    path = Path(sys.argv[1])
    text = path.read_text()
    if REGION in text:
        return 0
    if text.count(ANCHOR) != 1:
        print(f"{path}: expected one .data section; the core's linker script changed", file=sys.stderr)
        return 1
    path.write_text(text.replace(ANCHOR, REGION + ANCHOR))
    return 0


if __name__ == "__main__":
    sys.exit(main())
