#!/usr/bin/env python3
"""Put new firmware on a HexBoard, keeping its sounds, tunings and settings.

Copies the Update file to the RPI-RP2 drive if a board is showing one. Otherwise
updates the connected HexBoard over USB, which needs pyserial.
"""
import argparse
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys

import classic_board

UPDATE_MODE = """No board is ready for an update. Either

  - put the HexBoard in update mode (Settings > Advanced > Update Firmware) and
    run this again, or
  - connect it normally and install pyserial: python3 -m pip install pyserial"""


def drives():
    """RPI-RP2 drives: what an RP2040 board shows in update mode."""
    linux_disk = Path("/dev/disk/by-label/RPI-RP2")
    if linux_disk.exists() and shutil.which("udisksctl"):
        subprocess.run(["udisksctl", "mount", "-b", str(linux_disk)], capture_output=True)
    user = os.environ.get("USER", "")
    places = [Path("/Volumes"), Path("/run/media") / user, Path("/media") / user, Path("/media")]
    return [drive for place in places if place.is_dir() for drive in place.glob("RPI-RP2*")
            if (drive / "INFO_UF2.TXT").exists()]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("update", type=Path, help="A HexBoard_Update.uf2 file")
    args = parser.parse_args()
    try:
        classic_board.check_update(args.update)
    except (OSError, ValueError) as error:
        sys.exit(f"{error}. Use an Update file; a Factory file also replaces every sound on the board.")
    ready = drives()
    if len(ready) > 1:
        sys.exit("More than one RPI-RP2 drive is connected. Leave only the HexBoard.")
    if ready:
        shutil.copyfile(args.update, ready[0] / args.update.name)
        print(f"Copied {args.update.name} to {ready[0]}. The HexBoard restarts by itself.")
        return
    if importlib.util.find_spec("serial") is None:
        sys.exit(UPDATE_MODE)
    found = classic_board.boards()
    if not found:
        sys.exit(UPDATE_MODE)
    if len(found) > 1 and not os.environ.get("HEXBOARD_SERIAL"):
        sys.exit("More than one HexBoard is connected. Set HEXBOARD_SERIAL to one of: "
                 + ", ".join(port.serial_number for port in found))
    sys.argv = ["classic_board.py", "update", str(args.update)]
    classic_board.main()


if __name__ == "__main__":
    main()
