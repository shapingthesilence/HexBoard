#!/usr/bin/env python3
"""Installed apps on the real LittleFS: refusals, limits and power cuts."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent


def littlefs():
    for base in (Path.home() / "Library/Arduino15", Path.home() / ".arduino15"):
        found = sorted(base.glob("packages/rp2040/hardware/rp2040/*/libraries/LittleFS/lib/littlefs"))
        if found:
            return found[-1]


def main():
    library = littlefs()
    if not library:
        print("SKIP: the Arduino RP2040 core is not installed")
        return 0
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        boundary = '#include "app_store_runtime.h"\n'
        # Firmware and Arduino includes are replaced by the boundary header.
        header = (ROOT / "src/firmware/engine/AppStore.h").read_text().replace("#include <LittleFS.h>\n", boundary)
        (work / "AppStore.h").write_text(header)
        source = (ROOT / "src/firmware/engine/AppStore.cpp").read_text()
        source = re.sub(r'#include ("\.\./.*"|"EngineRegion.h")\n', "", source)
        (work / "BuiltinApps.h").write_text("")  # The test supplies its own apps.
        (work / "AppStore.cpp").write_text(source)
        sanitize = ["-fsanitize=address,undefined", "-fno-sanitize-recover=all"]
        objects = []
        for name in ("lfs.c", "lfs_util.c"):
            objects.append(str(work / (name + ".o")))
            subprocess.run(["cc", "-O2", "-fexceptions", "-DLFS_NO_DEBUG", "-DLFS_NO_WARN", "-DLFS_NO_ERROR", "-c", str(library / name), "-o", objects[-1]], check=True)
        flags = ["-std=c++17", "-O1", "-g", *sanitize, "-I", str(work), "-I", str(ROOT / "tests/support"),
                 "-I", str(ROOT / "src/firmware/engine"), "-I", str(library)]
        if sys.platform == "darwin":
            sdk = subprocess.check_output(["xcrun", "--show-sdk-path"], text=True).strip()
            flags += ["-isystem", str(Path(sdk) / "usr/include/c++/v1")]
        program = str(work / "app_store_test")
        subprocess.run([os.environ.get("CXX", "c++"), *flags, str(work / "AppStore.cpp"),
                        str(ROOT / "tests/support/app_store_runtime.cpp"), *objects, "-o", program], check=True)
        # Cutting the power abandons what the file system had allocated.
        subprocess.run([program], check=True, env={**os.environ, "ASAN_OPTIONS": "detect_leaks=0"})
    return 0


if __name__ == "__main__":
    sys.exit(main())
