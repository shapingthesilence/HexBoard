#!/usr/bin/env python3
"""Compile HexBoard apps.

    python3 scripts/build_app.py my-app

writes build/apps/my-app.hbapp, which HexBoard Sync installs. Each app is a folder
of C and C++ files that define one HbAppHeader (see
src/firmware/engine/AppInterface.h). It is linked on its own at the engine
region's fixed address, never against the firmware. With --embed this also writes
BuiltinApps.h, which holds every image, for the firmware build.
"""
import argparse
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

ROOT = Path(__file__).resolve().parent.parent
BASE = 0x20000100
HEADER = struct.Struct("<IHHIIIIII16s32sI7I28s")
FLAGS = ["-mcpu=cortex-m0plus", "-mthumb", "-Os", "-ffunction-sections", "-fdata-sections",
         "-fno-common", "-g", "-fstack-usage", "-Wall", "-Wextra", "-Werror", "-Wno-missing-field-initializers",
         "-Wno-error=unused-variable", "-Wno-error=unused-but-set-variable",
         "-Wno-error=unused-function", "-Wno-error=unused-parameter", "-I", "src/firmware/engine"]
REGION_BYTES = 81920
# The templates' own IDs. Apps with the same ID replace each other.
TEMPLATES = {"template": bytes.fromhex("b16e035d8a474c19a2f066db317c950a"),
             "synth-template": bytes.fromhex("4fd2881b60e945379c0eb523fa7116cd")}
CXX_FLAGS = ["-std=gnu++17", "-fno-exceptions", "-fno-rtti", "-fno-threadsafe-statics", "-fno-use-cxa-atexit"]


def find_compiler():
    """The newest that the Arduino RP2040 core installed, as the firmware build uses, else the one on PATH."""
    home = Path.home()
    roots = [home / "Library/Arduino15", home / ".arduino15", Path(os.environ.get("LOCALAPPDATA", home)) / "Arduino15"]
    found = [path for root in roots
             for path in root.glob("packages/rp2040/tools/pqt-gcc/*/bin/arm-none-eabi-g++*") if path.suffix in ("", ".exe")]
    newest = max(found, key=lambda path: [int(part) for part in re.findall(r"\d+", path.parts[-3])[:3]], default=None)
    compiler = newest or shutil.which("arm-none-eabi-g++")
    if not compiler:
        raise SystemExit("No arm-none-eabi-g++ found. Install the Arduino RP2040 core (see README.md), or pass --compiler.")
    return Path(compiler)


def text_problem(image, at, capacity):
    """Why the board cannot show this text, or None."""
    text, end, _ = image[at:at + capacity].partition(b"\0")
    if not text:
        return "is empty"
    if not end:
        return f"is longer than {capacity - 1} characters"
    if any(byte < 0x20 or byte > 0x7E for byte in text):
        return "has characters other than plain ASCII"
    return None


