#!/usr/bin/env python3
"""Fill the sampler's whole sample pool on a board and switch engines repeatedly.

Makes its own sound, sized from the pool the board reports, so it needs no
recordings. The sound is stored, played, read back byte for byte, then reloaded
between wavetable selections. Before that, small versions of it are stored and
played in quick succession, which replaces the engine inside a flash save each
time. With --keep the board stays on the full sampler,
ready for test_synth_performance.py; otherwise the sound is deleted afterwards.

Changes the current sound and, with AutoSave, the saved one: back up first.
Requires mido/python-rtmidi.
"""
import argparse
import json
import math
from pathlib import Path
import struct
import sys
import time
import zlib

from compact_sampler import Board, number, pack, sound_object_id

NAME, FOLDER = "Sampler pool test", "Tests"
OBJECT_ID = b"HexBoardPoolTest"
PRESET, APPLY_ONLY = 7, 1
SAMPLER_NAME = 0x28


def tlv(tag, data):
    return bytes([tag]) + struct.pack("<H", len(data)) + data


def instrument(pcm_bytes, recordings=4):
    """An HBC1 instrument using every frame, looped end to end so that playing
    notes sweeps all of the pool instead of its first part."""
    frames = pcm_bytes // 2
    length = frames // recordings
    edges = [20.0, 180.0, 360.0, 720.0, 20000.0]
    assets, zones, samples = b"", b"", []
    for index in range(recordings):
        count = length if index < recordings - 1 else frames - length * (recordings - 1)
        root, rate = 130.8128 * 2 ** index, 22050.0
        cycles = max(1, round(count * root / rate))
        rate = count * root / cycles  # whole cycles, so the loop is seamless
        samples += [round(9000 * math.sin(2 * math.pi * cycles * n / count)) for n in range(count)]
        assets += struct.pack("<IIIIffB7x", length * index, count, 0, count, rate, root, 1)
        zones += struct.pack("<HBBffHHHHHHHH20x", index, 1, 127, edges[index], edges[index + 1],
                             32768, 256, 5, 0, 65535, 100, 0, 0)
    pcm = struct.pack(f"<{frames}h", *samples)
    metadata = bytearray(struct.pack("<4sHHIIIIHHI32s", b"HBC1", 1, 64, 64 + len(assets) + len(zones) + len(pcm),
                                     frames, zlib.crc32(pcm), 0, recordings, recordings, 0, b"Pool test"))
    metadata += assets + zones
    struct.pack_into("<I", metadata, 20, zlib.crc32(bytes(metadata)))
    return bytes(metadata) + pcm


def sound(pcm_bytes):
    body = (b"HBS1" + bytes([PRESET, 1, 0, 0]) + tlv(0x01, NAME.encode()) + tlv(0x02, OBJECT_ID) + tlv(0x06, FOLDER.encode())
            + tlv(0x20, bytes([9])) + tlv(0x21, bytes([48, 0, 57, 0, 59, 0, 75, 0])) + tlv(0x23, bytes(1))
            + tlv(0x28, b"Pool test") + tlv(0x29, bytes(1)))
    return b"HXS1" + struct.pack("<H", len(body)) + body + instrument(pcm_bytes)


def read_object(board, kind, handle):
    """Like Board.read, for any object type."""
    original = board.send
    def send(message, data, transaction):
        if message == 0x22:
            data = [kind, *data[1:]]
        original(message, data, transaction)
    board.send = send
    try:
        return board.read(handle)
    finally:
        del board.send


def apply_preset(board, body):
    transfer, crc = 2, zlib.crc32(body)
    board.request(0x24, [PRESET, *number(16383, 2), *number(transfer, 2), 1, 0, *number(len(body), 4),
                         *number(crc, 5), *number(96, 2), APPLY_ONLY], 6)
    count = 0
    for offset in range(0, len(body), 96):
        chunk = body[offset:offset + 96]
        board.request(0x25, [*number(transfer, 2), *number(count, 3), *number(offset, 4),
                             *number(len(chunk), 2), sum(chunk) & 127, *pack(chunk)], 6)
        count += 1
    board.request(0x26, [*number(transfer, 2), *number(count, 3)], 6)
    board.request(0x27, [*number(transfer, 2), *number(len(body), 4), *number(crc, 5), APPLY_ONLY], 6)


