#!/usr/bin/env python3
"""Find, back up and update one original HexBoard without touching other boards.

The board is chosen by USB identity, never by a default port: HexBoard Advanced
and other RP2 boards can be connected at the same time. Flash commands also
check the chip type and flash ID in BOOTSEL mode before reading or writing.

    classic_board.py find
    classic_board.py backup FILE      # complete, verified 16 MiB image
    classic_board.py update FILE.uf2  # firmware only; refuses Factory images
    classic_board.py restore FILE     # writes a complete backup

Requires pyserial. Uses the Arduino core's picotool unless PICOTOOL names another:
Homebrew's 2.3.0 crashes while reading an RP2040's flash ID. Set HEXBOARD_SERIAL
(or --board) when more than one original HexBoard is connected, or to recover a
board that is already in BOOTSEL mode.
"""
import argparse
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import time
from types import SimpleNamespace

USB_VID, USB_PID, USB_PRODUCT = 0x2E8A, 0xF00A, "HexBoard"
FLASH_START, FILESYSTEM_START = 0x10000000, 0x107FF000
FLASH_BYTES = 16 * 1024 * 1024


def boards():
    from serial.tools import list_ports
    return [port for port in list_ports.comports()
            if (port.vid, port.pid, port.product) == (USB_VID, USB_PID, USB_PRODUCT)]


def find(serial=None):
    serial = serial or os.environ.get("HEXBOARD_SERIAL")
    found = [port for port in boards() if not serial or port.serial_number == serial]
    if serial and not found and bootsel_ready(serial):
        return SimpleNamespace(device=None, serial_number=serial)
    if len(found) != 1:
        raise RuntimeError(f"Expected one original HexBoard, found {len(found)}"
                           + (f" with serial {serial}" if serial else ""))
    return found[0]


def picotool_path():
    if os.environ.get("PICOTOOL"):
        return os.environ["PICOTOOL"]
    tools = Path.home() / "Library/Arduino15/packages/rp2040/tools/pqt-picotool"
    if not tools.is_dir():
        tools = Path.home() / ".arduino15/packages/rp2040/tools/pqt-picotool"
    bundled = sorted(tools.glob("*/picotool"))
    return str(bundled[-1]) if bundled else "picotool"


def picotool(*args, timeout=30):
    result = subprocess.run([picotool_path(), *map(str, args)], capture_output=True, text=True, timeout=timeout)
    if result.returncode < 0:
        raise RuntimeError(f"{picotool_path()} crashed (signal {-result.returncode}); set PICOTOOL to another build")
    return result


def bootsel_ready(flash_id):
    """True when exactly this board, and no other, is in BOOTSEL mode."""
    # Without -f, picotool only considers boards already in BOOTSEL mode.
    listing = picotool("info", "-d")
    text = listing.stdout + listing.stderr
    found = [value.upper() for value in re.findall(r"flash id:\s+0x([0-9A-Fa-f]{16})", text)]
    if listing.returncode or not found:
        return False
    if found != [flash_id.upper()] or "RP2040" not in text:
        raise RuntimeError(f"Another board is in BOOTSEL mode; refusing to continue:\n{text}")
    return True


def enter_bootsel(port):
    if port.device is None:
        return
    import serial
    with serial.Serial(port.device, 1200, write_timeout=3) as connection:
        connection.dtr = False
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        time.sleep(0.3)
        if bootsel_ready(port.serial_number):
            return
    raise TimeoutError("The board did not enter BOOTSEL mode")


def leave_bootsel(serial, timeout=25):
    picotool("reboot", "-a")
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if any(port.serial_number == serial for port in boards()):
            return
        time.sleep(0.3)
    raise TimeoutError("The board did not return to normal operation")


def check_update(path):
    """Refuse images that would write the filesystem or target another chip."""
    data = path.read_bytes()
    if not data or len(data) % 512:
        raise ValueError(f"{path} is not a UF2 file")
    for offset in range(0, len(data), 512):
        magic0, magic1, flags, address, size, _, _, family = struct.unpack_from("<8I", data, offset)
        if (magic0, magic1) != (0x0A324655, 0x9E5D5157):
            raise ValueError(f"{path}: invalid UF2 block at {offset}")
        if not flags & 0x2000 or family != 0xE48BFF56:
            raise ValueError(f"{path} is not an RP2040 image")
        if address < FLASH_START or address + size > FILESYSTEM_START:
            raise ValueError(f"{path} writes 0x{address:08x}, outside the firmware area")


def checked(result, action):
    if result.returncode:
        raise RuntimeError(f"{action} failed:\n{result.stdout}{result.stderr}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", choices=("find", "backup", "update", "restore"))
    parser.add_argument("file", type=Path, nargs="?")
    parser.add_argument("--board", help="USB serial number")
    args = parser.parse_args()
    port = find(args.board)
    if args.action == "find":
        print(port.device, port.serial_number)
        return 0
    if args.file is None:
        parser.error(f"{args.action} needs a file")
    if args.action == "backup" and args.file.exists():
        parser.error(f"{args.file} already exists")
    if args.action == "update":
        check_update(args.file)
    if args.action == "restore" and args.file.stat().st_size != FLASH_BYTES:
        parser.error("restore needs a complete 16 MiB backup")
    started = time.monotonic()
    enter_bootsel(port)
    try:
        if args.action == "backup":
            # A separate verify pass: not every picotool can verify while saving.
            # The final name appears only once the copy is known to be good.
            partial = args.file.with_name(args.file.name + ".partial")
            checked(picotool("save", "-a", partial, "-t", "bin", timeout=600), "Backup")
            if partial.stat().st_size != FLASH_BYTES:
                raise RuntimeError("Backup is not 16 MiB")
            checked(picotool("verify", partial, "-t", "bin", "-o", hex(FLASH_START), timeout=600), "Backup verification")
            partial.rename(args.file)
        elif args.action == "update":
            checked(picotool("load", "-v", args.file, timeout=300), "Update")
        else:
            checked(picotool("load", "-v", args.file, "-t", "bin", "-o", hex(FLASH_START), timeout=900), "Restore")
    finally:
        leave_bootsel(port.serial_number)
    print(f"{args.action} complete in {time.monotonic() - started:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
