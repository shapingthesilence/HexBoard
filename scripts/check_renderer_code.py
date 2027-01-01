#!/usr/bin/env python3
"""Compare the RAM code of two firmware builds, ignoring only addresses.

    check_renderer_code.py before.elf after.elf

Use it for a change that should move data or code without altering the audio
renderer. Lists RAM functions whose instructions differ, appeared or vanished;
exits 1 if any do. Pass the names of functions meant to change with --expect.
Matching code can still run at a different speed after moving between RAM banks:
measure with test_synth_performance.py as well.
"""
import argparse
from pathlib import Path
import re
import subprocess
import sys


def objdump():
    for root in (Path.home() / "Library/Arduino15", Path.home() / ".arduino15"):
        found = sorted(root.glob("packages/rp2040/tools/pqt-gcc/*/bin/arm-none-eabi-objdump"))
        if found:
            return str(found[-1])
    return "arm-none-eabi-objdump"


def functions(elf):
    symbols = subprocess.run([objdump(), "-t", "-C", str(elf)], capture_output=True, text=True, check=True).stdout
    # Flag column "F" marks functions; RAM data shares the same output section.
    code_names = {match[1] for line in symbols.splitlines()
                  if (match := re.match(r"^2[0-9a-f]{7} .{5} F \S+\s+[0-9a-f]+ (?:\.hidden )?(.*)$", line)
                      or re.match(r"^2[0-9a-f]{7} .{6}F \S+\s+[0-9a-f]+ (?:\.hidden )?(.*)$", line))}
    text = subprocess.run([objdump(), "-d", "-C", "--section=.data", "--section=.hb_wave", "--no-show-raw-insn", str(elf)],
                          capture_output=True, text=True, check=True).stdout
    result, name = {}, None
    for line in text.splitlines():
        if match := re.match(r"^[0-9a-f]{8} <(.*)>:$", line):
            name = match[1]
            result[name] = []
        elif name and (match := re.match(r"^\s*[0-9a-f]+:\s+(.*)$", line)):
            code = re.sub(r"\s*@.*$", "", match[1]).strip()
            code = re.sub(r"\b[0-9a-f]{4,8} <", "<", code)   # branch targets keep their symbol
            if code.startswith(".word"):
                value = int(code.split()[1], 16)
                # Addresses may move; other literals are part of the code.
                code = ".word address" if value >> 24 in (0x10, 0x20) else code
            result[name].append(code)
    result = {name: code for name, code in result.items() if name in code_names}
    for name, code in result.items():
        # ROM and flash thunks hold their target as data the disassembler misreads.
        if any(re.match(r"mov\s+ip, pc", line) for line in code):
            result[name] = [line for line in code if not line.startswith(".word")]
    if not result:
        sys.exit(f"{elf}: found no functions in RAM")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--expect", nargs="*", default=[], help="Text in the names of functions meant to change")
    args = parser.parse_args()
    before, after = functions(args.before), functions(args.after)
    unexpected = 0
    for name in sorted(before.keys() | after.keys()):
        if before.get(name) == after.get(name):
            continue
        what = "new" if name not in before else "gone" if name not in after else \
               f"changed ({len(before[name])} -> {len(after[name])} lines)"
        expected = any(text in name for text in args.expect)
        unexpected += not expected
        print(f"{'expected  ' if expected else 'UNEXPECTED'} {what}: {name}")
    print(f"{len(before)} RAM functions compared, {unexpected} unexpected differences")
    return 1 if unexpected else 0


if __name__ == "__main__":
    sys.exit(main())
