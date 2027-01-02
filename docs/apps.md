# Apps

An app is a small program that runs on the original HexBoard in place of the sound
engine, in the engine region: about 83 KB of RAM. There are two types.

| | Full-screen app | Synth app |
| --- | --- | --- |
| For | A game, or anything with its own screen | A new kind of sound |
| Takes over | Keys, lights, screen, knob, sound and MIDI | Only how a note sounds |
| Keeps working | Nothing else, until the player leaves | Tuning, layouts, lights, MIDI, wheels, arpeggiator, menus, Sync |
| Its settings | Its own business; nothing is saved | On the Synth menu, and saved with each sound |
| Start from | [`apps/template`](../apps/template/template.cpp) | [`apps/synth-template`](../apps/synth-template/synth.cpp) |
| Complete example | [`apps/echo`](../apps/echo/echo.cpp), a memory game | [`apps/pluck`](../apps/pluck/pluck.cpp), plucked strings |

An app is built into the firmware or installed as a file through HexBoard Sync. Both
use the same image and appear together under `Apps` on the main menu. Echo is built
in; Pluck is not. The `Sequencer` at the top of that list is part of the firmware.

[`AppInterface.h`](../src/firmware/engine/AppInterface.h) is the contract and
documents every function. Read it beside a template: it is short.

## Your First App

