# HexBoard Firmware Developer Guide

## Purpose

This is the implementation map for HexBoard firmware. `HexBoard.ino` contains
only Arduino lifecycle wrappers; implementation lives under `src/firmware/`.
Code is authoritative when this guide is stale.

Repository-wide rules are in [AGENTS.md](../AGENTS.md).
Use the [documentation index](README.md) for audience boundaries and related
references. [Architecture proposals](architecture-proposals.md) are separate
from the implemented architecture described here.

## Build And Tooling

Run:

```sh
make
```

The `Makefile` targets Earle Philhower's RP2040 core with:

- `rp2040:rp2040:generic`
- 16 MiB flash split into 8 MiB sketch and 8 MiB LittleFS
- 250 MHz CPU with the repo's `boot2/boot2_generic_03h_6_padded_checksum.S`:
  single-line `03h` flash reads at 250 MHz / 6 = 41.7 MHz. Winbond rates `03h`
  Read Data at 50 MHz; the stock `Generic SPI /4` boot2 runs it at 62.5 MHz,
  where an occasional cache fill arrives shifted one bit late, corrupting code
  or constants and crashing the board after hours of use. Quad boot2 variants
  hang Classic units fitted with the JW chip.
- Pico SDK USB with the core `MIDIUSB` wrapper
- `U8g2`, `Adafruit GFX Library`, and `GEM`

Audio timing derives from `F_CPU`. Select the 8-, 9-, or 10-bit synth PWM build
with `PWM_BITS`; 10 is the default:

```sh
make PWM_BITS=9
```

Each build produces a complete Factory UF2 and a firmware-only Update UF2.
`scripts/build_factory_library.py` compiles `factory-library/`; `scripts/build_factory_uf2.py` creates and validates the
LittleFS image, firmware payload, complete touched sectors, flash ranges, and
both UF2 variants. The filesystem occupies `0x107ff000` through `0x10fff000`;
the final 4 KiB EEPROM reservation is excluded.

Both UF2 variants differ from the raw `HexBoard.ino.uf2` in one word. The
Arduino core's pre-boot OTA stage mounts LittleFS before the clocks are
configured, which keeps the board dark for several seconds; the builder sets
that stage's recorded filesystem end equal to its start (`0x10002ff4`) so it
skips the mount. Firmware takes its filesystem bounds from linker symbols.
Flash the `_Update` or `_Factory` files, not the raw UF2.

Keep Node tooling inside `web/`; use `web/README.md` for app commands.

## Runtime Architecture

| Runtime | Responsibility |
| --- | --- |
| Core 0 setup | USB/MIDI, LittleFS loading, hardware detection, LEDs, OLED, menu, settings sync |
| Core 0 loop | controls, notes, MIDI input, LEDs, display, menu, and auto-save |
| Core 1 setup | PWM and DMA audio transport |
| Core 1 loop | audio refill, or an app that has taken Core 1 |
| Core 0 timer interrupt | rotary decoding |
| PWM-paced DMA | rendered audio blocks to the active PWM compare register |

Primary flow:

```text
matrix -> readHexes()
       -> MIDI note dispatch -> USB/serial MIDI
       -> synth commands -> renderer -> DMA -> PWM
       -> LED state -> lightUpLEDs()

rotary -> 125 us timer interrupt on Core 0 -> dealWithRotary() -> GEM
host SysEx -> delegated control or preset sync
```

Firmware owns its MIDI byte parser over `MIDIUSB` and `Serial1`. Preset-sync
object bodies use chunked frames. The live parser uses fixed 1 KiB buffers per
transport; object storage and large wavetable/geometry transfers stream or use
bounded transfer state outside scanning and audio rendering.

Preset transfers are cooperative. Core 0 services one bounded MIDI batch per
loop, keeps note-release, button-scan, and encoder-panic handling active, and
reserves the OLED/menu surface until transfer completion, idle close, or
timeout.

RP2040 flash writes stop interrupts on both cores. Route every runtime write
through `flashSafeSave()` or `beginFlashSafeWrite()` /
`endFlashSafeWrite()`. The sequence is:

1. show the save/mute screen;
2. fade audio to idle;
3. quiesce DMA and block restart;
4. write;
5. restore audio and display ownership.

Stores compare existing records or checksums before writing. Apply-only object
transfers and live synth edits do not enter the flash-safe path.

Background writes wait for quiet. `checkAndAutoSave()` saves once the settings
have been stable for 10 seconds and `instrumentBusy()` (`app/PlayActivity.h`:
a key or command button down, the sequencer transport running, or a preset
transfer) has been false for one second; until then the change stays pending.
It first asks `settingsSaveNeedsFlashWrite()`, which reads the stored draft and
settings header without muting, so settings returned to their saved values
clear the dirty flag with no mute or save screen. A failed mount stops
auto-save attempts. Menu and Sync saves remain immediate.

Use `RAM_FUNC(name)` selectively for measured hot paths. Current RAM placement
includes audio render/refill, scan and rotary decoding, MIDI sends, voice
allocation, compact LED work, and renderer lookup tables. OLED/GEM drawing
remains in flash because I2C and library calls dominate it.

Nothing Core 1 runs while rendering may execute from, or read constants in,
flash: a call there can wait on a flash read while Core 0 uses the
execute-in-place cache, and the audio block misses its deadline. That covers
compiler runtime helpers too. `scripts/place_audio_helpers_in_ram.py` (a
pre-link hook in the `Makefile`) links the integer-division, 64-bit multiply,
memory-fill and single-precision float helpers into RAM; the Core 1 loop does
not return to the Arduino loop in flash; and renderer tables use
`__not_in_flash`. A `switch` that returns constants compiles to a flash table,
and `digitalRead()`, `round()` and double-precision math are flash calls.
Verify changes with `scripts/test_synth_performance.py` on hardware.

## Transfer Memory

The audio renderer and its hot tables stay in RAM. Large wavetable and HGB
transfers stream through files; do not materialize their complete bodies in heap
buffers. Geometry object bodies are bounded to 16 KiB. Catalog decoding and
preset reads transfer ownership of those vectors instead of copying them;
geometry commit consumes the staged body after CRC validation. Packing lives in
`storage/PresetSyncPacking.*` so host tests exercise the production codec without
Arduino dependencies. Packed lengths and seven-bit bytes are validated before
decoded output allocation.

Arduino's static-RAM summary is not runtime free heap or stack headroom. Both
cores use small stacks, and heap fragmentation can prevent a large allocation
while total free bytes still look sufficient. Measure with the existing
`Advanced → Serial Debug` Min Heap and Audio Stats controls under the actual
workload. Preserve RAM hot tables unless measurements establish that a change
maintains audio timing and quality.

## Source Map

Paths are below `src/firmware/`, except `core/`.

- `core/` in the repository root: plain C++17 shared with other boards, with no
  Arduino headers, globals or allocation. `Arpeggiator.h` owns the held keys, play
  order, and step and gate timing. Each board supplies the clock and its voices.
