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
         "-fno-common", "-Wall", "-Wextra", "-Werror", "-Wframe-larger-than=1024", "-I", "src/firmware/engine"]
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


def finish(image, zero_bytes):
    """Fill in the header's sizes and checksums."""
    fields = list(HEADER.unpack_from(image))
    fields[3:9] = [HEADER.size, len(image), zero_bytes, BASE, zlib.crc32(image[HEADER.size:]), 0]
    fields[8] = zlib.crc32(HEADER.pack(*fields))
    return HEADER.pack(*fields) + image[HEADER.size:]


def explain_link_failure(folder, tool, objects, messages):
    """The linker names the C library's internals, not the call in the app that needs them."""
    used = set()
    for line in subprocess.check_output([tool + "nm", "-C", "-u", *map(str, objects)], text=True).splitlines():
        name = line.split("U ", 1)[-1].strip()
        if re.fullmatch(r"v?[sf]?n?i?printf|s?scanf|puts|putchar|malloc|calloc|realloc|free|f(open|close|read|write)"
                        r"|operator (new|delete).*|std::.*|strto[dfl]\w*|ato[filn]\w*|rand|time|exit|abort", name):
            used.add(name)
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
    if len(image) < HEADER.size or symbols["__hb_image_end"] != BASE + len(image):
        raise SystemExit(f"{folder}: no HbAppHeader in the image")
    fields = HEADER.unpack_from(image)
    if not re.fullmatch(rb"[ -~]+\0+", fields[10]) or not any(fields[9]):
        raise SystemExit(f"{folder}: the header needs an ASCII name of 1 to 31 characters and its own object_id")
    for name, object_id in TEMPLATES.items():
        if fields[9] == object_id and folder != ROOT / "apps" / name:
            raise SystemExit(f"{folder}: give the app its own object_id, or it replaces every other copy of apps/{name}")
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
    args = parser.parse_args()
    compiler = args.compiler or find_compiler()
    args.output.mkdir(parents=True, exist_ok=True)
    images = []
    with tempfile.TemporaryDirectory() as work:
        for folder in args.apps:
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
    ids = [HEADER.unpack_from(image)[9] for image in images]
    if args.embed and len(set(ids)) != len(ids):
        raise SystemExit("Two of these apps have the same object_id. Each app needs its own.")
    if args.embed:
        write_if_changed(args.output / "BuiltinApps.h", embed(images))
    return 0


if __name__ == "__main__":
    sys.exit(main())
