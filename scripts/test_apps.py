#!/usr/bin/env python3
"""Run the test apps on a board: start, run, stop and restore the sound engine.

Install a build that contains them first:

    make APPS="apps/echo apps/tests/core1 apps/tests/audio apps/tests/input apps/tests/hang apps/tests/crash apps/tests/synth-crash apps/tests/synth-hang"

From the wavetable engine and from a sampler sound, this repeatedly runs an app
that fills the whole region from both cores and one that makes sound, and checks
that the same engine comes back with steady free heap. Then it checks real key,
encoder and exit-hold handling, that Sync is refused while an app runs, and that
an app which never returns or crashes restarts the board into the synth. It then
does the same with synth apps, and checks that a sound keeps its app when it is
saved, read and changed by something that does not know about apps.

With --install build/apps, the test apps come from files instead, and a normal
build is enough. It uploads them through Sync, checks listing, updating and every
refusal, asks you to approve each app on the board, which nothing else can do, runs
the same tests, and removes them:

    python3 scripts/build_app.py apps/tests/*

Changes the current sound and, with AutoSave, the saved one: back up first.
Requires pyserial, mido and python-rtmidi.
"""
import argparse
import json
from pathlib import Path
import re
import struct
import sys
import time

import build_app
from classic_board import find
from compact_sampler import Board, number
import test_sampler_engine as sampler

CORE1, AUDIO, INPUT, HANG, CRASH, SYNTH_CRASH, SYNTH_HANG = 1, 2, 3, 4, 5, 6, 7
NAMES = {CORE1: "Test core1", AUDIO: "Test audio", INPUT: "Test input", HANG: "Test hang", CRASH: "Test crash",
         SYNTH_CRASH: "Synth crash", SYNTH_HANG: "Synth hang"}
SYNTH_APP = 0x2A  # The tag of a sound's app.
APP, BUILT_IN, CAN_RUN = 0x0F, 1, 2
POSITION = {app: app for app in NAMES}  # In the board's list; HBAPP starts by position.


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
        self.port.write(f"HBAPP {POSITION[app]}\n".encode())
        deadline = time.monotonic() + 5
        while True:
            line = self.line(deadline)
            if line == "HBAPP error=busy":  # Sync keeps the screen briefly after a transfer.
                time.sleep(.2)
                self.port.write(f"HBAPP {POSITION[app]}\n".encode())
                continue
            if line.startswith("HBAPP error"):
                raise RuntimeError(f"{NAMES[app]}: {line}")
            started = "HBAPP playing=" if app in (SYNTH_CRASH, SYNTH_HANG) else "HBAPP started="
            if line.startswith(started):
                assert line == started + NAMES[app], f"{line}: build with the app list in this file"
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


def catalog(board):
    """The board's app interface and its apps, in menu order."""
    body = board.read(16383, APP)
    major, minor, memory, limit, _ = struct.unpack_from("<HHIHH", body)
    assert memory == 81920 and limit == 16, body[:12]
    rows = []
    for handle, flags, identity in struct.iter_unpack("<HH84s", body[12:]):
        rows.append(dict(handle=handle, flags=flags, id=identity[32:48], name=identity[48:80].split(b"\0")[0].decode(),
                         version=int.from_bytes(identity[80:], "little"), crc=identity[24:28]))
    return (major, minor), rows


def versioned(image, interface=None, **changes):
    """The image with other header fields and correct checksums."""
    fields = list(build_app.HEADER.unpack_from(image))
    fields[1:3] = interface or fields[1:3]
    for name, value in changes.items():
        fields[{"object_id": 9, "name": 10, "version": 11}[name]] = value
    return build_app.finish(build_app.HEADER.pack(*fields) + image[build_app.HEADER.size:], fields[5])


def rejection(action):
    try:
        action()
    except RuntimeError as error:
        return int(str(error).rsplit(" ", 1)[1])
    raise AssertionError("The board accepted what it must refuse")