- `app/`: lifecycle, settings application, play activity, platform helpers,
  defaults, fault recording, and diagnostics
- `config/`: compile-time feature flags
- `hardware/`: board constants, matrix state, buttons, rotary, LEDs, animations
- `midi/`: transport, parser, routing, dispatch, MPE, delegated control
- `model/`: layouts, scales, palettes, presets, pitch assignment, user-geometry
  runtime state
- `tuning/`: tuning math, tables, Dynamic JI
- `synth/`: public synth API, audio transport, renderer, oscillators, envelopes,
  modulation, voices, and metronome. `SynthVoiceAllocation.cpp` owns the one
  arpeggiator instance, which also lists the held keys for the mono modes
- `storage/`: settings, persistent models, catalogs, factory rescue geometry,
  preset sync, and storage health
- `engine/`: the fixed RAM region shared by sound engines and apps, and the
  [app host](apps.md)
- `menu/`: `MenuAndDisplay.cpp` has the menu's items and pages; `Screens.cpp` the
  display and what covers the menu for a while; `LauncherLabels.cpp` the rows that
  open a list; the rest are overlays, the lists themselves, and the menu position
  report
- `sequencer/`: sequencer policy, playback, UI, files, and USB Backup

Each `.cpp` includes direct headers and compiles independently. Shared
declarations belong in the nearest owning subsystem header. Synth modules expose
cross-subsystem behavior through `SynthAudio.h`; `SynthAudioInternal.h` is
synth-private.

## Runtime State And Ownership

`buttonDef h[BTN_COUNT]` owns the matrix state:

- `LED_COUNT = 140`
- `BTN_COUNT = 160`
- visible buttons are `0..139`
- slot `140` is hardware detection
- slots `141..159` are hidden synth-preview/action slots
- physical center is button `65`

Matrix scanning reports down edges immediately and confirms up edges after
3 ms of continuously unpressed readings. The pending release is reconsidered
on every scan; a brief bounce cannot strand a button or produce a second
note-on. USB MIDI lifecycle packets use a bounded queue while a connected host
is not polling. If that queue saturates, stale playback is dropped, local
releases continue, and an all-notes-off sweep on all 16 channels precedes new
USB output when the host starts draining again. Serial MIDI remains independent.

`presetDef current` owns active tuning, layout, scale, key, and transpose.
Pitch code should use it rather than duplicate tuning or layout math.

`UserGeometryRuntimeState userGeometryRuntime` groups the selected user tuning,
layout, scale, palette, object IDs, per-button overrides, and chord actions.
It is owned by the model subsystem. `NoteDispatch.cpp` owns direct/chord MIDI
reference counts and hidden synth handles.

`DelegatedControlState delegatedControlState` groups delegated colors, note
maps, display requests, and active notes. Core 0 owns MIDI input, session
transitions, note output, and rendering in both modes. Core 1 services only
audio; it never polls MIDI. Drains are bounded and stop when
the active mode changes. Mode transitions reset parser state without reopening
USB or UART endpoints.