def has_tag(body, wanted):
    cursor = 8
    while cursor + 3 <= len(body):
        tag, length = body[cursor], struct.unpack_from("<H", body, cursor + 1)[0]
        if tag == wanted:
            return True
        cursor += 3 + length
    return False


def wavetable_sound(board):
    for row in board.sounds():
        body = read_object(board, PRESET, row["handle"])
        if not has_tag(body, SAMPLER_NAME):
            return body
    raise RuntimeError("The board has no wavetable sound to switch to")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", default="HexBoard virtual-cable")
    parser.add_argument("--switches", type=int, default=50, help="Round trips between the engines")
    parser.add_argument("--stores", type=int, default=20, help="Quick store-and-play uploads of small sounds")
    parser.add_argument("--keep", action="store_true", help="Leave the test sound stored and playing")
    parser.add_argument("--output", type=Path, default=Path("build/stability/sampler-engine.json"))
    args = parser.parse_args()
    board, report, row, wavetable = Board(args.port), {"passed": False}, None, None
    try:
        report["before"] = before = board.status()
        wavetable = wavetable_sound(board)
        store_heap = []
        for index in range(args.stores):
            size = 2048 + 512 * (index % 4)
            board.upload(sound(size))
            status = board.status()
            assert status["active"], f"store {index}: the sampler did not start"
            store_heap.append(status["free_heap"])
            row = row or next(r for r in board.sounds() if r["id"] == OBJECT_ID)
            if index % 5 == 0:
                assert board.read(row["handle"]).endswith(instrument(size)), f"store {index}: samples differ"
        if store_heap:
            report["stores"], report["stores_free_heap"] = args.stores, [min(store_heap), max(store_heap)]
            assert store_heap[-1] >= store_heap[0] - 256, f"free heap fell from {store_heap[0]} to {store_heap[-1]}"
        body = sound(before["pcm_bytes"])
        assert sound_object_id(body) == OBJECT_ID
        started = time.monotonic()
        board.upload(body)
        report["store_and_play_s"] = round(time.monotonic() - started, 2)
        row = next(r for r in board.sounds() if r["id"] == OBJECT_ID)
        stored = board.read(row["handle"])
        offset = 6 + struct.unpack_from("<H", body, 4)[0]
        assert stored[6 + struct.unpack_from("<H", stored, 4)[0]:] == body[offset:], "stored samples differ"
        assert board.status()["active"], "the sampler did not start"
        preset = read_object(board, PRESET, row["handle"])
        to_wavetable, to_sampler, heap = [], [], []
        for index in range(args.switches):
            started = time.monotonic()
            apply_preset(board, wavetable)
            to_wavetable.append(time.monotonic() - started)
            assert not board.status()["active"], f"switch {index}: still on the sampler"
            started = time.monotonic()
            apply_preset(board, preset)
            to_sampler.append(time.monotonic() - started)
            status = board.status()
            assert status["active"], f"switch {index}: the sampler did not load"
            heap.append(status["free_heap"])
        report["switches"] = args.switches
        if args.switches:
            report["to_wavetable_ms"] = [round(1000 * f(to_wavetable)) for f in (min, max)]
            report["to_sampler_ms"] = [round(1000 * f(to_sampler)) for f in (min, max)]
            report["free_heap"] = [min(heap), max(heap)]
            assert heap[-1] >= heap[0] - 256, f"free heap fell from {heap[0]} to {heap[-1]}"
        report["passed"] = True
    except BaseException as error:
        report["error"] = repr(error)
        raise
    finally:
        try:
            if row and not args.keep:
                apply_preset(board, wavetable)
                board.request(0x29, [PRESET, *number(row["handle"], 2), 0], 6)
        finally:
            board.close()
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
