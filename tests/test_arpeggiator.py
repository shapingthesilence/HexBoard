#!/usr/bin/env python3
"""Compare the arpeggiator and its voices with a reference scheduler, event by event."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
HEADERS = ("FirmwareModule.h", "synth/SynthAudioInternal.h", "sequencer/SequencerTransport.h", "midi/NoteDispatch.h")


def main():
    with tempfile.TemporaryDirectory(prefix="hexboard-arpeggiator-") as directory:
        mirror = Path(directory)
        for name in HEADERS:
            (mirror / name).parent.mkdir(exist_ok=True)
            (mirror / name).write_text(f'#pragma once\n#include "{ROOT / "tests/support/arpeggiator_runtime.h"}"\n')
        for name in ("SynthVoiceAllocation.cpp", "SynthDefaults.h"):
            shutil.copyfile(ROOT / "src/firmware/synth" / name, mirror / "synth" / name)
        flags = ["-std=c++17", "-O2", "-Wall", "-Wextra", "-Werror", "-g", "-fno-omit-frame-pointer",
                 "-fsanitize=address,undefined", "-fno-sanitize-recover=all"]
        if sys.platform == "darwin":
            sdk = subprocess.check_output(["xcrun", "--show-sdk-path"], text=True).strip()
            flags += ["-isystem", str(Path(sdk) / "usr/include/c++/v1")]
        executable = str(mirror / "arpeggiator_test")
        subprocess.run([os.environ.get("CXX", "c++"), *flags, "-I", str(mirror), "-I", str(ROOT / "core"),
                        str(ROOT / "tests/support/arpeggiator_runtime.cpp"), "-o", executable], check=True)
        subprocess.run([executable], check=True)


if __name__ == "__main__":
    main()