`DelegatedControl.cpp` owns a RAM-only session token. Sessions end explicitly
through host exit or encoder hold; no heartbeat or expiry is used. The
[delegated-control reference](delegated-control.md#acknowledged-sessions-and-manual-recovery)
owns token, acknowledgement, and compatibility rules.

`midiNoteToHexIndices` uses fixed bitsets, avoiding per-note heap allocation
while preserving fast incoming-MIDI LED lookup.

There are nine settings profiles. Slot 0 is the boot/auto-save slot:

```cpp
uint8_t settingsProfiles[PROFILE_COUNT][NUM_SETTINGS];
uint8_t* settings;
```

Do not add allocation, blocking work, or large logging bursts to scan, rotary,
MIDI dispatch, LED render, or audio rendering. Storage and transfer code
may use dynamic containers only with explicit size ceilings and outside those
paths.

## Startup And Loops

Startup coordinates both cores:

1. Core 0 initializes USB/MIDI, mounts LittleFS, detects hardware, and loads settings.
2. Core 0 initializes LEDs and releases Core 1 to run the optional LED self-check
   and splash while Core 0 loads catalogs, synth state, OLED, rotary, and menus.
3. Core 0 synchronizes runtime settings while the splash is still playing, then
   publishes synth readiness and the normal LED frame. The splash reads only the
   saved LED limits and fixed hardware key positions, never layout state.
4. Core 1 completes the LED fade and initializes audio DMA. Core 0 builds
   the storage-status menu, then waits for LED completion
   and performs the bounded audio-readiness wait.
5. Core 0 opens the menu, starts the encoder's timer interrupt, and reports a
   restart caused by an app that stopped responding.

The LED readiness/completion waits have no timeout; the audio transport wait is
bounded to three seconds. The startup barriers are owned by `app/Runtime.cpp`. The splash publishes black
before its completion barrier; Core 1 fades from black using one target-frame
snapshot, keeping full-frame buffers off its small stack where possible.

If audio readiness times out, Core 0 continues with onboard synth playback
disabled instead of hanging boot. Do not use loaded settings before
`load_settings()` or menu objects before `setupMenu()`.

Core 0 work must remain bounded. Its loop covers transfer service, synth-release
cleanup, screensaver, matrix scan, sequencer, arpeggiator, metronome, command
wheels, MIDI input, LED work, rotary/menu input, overlays, and auto-save.
`app/Runtime.cpp` runs that work as named groups (`LoopStats::Service`), in a
fixed order; each group can be timed, and its name is what a fault record
reports. See [Faults, stacks and loop timing](#faults-stacks-and-loop-timing).
Display events retain pending state; Core 0 services the asynchronous OLED
transport between drawing passes. See [Menu and display](#menu-and-display)
for ownership, presentation cadence, and navigation gating.

USB MIDI stream and packet access belongs to `midi/MidiTransport.cpp`. It uses
the same outer `USB.mutex` as Arduino-Pico CDC so the background USB task cannot
reenter TinyUSB endpoint locking. Input and packet output try ownership once;
SysEx output services `tud_task()` under ownership only when its bounded FIFO
retry needs to drain. Never hold that ownership while dispatching input to
firmware handlers.

Core 1 stays limited to audio DMA service, or the code of a running app. The
RAM-resident, allocation-free rotary decoder runs in a Core 0 timer interrupt.

Rotary inversion is:

```text
effective direction = detected hardware default XOR saved user reversal
```

## Pitch And Refresh Paths

Mapping order:

1. `applyLayout()` computes button steps from vectors, mirrors, and rotation.
2. `applyScale()` marks scale membership using transposed pitches relative to
   the selected key.
3. `assignPitches()` computes MIDI, bend, channel, synth frequency, and reverse
   MIDI-note lookup.

`Flip L/R` preserves physical button 65 as the mirror center.

`model/PitchAssignment.h` lists which function to call after changing a layout, key,
scale, transpose, tuning, MIDI routing or color.

## Settings And Persistence

`/settings.dat` contains `STG`, version, default profile, nine profiles of
non-synth setting bytes, stable tuning/layout/scale references, compact synth
preset-or-draft references, and payload CRC32. Every stored and transferred
checksum uses the one table-driven CRC-32 in `storage/Crc32.h`; its table is in
flash, so it is for Core 0 only. Synth values and wavetable
references come from the referenced named preset or hidden profile draft.

`SettingsMigration.h` has a row for every settings version this firmware reads
(32 onward): how many bytes that version stored for each profile, and how many of
them still mean the same. Version 36's final byte was a sampler slot; it is
dropped, because the profile's synth preset or draft records the engine and
instrument. Profiles then fall back to their preset's engine.
Wheel depths retain their legacy positive bytes; negative depths use previously
unused bytes, so supported older settings and preset values remain unchanged.
The loader checks the exact size and original CRC before expanding each profile
with current factory defaults. Geometry and synth references retain their layout.
Migration happens in RAM, marks settings dirty, and is persisted by normal
saving (including auto-save when enabled), never by a boot-time rewrite.
Unsupported versions, invalid or missing settings use hardware-aware RAM defaults.
`SynthPresetSlot` records use file version 13 and 246-byte payloads. Only the sound of a
[synth app](apps.md#synth-apps) uses version 14, which adds the 64-byte
`SynthAppReference`: older firmware skips those sounds and still reads the others.
`synthPresetFileHeader()` is the one place that chooses. Version 11 and 12 records and profile drafts load in memory with their bytes unchanged and the
fields they lack set to defaults. No boot rewrite is needed.
`tests/settings_migration_test.cpp` checks every settings and preset version, all
nine profiles, and defaulted fields;
`python3 tests/test_led_settings_factory.py` checks factory encoding and validation.
Changing what a saved byte means requires a tested conversion, not just a new row.

The selected key offset is a signed 16-bit value stored in the
`CurrentKeyStepsFromA` low byte and `CurrentKeyStepsFromAHigh` high byte. For
compiled legacy tunings the signed value retains its historical steps-from-A
meaning; for user geometry the same signed storage holds the direct selected
key degree.

`storage/SettingBindings.h` connects each saved setting to its variable.
`syncSettingsToRuntime()` in `app/SettingsApply.cpp` uses it to load the active
profile into every subsystem's runtime state, then rebuilds pitch, routing,
colors and dependent menu choices. Startup, profile loads, factory reset and
menu resets all call it; the menu supplies only its own refresh steps.

`SettingKeys.inc.h` is the ordered source for `SettingKey` and
`factoryDefaults`. The factory generator reads the same key order plus
`PROFILE_COUNT` and `CURRENT_SETTINGS_VERSION` from firmware source, then
requires `factory-library/config.json` to supply exactly those keys.

### Add a setting

For something saved with each **profile**, such as a light or MIDI option:

1. Add its key at the **end** of `SettingKeys.inc.h` with its default. Its position is its
   number in saved files and in Sync, so never reorder, insert or remove one.
2. Raise `CURRENT_SETTINGS_VERSION` in `PersistentDataModels.h` and add a row for the
   new version to `SettingsMigration.h`. The build fails with a reminder if the sizes
   disagree. Existing boards keep their settings and get the default for the new one.
3. In `factory-library/config.json`, set `settingsVersion` and add the setting's factory
   value.
4. Add the variable it controls, and a row for it in `profileSettings`
   (`storage/SettingBindings.h`). The row also names the function that puts a new value
   into effect. Loading, saving, the menu and its live preview all use this row.
5. For a menu item, add one line to `menu/MenuAndDisplay.cpp` and add the item to its page:

   ```cpp
   GEMSelect selectAnimate = choiceMenu(optionByteAnimate);  // a const list of names and values
   GEMItem menuItemAnimate = settingItem<SettingKey::AnimationType>("Animation", selectAnimate);
   addPreviewMenuItem(menuPageColors, menuItemAnimate);
   ```

6. Run `make check`, `make` and, for a menu item, `make manual`. Update the user manual.

For something saved with each **sound**, step 2 is different, because the value is in
the sound's file instead of the settings file:

- Put its row in `synthSettings` instead of `profileSettings`, and its key at the end of
  `synthPresetKeys` (`PersistentDataModels.h`).
- Instead of `CURRENT_SETTINGS_VERSION`, raise `SYNTH_PRESET_FILE_VERSION` and
  `SYNTH_PRESET_APP_FILE_VERSION` there to the next two unused numbers, and add a row for
  each to the sound table in `SettingsMigration.h`. Existing sounds get the default.
- Add it to `SynthSettingKey` in `web/src/catalogs/synthPresets.ts`; `make check`
  compares the numbers.

Older firmware cannot read a newer version and starts with defaults. While trying an
idea on your own board, use a variable without a saved setting first.

Temporary menu actions such as LED Test and Serial Debug are not settings.

Persistent stores:

| Store | Owner | Limits and behavior |
| --- | --- | --- |
| `/settings.dat` | `Settings.cpp` | 9 non-synth profiles plus synth references; dirty save 10 seconds after the last change, once playing pauses; identical data skipped before muting |
| `/.synth_profile_<0..8>.hsp` | `SynthPresetStorage.cpp` | hidden copy-on-write profile drafts; identical patch CRCs skipped |
| `/presets/<0-F>/*.hsp` | `SynthPresetCatalog.cpp` | HSP v13, or v14 for the sound of a synth app; up to 512 atomic files, 32 folders, 32 presets per folder |
| `/preset_index/` | `SynthPresetCatalog.cpp` | HPF v1 folder table and HPI v2 folder files; see below |
| `/synth_wavetables.dat`, `/wt_*.wtb` | `SynthWavetableStorage.cpp` | up to 32 entries; base or six mip levels |
| `/geometry/*.hgb` | `GeometryCatalog.cpp` | HGB v3/schema 2; up to 64 atomic bundles |
| `/geometry_order.dat` | `GeometryCatalog.cpp` | small HGO v1 ordering override |
| `/apps/*.hbapp` | `engine/AppStore.cpp` | up to 16 [installed apps](apps.md#installed-apps); files are the only record |
| `/default_geometry.dat` | factory image | selected factory tuning reference |
| `/Sequences` | `SequencerStorage.cpp` | `.hbseq` files and `.current` |

Preset files are grouped into 16 subdirectories by the first hex digit of
their object id, because LittleFS lookups and renames slow down as one directory
grows (about 1 s per save with 512 files in one directory). The index
(`storage/SynthPresetIndexCodec.h`) has a 32-slot folder table and one file per
used folder slot holding that folder's object ids, names and flags. Handles are
`slot × 256 + position`, so saves keep handles and deletes or moves shift only
later handles in the same folder; slots keep their number while used.

RAM keeps the folder table with per-folder counts (about 1.6 KB) and the
browser's open folder (at most 32 presets and 24 subfolders, copied on entry).
Scrolling never reads flash. Entering a folder reads one folder file; subfolders
come from the table. The load list's first row, `Favorites`, fills the same
buffer from every folder file's favorite flag. Sync list pages use the counts to read only their own
records. Lookups by object id read every folder file.

Boot validates the table and every folder file by CRC and never writes. It does
not list `/presets`. A `pending` marker is written before any catalog change and
removed after the index is updated; a marker found at boot, or a missing or
invalid index, leaves the catalog in directory-scan mode, where handles are
positions among preset files. The preset browser and preset sync rebuild the
index on first use, once per boot if that fails; saves and deletes always
retry. A rebuild also moves preset files from the flat `/presets/*.hsp` layout of
earlier firmware into buckets and removes the old `/synth_preset_index.dat`.
Folder and capacity limits are checked before anything is written. The factory
generator writes the bucketed files and the same index.

Geometry bundles contain a tuning root and linked layouts, scales, color maps,
and explicit maps. Limits are 255 records and 262,144 bytes per bundle, 16,384
bytes per object, and 32 linked layout/scale menu entries. Menus retain metadata
only; bodies stream when validated, transferred, or applied.

Runtime tuning capacity is 1,024 divisions. Scale membership is a 1,024-bit
bitset; EDO and equal-step tunings keep no per-division pitch table. Cents-list
values, custom labels, and custom degree colors allocate packed storage only
for the active tuning. Default labels are generated on demand, and default
colors are generated while refreshing the 140 physical-key caches rather than
retained as maximum-sized arrays.

Factory UF2 content includes the formatted filesystem. Only 12 EDO and Basic
Shapes remain compiled as rescue data. Boot mounts once, validates stores
independently, records the first eight failures for Storage Status, and performs
no repair writes. Mount failure disables saving.

## Menu And Display

A menu item for a saved setting is made with `settingItem<SettingKey::…>()` and gets its
variable and its effect from `SettingBindings.h`. `addPreviewMenuItem()` puts it on a page
and tries each value while the knob turns; `addMenuItem()` waits for the press.

Catalogs use `VirtualListMenu`, not a GEM tree per stored object. Key and the
Scale Lock checkbox are provider rows in the virtual Scales list; toggling the
checkbox updates the runtime boolean and persisted setting without allocating menu items. The shared
128×128 layout has an 18-pixel header, divider at y=15, and rows beginning at
y=18. Stored non-root folder paths omit a leading slash.

Profile and storage-status `GEMItem` objects use fixed startup pools rather than
unowned heap allocation.

Display owners—menu, virtual list, sequencer, delegated control, preset
transfer, flash save, command wheel, and played notes—must restore or dismiss
the previous owner explicitly. Screensaver transitions go through
`enterDisplayScreensaver()` and `wakeDisplayFromScreensaver()`.

`HexBoardDisplay` snapshots each completed 128x128 framebuffer and sends it with
Core 0 I2C DMA. A newer redraw is coalesced while the active snapshot is in
flight, and the next snapshot is taken only between main-loop drawing passes.
Only byte spans that differ from the image already sent to the OLED are
transferred. Each affected SH1107 page combines its address commands and the
smallest enclosing changed-column span into one I2C transaction. Core 0 polls
DMA completion and performs all frame-state and subsequent Wire operations at
safe main-loop boundaries; the transport installs no application callback in
`DMA_IRQ_0`.
The async path explicitly reapplies the configured 1 MHz I2C clock. Terminal
transitions such as rebooting into the USB bootloader drain the queued frame
before leaving firmware control.
Runtime contrast and power-save commands use the same asynchronous queue. Wire
owns `DMA_IRQ_0` on Core 0; audio owns `DMA_IRQ_1` on Core 1, so neither core
services the other subsystem's DMA completion line.

Rotary turns that navigate the GEM menu, virtual lists, or Sequencer UI are
accepted only when the preceding display frame has completed. The rotary
decoder retains one pending direction while a frame is in flight. Note, MIDI,
and audio work continue while the display transfer runs.

Played notes, command-wheel overlays, and preset-sync progress share a 20 Hz
maximum presentation cadence and retain their latest state between frames.
Preset-sync drains each selected progress frame before resuming transfer work;
the interactive overlays remain asynchronous. Command-wheel values are
elapsed-time based and cap catch-up work without extending the menu wake timer.
Velocity, modulation, and pitch bend share one steady 10 ms motion scheduler. A
fractional step accumulator preserves approximately the same travel time for
each saved speed choice, including sub-step rates, without compressing missed
updates into catch-up jumps.

## MIDI And Tuning

Output supports single-channel MIDI, extended channel folding, MPE pitch bend,
optional MPE extras, serial MIDI, incoming-note LEDs, and program changes.

Live USB packets attempt the endpoint and its mutex once without waiting.
MPE per-note bends and note lifecycle packets enter a bounded FIFO when the
endpoint is busy and drain in order, with at most 16 queued packets per service
call. Best-effort controls may be dropped under congestion. A closed host
therefore cannot stall scanning or onboard note-on while waiting for USB space.
Queue saturation discards the stale backlog and sends All Notes Off on every
channel before accepting fresh USB notes. SysEx streaming uses the longer
transfer timeout.
Queue-managed MPE notes shorter than 12 ms defer their zero-velocity Note Off
until the 12 ms boundary, keeping the member channel reserved in the meantime.
This avoids same-buffer taps that some receivers acknowledge but do not release.

The global pitch-bend wheel sends at up to 100 messages per second. A serial
pitch-bend message occupies 30 bits including UART framing, so this rate uses
about 9.6% of the 31.25 kbaud DIN MIDI link before other traffic.

`mpeChannelBitmap` and a fixed-size order buffer track available MPE channels.
Normal allocation is FIFO-style so a released member channel is not reused
immediately; `MPE Low Priority` explicitly selects the lowest available
channel. Dynamic JI keeps synth and external MIDI retuning separate: synth uses
the frequency multiplier; external MPE chooses the nearest note and sends
residual bend. Note-off uses `activeMidiNote`.
On channels that keys share (single-channel output, standard-MIDI microtonal
channels, and direct or chord mapped tones), `NoteDispatch.cpp` counts the
holders of each channel and note: the first sends note-on, the last sends
note-off, and a release blocked by USB retries without changing the count.
Pooled MPE channels carry one key each and are not counted. A routing reset
or panic clears the counts after ending or abandoning the notes.
Physical held-note tracking and JI preparation precede MIDI channel allocation,
so channel exhaustion does not bypass synth tuning. A physical release removes
the JI anchor even when external note-off must retry; sent note/channel state
remains available for that retry. Matched ratios inherit the anchor's stored
cents correction. Candidate ratios are represented by 121 distinct classes in
`[1, 2)`, with full-precision cents cached in RAM at settings sync. The actual
anchor/note frequency ratio is reduced by powers of two for a circular interval
search; the deviation restores the register distance without assuming that the
tuning repeats at 2:1. This also handles tritaves and arbitrary cents-table
periods, with non-rational intervals approximated by JI.
The first simple candidate within a quarter nominal step wins. Otherwise, use
the nearest candidate, including 46 fallback classes derived from `3^k` for
`|k| = 4..26`. All fallback classes stay within the selectable prime limits.
The bounded search rejects an anchor unison for distinct nearby pitches and
uses one interval logarithm per note, with no per-candidate transcendental math.
BPM sync anchors the first note; subsequent dynamic notes inherit that offset.
BPM quantization rejects zero or non-finite rounded frequencies.
Routing changes first release active external notes with their sent note and
channel, then rebuild the channel pool, so changing tuning or MPE settings
while a key is held cannot orphan the old receiver-side note.

Protocol details live in `docs/delegated-control.md` and
`docs/preset-sync-sysex.md`.

## Synth

The synth is independent of external MIDI. Playback modes are Off, Mono
Retrigger, Mono Legato, Arpeggio, Poly Arpeggio, and Poly.
Arp gates last 1–100% of each step. Steps are timed from when the last one was
due, so a late loop does not slow the tempo; after a pause of a step or more the
arpeggiator plays one step and continues from there. Chord buttons and sequencer
notes join the arpeggio through the synth preview slots. Poly Arpeggio uses the
bounded eight-voice allocator so released notes can overlap. Mono retriggers and
mono arp handoffs reuse the 64-sample voice-steal fade before resetting
pitch/envelopes.
Silent envelopes complete pending handoffs without publishing a stale freed event.

Core 1 renders two 64-sample DMA buffers. A PWM timer slice paces output at about
40.7 kHz for the 250 MHz target. Hardware V1.2 selects jack or piezo; V1.1 uses
piezo. The profile setting `AudioDestination` stores the `Buzzer` toggle as
`AUDIO_PIEZO` (on) or `AUDIO_AJACK` (off); 0 is the unset default. V1.2 plays
through the jack unless the piezo is chosen. V1.1 has no jack, so off leaves the
onboard synth silent and 0 still means on. It is not a synth preset value.

Active wavetables use a `16 × 512` base table and fixed mip levels. Their samples
and modulation lookup tables are in the [engine region](#engine-region).
Engine selection is
dispatched at the DMA buffer boundary; the sampler's preparation, rendering and
limits are described in [Classic sampler](compact-sampler.md).
`HEXBOARD_ENABLE_SAMPLER` (`config/FeatureFlags.h`, default 1 on development)
compiles the sampler out when 0: the board then advertises no sampler
capability and rejects sampler objects and presets that name a sampler
instrument. Releases without the sampler build with 0. Wavetable modulation
and envelopes update on a 32-sample control quantum. Per-sample rendering uses
cached ramps and RAM-resident drive lookup tables. Wheel-only volume-envelope
targets are computed on core 0 at most every 50 ms, only when the wheel target,
scaled amount, or base settings change. Core 1 captures AHDS parameters at
attack and a release increment at note-off; running envelopes retain their
captured values. Release increments and lookup tables retain 16-bit storage.
The 3 ms option approximates the shortest full-level release supported by
that increment range (128 samples, about 3.15 ms at the 250 MHz target).
Timing remains quantized to the existing control quantum.

### Engine region

83,136 bytes of RAM at the fixed address `0x20000100` belong to whatever makes
sound (`engine/EngineRegion.h`, `scripts/place_engine_region.py`):

| Loaded | Contents |
| --- | --- |
| Wavetable engine | Its code and initialized tables (copied from flash), zeroed tables, then samples |
| Sampler sound | Up to 81,920 bytes of recordings, from the start of the region |
| App, of either type | The whole region |

Code only the wavetable renderer runs is marked `WAVE_FUNC` instead of `RAM_FUNC`,
on both declaration and definition, and its tables `WAVE_DATA` or `WAVE_ZEROED`.
Code both engines need, such as voice allocation and pitch, stays `RAM_FUNC`.

`syncSynthEngineSelection()` (`synth/SynthEngine.h`) loads what the current sound asks
for, and the wavetable engine when it cannot. `synth/SynthAppEngine.cpp` plays notes with
a [synth app](apps.md#synth-apps); `engine/AppHost.cpp` loads apps and runs full-screen
ones.

- Replace the contents only while audio is paused, and load an engine before ending
  the pause: that renders two blocks on Core 0.
- `wavetableEngineLoaded` is set after the copy. The renderer plays silence while
  nothing is loaded, and settings code skips the release tables, which
  `loadWavetableEngineImage()` rebuilds.
- Notes are still released during a pause, so the region is never scratch space.

`scripts/check_engine_image.py` runs in every build. It fails on any use of the
engine from outside that is not in its reviewed list, and on any use of flash from
inside. The linker rejects a region smaller than `kPcmBytes`.
`test_synth_performance.py` sweeps every sound setting and then checks that the
loaded recordings are intact.

User-facing amplitude controls use a blend of 25% linear and 75% square law
while their stored and MIDI-facing values remain linear. The factored
fixed-point mapping uses one multiply and preserves more low-level resolution
than a full square-law curve. The jack caches tapered envelope, wheel, velocity,
and output-cap gains before their per-sample multiplications. The piezo keeps
raw envelope and wheel factors because its moving-midpoint driver already
applies each one twice; adding the software taper there would make its response
unnecessarily steep.

Voice stealing protects the lowest held voice, then prefers duplicate, released,
and remaining held voices by age. Replacement waits for renderer-side handoff
fade. Review timer setup, ISR cost, command publication, ownership, release
retries, flash muting, and hardware-specific output for every synth change.

## LEDs

`setLEDcolorCodes()` updates cached rest, dim, off, play, and animation colors.
All palette-derived modes share one key-aware color origin.

`LedColor` retains 16-bit RGB channels through cached colors, gamma, fades,
metronome scaling, and current limiting. Transient HSV retains fractional
brightness; persisted palettes and the global-brightness byte are unchanged.
The gamma response remains 2.6, using a 257-entry 16-bit table with interpolation.
Sequencer step brightness is applied to perceptual RGB before gamma.

`lightUpLEDs()` computes keyboard animations and composes at most once per
4.3 ms; animation work is skipped between frames, during LED tests, and while
incoming MIDI defers LED refresh. `LedTransport` compares the
requested frame, dithering depth, current limit, and frame period with its last accepted
submission and converts only changes. While the last bank was encoded at full
scale and the depth is unchanged, it copies that bank and re-encodes only the
pixels whose color moved (`updateLedBank`), keeping the per-phase channel sums
the current limit checks; the velocity buttons' slow rainbow therefore costs
three pixels a frame, not 140. A frame the limit would scale, a depth change,
or the first frame takes the complete encode. After quantization and current limiting,
it compares the complete ordered phase stream with the last published bank.
Identical output updates the input cache without queuing a bank swap; unchanged
pixels retain their phase sequence when other pixels change, unless the shared
current limiter changes their output. DMA continues replaying the existing bank.
It packs 140 GRB pixels into 105 words
plus a header per physical phase: the high 20 bits hold the reset-loop count
minus one, and the low 12 bits hold the transmitted bit count minus one. Every DMA bank contains four phases:
identical frames for 8 bits, A/B/A/B for 9, or A/B/C/D for 10. Black and full
scale remain exact. Whole-pixel phase rotation distributes modulation without
splitting equal RGB channels across phases.

Three SRAM banks occupy 5,088 bytes. One PIO state machine (11 instructions),
two dynamically claimed DMA channels, and one hardware spinlock own replay.
PIO sends nominal 800 kbit/s with at least 128 microseconds of latch-low time;
at the default period a physical frame takes about 4.33 ms. Two-phase modulation repeats near 116 Hz,
four-phase modulation near 58 Hz. The DMA control channel retriggers the data
channel from an aligned SRAM replay pointer. No frame conversion occurs in its
IRQ, and replay continues while flash operations mask interrupts.

The shared DMA IRQ 0 handler acknowledges which bank DMA selected, then publishes
any pending bank for the next cycle. Delayed IRQs near the end of a DMA cycle
leave replay unchanged and retry on the next IRQ, avoiding a race with restart. A bank is writable only when it is neither
current nor selected for replay and no submission is pending. A spinlock guards
this state against the IRQ on core 0 and the boot producer on core 1. Boot
handshakes transfer single-producer ownership to core 0 for normal operation.
Publication can take two four-phase cycles; newer frames are retried without
blocking input. Core 0 records delegated MIDI HSV in one atomic 32-bit word
and caches its RGB16 conversion, including brightness changes.

The current limiter retains the conservative 1 mA idle per pixel and 20 mA per
full-scale channel model behind the calibrated menu limits. It checks every
encoded phase and uses one common RGB16 scale found by a bounded search when
needed. Limits below idle consumption send black; software cannot remove the
LEDs' idle draw. Normal, boot, delegated, test, and sequencer output all use this
path. Firmware-update entry waits for black to latch before rebooting.

`Advanced` -> `Color Dither` stores `ColorDithering` per profile (default 0).
Off uses 8-bit output; on uses 10 bits. `Faint` (24) and `Extra Dim` (40) extend
the brightness menu below `Dimmer` (70).

The conditional `Frame Coarse us` and `Frame Fine us` controls edit one period
in 100us and 4us steps, respectively, over 4328–6000us. The default is 4328us.
`LedFramePeriodLow` and `LedFramePeriodHigh` store the period as a little-endian
16-bit integer. Runtime loading clamps and rounds it to the supported range;
profile changes and boot synchronize both LED settings. Turning dithering off
retains the saved timing. The 800 kbit/s wire rate
stays fixed. PIO extracts the reset count into ISR and the bit count into Y,
transmits pixels, then copies ISR to X for the latch-low loop. Each loop
iteration consumes 32 clocks at 8 MHz (4us). For 140 LEDs, pixel transmission
takes 4200us and framing adds 0.5us; the menu displays the integer part of the
nominal period (4328.5–6000.5us). The low interval is always at least 128us.
Timing is encoded into all four headers before bank publication, so a change
cannot alter an active cycle or be discarded by unchanged-color suppression.
Bootloader entry allows 96ms for black to latch at the slowest setting.


Host checks live in `tests/led_color_test.cpp` and cover the gamma curve,
quantization, GRB packing, phase averages, current bounds, bank handoff, and the complete frame-period range. Run them with
`c++ -std=c++17 -O2 tests/led_color_test.cpp -o /tmp/hexboard-led-test` followed by
`/tmp/hexboard-led-test`. On macOS installations without default C++ header
search paths, add `-isystem "$(xcrun --show-sdk-path)/usr/include/c++/v1"`.
Electrical timing, optical flicker, and audio/MIDI behavior under concurrent
LED updates require board measurements; a successful build cannot establish
those properties.

## Sequencer And Web Integration

The sequencer is part of every build and opens from the `Apps` list. It is not an
[app image](apps.md): it runs from flash beside the synth and uses the keys, menus,
tuning and sound like any other part of the firmware.

Its memory comes from the heap, and only while it is open. Each source file keeps its
state in a private `Data`, which `openSequencer()` in `SequencerMode.cpp` allocates
with the file's `allocate…()` and `closeSequencer()` frees. So:

- Code that the rest of the firmware calls must first check `sequencerModeActive()`,
  or its own `data`, which is null while the sequencer is closed.
- A new piece of state belongs in that file's `Data`, not in a global.
- If any allocation fails, all of it is freed and the screen says `Not enough memory`.
- A sequence with unsaved changes stays in memory after closing, and is there again
  the next time. Otherwise opening loads the last file, and starting up loads nothing.

Sequencer policy stays under `src/firmware/sequencer/`. Shared firmware exposes
narrow bridges for realtime MIDI, played-note rendering, LED overrides, hidden
synth preview notes, storage, file menus, and USB Backup.

Profile preferences belong in the settings schema; sequence data belongs in
`.hbseq` files. Every sequencer filesystem write uses the flash-safe write API.
User behavior and requirements live under `docs/sequencer/`.

The companion app shares the preset-sync contract. Its source ownership, draft
persistence, and device-operation rules live in the [web README](../web/README.md).
User workflows live in the [HexBoard Sync guide](web-app-guide.md).

## Risk Areas

- audio rendering on Core 1, and anything that shares its data
- scan, rotary, command-wheel, note-dispatch, and LED paths
- cross-core state and readiness handshakes
- settings schema and factory defaults
- flash writes and mute/DMA coordination
- delegated and preset-sync parsers and transfer state
- geometry apply synchronization
- hardware-version-specific MIDI and audio behavior
- dynamic storage/transfer containers and their size ceilings

## Edit Recipes

Factory tuning, layout, and scale changes start in a web-compatible
`hexboard.tuningBundle.v2` tuning bundle under
`factory-library/geometry/`. Run the generator, validate linked IDs and virtual
browser filtering, then test pitch, MPE, synth, labels, mirrors/rotation, and LED
behavior as applicable.

Preset-sync object changes require synchronized firmware validation and
capabilities, `docs/preset-sync-sysex.md`, web protocol/catalog/mock transport,
and real-device list/read/write/apply/delete/abort testing.

User tunings store labels in direct tuning-degree order. `ReferenceDegree`
identifies the degree assigned the reference MIDI note and frequency, while
`DefaultKeyDegree` identifies the initial scale key. User-geometry pitch,
label, scale, and key selection use those explicit degrees without deriving an
A/C offset from cycle length. Version 1 bundle import and tuning objects without
`ReferenceDegree` use the former mapping only as a compatibility conversion.

## Interactive Manual

HexBoard Sync's Manual tab shows lessons and a reference written beside the
firmware and checked against it. Nothing in it is a screenshot: Sync runs the
firmware, compiled to WebAssembly, behind a picture of the board.

- `manual/NN-chapter.md` holds the lessons, `manual/reference.md` one entry for
  each menu page and list, `manual/topics/` further reading, and
  `manual/figures/` the pictures (`tools/manual/board_figure.py` draws the two
  of the board).
- `tools/manual/simulator.cpp` is the simulated board. `build_simulator.py`
  compiles every firmware source unchanged against `tools/manual/host`, a small
  Arduino and Pico SDK stand-in, leaving out only `Runtime.cpp` (included whole
  by the simulator), the LED and display transports and the fault recorder.
  Time, the OLED, the LED strip, the key matrix, the encoder, storage (the
  factory library, in memory) and the audio core, which renders nothing, are
  simulated; the menu, lists, settings, tuning, layout and LED rendering are the
  firmware's. A firmware change that needs something the stand-ins lack fails
  this build.
- `menu/MenuWhere.cpp` reports where the menu is in the words on its screen:
  page or list title, highlighted row, its value, and whether a value is being
  edited. The simulator and the `MENU_WHERE_REQ` reply
  ([preset sync](preset-sync-sysex.md#menu-position)) send the same bytes, which
  is how a lesson follows either.

`make manual` builds the simulator natively and then:

1. crawls every page and list by turning and pressing the knob, including the
   rows that only show in some modes (`SEEDS` in `build_manual.py`);
2. fails if the reference lacks a page or row the crawl found, or names one it
   did not;
3. plays every lesson step's demonstration and fails if the menu does not end
   where the step's `until:` says, or does not move at all;
4. compares Sync's exported copy (`web/src/manual/classic/generated`) with this
   firmware: the text, and the screen, lights and menu report after every page
   path and lesson step.

`make manual-export` also rebuilds the WebAssembly simulator (Emscripten) and
rewrites Sync's copy; commit it with the change. Sync's own tests then take
every lesson on that copy. A menu or library change that alters what the
manual shows therefore needs the manual's text brought up to date and a new
export; one that does not needs neither.

A lesson is `## Title {#id}`, prose, an optional `start:` script with a
`begin:` sentence for a player on a real board, and steps:

```text
step: Turn to Brightness.
show: cw 1
until: page="Lights & Colors" label=Brightness editing=no
hint: Shown while the step is current.
then: Shown once it is done.
```

Scripts are `cw N`, `ccw N`, `click`, `hold`, `wait MS` and `key N MS`,
separated by semicolons. `until:` terms are `page`, `label`, `value`, `row` and
the flags `editing`, `list`, `back`, `asleep` and `busy`; a term written
`~value=Dim` names the factory library or a factory setting and is ignored when
coaching on a board, which has its own. Every step must change the menu report,
or it could not be followed there.

The HexBoard Advanced's manual is exported from its own firmware repository
into `web/src/manual/generated`; both are shown by one view
(`web/src/manual/ManualView.tsx`) through a kit per model.

## Build Dependencies

`make setup` installs everything below. The Earle Philhower Arduino-Pico core owns
the USB/MIDI, LittleFS, Wire, and SDK implementations used by this firmware. The
verified build uses Arduino-Pico 6.2.0, GEM 1.8.1, U8g2 2.36.19, and Adafruit GFX
1.12.6; the versions are set at the top of the `Makefile`.

GEM 1.8.1 omits the return from its reference-returning `GEMSelect::setOptions()`;
GCC 16 rejects that source. `make setup` therefore ends with
`scripts/fix_gem_return.py`, which adds `return *this` to the installed library. It
is safe to repeat and refuses unfamiliar source. Run it again after reinstalling
GEM 1.8.1. Do not suppress return-type errors to work around undefined behavior.

arduino-cli requires the sketch's folder to be called `HexBoard`. In a folder with
another name the `Makefile` compiles through a link in the temporary directory.

## Verification

Always run:

```sh
git diff --check
```

Run `make` for firmware changes and relevant web tests/build for companion-app
changes. Run the factory generator when factory content, encoding, validation,
or factory-derived browser assets change.

Run portable firmware checks, including 100,000 randomized packing cases, with
address and undefined-behavior sanitizers:

```sh
python3 scripts/test_host.py
```

The JI checks compile the production retuning and MIDI-dispatch translation
units against host hardware/transport stubs. Run just those checks with
`python3 tests/test_dynamic_ji.py`; `--benchmark` measures host note-preparation
cost without sanitizers and reports ratio-conversion counts. Host timings do
not measure RP2040 scan latency or audio rendering.

For a connected-board soak, install `mido`, `python-rtmidi`, and `pyserial` in a
virtual environment, then run:

```sh
python scripts/test_device_stability.py --serial "$(python scripts/classic_board.py find | cut -d" " -f1)" --seconds 600
```

The runner verifies catalog reads by CRC, dry-runs object writes including 16 KiB
geometry bodies, rejects malformed chunks, tests oversized SysEx recovery, and
cycles delegated LED sessions. It neither saves content nor installs firmware.
Use the MIDI port name shown by the system if it differs from the default.
With `--serial`, the runner enables Min Heap and Audio Stats through CDC, then
restores the original diagnostic flags on exit. Without CDC logs, the JSON
report proves protocol responsiveness only.
The default report is `build/stability/device.json`. A passing finite soak does
not establish all physical-input, stack, audio, or power conditions.

For repeated boot checks, run `python scripts/test_device_reboots.py --count 5`.
It uses CDC's software BOOTSEL reset and `picotool`, verifies the current
preset after each boot, and leaves the board in normal operation. It never
loads an image or erases flash.

CDC also accepts `HBDBG?` to query diagnostic flags and `HBDBG <flags>` to set
them. The response is `HBDBG flags: <flags>`, followed by
`HBDBG hardware: <revision>` (1 for V1.1, 2 for V1.2). Bits are 0 Enabled, 1 General Log,
2 Min Heap, and 3 Audio Stats; use `HBDBG 13` for heap/audio measurement without
general logging. Commands are bounded to eight bytes before newline, processed
at at most 64 incoming bytes per Core 0 loop, and change RAM-only controls. USB
Backup retains exclusive CDC ownership while active. Serial Debug can still be
changed locally; the menu reflects host changes.

### Faults, stacks and loop timing

A hard fault on either core no longer stops the board until its power is
cycled. `app/FaultGuard.cpp` replaces the SDK's breakpoint handler with a
RAM-resident one that moves to a small reserve stack, writes the core, the
core-0 loop group that was running, and the faulting `pc`, `lr` and `sp` to
watchdog scratch registers 0 to 3, and reboots. The next start reads and clears
the record. After three faulting starts in a row, without ten seconds of normal
running between them, the next fault leaves the board in the boot ROM's USB
bootloader (the `RPI-RP2` drive) instead of rebooting forever, so firmware can
be replaced without the BOOTSEL button. The RP2040 has no stack-limit register, so a stack overrun is not
trapped; it shows as a fault with `sp` below that core's stack, or as low
headroom in the report below.

Core 1's stack is the linker's 2 KiB `.stack1` region at the top of SCRATCH_X
(`__StackOneBottom` to `__StackOneTop`); the SDK's `core1_stack` array below it
only sizes that region and is never used. Core 0's stack is the 4 KiB of
SCRATCH_Y, growing down from `__StackTop`; overrunning it writes over the top
of the audio core's stack. Each core fills the unused part of its own stack at
startup so the least headroom since boot can be read back.

`HBSYS?` prints `HBSYS fault:` (the previous run's record, or `none`), one
`HBSYS stack:` line per core with its least free bytes, and core-0 loop timing:
`HBSYS loop:` with pass count, mean and longest pass in microseconds, then one
line per loop group with calls, mean and maximum. The first `HBSYS?` starts the
timing and each later one reports and clears the window; `HBSYS 0` stops it.
Timing off costs one branch per group. Use these figures, with the audio
statistics above, as the before-and-after evidence for scheduling changes.

### Automated synth DSP workload

Run `python3 scripts/test_synth_performance.py`
with `pyserial` installed and firmware supporting `HBAUD`. This is an audible,
68-second hardware test using the loaded wavetable and selected output. Select
Poly, keep volume nonzero, release all keys and tails, and close other serial
and MIDI clients. Repeat with `--jack`, `--piezo` and representative
wavetables; one run does not qualify every patch or output.

The RAM-only CDC commands `HBAUD 1` (selected output), `HBAUD 2` (piezo),
`HBAUD 3` (jack) and `HBAUD 0` (cancel) control the suite.
They fit the existing eight-byte line limit. Core 0 schedules bounded preview
note events through the real eight-voice allocator; Core 1 renders normally.
The first six four-second phases measure idle, one note, eight notes,
simultaneous release, retriggering, and twelve logical notes competing for eight
voices, using the current patch. Eleven further phases temporarily configure
drive, continuous wheel sweeps, all six LFO waveforms, both effect envelopes,
positive/negative modulation, sine/noise vibrato, pitch, wavetable position,
all three phase warps, and the five wheel amplitude-envelope targets. These
phases repeat eight-note attacks/releases, rather than leaving modulators at
steady values. Multiframe wavetables are required for full coverage.

The test owns profiling windows, suppresses periodic debug reports, and pauses
auto-save until it restores the original runtime controls. It does not change
settings bytes, selection references, or mark settings dirty. Completion,
`HBAUD 0`, or detected physical/transfer/mode interference releases test notes
and restores controls. The finite device schedule completes even if the host
disconnects. Do not edit patches, save profiles, or enter USB Backup during a run.

The JSON report defaults to `build/performance/automated.json`. Missing phases,
insufficient samples, allocation failures, incomplete voice/release coverage,
DMA underruns, or render deadline overruns fail the run. Use
`--max-cpu-percent 90` to require at least 10% peak render margin. The reported
`voices_at_peak` describes the slowest measured block, not a separate maximum
voice counter. The render timer covers block generation; it does not measure
end-to-end input latency, output spectrum, analog quality, or every other
Core 1 task. No firmware timing limit is relaxed by this tool.

### Sampler engine and memory checks

Run `python scripts/test_sampler_engine.py` with `mido` and `python-rtmidi`. It
builds its own looped instrument from the pool size the board reports, so it
needs no recordings. It stores and plays small sounds in quick succession, fills
the whole pool, reads the sound back byte for byte, then reloads it between
wavetable selections and checks that free heap is steady. It replaces the
current sound; `--keep` leaves the full-pool sound playing for
`test_synth_performance.py`.

`python3 scripts/check_ram.py build/HexBoard.ino.map` lists static RAM by
subsystem; `--min-heap` fails below a floor.
`python3 scripts/check_renderer_code.py before.elf after.elf` lists every RAM
function whose instructions changed, ignoring addresses. Use it when a change
should move data without altering the renderer, then measure on hardware as well.

Scripts that flash or use the serial port choose the original HexBoard by USB
identity, because HexBoard Advanced can be connected at the same time. MIDI
connections use the port name given by `--port` or `--midi`. Before flashing, save and verify full
flash with `python scripts/classic_board.py backup backup.bin`, then install with
`python scripts/classic_board.py update build/HexBoard_Update.uf2`. A
sequence-only USB Backup is not a complete filesystem backup.
Use the Update image to preserve storage; the Factory image erases it. Confirm
storage preservation separately after the run.

Manually cover affected categories:

- clean, missing, and invalid settings/storage boot
- profile save/load and auto-save
- MIDI note lifecycle, MPE range, and retuning
- synth playback modes and hardware outputs
- buttons, wheels, rotary, panic, overlays, and screensaver
- palettes, custom maps, animations, and incoming-MIDI LEDs
- delegated-control entry/events/exit
- preset-sync list/read/write/apply/delete/abort and timeout
- sequencer opening and closing, playback, files, and USB Backup

Docs-only changes require `git diff --check`, not a firmware compile.


## Sampler ownership and selective verification

Sync's `web/src/advanced/synth/sampler/prepare.mjs` and encoder own pure sampler
preparation for the browser and Advanced command-line tools. Advanced resolves
this checkout with `WEB_SOURCE`; do not maintain another editable copy. Classic's
automatic conversion is separate, in `sampler/classic/`, and its screen is
`ClassicSamplerEditor.tsx`. Both models share the patch format, file import and the
detailed editor (`SamplerEditor.tsx`), with explicit conversion and transport for
each, and separate native engines for their different memory and timing budgets.
Sync's Classic preview repeats the firmware's sampler arithmetic in
`sampler/classic/board.mjs`; change both together. See
[Classic sampler](compact-sampler.md#board-preview).
Language-specific validators remain at trust boundaries; browser-produced files
must pass native codec tests. HBC1 and HBS2-v3 are current unreleased formats;
regenerate obsolete sampler data instead of adding runtime migration chains.
Released original-HexBoard settings migrations from version 32 remain supported.

Iterate with affected Vitest files and native host contract checks, then build
the changed target. Focus on preparation quality/pitch, malformed format/CRC,
workspace replacement acknowledgements, captured generations/releases, exhausted
voice capacity, interrupted installation, and safe storage failure. At integration
boundaries use `python3 scripts/test_host.py`, the full web suite/build, and `make`.
Keep timing, physical playing and listening qualification separate from host tests.
