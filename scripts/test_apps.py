#!/usr/bin/env python3
"""Run the test apps on a board: start, run, stop and restore the sound engine.

Install a build that contains them first:

    make APPS="apps/echo apps/tests/core1 apps/tests/audio apps/tests/input apps/tests/hang"

From the wavetable engine and from a sampler sound, this repeatedly runs an app
that fills the whole region from both cores and one that makes sound, and checks
that the same engine comes back with steady free heap. Then it checks real key,
encoder and exit-hold handling, that Sync is refused while an app runs, and that
an app which never returns restarts the board into the synth.

Changes the current sound and, with AutoSave, the saved one: back up first.
Requires pyserial, mido and python-rtmidi.
"""
import argparse
import json
from pathlib import Path
import re
import sys
import time

from classic_board import find
from compact_sampler import Board, number
import test_sampler_engine as sampler

CORE1, AUDIO, INPUT, HANG = 1, 2, 3, 4
NAMES = {CORE1: "Test core1", AUDIO: "Test audio", INPUT: "Test input", HANG: "Test hang"}


class Console:
    def __init__(self):
        import serial
        self.port = serial.Serial(find().device, 115200, timeout=.05)
        self.pending = b""

    def line(self, deadline):
        while time.monotonic() < deadline:
            if b"\n" in self.pending:
                line, self.pending = self.pending.split(b"\n", 1)
                return line.decode(errors="replace").strip()
            self.pending += self.port.read(4096)
        raise RuntimeError("The board stopped answering on its serial port")

    def start(self, app):
        self.port.reset_input_buffer()
        self.pending = b""
        self.port.write(f"HBAPP {app}\n".encode())
        deadline = time.monotonic() + 5
        while True:
            line = self.line(deadline)
            if line == "HBAPP error=busy":  # Sync keeps the screen briefly after a transfer.
                time.sleep(.2)
                self.port.write(f"HBAPP {app}\n".encode())
                continue
            if line.startswith("HBAPP error"):
                raise RuntimeError(f"{NAMES[app]}: {line}")
            if line.startswith("HBAPP started="):
                assert line == f"HBAPP started={NAMES[app]}", f"{line}: build with the app list in this file"
                return

    def finish(self, timeout=12):
        logs, deadline = [], time.monotonic() + timeout
        while True:
            line = self.line(deadline)
            if line.startswith("HBAPP log="):
                logs.append(line[10:])
            if line == "HBAPP stopped":
                return logs


def fields(line):
    return {name: int(value, 16) for name, value in re.findall(r"(\w+)=([0-9a-f]+)", line)}


def refused(board):
    try:
        board.status()
    except RuntimeError as error:
        return str(error)
    raise AssertionError("Sync was not refused while an app ran")


def delegated_answer(board):
    """The status byte for a request to start delegated control."""
    token = [1, 2, 3, 4]
    for _ in board.input.iter_pending():
        pass
    board.output.send(board.mido.Message("sysex", data=[0x7D, 0x07, 2, *token]))
    deadline = time.monotonic() + 2
    while time.monotonic() < deadline:
        for message in board.input.iter_pending():
            if message.type == "sysex" and list(message.data[:7]) == [0x7D, 0x09, 2, *token]:
                return message.data[7]
        time.sleep(.002)
    raise AssertionError("No answer to a delegated control request while an app ran")


def check_core1(values):
    assert values["bytes"] > 60000 and values["passes"] and values["core1_passes"], values
    assert not values["errors"], values


def check_audio(values):
    rate = values["frames"] * 1e6 / values["micros"]
    assert abs(rate / values["rate"] - 1) < .01 and not values["overlaps"], (rate, values)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", default="HexBoard virtual-cable")
    parser.add_argument("--cycles", type=int, default=25, help="Runs of each app from each engine")
    parser.add_argument("--output", type=Path, default=Path("build/stability/apps.json"))
    args = parser.parse_args()
    board, console, report, row = Board(args.port), Console(), {"passed": False}, None
    try:
        wavetable = sampler.wavetable_sound(board)
        board.upload(sampler.sound(board.status()["pcm_bytes"]))
        row = next(r for r in board.sounds() if r["id"] == sampler.OBJECT_ID)
        preset = sampler.read_object(board, sampler.PRESET, row["handle"])
        for engine, sound in (("sampler", preset), ("wavetable", wavetable)):
            sampler.apply_preset(board, sound)
            heap = []
            for cycle in range(args.cycles):
                for app, check in ((CORE1, check_core1), (AUDIO, check_audio)):
                    console.start(app)
                    if cycle == 0:
                        report["sync_while_running"] = refused(board)
                        assert delegated_answer(board) == 2, "delegated control was not refused as busy"
                    values = fields(console.finish()[0])
                    check(values)
                    report[NAMES[app]] = values
                    status = board.status()
                    assert status["active"] == (engine == "sampler"), f"{engine} did not come back: {status}"
                    heap.append(status["free_heap"])
            report[f"{engine}_runs"], report[f"{engine}_free_heap"] = len(heap), [min(heap), max(heap)]
            assert heap[-1] >= heap[0] - 256, f"free heap fell from {heap[0]} to {heap[-1]}"

        console.start(INPUT)
        started = time.monotonic()
        logs = console.finish()
        report["input"], report["hold_s"] = logs, round(time.monotonic() - started, 1)
        assert report["hold_s"] < 3, f"leaving the app took {report['hold_s']} s"
        values = fields(logs[0])
        assert len(logs) == 1 and values["downs"] and values["downs"] == values["ups"], logs
        assert sorted((values["turns_up"], values["turns_down"])) == [0, 10], logs
        assert values["button"] == values["released"] == 1, logs

        before = board.status()
        board.close()
        console.start(HANG)
        started = time.monotonic()
        try:
            console.finish(7)
            raise AssertionError("The app that never returns was stopped without a restart")
        except (OSError, RuntimeError):
            pass
        console.port.close()
        while True:
            try:
                board = Board(args.port)
                after = board.status()
                break
            except Exception:
                if time.monotonic() - started > 40:
                    raise
                time.sleep(.5)
        report["restart_s"] = round(time.monotonic() - started, 1)
        assert after["pcm_bytes"] == before["pcm_bytes"], after
        report["passed"] = True
    except BaseException as error:
        report["error"] = repr(error)
        raise
    finally:
        try:
            if row:
                sampler.apply_preset(board, wavetable)
                board.request(0x29, [sampler.PRESET, *number(row["handle"], 2), 0], 6)
        finally:
            board.close()
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
