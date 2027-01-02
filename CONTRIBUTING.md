# Contributing To HexBoard

Small changes are welcome: a new color mode, a clearer menu label, a fixed typo. You need
no special tools beyond the ones below, and no AI. A change to only the firmware, or only
the web app, is fine. If you are planning something large, open an issue first.

Work from the **`development`** branch and send pull requests to it. `main` holds what
people have installed.

## Set Up

Install [arduino-cli](https://arduino.github.io/arduino-cli/latest/installation/), Python 3
and `make`. Then:

```sh
git clone -b development https://github.com/shapingthesilence/HexBoard.git
cd HexBoard
make setup     # once: board support and libraries
make check     # tests that need no board
make install   # build, and update the connected HexBoard
```

`make install` keeps your sounds and settings. If a build ever leaves the board unusable,
[update mode](docs/user-manual.md#updating-firmware) always works, and a release file puts
it back. No HexBoard at hand? `make check` still runs, and GitHub builds every pull
request and attaches files that others can try.

## A First Change

Let's make the rings of the `Star` light animation stop sooner.

1. Search for the menu's word: `grep -rn '"Star"' src/firmware` finds the list in
   `menu/MenuAndDisplay.cpp`, which names `ANIMATE_STAR`.
2. Search for that name: `animateLEDs()` in `hardware/LedAnimations.cpp` calls
   `animateRadial()` for it.
3. There, `radius < ROWCOUNT` lets a ring grow across the whole board. Make it
   `radius < 4`, run `make install`, choose `Lights & Colors` > `Animation` > `Star`, and
   press a key.

Going from the words on the screen to the code works for nearly everything.

## Where Things Are

| To change | Open |
| --- | --- |
| A menu item or its choices | `src/firmware/menu/MenuAndDisplay.cpp` |
| A color mode | `src/firmware/hardware/ColorModes.cpp`; the steps are in `ColorModes.h` |
| An animation | `src/firmware/hardware/LedAnimations.cpp` |
| What a key press does | `src/firmware/hardware/GridScanRotary.cpp`, `midi/NoteDispatch.cpp` |
| The sound | [How a note plays](docs/how-a-note-plays.md) |
| A setting that is saved | [Add a setting](docs/developer-guide.md#add-a-setting) |
| A factory sound, tuning, layout or scale | [`factory-library/`](factory-library/README.md); no code |
| A game or other app, or a new kind of synth | Copy a template; see [Your first app](docs/apps.md#your-first-app) |
| HexBoard Sync, the web app | [`web/`](web/README.md) |
| The manual in Sync | [`manual/`](manual) |

`loop()` in `src/firmware/app/Runtime.cpp` lists everything the board does, in order. The
[developer guide](docs/developer-guide.md) has the details of each part.

An app is the easiest way to make something new. It is one small file, and installing it
needs no firmware build. A game gets the lights, keys, screen and sound; a synth app plays
the HexBoard's notes its own way. See [Apps](docs/apps.md).

## Rules That Bite

- **Nothing in the main loop may wait.** No `delay()`. Note the time and check it on the
  next pass; `runTime` is the clock, in microseconds.
- **Don't allocate memory** (`new`, `std::string`, `std::vector`) in code that runs for
  every key, light or sound.
- **Memory is nearly full.** `python3 scripts/check_ram.py build/HexBoard.ino.map` shows
  what is left as `heap`. Make constant tables `const`, so that they stay in flash, unless
  the sound needs them.
- **Sound code must stay in RAM.** If a function is marked `RAM_FUNC` or `WAVE_FUNC`, so
  must everything it calls be.
- **Saved numbers are forever.** Setting keys, color modes and similar lists are stored by
  position in people's files. Add to the end; never reorder or remove.
- **Don't change the flash or clock options in the `Makefile`.** They look slow on
  purpose: faster ones crash some boards.

## Finding Out What It Is Doing

Call `sendToLog("text " + std::to_string(value))`, then turn on
`Settings` > `Advanced` > `Serial Debug` > `Enabled` and `General Log`, and open a serial
monitor at the HexBoard's port. Remove your logging before sending the change.

If the board restarts by itself, type `HBSYS?` in the serial monitor: it tells where it
stopped. See [Faults](docs/developer-guide.md#faults-stacks-and-loop-timing).

## Sending It

1. Run `make check` and `make`. For a changed menu or screen text also run `make manual`:
   it tells you which page of `manual/` to update.
2. For the web app, run `npm test` and `npm run build` in `web/`.
3. Say what you changed, and what you tried on a real board. "I could not test this on a
   board" is useful too.

GitHub runs the same checks on your pull request, so don't worry about missing one.
The code is under the [GPL](LICENSE.md), and so is what you contribute.