def install(board, folder):
    """Uploads the test apps, after checking every way to refuse one."""
    images = {app: (folder / f"{name.replace('Test ', '').replace(' ', '-').lower()}.hbapp").read_bytes()
              for app, name in NAMES.items()}
    interface, before = catalog(board)
    builtin = next(row for row in before if row["flags"] & BUILT_IN)
    image = images[INPUT]
    send = lambda body, flags=2: board.upload(body, flags, APP)
    broken = bytearray(image)
    broken[-1] ^= 1
    refusals = {
        "apply": (13, lambda: send(image, 3)),
        "dry_run": (13, lambda: send(image, 10)),
        "other_interface": (12, lambda: send(versioned(image, (interface[0], interface[1] + 1)))),
        "too_large": (3, lambda: send(bytes(90000))),
        "damaged_code": (6, lambda: send(bytes(broken))),
        "not_an_app": (13, lambda: send(bytes(4000))),
        "extra_byte": (13, lambda: send(image + bytes(1))),
        "built_in_id": (10, lambda: send(versioned(image, object_id=builtin["id"]))),
        "read_app": (11, lambda: board.read(builtin["handle"], APP)),
        "delete_built_in": (10, lambda: board.request(0x29, [APP, *number(builtin["handle"], 2), 0], 6)),
        "delete_missing": (11, lambda: board.request(0x29, [APP, *number(0x1000, 2), 0], 6)),
    }
    for name, (error, action) in refusals.items():
        assert rejection(action) == error, f"{name}: expected error {error}"
    assert catalog(board)[1] == before, "a refused app changed the list"
    for app, body in images.items():
        send(versioned(body, version=7))
        send(body)
        row, = (row for row in catalog(board)[1] if row["name"] == NAMES[app])
        assert row["flags"] == CAN_RUN and row["version"] == 1, f"{row}: the update did not replace version 7"
        assert row["crc"] == body[24:28], f"{NAMES[app]}: another image is stored"


def remove(board):
    for name in NAMES.values():  # Handles move when one is removed, so list each time.
        row = next((row for row in catalog(board)[1] if row["name"] == name and not row["flags"] & BUILT_IN), None)
        if row:
            board.request(0x29, [APP, *number(row["handle"], 2), 0], 6)


def check_core1(values):
    assert values["bytes"] > 60000 and values["passes"] and values["core1_passes"], values
    assert not values["errors"], values


def check_audio(values):
    rate = values["frames"] * 1e6 / values["micros"]
    assert abs(rate / values["rate"] - 1) < .01 and not values["overlaps"], (rate, values)


def restarted(console, port):
    """Waits for the app to take the board down and for the board to come back."""
    started = time.monotonic()
    try:
        console.finish(7)
    except (OSError, RuntimeError):
        pass
    else:
        raise AssertionError("The app stopped without a restart")
    console.port.close()
    while True:
        board = None
        try:
            board = Board(port)
            board.status()
            return board, round(time.monotonic() - started, 1)
        except Exception:
            if board:
                board.close()  # Left to the garbage collector, a MIDI port can deadlock.
            if time.monotonic() - started > 40:
                raise
            time.sleep(.5)


def current_app(board):
    """The app that the board's current sound names, if any."""
    return tag(board.read(16383, sampler.PRESET), SYNTH_APP)


def tag(body, wanted):
    cursor = 8
    while cursor + 3 <= len(body):
        length = struct.unpack_from("<H", body, cursor + 1)[0]
        if body[cursor] == wanted:
            return body[cursor + 3:cursor + 3 + length]
        cursor += 3 + length
    return None


def check_synth_sounds(board, app):
    """Saves, reads and changes a sound that plays with an app, as Sync does."""
    def body(name, app_tag=None, schema=9):
        return (b"HBS1" + bytes([sampler.PRESET, 1, 0, 0]) + sampler.tlv(1, name) + sampler.tlv(2, b"HexBoardAppSound")
                + sampler.tlv(6, b"Tests") + sampler.tlv(0x20, bytes([schema])) + sampler.tlv(0x21, bytes([47, 1]))
                + (b"" if app_tag is None else sampler.tlv(SYNTH_APP, app_tag)))
    def stored():
        row, = (row for row in board.sounds() if row["id"] == b"HexBoardAppSound")
        return row, tag(board.read(row["handle"], sampler.PRESET), SYNTH_APP)
    save = lambda data: board.upload(data, 2, sampler.PRESET)
    changed = app[:48] + bytes([9]) + app[49:]
    save(body(b"App sound", changed, 10))
    assert stored()[1] == changed, "the sound lost its app"
    save(body(b"Renamed"))  # By a program that does not know about apps.
    row, kept = stored()
    assert row["name"] == "Renamed" and kept == changed, (row, kept)
    save(body(b"Plain", b""))
    row, kept = stored()
    assert row["name"] == "Plain" and kept is None, (row, kept)
    for bad in (app[:-1], app[:16] + bytes(48)):
        rejection(lambda: save(body(b"Bad", bad, 10)))
    assert stored()[0]["name"] == "Plain"
    board.request(0x29, [sampler.PRESET, *number(row["handle"], 2), 0], 6)


