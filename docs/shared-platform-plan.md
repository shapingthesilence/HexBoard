# Shared Platform And Apps Plan

This plan covers three goals for the original HexBoard ("Classic"): share code
with HexBoard Advanced, make features easier to add safely, and let another
program use the synth's memory and core.

Implemented: the baseline tools, a fixed engine region that also holds the
wavetable engine's code, an 81,920-byte sample pool, encoder decoding on Core 0,
and [apps](apps.md) that replace the sound engine.
Everything else here is a proposal. Sizes under "Where Things Stand" describe
`3f9aaaf`, before that work (sampler on, sequencer off).

## Recommendation

Replace the structure around the optimized code, one subsystem at a time. Do not
start over, and do not rewrite the synth renderer: its source moves unchanged.

1. Divide Classic into a small **host**, a **sound engine** slot and a **mode** slot.
2. Move hardware-independent musical code into a **shared core** that both boards build.
3. Keep each board's scanner, renderer, LED output, display and storage separate.

Flash stays at `03h`, 250 MHz / 6. The plan assumes no faster flash.

## Where Things Stand

### Memory

Static data uses 221,844 of 262,144 bytes, leaving 40,300 for the heap.

| RAM owner | Bytes | Notes |
| --- | ---: | --- |
| Synth | 101,188 | 80,082 zeroed data, 17,480 code, 3,626 initialized data |
| Hardware | 31,759 | 16,640 is the button array `h` |
| Menu | 31,755 | |
| Storage | 15,643 | |
| MIDI | 9,631 | |

The largest synth items are the 49,152-byte sample workspace, already shared by
wavetables and the sampler, and a 16,384-byte modulation table.

Switching the synth off today frees none of this. All of it is fixed at link time.

### Why Changes Are Fragile

- Headers expose 283 `extern` globals, 85 of them in `app/RuntimeDefaults.h`.
- 68 of the 73 names in `SynthAudio.h` are used outside the synth.
- Delegated control is checked by name about 26 times in 11 files outside its own.
  The sequencer adds about 12 hooks in 5 files. A new mode needs the same edits.
- `syncSettingsToRuntime()` lives in the menu and applies every subsystem's settings.

### What The Two Boards Share

They share the Sync web app, portable content formats and the base transfer
protocol. They share almost no firmware. In five of six equivalent module pairs
(Dynamic JI, LED transport, sampler format, MIDI transport, geometry storage), at most
five lines match. LED color math has 23 matching lines.

Advanced already solves the memory half of this problem. Its audio firmware links
each engine's code for one SRAM region and copies in the selected engine
(`engine_memory.cpp`, `engine_overlay.ld`). A build check rejects unreviewed calls
into code that may not be loaded. Those engines are bundled in the firmware. Its
documents say this is not yet an interface for separately installed modules.

## Target Design

```text
 apps        synth | sampler | sequencer | typing keyboard | game
             --------------- app interface ---------------
 host        keys, LEDs, screen, encoder, MIDI/USB, storage, app switching
 shared core tuning, layouts, scales, arpeggiator, Dynamic JI, codecs
 board       matrix scan, PIO LEDs, PWM audio, OLED, flash
```

### Two Slots

One "plugin" slot would not be enough. A sequencer should play through the synth,
while a game may want to replace it.

| Slot | Owns | Examples |
| --- | --- | --- |
| Sound engine | Core 1 and the engine region | Wavetable synth, sampler, none |
| Mode | Keys, LEDs and screen, in short turns on Core 0 | Normal playing, sequencer, typing keyboard, delegated control, game |

A mode either runs beside the current engine or asks for the engine slot too. A
game can therefore use the synth for sound or take its memory and core.

### Host Guarantees

- The host always keeps scanning, MIDI releases, USB, LED output, storage and a
  way out: holding the encoder leaves any app.
- Apps receive events and draw through the interface. They never touch `h`,
  `settings[]`, pins, DMA or flash directly.
- Each app stores its settings in its own file, so adding an app does not change
  the profile layout or `CURRENT_SETTINGS_VERSION`.
- The interface has a version number and no allocation or virtual calls inside
  the audio sample loop. Engine selection stays at the block boundary.

### The Engine Region

Link engine code and data to one fixed RAM region with separate flash copies.
Direct calls and fixed addresses stay as they are now, so there should be no added
per-sample work. The sampler loads only its own code and gives the rest of the
region to recordings. Expect about 90 KB to become reusable: the synth's 101 KB,
less the audio output and the small state the host keeps.

The region exists today at `0x20000100` with 83,136 bytes, shared by the wavetable
engine's code and data, recordings and apps. The sampler's own code (5 KB) and the
code both engines use (12 KB) stay outside it. Moving them would give recordings
nothing, because the sampler needs them loaded, and would put note handling and LED
code at risk; it would give apps about 100 KB. Apps learn the region's size when
they start, so it can grow without changing them.

Switching reuses the existing flash-save sequence: fade, stop DMA, confirm Core 1
is parked, replace the region, start the new owner, fade in.

Two constraints need explicit handling:

- **Flash.** Code on Core 1 must run entirely from RAM. Enforce this with a build
  check adapted from Advanced. Flash writes still stop both cores.
- **Placement.** On Advanced, moving identical code within SRAM raised peak render
  time by about 34 µs. Measure again after every move, even without source changes.

## Shared Core

Put it in this repository as an Arduino library folder, `core/`. Both builds pass
it with `arduino-cli --library`. Advanced pins a commit, as it already does for Sync.

Core code is plain C++17 with no Arduino headers, globals, allocation or file
access. Each board supplies key count, capacities and RAM placement at compile
time. Host tests run the same source for both boards' configurations.

| Feature | Approach | Watch for |
| --- | --- | --- |
| Arpeggiator | Share Advanced's 32-step engine first | 2,360 bytes; hard-codes 133 keys |
| Tuning, layout, scale resolution | Share the math and decoding, with capacities per board | Advanced's resolved state is 14,912 bytes, twice that with staging |
| Dynamic JI | Share if it fits; its header already targets Classic | Floating point, and the RP2040 has no FPU |
| Protocol, packing and content codecs | Share validation and encoding | Keep released formats readable |
| LED gamma and color math | Share | Current limits differ |
| Mono modes, glide, modulation curves | Share behavior and test cases, not code | Different voice engines |
| Sketchbook | Consider after the above | Flash pauses and RAM |
| Scanner, renderers, LED output, display, power | Keep separate | Different hardware |

Parity should mean the same content, names, behavior and tests where both boards
have a feature. Classic has no Hall sensors or FPU, so some Advanced features
should stay there.

## Work Order

Each step ends with a working release candidate and removes the code it replaces.

1. **Record the baseline.** Run `scripts/test_synth_performance.py` on jack and
   piezo with representative sounds. Add worst-case scan and Core 0 loop times.
   Save the results in the repository. Add a build check for RAM by subsystem.
2. **Overlay the renderers.** Link each engine's code into the region so apps and
   recordings gain that space. Done for the wavetable engine. `scripts/test_apps.py` and
   `scripts/test_synth_performance.py` are the checks.
3. **Separate the host.** Give settings application and display/input ownership
   their own modules ([proposals 1 and 2](architecture-proposals.md)). Replace the
   scattered mode checks with the mode slot. Shrink `SynthAudio.h` to notes,
   parameters, lifecycle and status.
4. **Move real features onto it.** Port delegated control, the sequencer, then the
   parked [typing keyboard](../future/typing-keyboard/README.md). Then write one
   game that takes the engine slot. Freeze interface version 1 only after all four.
5. **Publish an app template.** One folder, a short manifest, an example and a
   guide. Contributors should not need to edit files outside their app's folder.
6. **Consider installable apps.** Sync would copy an app to LittleFS, and the host
   would check its version and CRC, then load it into the region.

The shared core can proceed beside steps 2–5, one module at a time. Start with the
arpeggiator because it is small and
self-contained. Switch both boards to each module before starting the next.

### Gates

| Gate | Requirement |
| --- | --- |
| Audio | No underruns or late blocks; peak render time within the baseline's run-to-run variation |
| Keys | Worst-case scan and note-on times no worse than the baseline |
| RAM | With the synth loaded, free heap no lower than today's 40,300 bytes |
| Reclaimed memory | At least 90 KB in one piece with the synth unloaded (83 KB today) |
| Switching | 1,000 synth/app switches with no hang, leak or stuck note |
| Saved data | Settings from version 32 onward and all released content still load |

If step 2 misses the audio gate, keep the synth resident and ship only the mode
slot. That still delivers the easier structure, without the reclaimed memory.

## Installable Apps: Limits

Installed apps must fit code and data in the region, about 83 KB, because files in
LittleFS cannot be executed in place. Running from RAM also avoids the slow flash.

They would be native code with no protection between an app and the firmware. A bad
app could crash the board or damage saved data. A watchdog can return to the synth
after a hang, but it cannot make untrusted code safe. Apps built into a firmware
image avoid the loader and are enough for step 5.

## Decisions

Made by Jared on December 31, 2026:

1. **License.** Advanced code may be carried into this repository under GPLv3.
   Pushing it here publishes it, so confirm before the first push.
2. **Apps.** They are first for people who build firmware. Installing them through
   Sync comes later, but interface version 1 must already allow it.
3. **Timing.** This work does not wait for 2.1. The sampler is its first user,
   because the synth's fixed RAM is what limits the sampler today.
4. **Features.** Nothing in the current version may be lost. LED color dithering
   is the one exception: it may be removed or hidden.

## Alternatives Not Recommended

- **Full rewrite.** It discards measured timing work and released-format handling,
  and leaves no comparison point when audio regresses.
- **One firmware for both boards.** The scanners, audio paths and processor
  layouts differ too much. Conditional code would couple them again.
- **An RTOS.** It adds RAM and scheduling cost without solving ownership.
- **A scripting language for apps.** It is safer, but an interpreter costs RAM and
  speed. Revisit it if untrusted apps become a goal.