def problem(image):
    """What the board would refuse about a linked image, or None. AppImage.h decides there; keep them alike."""
    def address(at):
        return struct.unpack_from("<I", image, at)[0]

    def data(pointer, size, align):
        at = pointer - BASE
        return at if pointer % align == 0 and HEADER.size <= at <= len(image) - size else None

    def is_code(pointer):
        return pointer & 1 and HEADER.size <= (pointer & ~1) - BASE < len(image)

    wrong = text_problem(image, 48, 32)
    if wrong:
        return f"the app's .name {wrong}"
    if any(image[112:HEADER.size]):
        return "the header's .reserved must be 0"
    names = ("start", "tick", "event", "stop", "audio_block", "core1_run")
    entries = dict(zip(names, struct.unpack_from("<6I", image, 84)))
    synth = address(108)
    if synth:
        extra = [f".{name}" for name in names[1:] if entries[name]]
        if extra:
            return f"a synth app has .start and .synth, and no {' or '.join(extra)}"
    elif not entries["tick"]:
        return "a full-screen app needs .tick, and a synth app needs .synth, in its header"
    if not entries["start"]:
        return "the header needs .start"
    for name, entry in entries.items():
        if entry and not is_code(entry):
            return f".{name} is not one of the app's functions"
    if entries["audio_block"] and entries["core1_run"]:
        return "an app can have .audio_block or .core1_run, not both"
    if not synth:
        return None

    at = data(synth, 16, 4)
    if at is None:
        return ".synth is not in the image; make the HbSynth const"
    count, table, note_on, render = struct.unpack_from("<4I", image, at)
    if not is_code(note_on) or not is_code(render):
        return "the HbSynth needs both note_on and render"
    if count > 16:
        return f"{count} settings, and a synth app can have 16"
    table = data(table, count * 20, 4) if count else 0
    if table is None:
        return "the settings are not in the image; make the HbParameter list const"
    for index in range(count):
        at = table + index * 20
        name = image[at:at + 12].split(b"\0")[0].decode("ascii", "replace")
        setting = f'setting {index + 1}, "{name}"'
        wrong = text_problem(image, at, 12)
        if wrong:
            return f"{setting}: its name {wrong}"
        maximum, initial, reserved, choices = struct.unpack_from("<BBHI", image, at + 12)
        if not 1 <= maximum <= 100:
            return f"{setting}: its maximum is {maximum}, and must be 1 to 100"
        if initial > maximum:
            return f"{setting}: its first value is {initial}, above its maximum of {maximum}"
        if reserved:
            return f"{setting}: the number after its first value must be 0"
        if not choices:
            continue
        labels = data(choices, (maximum + 1) * 4, 4)
        pointers = struct.unpack_from(f"<{maximum + 1}I", image, labels) if labels else ()
        for choice in range(maximum + 1):
            at = data(pointers[choice], 1, 1) if labels else None
            if at is None:
                return f"{setting}: needs {maximum + 1} names in the image, one for each value from 0 to {maximum}"
            wrong = text_problem(image, at, 8)
            if wrong:
                return f"{setting}: the name of value {choice} {wrong}"
    return None


def stack_problem(reports, synth):
    """The first function with more on the stack than it may have, or None."""
    for report in reports:
        for line in report.read_text().splitlines():
            place, size, kind = line.rsplit("\t", 2)
            source, _, _, function = (place.split(":", 3) + [place])[:4]
            if kind == "dynamic":
                return (f"{source}: {function} has an array whose size is not a constant, or uses alloca. "
                        "Give it a fixed size, or use the memory in HbHost")
            # In C the report has only the name. In C++ a start() is known by what it receives.
            starts = function == "start" or function.endswith("(const HbHost*)")
            limit = 1024 if not synth else 512 if starts else 256
            if int(size) > limit:
                return (f"{source}: {function} keeps {size} bytes on the stack, and may keep {limit}. "
                        "Use static or the memory in HbHost")
    return None


def finish(image, zero_bytes):
    """Fill in the header's sizes and checksums."""
    fields = list(HEADER.unpack_from(image))
    fields[3:9] = [HEADER.size, len(image), zero_bytes, BASE, zlib.crc32(image[HEADER.size:]), 0]
    fields[8] = zlib.crc32(HEADER.pack(*fields))
    return HEADER.pack(*fields) + image[HEADER.size:]


