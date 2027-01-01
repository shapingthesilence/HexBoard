# Apps

An app is a small program, such as a game, that runs on the original HexBoard in
place of the sound engine. While it runs it has the engine region, about 72 KB of
RAM, and can use Core 1. Leaving it restores the synth or sampler.

Apps are compiled into the firmware. The image format also allows loading one from
a file, but installing apps through Sync is not implemented.

[`AppInterface.h`](../src/firmware/engine/AppInterface.h) is the contract and
documents every function. [`apps/echo`](../apps/echo/echo.cpp) is a complete example.

## Add An App

1. Create `apps/<name>/` with one or more `.c` or `.cpp` files. They may include
   `AppInterface.h` and nothing else from the firmware.
2. Define one header with `HB_APP(...)`. Give it a name of up to 31 characters and
   its own random 16-byte `object_id`; keep that ID across versions.
3. Build it in, in the order it should appear in the menu:

```sh
make APPS="apps/echo apps/<name>"
```

`scripts/build_app.py` compiles each folder, links it at the region's address,
fills in sizes and checksums, and embeds it. The build fails if an app is too
large, has static constructors, or needs something outside itself.

An app folder needs no change to firmware source, settings keys or the menu.

## Lifecycle

| Function | Core | Use |
| --- | --- | --- |
| `start` | 0 | Keep the `HbHost` pointer and set up. Return 0 when ready |
| `tick` | 0 | Called repeatedly. Return within milliseconds |
| `event` | 0 | Keys, encoder turns and the encoder button |
| `stop` | 0 | Called last, after Core 1 has left the app |
| `audio_block` | 1 | Fill a block with 16-bit mono sound. Core 0 makes the first two blocks |
| `core1_run` | 1 | Own Core 1, without sound, until `stop_requested()` |

Use `audio_block` or `core1_run`, not both. Both must stay in RAM code: no flash
calls, allocation, locks or masked interrupts. App code always runs from RAM, and
only the host functions marked "either core" may be called from them. Data shared
between the cores needs the usual ordering; Echo shows a simple case.

`memory` and `memory_bytes` describe the zeroed RAM left after the app's own code
and data. Sound follows the user's volume and output. Lights follow the user's
brightness and current limit.

## What The Firmware Keeps Doing

- It scans keys, decodes the encoder, drives the lights and screen, and services USB.
- Holding the encoder button for five seconds leaves any app.
- A watchdog restarts the board if the app does not return control for four
  seconds. The board then starts normally and shows `App stopped responding`.
- The synth, sequencer, menus and saving are stopped. Unsaved settings are saved
  before the app starts when Auto-save is on.
- Sync can connect, but every other request is answered with `Busy`. A request to
  start delegated control is answered as busy too.

Apps are native code without memory protection. A faulty one can crash the board
or damage saved data, so build in only source you have read.

## Compatibility

An app image records the interface version it was built for. While the major
version is 0 the firmware accepts only an exact match. Afterwards, new functions
are appended and raise the minor version; any other change raises the major one.

## Test

`python3 scripts/test_host.py` checks image validation and plays Echo against a
stand-in host table. Copy `tests/echo_app_test.cpp` to test an app the same way.

To test the app host on a connected board, build in the test apps, install that
Update image, then run the script with `mido`, `python-rtmidi` and `pyserial`:

```sh
make APPS="apps/echo apps/tests/core1 apps/tests/audio apps/tests/input apps/tests/hang"
python scripts/test_apps.py
```

It starts and stops apps from both sound engines and checks that the engine and
free heap return, exercises keys, encoder and the exit hold, and hangs an app to
confirm the restart. It changes the current sound. Never release a build that
contains `apps/tests`.

On the USB serial port, `HBAPP 0` to `HBAPP 9` starts an app by its menu position
and `HBAPP -` stops it. The board reports `HBAPP started=`, `HBAPP log=`,
`HBAPP error=` and `HBAPP stopped`.
