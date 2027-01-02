#!/usr/bin/env python3
"""Run portable firmware checks with address and undefined-behavior sanitizers.

    python3 scripts/test_host.py             every test
    python3 scripts/test_host.py my_synth    the ones with this in their file name, and what they print
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent


def run(*command):
    return subprocess.run(command, cwd=ROOT, check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True).stdout


def run_cpp(test, flags, directory):
    sources = [str(test)]
    if test.name == "preset_sync_packing_test.cpp":
        sources.append(str(ROOT / "src/firmware/storage/PresetSyncPacking.cpp"))
    executable = str(Path(directory) / test.stem)
    run(os.environ.get("CXX", "c++"), *flags, *sources, "-o", executable)
    return run(executable)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*", help="run only the tests with one of these in their file name")
    names = parser.parse_args().names
    tests = [test for pattern in ("*_test.cpp", "test_*.py") for test in sorted((ROOT / "tests").glob(pattern))
             if not names or any(name in test.name for name in names)]
    if not tests:
        raise SystemExit(f"No test in tests/ has {' or '.join(names)} in its name")
    flags = ["-std=c++17", "-O1", "-g", "-fno-omit-frame-pointer",
             "-fsanitize=address,undefined", "-fno-sanitize-recover=all",
             "-I", "src/firmware/engine"]
    if sys.platform == "darwin":
        sdk = subprocess.check_output(["xcrun", "--show-sdk-path"], text=True).strip()
        flags += ["-isystem", str(Path(sdk) / "usr/include/c++/v1")]
    failed = []
    # Half the processors: a board test or a build may be running as well.
    workers = max(1, (os.cpu_count() or 2) // 2)
    with tempfile.TemporaryDirectory(prefix="hexboard-host-tests-") as directory, \
            ThreadPoolExecutor(workers) as pool:
        jobs = {pool.submit(run_cpp, test, flags, directory) if test.suffix == ".cpp"
                else pool.submit(run, sys.executable, str(test)): test.name for test in tests}
        for job in as_completed(jobs):
            error = job.exception()
            print(f"{'FAIL' if error else 'PASS'} {jobs[job]}", flush=True)
            if error:
                failed.append(jobs[job])
                print(getattr(error, "stdout", None) or error, flush=True)
            elif names and job.result():
                print(job.result(), end="", flush=True)
    if failed:
        print(f"{len(failed)} of {len(jobs)} failed: {', '.join(sorted(failed))}", file=sys.stderr)
        return 1
    print(f"{len(jobs)} passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
