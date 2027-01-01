#!/usr/bin/env python3
"""Check repeated firmware boots without writing or erasing flash."""
import argparse
import json
from pathlib import Path
import time

from classic_board import enter_bootsel, find, leave_bootsel
from test_device_stability import Device


def snapshot(midi, port):
    device = Device(midi, port)
    try:
        device.hello()
        return bytes(device.read({"type": 7, "handle": 0x3fff}))
    finally:
        device.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--board", help="USB serial number when several are connected")
    parser.add_argument("--midi", default="HexBoard virtual-cable")
    parser.add_argument("--count", type=int, default=5)
    parser.add_argument("--output", type=Path, default=Path("build/stability/reboots.json"))
    args = parser.parse_args()
    if args.count <= 0:
        parser.error("--count must be positive")
    report = {"passed": False, "boots_checked": 0}
    try:
        board = find(args.board)
        before = snapshot(args.midi, board.device)
        for iteration in range(args.count):
            enter_bootsel(board)
            leave_bootsel(board.serial_number)
            time.sleep(5)
            board = find(board.serial_number)
            assert snapshot(args.midi, board.device) == before, "Active preset changed across boot"
            report["boots_checked"] = iteration + 1
            print(f"PASS boot {iteration + 1}/{args.count}; current preset CRC and contents preserved", flush=True)
        report["passed"] = True
    except BaseException as error:
        report["error"] = repr(error)
        raise
    finally:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