def check_synth_apps(board, port, sounds, wavetable, cycles, report):
    console = Console()
    for engine, sound in sounds:
        heap = []
        for _ in range(cycles):
            sampler.apply_preset(board, sound)
            status = board.status()
            assert status["active"] == (engine == "sampler"), f"{engine} did not come back: {status}"
            heap.append(status["free_heap"])
            console.start(SYNTH_CRASH)  # It only crashes when a note plays.
            assert not board.status()["active"]
        report[f"{engine}_and_synth_app_free_heap"] = [min(heap), max(heap)]
        assert heap[-1] >= heap[0] - 256, f"free heap fell from {heap[0]} to {heap[-1]}"
    app = current_app(board)
    assert app and app[16:48].rstrip(bytes(1)) == NAMES[SYNTH_CRASH].encode(), app
    check_synth_sounds(board, app)

    for name, which in (("synth_hang_restart_s", SYNTH_HANG), ("synth_crash_restart_s", SYNTH_CRASH)):
        sampler.apply_preset(board, wavetable)
        console.start(which)
        time.sleep(13)  # Auto-save stores the sound, so the board starts with it.
        board.close()
        console.port.write(b"HBAUD 1\n")
        board, report[name] = restarted(console, port)
        console = Console()
        app = current_app(board)
        report["synth_app_sound_saved"] = bool(app)
        # Not loaded again, or the next note would restart the board once more.
        console.port.write(b"HBAUD 1\n")
        deadline = time.monotonic() + 10
        while not (line := console.line(deadline)).startswith("HBAUDIO version"):
            if line.startswith("HBAUDIO error"):  # Still starting up, or busy with the transfer above.
                report.setdefault("performance_test_refusals", []).append(line)
                time.sleep(.5)
                console.port.write(b"HBAUD 1\n")
        assert " app=0 " in line, line
        time.sleep(6)
        console.port.write(b"HBAUD 0\n")
        board.status()
    console.port.reset_input_buffer()
    console.pending = b""
    console.port.write(b"HBSYS?\nHBSYS 0\n")
    report["synth_crash"] = console.line(time.monotonic() + 5)
    console.port.close()
    return board


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", default="HexBoard virtual-cable")
    parser.add_argument("--cycles", type=int, default=25, help="Runs of each app from each engine")
    parser.add_argument("--install", type=Path, metavar="FOLDER", help="Install the test apps from .hbapp files")
    parser.add_argument("--output", type=Path, default=Path("build/stability/apps.json"))
    args = parser.parse_args()
    board, console, report, row = Board(args.port), Console(), {"passed": False}, None
    try:
        if args.install:
            install(board, args.install)
        for position, listed in enumerate(catalog(board)[1]):
            POSITION.update({app: position for app, name in NAMES.items() if name == listed["name"]})
        if args.install:
            for app, name in NAMES.items():
                for _ in range(2):  # Asking twice must not approve it either.
                    try:
                        console.start(app)
                    except RuntimeError as error:
                        assert str(error).endswith("error=new"), error
                    else:
                        raise AssertionError(f"{name} started without approval on the board")
            input("On the HexBoard, open Apps and choose each Test app once, so that it says "
                  "'Press again to start'. Then press Return here.")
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
        # A note and a clock tick reach the app in order; what the firmware keeps does not.
        for data in ([0x92, 60, 100], [0xFE], [0xF8], [0x82, 60, 0]):
            board.output.send(board.mido.Message.from_bytes(data))
        refused(board)
        logs = console.finish()
        report["input"], report["hold_s"] = logs, round(time.monotonic() - started, 1)
        assert report["hold_s"] < 3, f"leaving the app took {report['hold_s']} s"
        values = fields(logs[0])
        assert (values["midi"], values["others"]) == (3, 0) and 0 < values["pitched"] <= 133, logs
        assert len(logs) == 1 and values["downs"] and values["downs"] == values["ups"], logs
        assert sorted((values["turns_up"], values["turns_down"])) == [0, 10], logs
        assert values["button"] == values["released"] == 1, logs

        before = board.status()
        # A crash restarts the board at once; an app that only hangs, when the watchdog ends it.
        for app, name in ((HANG, "restart_s"), (CRASH, "crash_restart_s")):
            board.close()
            console = Console()
            console.start(app)
            board, report[name] = restarted(console, args.port)
            after = board.status()
            assert after["pcm_bytes"] == before["pcm_bytes"], after
        console = Console()
        console.port.write(b"HBSYS?\nHBSYS 0\n")
        report["crash"] = console.line(time.monotonic() + 5)
        console.port.close()
        assert report["crash"].startswith("HBSYS fault: core 0, service app, pc 0x2000"), report["crash"]
        board = check_synth_apps(board, args.port, (("sampler", preset), ("wavetable", wavetable)), wavetable,
                                 args.cycles, report)
        report["passed"] = True
    except BaseException as error:
        report["error"] = repr(error)
        raise
    finally:
        try:
            if board.closed:
                board = Board(args.port)
            if row:
                sampler.apply_preset(board, wavetable)
                board.request(0x29, [sampler.PRESET, *number(row["handle"], 2), 0], 6)
            if args.install:
                remove(board)
        finally:
            board.close()
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
