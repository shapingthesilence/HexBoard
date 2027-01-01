#!/usr/bin/env python3
"""Report static RAM by subsystem from the linker map, and enforce a heap floor.

    check_ram.py build/HexBoard.ino.map --min-heap 40300 --json build/ram.json

The heap is what the firmware has left for transfers, menus and libraries. A
change that makes it smaller must be deliberate, so a build below the floor fails.
"""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import sys

RAM_START, RAM_END = 0x20000000, 0x20040000
INPUT = re.compile(r"^ (\S+)\s*\n?\s+0x0*([0-9a-f]+)\s+0x([0-9a-f]+)\s+(\S.*)$", re.M)


def owner(source):
    match = re.search(r"src/firmware/(\w+)/([\w.]+?)\.cpp\.o", source)
    return (match.group(1), f"{match.group(1)}/{match.group(2)}") if match else ("libraries", "libraries")


def symbol(text, name):
    match = re.search(rf"^\s+0x0*([0-9a-f]+)\s+{re.escape(name)} = ", text, re.M)
    if not match:
        raise ValueError(f"{name} is missing from the map")
    return int(match.group(1), 16)


def measure(text):
    text = text[text.index("Linker script and memory map"):]
    heap_start, heap_end = symbol(text, "__end__"), symbol(text, "__HeapLimit")
    subsystems, files = defaultdict(Counter), Counter()
    for section, address, size, source in INPUT.findall(text):
        address, size = int(address, 16), int(size, 16)
        # Discarded sections are listed at address zero; the heap is not static.
        if not size or not RAM_START <= address < heap_start:
            continue
        kind = "zeroed" if section.startswith((".bss", ".hb_region", ".hb_wave_bss", "COMMON")) else \
               "code" if "time_critical" in section or section.startswith(".hb_wave.") or section.startswith(".text") else "data"
        group, name = owner(source)
        subsystems[group][kind] += size
        files[name] += size
    return {"heap": heap_end - heap_start, "static": heap_start - RAM_START,
            "subsystems": {name: {**kinds, "total": sum(kinds.values())} for name, kinds in subsystems.items()},
            "files": dict(files.most_common())}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("map", type=Path)
    parser.add_argument("--min-heap", type=int, default=0)
    parser.add_argument("--json", type=Path)
    args = parser.parse_args()
    result = measure(args.map.read_text(errors="replace"))
    for name, kinds in sorted(result["subsystems"].items(), key=lambda item: -item[1]["total"]):
        print(f"{kinds['total']:7d}  {name:10s} zeroed {kinds.get('zeroed', 0):6d}  "
              f"code {kinds.get('code', 0):6d}  data {kinds.get('data', 0):6d}")
    print(f"static {result['static']}  heap {result['heap']}  floor {args.min_heap}")
    if args.json:
        args.json.write_text(json.dumps(result, indent=2) + "\n")
    if result["heap"] < args.min_heap:
        print(f"error: heap is {args.min_heap - result['heap']} bytes below the floor", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
