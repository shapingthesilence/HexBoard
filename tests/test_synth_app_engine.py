#!/usr/bin/env python3
"""Play the synth-app engine with the firmware's own voices, envelopes and a stand-in app."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
BOUNDARY = ("FirmwareModule.h", "synth/SynthAudioInternal.h", "sequencer/SequencerTransport.h", "midi/NoteDispatch.h",
            "storage/PersistentDataModels.h", "app/FaultGuard.h")
REAL = ("synth/SynthVoiceAllocation.cpp", "synth/SynthEnvelopes.cpp", "synth/SynthAppEngine.cpp", "synth/SynthAppEngine.h",
        "synth/SynthEngine.h", "synth/SynthDefaults.h", "synth/VolumeEnvelopeModulation.h", "engine/AppInterface.h")


def main():
    with tempfile.TemporaryDirectory(prefix="hexboard-synth-app-") as directory:
        mirror = Path(directory)
        for name in BOUNDARY + REAL:
            (mirror / name).parent.mkdir(exist_ok=True)
        for name in BOUNDARY:
            (mirror / name).write_text(f'#pragma once\n#include "{ROOT / "tests/support/synth_app_runtime.h"}"\n')
        for name in REAL:
            shutil.copyfile(ROOT / "src/firmware" / name, mirror / name)
        flags = ["-std=c++17", "-O2", "-Wall", "-Wextra", "-Werror", "-g", "-fno-omit-frame-pointer",
                 "-fsanitize=address,undefined", "-fno-sanitize-recover=all"]
        if sys.platform == "darwin":
            sdk = subprocess.check_output(["xcrun", "--show-sdk-path"], text=True).strip()
            flags += ["-isystem", str(Path(sdk) / "usr/include/c++/v1")]
        executable = str(mirror / "synth_app_test")
        subprocess.run([os.environ.get("CXX", "c++"), *flags, "-I", str(mirror), "-I", str(ROOT / "core"),
                        str(ROOT / "tests/support/synth_app_runtime.cpp"), "-o", executable], check=True)
        subprocess.run([executable], check=True)


if __name__ == "__main__":
    main()
