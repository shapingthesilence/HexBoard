#!/usr/bin/env python3
"""The app builder refuses exactly what the board would refuse, and says why."""
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_app  # noqa: E402

BASE, SYNTH, SETTINGS, CHOICES, TEXT, END = build_app.BASE, 240, 260, 300, 320, 400
CHECKER = """
#include "src/firmware/engine/AppImage.h"
#include <cstdio>
#include <vector>
int main() {
  for (uint32_t bytes; fread(&bytes, 4, 1, stdin) == 1;) {
    std::vector<uint8_t> image(bytes);
    if (fread(image.data(), 1, bytes, stdin) != bytes) return 1;
    AppImage::Info info;
    putchar(AppImage::check(image.data(), bytes, 81920, info) == AppImage::Error::None ? '1' : '0');
  }
}
"""


def put(image, at, *values):
    struct.pack_into(f"<{len(values)}I", image, at, *values)


def full_screen():
    image = bytearray(b"\x5a" * END)
    image[:140] = bytes(140)
    struct.pack_into("<IHH", image, 0, 0x50414248, 0, interface_minor())
    image[32:52] = b"0123456789abcdefTest"
    put(image, 84, BASE + 201, BASE + 221)
    return image


def synth():
    image = full_screen()
    put(image, 88, 0)
    put(image, 108, BASE + SYNTH)
    put(image, SYNTH, 2, BASE + SETTINGS, BASE + 201, BASE + 221)
    image[SETTINGS:SETTINGS + 40] = struct.pack("<12sBBHI12sBBHI", b"Brightness", 100, 50, 0, 0, b"Body", 1, 0, 0, BASE + CHOICES)
    put(image, CHOICES, BASE + TEXT, BASE + TEXT + 4)
    image[TEXT:TEXT + 12] = b"Off\0Wooden!\0"
    return image


def interface_minor():
    header = (ROOT / "src/firmware/engine/AppInterface.h").read_text()
    return int(header.split("#define HB_APP_ABI_MINOR ")[1].split()[0])


def changed(image, at, data):
    image[at:at + len(data)] = data
    return image


def main():
    said = {  # What the builder must mention.
        "first value is 101, above its maximum of 100": changed(synth(), SETTINGS + 13, b"\x65"),
        "Brightness\": its maximum is 0": changed(synth(), SETTINGS + 12, b"\0"),
        "name of value 1 is longer than 7": changed(synth(), TEXT + 4, b"Mahogany\0"),
        "needs 3 names": changed(synth(), SETTINGS + 32, b"\2"),
        "setting 1, \"\": its name is empty": changed(synth(), SETTINGS, b"\0"),
        "longer than 11": changed(synth(), SETTINGS, b"Brightnesses"),
        "and no .tick": changed(synth(), 88, struct.pack("<I", BASE + 201)),
        "needs .tick": changed(full_screen(), 88, bytes(4)),
        "needs .start": changed(full_screen(), 84, bytes(4)),
        "not both": changed(full_screen(), 100, struct.pack("<II", BASE + 201, BASE + 201)),
        ".name is empty": changed(full_screen(), 48, bytes(4)),
    }
    for words, image in said.items():
        assert words in (build_app.problem(bytes(image)) or ""), (words, build_app.problem(bytes(image)))
    images = [full_screen(), synth(), *said.values()]
    for make in (full_screen, synth):
        fields = [*range(84, 140, 4), *range(SYNTH, SYNTH + 16, 4), *range(SETTINGS, SETTINGS + 40, 4), CHOICES, CHOICES + 4]
        for at in fields:
            for value in (0, 1, 2, 16, 17, BASE, BASE + 139, BASE + 140, BASE + 141, BASE + 200, BASE + 201, BASE + END - 4,
                          BASE + END - 1, BASE + END, BASE + END + 1, 0xF0000001, 0x00006464, 0x20202020):
                images.append(make())
                put(images[-1], at, value)
        for at in (*range(48, 81), *range(SETTINGS, SETTINGS + 40), *range(TEXT, TEXT + 13)):
            for value in (0, 1, 0x41, 0x7F, 0xFF):
                images.append(changed(make(), at, bytes([value])))
    sealed = [build_app.finish(bytes(image), 0) for image in images]
    with tempfile.TemporaryDirectory() as directory:
        source, program = Path(directory) / "check.cpp", Path(directory) / "check"
        source.write_text(CHECKER)
        flags = []
        if sys.platform == "darwin":
            sdk = subprocess.check_output(["xcrun", "--show-sdk-path"], text=True).strip()
            flags = ["-isystem", str(Path(sdk) / "usr/include/c++/v1")]
        subprocess.run([os.environ.get("CXX", "c++"), "-std=c++17", *flags, "-I", str(ROOT), str(source), "-o", str(program)], check=True)
        board = subprocess.run([str(program)], input=b"".join(struct.pack("<I", len(image)) + image for image in sealed),
                               check=True, stdout=subprocess.PIPE).stdout.decode()
    assert len(board) == len(sealed) and board[:2] == "11" and "1" in board[13:] and "0" in board[13:]
    for number, (image, accepted) in enumerate(zip(sealed, board)):
        assert (build_app.problem(image) is None) == (accepted == "1"), (number, accepted, build_app.problem(image))
    print(f"{len(sealed)} images, {board.count('0')} refused")


if __name__ == "__main__":
    main()