def explain_link_failure(folder, tool, objects, messages):
    """The linker names the C library's internals, not the call in the app that needs them."""
    overflow = [int(size) for size in re.findall(r"overflowed by (\d+) bytes", messages)]
    if overflow:
        raise SystemExit(f"{folder}: {max(overflow):,} bytes too large. Code, data and zeroed data may take "
                         f"{REGION_BYTES:,} bytes together; large buffers can go in the memory in HbHost.")
    if "global constructors" in messages:
        for item in objects:
            if ".init_array" in subprocess.check_output([tool + "objdump", "-h", str(item)], text=True):
                raise SystemExit(f"{folder}: {item.name[len(folder.name) + 1:-2]} has a global or static variable that needs code to "
                                 "set it up.\nGive it a constant value, or set it in start().")
    used = set()
    for line in subprocess.check_output([tool + "nm", "-C", "-u", *map(str, objects)], text=True).splitlines():
        name = line.split("U ", 1)[-1].strip()
        if re.fullmatch(r"v?[sf]?n?i?printf|s?scanf|puts|putchar|malloc|calloc|realloc|free|f(open|close|read|write)"
                        r"|operator (new|delete).*|std::.*|__assert_func|strto[dfl]\w*|ato[filn]\w*|rand|time|exit|abort", name):
            used.add("assert" if name == "__assert_func" else "std::string" if "basic_string" in name else name.split("(")[0])
    used = {name for name in used if not name.startswith("std::__throw")} or used
    if "undefined reference" in messages and used:
        raise SystemExit(f"{folder}: an app cannot use {', '.join(sorted(used))}.\n"
                         "There is no operating system, printf or memory allocation: use the functions in "
                         "AppInterface.h and\nthe memory in HbHost. apps/echo/echo.cpp shows how to write a number.")
    sys.stderr.write(messages)
    raise SystemExit(f"{folder}: not built; the linker's messages are above")


def build(folder, compiler, work):
    sources = sorted(path for path in folder.iterdir() if path.suffix in (".c", ".cpp"))
    if not sources:
        raise SystemExit(f"{folder}: no C or C++ files")
    tool = re.sub(r"g\+\+(\.exe)?$", "", str(compiler))
    objects = []
    for source in sources:
        objects.append(work / f"{folder.name}-{source.name}.o")
        language = CXX_FLAGS if source.suffix == ".cpp" else ["-std=gnu11"]
        driver = str(compiler) if source.suffix == ".cpp" else tool + "gcc"
        # Relative to the repository, so the image does not depend on where it is.
        name = source.relative_to(ROOT) if source.is_relative_to(ROOT) else source
        subprocess.run([driver, *FLAGS, *language, "-c", str(name), "-o", str(objects[-1])], check=True, cwd=ROOT)
    elf, binary = work / f"{folder.name}.elf", work / f"{folder.name}.bin"
    link = subprocess.run([str(compiler), "-mcpu=cortex-m0plus", "-mthumb", "-nostdlib", "-Wl,--gc-sections",
                           "-Wl,--no-warn-rwx-segments", f"-Wl,-T,{ROOT / 'scripts/app.ld'}", *map(str, objects),
                           "-lm", "-lc", "-lgcc", "-o", str(elf)], stderr=subprocess.PIPE, text=True)
    if link.returncode:
        explain_link_failure(folder, tool, objects, link.stderr)
    subprocess.run([tool + "objcopy", "-O", "binary", str(elf), str(binary)], check=True)
    symbols = {}
    for line in subprocess.check_output([tool + "nm", str(elf)], text=True).splitlines():
        value, _, name = line.split()[-3:] if len(line.split()) > 2 else ("0", "", "")
        symbols[name] = int(value, 16)
    listing = subprocess.check_output([tool + "objdump", "-h", "-w", str(elf)], text=True)
    for index, name, size, *flags in (line.split() for line in listing.splitlines() if re.match(r" *\d+ ", line)):
        if "ALLOC," in " ".join(flags) + "," and int(size, 16) and name not in (".image", ".zero"):
            raise SystemExit(f"{folder}: section {name} has no place in scripts/app.ld")
    image = binary.read_bytes()
    headers = (symbols["__hb_header_end"] - BASE) // HEADER.size
    if headers != 1 or symbols["__hb_image_end"] != BASE + len(image):
        raise SystemExit(f"{folder}: {headers or 'no'} HB_APP headers in its {len(sources)} .c and .cpp files, and an app has one")
    fields = HEADER.unpack_from(image)
    wrong = problem(image) or stack_problem([item.with_suffix(".su") for item in objects], fields[18])
    if wrong:
        raise SystemExit(f"{folder}: {wrong}")
    if not any(fields[9]):
        raise SystemExit(f"{folder}: the header needs an .object_id. Make one with: python3 scripts/build_app.py --new-id")
    for name, object_id in TEMPLATES.items():
        if fields[9] == object_id and folder != ROOT / "apps" / name:
            raise SystemExit(f"{folder}: give the app its own .object_id, or it replaces every other copy of "
                             f"apps/{name}. Make one with: python3 scripts/build_app.py --new-id")
    return finish(image, symbols["__hb_zero_end"] - symbols["__hb_image_end"])


