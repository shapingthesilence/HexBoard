#!/usr/bin/env python3
"""Check that only reviewed code reaches the engine region.

    check_engine_image.py HexBoard.ino.elf [--uf2 HexBoard_Update.uf2]

The wavetable engine's code and tables share their memory with sampler recordings
and apps, so a call or write from anywhere else can hit something that is not
there. A new reference fails the build until it is added to ENTRIES, which is a
claim that what it uses is always loaded when it happens. The image itself must not use
flash: Core 1 runs it, and a flash read can make an audio block late.

Needs an ELF linked with --emit-relocs, which records what every address means.
"""
import argparse
import bisect
from collections import defaultdict
from pathlib import Path
import struct
import subprocess
import sys

IMAGE, ZEROED, SAMPLES = ".hb_wave", "__hb_wave_end", "__hb_wave_bss_end"
FLASH, RAM = range(0x10000000, 0x107FF000), range(0x20000000, 0x20042000)
ALLOCATED, NO_DATA, SYMBOLS, RELOCATIONS = 2, 8, 2, 9

# Caller -> what it uses in the region. Names include their namespace.
ENTRIES = {
    # Renders only while wavetableEngineLoaded is set.
    "fillAudioDmaBuffer": {"renderAudioOutputLevels"},
    # Loading a wavetable, which first makes sure the wavetable engine is loaded.
    "initializeSynthWaveTables": {"resetSynthRenderCaches", "synthWavetableSamples"},
    "generateBasicSynthWavetable": {"synthWavetableSamples"},
    "loadSynthWavetableFromCatalog": {"synthWavetableSamples"},
    "loadActiveSynthWavetableSamples": {"synthWavetableSamples"},
    "loadActiveSynthWavetableSamplesFromFile": {"synthWavetableSamples"},
    "initializeSynthPitchModLookup": {"synthPitchModNegativeQ16ByQ4", "synthPitchModPositiveQ16ByQ4"},
    "initializeSynthFxModScaleLookup": {"synthFxModScaleByDepth"},
    "loadSelectedSynthWavetable": {"resetSynthRenderCaches"},
    "applyParsedSynthWavetableToRuntime": {"resetSynthRenderCaches"},
    "applyParsedSynthWavetableFileToRuntime": {"resetSynthRenderCaches"},
    "readBasicWavetableAnchorSample": {"readTriangleWaveSample", "readSquareWaveSample"},
    "rebuildActiveSynthWavetableFixedMipsFromBase": {"activeSynthWavetableMipFrame"},
    "initializeSynthWavetableFramePositionLookup": {"synthWavetableFramePositionByAmount"},
    # Pass the release tables on; updateEnvelopeReleaseIncrementTable checks first.
    "updateEnvelopeParamsFromSettings": {"envelopeReleaseIncrementByLevel"},
    "updateEffectEnvelopeParamsFromSettings": {"effectEnvelopeReleaseIncrementByLevel"},
    "rebuildEnvelopeReleaseTables": {"envelopeReleaseIncrementByLevel", "effectEnvelopeReleaseIncrementByLevel"},
    # Recordings: written inside an audio pause, read only while the sampler is active.
    "(anonymous namespace)::loadInstrument": {"samplerRecordings"},
    "compactSamplerRecordingsIntact": {"samplerRecordings"},
    "renderCompactSamplerMix": {"samplerRecordings"},
    # Replace the contents inside an audio pause.
    "loadWavetableEngineImage": {"__hb_wave_begin", "__hb_wave_end", "__hb_wave_load", "__hb_wave_bss_end"},
    "serviceAppHost": {"__hb_region_begin", "__hb_region_end"},
    "(anonymous namespace)::loadRequestedApp": {"__hb_region_begin", "__hb_region_end"},
}


class Elf:
    def __init__(self, path):
        self.data = data = path.read_bytes()
        programs, sections = struct.unpack_from("<II", data, 28)
        program_count, = struct.unpack_from("<H", data, 44)
        count, names = struct.unpack_from("<HH", data, 48)
        raw = [struct.unpack_from("<8I", data, sections + 40 * i) for i in range(count)]
        self.sections = [dict(zip(("name", "type", "flags", "address", "offset", "size", "link", "info"), entry)) for entry in raw]
        strings = self.sections[names]["offset"]
        for section in self.sections:
            section["name"] = self.text(strings + section["name"])
        self.segments = [struct.unpack_from("<5I", data, programs + 32 * i) for i in range(program_count)]
        table = next(s for s in self.sections if s["type"] == SYMBOLS)
        strings = self.sections[table["link"]]["offset"]
        self.symbols = []
        for at in range(table["offset"], table["offset"] + table["size"], 16):
            name, value, _, info, _, section = struct.unpack_from("<IIIBBH", data, at)
            self.symbols.append((self.text(strings + name), value, info & 15, section))

    def text(self, at):
        return self.data[at:self.data.index(b"\0", at)].decode()

    def section(self, name):
        return next(s for s in self.sections if s["name"] == name)

    def contents(self, section):
        return self.data[section["offset"]:section["offset"] + section["size"]]

    def flash_address(self, section):
        for kind, offset, _, physical, size in self.segments:
            if kind == 1 and offset <= section["offset"] and section["offset"] + section["size"] <= offset + size:
                return physical + section["offset"] - offset


