# Apps

An app is a small program, such as a game, that runs on the original HexBoard in
place of the sound engine. While it runs it has the engine region, about 83 KB of
RAM, and can use Core 1. Leaving it restores the synth or sampler.

An app is built into the firmware or installed as a file through HexBoard Sync. Both
use the same image and appear together under `Apps` on the main menu.

[`AppInterface.h`](../src/firmware/engine/AppInterface.h) is the contract and
documents every function. [`apps/template`](../apps/template/template.cpp) is the
smallest useful app, [`apps/echo`](../apps/echo/echo.cpp) is a complete game, and
[`apps/pluck`](../apps/pluck/pluck.cpp) is a complete instrument: it plays plucked
strings in the user's tuning, from the keys and MIDI. Echo is built in; Pluck is not.

## Add An App

1. Copy `apps/template/` to `apps/<name>/`. An app is one or more `.c` or `.cpp`
   files. They may include `AppInterface.h` and nothing else from the firmware.
2. In its `HB_APP(...)` header, give it a name of up to 31 characters and its own
   random 16-byte `object_id`; keep that ID across versions.
3. Build it in, in the order it should appear in the menu:

```sh
make APPS="apps/echo apps/<name>"
```

`scripts/build_app.py` compiles each folder, links it at the region's address,
fills in sizes and checksums, and embeds it. The build fails if an app is too
large, has static constructors, still has the template's ID, or needs something
outside itself. There is no `printf` or `malloc`: `apps/echo` shows how to write a
number on the screen, and `HbHost` has the app's `memory`.

An app folder needs no change to firmware source, settings keys or the menu.

## Make An Installable App

```sh
python3 scripts/build_app.py <folder>
```

This writes `build/apps/<name>.hbapp` without a firmware build; the folder may be
anywhere. It needs this repository and the Arduino RP2040 core, whose compiler it
finds itself. Install the file with **Apps** in HexBoard Sync, and share the same file.

- Give the app its own random `object_id` and keep it: the board replaces the
  installed app with the same ID. An ID of a built-in app is refused.
- Raise `app_version` for each release, and name the interface version the script
  prints: the app runs only on firmware with the same one.
- Code, data and zeroed data may take 81,920 bytes together.
- `start`, `tick`, `event` and `stop` run on Core 0's 4 KiB stack, which has no
  guard. Keep their locals below about 2 KB in all and put buffers in `memory`.

## Installed Apps

`engine/AppStore.cpp` keeps each image in `/apps/<object id>.hbapp`. The file's own
header is the only record of it: there is no index, and starting up does not read the
folder. Up to 16 can be installed.

- An upload is complete and checked before one rename makes it the installed app, so
  losing power leaves the old version or the new one.
- Anything with MIDI access can install or replace an app, so the board adds one byte
  to the end of each file it installs. Picking such an app, marked `New` in the menu,
  only removes that byte and says `Press again to start`.
- Starting reads the file straight into the engine region and checks it there. If the
  read or the checksum fails, the app never runs and the sound engine returns.
- An app with a built-in app's object id cannot be installed. If a firmware update
  builds in an app that was installed, the menu offers the built-in one.
- An app made for another interface version stays listed, marked `Update`, and can be
  updated or removed.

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

## Keys, Pitch And MIDI

- `key_pitch()` gives a key's pitch in the user's tuning, layout and transposition.
- The seven command buttons send key events as well. Their `key_position()` returns 0
  and their `key_pitch()` is 0. The pitch and modulation wheels they normally move do
  not run, so an app reads the buttons and decides what they do.
- `HB_EVENT_MIDI` brings channel messages and the MIDI clock. Like `midi_send()`, it
  uses the MIDI connections that the user turned on.

## What The Firmware Keeps Doing

- It scans keys, decodes the encoder, drives the lights and screen, and services USB.
- Holding the encoder button for 1.5 seconds leaves any app.
- A watchdog restarts the board if the app does not return control for four
  seconds. The board then starts normally and shows `App stopped responding`.
  After a crash it restarts at once and shows `App crashed`; `HBSYS?` on the USB
  serial port then gives the address.
- The synth, sequencer, menus and saving are stopped. Unsaved settings are saved
  before the app starts when Auto-save is on.
- Sync can connect, but every other request is answered with `Busy`. A request to
  start delegated control is answered as busy too.

Apps are native code without memory protection. A faulty one can crash the board
or damage saved data, so build in only source you have read and install only apps
you trust. Installing never runs an app: only choosing it on the board does, twice
the first time.

## Compatibility

An app image records the interface version it was built for. While the major
version is 0 the firmware accepts only an exact match, so a firmware update that
changes the interface needs updated apps too. Afterwards, new functions are appended
and raise the minor version; any other change raises the major one. The header fields
up to `app_version` never move, so any firmware can name and remove any app.

## Test

`python3 scripts/test_host.py` checks image validation, cuts the power at every step
of installing, updating and removing on a simulated flash chip, and plays Echo and
Pluck against a stand-in host table. Copy one of `tests/*_app_test.cpp` to test an app
the same way.

To test the app host on a connected board, build in the test apps, install that
Update image, then run the script with `mido`, `python-rtmidi` and `pyserial`:

```sh
make APPS="apps/echo apps/tests/core1 apps/tests/audio apps/tests/input apps/tests/hang apps/tests/crash"
python scripts/test_apps.py
```

On a normal build, run `python3 scripts/build_app.py apps/tests/*` and add
`--install build/apps` instead. The script then uploads the test apps as Sync does,
checks every refusal, and removes them afterwards.

It starts and stops apps from both sound engines and checks that the engine and
free heap return, exercises keys, MIDI input, encoder and the exit hold, and hangs and
crashes an app to confirm the restarts. It changes the current sound. Never release a build that
contains `apps/tests`.

On the USB serial port, `HBAPP 0` to `HBAPP 9` starts an app by its position
in Sync's list and `HBAPP -` stops it. The board reports `HBAPP started=`, `HBAPP log=`,
`HBAPP error=` and `HBAPP stopped`.