You need this repository and its tools ([Set up](../CONTRIBUTING.md#set-up)), and a
HexBoard with the firmware from the same version of the repository.

1. Copy a template, for example `cp -r apps/synth-template apps/my-synth`. Rename the
   file in it if you like: every `.c` and `.cpp` in the folder is built.
2. At the end of that file, change the name (up to 31 characters) and the object ID.
   `python3 scripts/build_app.py --new-id` prints a new one. Keep the ID from then on: it
   is how the HexBoard knows a new version from another app.
3. Build it. This makes the same checks as the HexBoard, and says what is wrong:

   ```sh
   python3 scripts/build_app.py apps/my-synth
   ```

4. Connect the HexBoard, open HexBoard Sync in Chrome or Edge, choose **Apps**, then
   **Install app…**, and pick `build/apps/my-synth.hbapp`.
5. On the HexBoard, open `Apps` and press your app. It asks you to press again, because
   it is new. A synth app then opens the Synth menu, and its settings are in the `App` row.
6. Change something, and repeat steps 3 to 5. Installing replaces the earlier version.
   A synth app that is playing goes on as it was until you pick the new one.

`host->log("text")` prints `HBAPP log=text` on the USB serial port, in a synth app only
from `start`. If the board restarts, type `HBSYS?` there. It gives the address of the
crash as `pc`, and this names the line, if the app is still the one that crashed:

```sh
python3 scripts/build_app.py apps/my-synth --where 0x20000234
```

You can also [play the app on your computer](#test), which is quicker than installing it.

An app is one or more `.c` or `.cpp` files that include `AppInterface.h` and nothing
else from the firmware. There is no `printf` or `malloc`: `apps/echo` shows how to write
a number on the screen, and `HbHost` has the app's `memory`.

## Build An App In

List the folders, in the order they should have in the menu:

```sh
make APPS="apps/echo apps/<name>"
```

`scripts/build_app.py` compiles each folder, links it at the region's address,
fills in sizes and checksums, and embeds it. The build fails if an app is too
large, has static constructors, still has a template's ID, or needs something
outside itself.

An app folder needs no change to firmware source, settings keys or the menu.

## Share An App

`python3 scripts/build_app.py <folder>` writes `build/apps/<name>.hbapp` without a
firmware build; the folder may be anywhere. It needs this repository and the Arduino RP2040 core, whose compiler it
finds itself. Share that file.

- Give the app its own random `object_id` and keep it: the board replaces the
  installed app with the same ID. An ID of a built-in app is refused.
- Raise `app_version` for each release, and name the interface version the script
  prints: the app runs only on firmware with the same one.
- Code, data and zeroed data may take 81,920 bytes together.

## Installed Apps

`engine/AppStore.cpp` keeps each image in `/apps/<object id>.hbapp`. The file's own
header is the only record of it: there is no index, and starting up does not read the
folder. Up to 16 can be installed.

- An upload is complete and checked before one rename makes it the installed app, so
  losing power leaves the old version or the new one.
- Anything with MIDI access can install or replace an app, so the board adds one byte
  to the end of each file it installs. Picking such an app, marked `New` in the menu,
  only removes that byte and says `Press again to start`.
- Only that pick approves an app. A sound that names an unapproved app plays with the
  wavetable synth and says so, whoever loaded the sound.
- Starting reads the file straight into the engine region and checks it there. If the
  read or the checksum fails, the app never runs and the sound engine returns.
- An app with a built-in app's object id cannot be installed. If a firmware update
  builds in an app that was installed, the menu offers the built-in one.
- An app made for another interface version stays listed, marked `Update`, and can be
  updated or removed.

## Synth Apps

The HexBoard keeps everything that makes an instrument: which voice plays which note,
tuning, bends, portamento, vibrato, the `Amp Env` envelope, velocity, `Drive` and volume.
The app makes the sound of one voice at a time.

| Function | Core | Use |
| --- | --- | --- |
| `start` | 0 | Keep the `HbHost` pointer and set up. Return 0 when ready |
| `note_on` | 1, sometimes 0 | A voice, 0 to 7, starts a new note. Set up all of its state |
| `render` | 1, sometimes 0 | The voice's next samples, at full level. Return 0 once it has died away |

The two are never called at the same time. All voices together have about 1,100
microseconds for 64 samples: some 500 processor cycles for each sample of each of
eight voices. Of these the synth template uses about 75 and Pluck about 200, with the
HexBoard's own envelopes and mixing. What runs too slowly is heard as crackling;
[Test](#test) shows how to measure it. To stay within it:

- Use whole numbers in `note_on` and `render`. `float` and `<math.h>` work, but the
  processor has no floating point, so each operation takes a hundred cycles or more. They
  are fine in `start`, for example to fill a table with a sine wave.
- A 32-bit multiplication takes one cycle. A division or a 64-bit multiplication takes
  tens, so do those once per block or per note.

Core 1's stack is small. No function may have more than 256 bytes of local variables, or
512 in `start`; the build checks this. Put buffers in `static` variables or in `memory`.

`HbSynth` lists up to 16 settings. Each is one byte, from 0 to a maximum of 100, shown
as a number or by name. They appear in the app's list on the Synth menu, and a sound
saves them by their place in the list. So in a later version, add settings only at the
end, and never change what a number means. The app reads `host->parameters[i]` at any
time; a change is heard in notes that are already playing.

A sound refers to its app by object ID. Without that app, or with one nobody has approved
on the board, the sound plays with the wavetable synth and the screen shows `App not
loaded`. Nothing in the sound is lost.

## Full-Screen Apps

| Function | Core | Use |
| --- | --- | --- |
| `start` | 0 | Keep the `HbHost` pointer and set up. Return 0 when ready |
| `tick` | 0 | Called repeatedly. Return within milliseconds |
| `event` | 0 | Keys, encoder turns and the encoder button. Use `HB_EVENT_BUTTON_UP` as the click |
| `stop` | 0 | Called last, after Core 1 has left the app |
| `audio_block` | 1 | Fill a block with 16-bit mono sound. Core 0 makes the first two blocks |
| `core1_run` | 1 | Own Core 1, without sound, until `stop_requested()` |

Use `audio_block` or `core1_run`, not both. Both must stay in RAM code: no flash
calls, allocation, locks or masked interrupts. App code always runs from RAM, and
only the host functions marked "either core" may be called from them.

To pass something from `event` to `audio_block`, one `volatile uint32_t` is enough, as in
the template. For values that belong together, write them first and a counter last, as
Echo does in `playTone` and `makeSound`.

`start`, `tick`, `event` and `stop` run on Core 0's 4 KiB stack, which has no guard. Keep
their local variables below about 2 KB in all, which includes functions they call, and
put buffers in `memory`. The build refuses more than 1,024 bytes in one function.

`memory` and `memory_bytes` describe the zeroed RAM left after the app's own code
and data. Sound follows the user's volume and output. Lights follow the user's
brightness and current limit.

## Keys, Pitch And MIDI

- Keys are numbered from the top left, ten to a row. `key_position()` gives each a row and
  a column, where neighbors in a row are two columns apart and every other row is shifted
  by one. The six neighbors of `O` are marked:

  ```text
  column  0   1   2   3   4   5   6   7
  row 0   *       .       .       .         * is a command button, at the
  row 1       .       x       x       .       left of rows 0, 2, 4 to 12
  row 2   *       x       O       x
  row 3       .       x       x       .     row 13 is at the bottom
  ```

- `key_pitch()` gives a key's pitch in the user's tuning, layout and transposition.
- The seven command buttons send key events as well. Their `key_position()` returns 0
  and their `key_pitch()` is 0. The pitch and modulation wheels they normally move do
  not run, so an app reads the buttons and decides what they do.
- `HB_EVENT_MIDI` brings channel messages and the MIDI clock. Like `midi_send()`, it
  uses the MIDI connections that the user turned on.

## What The Firmware Keeps Doing

- It scans keys, decodes the encoder, drives the lights and screen, and services USB.
- Holding the encoder button for 1.5 seconds leaves a full-screen app.
- A watchdog restarts the board if the app does not return control for four
  seconds. The board then starts normally and shows `App stopped responding`.
  After a crash it restarts at once and shows `App crashed`; `HBSYS?` on the USB
  serial port then gives the address.
- If a synth app crashes, or takes more than a second for one block of sound, the board
  restarts at once and shows `App crashed`. It keeps the sound but leaves its app
  unloaded until a sound or the app is chosen again.
- During a full-screen app the synth, sequencer, menus and saving are stopped. Unsaved settings are saved
  before the app starts when Auto-save is on.
- During a full-screen app Sync can connect, but every other request is answered with `Busy`. A request to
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

An app can play on your computer, without a HexBoard. A test includes the app's own
file and [`FakeAppHost.h`](../tests/support/FakeAppHost.h), which stands in for the
firmware: it records the lights, screen and MIDI, and has helpers for notes and tuning.
Start from the nearest one:

| Test | Plays |
| --- | --- |
| [`synth_template_app_test.cpp`](../tests/synth_template_app_test.cpp) | The synth template: a short one to copy |
| [`pluck_app_test.cpp`](../tests/pluck_app_test.cpp) | Pluck: tuning, voices, every setting |
| [`echo_app_test.cpp`](../tests/echo_app_test.cpp) | Echo: a whole game, with keys, lights, screen and sound |

```sh
cp tests/synth_template_app_test.cpp tests/my_synth_app_test.cpp
python3 scripts/test_host.py my_synth
```

Change the included app and the name from its `HB_APP` line first. The argument chooses
tests by file name and shows what they print; without one, every host test runs. That
includes cutting the power at every step of installing, updating and removing an app on
a simulated flash chip. It needs a C++ compiler for your computer, such as Xcode's
command line tools, `g++` or `clang++`.

To measure a synth app on a connected board, start it, choose `Poly` as its `Synth Mode`
and run `python3 scripts/test_synth_performance.py --jack` (needs `pyserial`). It plays
up to eight voices for about a minute and reports the processor time and any gaps.

To test the app host on a connected board, build in the test apps, install that
Update image, then run the script with `mido`, `python-rtmidi` and `pyserial`:

```sh
make APPS="apps/echo apps/tests/core1 apps/tests/audio apps/tests/input apps/tests/hang apps/tests/crash apps/tests/synth-crash apps/tests/synth-hang"
python scripts/test_apps.py
```

On a normal build, run `python3 scripts/build_app.py apps/tests/*` and add
`--install build/apps` instead. The script then uploads the test apps as Sync does,
checks every refusal, and removes them afterwards.

It starts and stops apps from both sound engines and checks that the engine and
free heap return, exercises keys, MIDI input, encoder and the exit hold, and hangs and
crashes both types of app to confirm the restarts. It changes the current sound. Never release a build that
contains `apps/tests`.

On the USB serial port, `HBAPP 0` to `HBAPP 9` starts an app by its position
in Sync's list and `HBAPP -` stops it. The board reports `HBAPP started=`, `HBAPP log=`,
`HBAPP error=` and `HBAPP stopped`, or `HBAPP playing=` for a synth app. It answers
`HBAPP error=new` for an app that nobody has approved on the board yet.