def demangled(names):
    roots = [*Path.home().glob("Library/Arduino15"), *Path.home().glob(".arduino15")]
    tools = [str(t) for root in roots for t in root.glob("packages/rp2040/tools/pqt-gcc/*/bin/arm-none-eabi-c++filt")]
    output = subprocess.run([sorted(tools)[-1] if tools else "c++filt"], input="\n".join(names), capture_output=True, text=True, check=True).stdout
    # "void (anonymous namespace)::name(int) [clone .part.0]" -> "(anonymous namespace)::name"
    anonymous = "(anonymous namespace)"
    return {name: full.replace(anonymous, "\0").split("(")[0].split(" [")[0].split(" ")[-1].replace("\0", anonymous)
            for name, full in zip(names, output.splitlines())}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("elf", type=Path)
    parser.add_argument("--uf2", type=Path)
    args = parser.parse_args()
    elf, errors = Elf(args.elf), []
    image = elf.section(IMAGE)
    value = {name: v for name, v, _, _ in elf.symbols if name}
    begin, zeroed, samples, end = (value[n] for n in ("__hb_region_begin", ZEROED, SAMPLES, "__hb_region_end"))
    region = range(begin, end)

    if image["address"] != begin or begin + image["size"] != zeroed:
        errors.append("the image does not fill the start of the region")
    load = elf.flash_address(image)
    if load != value["__hb_wave_load"]:
        errors.append("the image's flash copy is not where the loader reads it")
    for section in elf.sections:
        if not section["flags"] & ALLOCATED or not section["size"]:
            continue
        if section["name"].startswith(".hb_") and section["name"] not in (IMAGE, ".hb_region"):
            errors.append(f"unknown section {section['name']}: a misspelled WAVE_ macro?")
        elif section["name"] not in (IMAGE, ".hb_region") and section["address"] < end and begin < section["address"] + section["size"]:
            errors.append(f"{section['name']} overlaps the engine region")
    if value["__bss_start__"] < end and begin < value["__bss_end__"]:
        errors.append("startup clears the engine region")

    if args.uf2:
        raw, flash = args.uf2.read_bytes(), {}
        for at in range(0, len(raw), 512):
            address, size = struct.unpack_from("<II", raw, at + 12)
            flash[address] = raw[at + 32:at + 32 + size]
        copy = bytearray()
        for address in range(load & ~255, load + image["size"], 256):
            copy += flash.get(address, b"")
        if bytes(copy[load & 255:(load & 255) + image["size"]]) != elf.contents(image):
            errors.append(f"{args.uf2.name} does not hold the image")

    spans = defaultdict(list)
    for name, v, kind, section in elf.symbols:
        if name and kind in (1, 2):
            spans[section].append((v & ~1 if kind == 2 else v, name))
    for entries in spans.values():
        entries.sort()

    def owner(section, address):
        entries = spans[section]
        i = bisect.bisect_right(entries, (address, "\uffff")) - 1
        return entries[i][1] if i >= 0 else elf.sections[section]["name"]

    references, relocations = set(), 0
    for table in elf.sections:
        source = elf.sections[table["info"]] if table["type"] == RELOCATIONS else None
        if not source or not source["flags"] & ALLOCATED or source["type"] == NO_DATA:
            continue
        for at in range(table["offset"], table["offset"] + table["size"], 8):
            where, info = struct.unpack_from("<II", elf.data, at)
            relocations += 1
            name, address, kind, section = elf.symbols[info >> 8]
            inside = source["name"] == IMAGE
            caller = owner(table["info"], where)
            if name.startswith("__hb_") or name == "samplerRecordings":
                if not inside:
                    references.add((False, caller, name))
                continue
            if not 0 < section < 0xFF00:
                continue
            # An absolute word already holds the final address. A named symbol counts
            # too: a pointer to the end of a table is outside it.
            final = address
            if info & 255 == 2:
                final, = struct.unpack_from("<I", elf.data, source["offset"] + where - source["address"])
            for target in {final & ~1} if kind == 3 else {final & ~1, address & ~1}:
                if (target in region) != inside and (target in region or target in FLASH):
                    references.add((inside, caller, name if name and kind != 3 else owner(section, target)))
    if not relocations:
        sys.exit(f"{args.elf}: no relocations; link with --emit-relocs")

    short = demangled(sorted({n for _, a, b in references for n in (a, b)}))
    for inside, caller, target in sorted(references):
        caller, target = short[caller], short[target]
        if inside:
            errors.append(f"{caller} is in the image but uses {target} in flash")
        elif target not in ENTRIES.get(caller, ()):
            errors.append(f"{caller} uses {target}, which is not always loaded; review it and add it to ENTRIES")
    for error in errors:
        print(f"error: {error}", file=sys.stderr)
    print(f"wavetable engine: {zeroed - begin} bytes loaded, {samples - zeroed} zeroed, {end - samples} samples; "
          f"region {end - begin}; {len(references)} reviewed entries")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
