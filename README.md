# HexBoard MIDI Controller

HexBoard is a hexagonal MIDI controller and instrument built around the RP2040.
The firmware in this repository drives:

- a `140`-button illuminated hex grid
- USB and serial MIDI output
- microtonal and isomorphic layouts
- onboard wavetable and compact mono sampler engines with mono retrigger, mono legato, polyphonic, and arpeggiated playback
- an OLED menu system for tuning, layout, color, MIDI, synth, and profile management

You can [order a HexBoard](https://shapingthesilence.com/) if you are interested in the hardware.

## Documentation

For playing and editing:

- [User manual](docs/user-manual.md): controls, menus, saving, updates, and recovery
- [MPE setup](docs/mpe-microtonal-setup.md): external MIDI receiver setup
- [Sequencer manual](docs/sequencer/manuals/sequencer_manual.txt): optional sequencer builds

For development, start with the [developer guide](docs/developer-guide.md).
The [documentation index](docs/README.md) links protocol references, web and
factory development, sequencer contracts, and proposed designs.

## Repository Layout

- `CONTRIBUTING.md`: start here to change something
- `AGENTS.md`: the full rules for larger changes, also read by AI coding tools
- `HexBoard.ino`: root Arduino sketch with only lifecycle wrappers
- `src/firmware/`: primary firmware implementation modules
- `core/`: portable C++ shared with other boards
- `apps/`: games and synths that run on the HexBoard as [apps](docs/apps.md); `apps/template` and `apps/synth-template` are a start for your own
- `factory-library/`: source synth presets, wavetables, tuning bundles, and factory-image configuration
- `web/`: isolated Vite/React companion app for preset-sync workflows
- `docs/`: user, developer, protocol, and workflow documentation
- `scripts/`: factory-image builders and host-side helper tools
- `manual/`: lessons and reference for HexBoard Sync's Manual tab
- `tools/manual/`: the firmware simulator that checks the manual and runs it in Sync
- `Makefile`: local build shortcut for `arduino-cli`

Firmware implementation is grouped by owner under `src/firmware/`. The root
sketch delegates to lifecycle functions there, and subsystem headers expose the
cross-module APIs needed by other modules.

## Features

HexBoard supports:

- multiple tunings, including non-12-EDO systems
- multiple isomorphic layouts with rotation and mirroring
- scale filtering with optional scale lock
- multiple LED color modes and animations
- boot and Advanced-menu LED test modes for spotting failed pixels or color channels
- a USB-meter-calibrated LED current limiter to reduce brownouts in bright modes
- an optional OLED note overlay that shows currently played notes as labels or scale-step numbers
- standard MIDI, extended multi-channel MIDI mapping, and MPE behavior
- dynamic just intonation and BPM-linked retuning options
- onboard synth waveform/wavetable banks, Serum/Vital and HexBoard wavetable import, mono portamento, AHDSR envelope, phase-warp/wavetable/LFO modulation, presets, and arpeggiator settings
- a [compact sampler](docs/compact-sampler.md) with eight voices and up to 128 sampler sounds that each carry their samples; HexBoard Sync makes them from SoundFonts and recordings
- an external-only delegated-control mode for host-driven buttons and LEDs
- persistent settings with `9` profile slots stored in LittleFS
- storage status and recovery information under `Advanced`
- independently replaceable LittleFS files for up to `64` tuning bundles and
  `128` synth presets, with geometry divisions up to `1024`
- an optional sequencer build, documented in the [Sequencer Manual](docs/sequencer/manuals/sequencer_manual.txt)

## Team

- Jared DeCook has been writing music, developing hardware, and performing as [Shaping The Silence](https://shapingthesilence.com/) for over a decade.
- Zach DeCook has been listening to music, breaking hardware, and occasionally writing software since the former discovered his exploitable talents.
- Nicholas Fox has been hexperimenting with the firmware since before receiving a HexBoard in the mail.
- Robert Wierzbicki created the sequencer and a few random other changes.

## Hardware And Build Target

The current source targets:

- Generic RP2040
- `250 MHz`
- `16 MB` flash with `8 MB` LittleFS
- Pico SDK USB stack
- USB manufacturer/product descriptor `HexBoard`
- Single-line SPI `/6` boot2 (`boot2/`)

The default `make` target builds the current `250 MHz` firmware as two files:

- `build/HexBoard_Factory.uf2` contains firmware and a complete factory
  LittleFS image. Installing it erases the existing filesystem.
- `build/HexBoard_Update.uf2` contains firmware only and preserves the
  LittleFS filesystem. Supported settings from version 32 onward are migrated;
  new options receive defaults. See [Updating firmware](docs/user-manual.md#updating-firmware)
  for compatibility and recovery.

The `Makefile` and firmware headers under `src/firmware/` are the most reliable
build references for this repository.

## Building The Firmware

Install [arduino-cli](https://arduino.github.io/arduino-cli/latest/installation/),
Python 3 and `make`, then run, in this folder:

```sh
make setup     # once: installs the board support and the three libraries
make           # builds the firmware
make install   # builds it and updates the connected HexBoard
```

`make setup` installs the versions this firmware is tested with into your
Arduino folder ([details](docs/developer-guide.md#build-dependencies)).
`make install` keeps the sounds, tunings and settings on the board. It copies to
a board in update mode, or updates a normally connected one if Python has
`pyserial`.

Use `make`, not the Arduino IDE: the build also compiles the
[apps](docs/apps.md), arranges the memory they share with the synth, and turns
the [factory library](factory-library/README.md) into the factory image. An
editor such as the Arduino IDE or VS Code is fine for editing.

To compare onboard synth PWM resolutions, pass `PWM_BITS` at build time:

```sh
make PWM_BITS=9
```

Supported values are `8`, `9`, and `10`; the default is `10`.

The optional sequencer is compiled out by default. To expose the `Sequencer`
menu entry, build with:

```sh
make HEXBOARD_ENABLE_SEQUENCER=1
```

Default and sequencer builds produce:

```text
build/HexBoard_Factory.uf2
build/HexBoard_Update.uf2
build/HexBoard_Sequencer_Factory.uf2
build/HexBoard_Sequencer_Update.uf2
```

Use `make sequencer-builds` to compile both variants. See the
[Developer Guide](docs/developer-guide.md) for implementation details and the
[Sequencer Manual](docs/sequencer/manuals/sequencer_manual.txt) for current sequencer behavior.

## Companion Web App

The preset-sync companion app lives under `web/` as an isolated Vite, React, and
TypeScript project. It uses Web MIDI SysEx for device access, supports mock
transport work when no compatible device is attached, and covers tuning/layout,
synth preset, and wavetable workflows.

Use [web/README.md](web/README.md) for install, local development, tests,
GitHub Pages deployment, and current app scope.

## Flashing The Firmware

Firmware update and bootloader instructions live in the
[User Manual](docs/user-manual.md#updating-firmware).

## Development Notes

[Contributing](CONTRIBUTING.md) has the setup, a first change, and where things are.
[How a note plays](docs/how-a-note-plays.md) follows a key press to the sound.
To make a game or another program for the HexBoard, see [Apps](docs/apps.md).

The [Developer Guide](docs/developer-guide.md) is the reference for the firmware:
its architecture map, settings recipes, refresh paths, risk areas, and verification
checklist. Protocol-specific behavior stays in
[Delegated Control Protocol](docs/delegated-control.md) and
[Preset Sync SysEx Reference](docs/preset-sync-sysex.md).