def write_if_changed(path, data):
    if not path.exists() or path.read_bytes() != data:
        path.write_bytes(data)


def embed(images):
    lines = ["// Generated by scripts/build_app.py.", "#pragma once", "", "#include <cstdint>", "",
             "struct BuiltinApp { const uint8_t* image; uint32_t bytes; };", ""]
    for index, image in enumerate(images):
        lines.append(f"alignas(4) inline constexpr uint8_t builtinApp{index}[] = {{")
        lines += ["  " + ",".join(map(str, image[at:at + 24])) + "," for at in range(0, len(image), 24)]
        lines.append("};")
    largest = max((len(image) + HEADER.unpack_from(image)[5] for image in images), default=0)
    lines += ["", f"constexpr uint32_t LARGEST_BUILTIN_APP_BYTES = {largest};",
              f"constexpr uint8_t BUILTIN_APP_COUNT = {len(images)};",
              "inline constexpr BuiltinApp builtinApps[BUILTIN_APP_COUNT + 1] = {",
              *(f"  {{ builtinApp{index}, {len(image)} }}," for index, image in enumerate(images)),
              "  { nullptr, 0 }", "};", ""]
    return "\n".join(lines).encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--compiler", type=Path, help="arm-none-eabi-g++; found automatically when left out")
    parser.add_argument("--output", type=Path, default=ROOT / "build/apps")
    parser.add_argument("--embed", action="store_true", help="also write BuiltinApps.h for the firmware build")
    parser.add_argument("apps", nargs="*", type=Path)
    parser.add_argument("--new-id", action="store_true", help="print a new object ID for an app's header")
    parser.add_argument("--where", metavar="ADDRESS", help="also say which line is at the pc or lr that HBSYS? printed")
    args = parser.parse_args()
    if args.new_id:
        print("{ " + ", ".join(f"0x{byte:02x}" for byte in os.urandom(16)) + " }")
        return 0
    if not args.apps and not args.embed:
        parser.error("name an app's folder, for example apps/my-app")
    compiler = args.compiler or find_compiler()
    args.output.mkdir(parents=True, exist_ok=True)
    images = []
    with tempfile.TemporaryDirectory() as work:
        for folder in args.apps:
            if not folder.is_dir() and not (ROOT / folder).is_dir():
                raise SystemExit(f"No folder {folder}")
            folder = (folder if folder.is_dir() else ROOT / folder).resolve()
            try:
                images.append(build(folder, compiler, Path(work)))
            except subprocess.CalledProcessError:
                raise SystemExit(f"{folder}: not built; the tools' messages are above")
            path = args.output / f"{folder.name}.hbapp"
            write_if_changed(path, images[-1])
            fields = HEADER.unpack_from(images[-1])
            kind = "synth app" if fields[18] else "full-screen app"
            print(f"{path}: {kind} {fields[10].rstrip(bytes(1)).decode()} version {fields[11]}, app interface {fields[1]}.{fields[2]}, "
                  f"{len(images[-1])} bytes, {len(images[-1]) + fields[5]} in memory")
            if args.where:
                tool = re.sub(r"g\+\+(\.exe)?$", "addr2line", str(compiler))
                elf = Path(work) / f"{folder.name}.elf"
                print(args.where, "is in", subprocess.check_output([tool, "-f", "-C", "-i", "-p", "-e", str(elf), args.where], text=True).strip())
    ids = [HEADER.unpack_from(image)[9] for image in images]
    if args.embed and len(set(ids)) != len(ids):
        raise SystemExit("Two of these apps have the same object_id. Each app needs its own.")
    if args.embed:
        write_if_changed(args.output / "BuiltinApps.h", embed(images))
    return 0


if __name__ == "__main__":
    sys.exit(main())
