# HexBoard Web App

HexBoard Sync is the React/TypeScript companion app for preset sync. Firmware
and app share the [protocol contract](../docs/preset-sync-sysex.md).
For connection and editing workflows, use the
[HexBoard Sync user guide](../docs/web-app-guide.md).

The key-map preview shows palette colors. Device brightness, current limiting,
and temporal LED dithering/frame-period adjustments are evaluated on the board; the browser does not
simulate those effects. Palette and protocol color encodings are unchanged by
the firmware's RGB16 renderer. See [Lights & Colors](../docs/user-manual.md#lights--colors)
and [LED internals](../docs/developer-guide.md#leds).

The app is intentionally isolated under `web/`; there are no root-level Node
files.

## Where To Start

You need [Node.js](https://nodejs.org/) 22 or later, and no HexBoard: without one, Sync
works on sounds and tunings kept in the browser. `npm run dev` shows your changes as you
save them.

- `src/App.tsx` chooses the page. Each page is a component in `src/views/`, or in the
  folder named after it: `learn`, `manual`, `apps`.
- The sound page is `views/SynthPresetLibrary.tsx` and the files in `views/classicSynth/`;
  the tuning page is `views/TuningLayoutEditor.tsx` and `views/tuningEditor/`. The two
  page files hold the state and are long. Look in the folders first: what reads, checks,
  saves or draws one thing is there.
- `src/catalogs/` has the sounds, tunings and layouts themselves, without any drawing.
- `src/midi/presetSyncClient.ts` talks to the HexBoard. `transport.connected` tells
  whether there is one.
- `src/advanced/` is mostly for HexBoard Advanced, whose own tools read files there. The
  sampler screens and conversion for the original HexBoard are also in it, in
  `synth/classicSampler/` and `synth/sampler/classic/`.
- A test sits beside the file it tests, as `name.test.ts`.
  `npx vitest run src/views` runs the tests of one folder.

## Development

Install dependencies from this directory:

```sh
cd web
npm install
```

Run the local app:

```sh
npm run dev
```

Run tests:

```sh
npm test
```

Build for the repository's main GitHub Pages project URL:

```sh
npm run build -- --mode github-pages-main
```

Build for the development GitHub Pages URL:

```sh
npm run build -- --mode github-pages-development
```

The main GitHub Pages build uses `/HexBoard/` as the Vite base path, and the
development build uses `/HexBoard/development/`. Local development and ordinary
local builds still use `/`.

## GitHub Pages

The root workflow `.github/workflows/pages.yml` deploys this app to GitHub
Pages. It runs on pushes to `main` and `development`, and it can also be started
manually from the GitHub `Actions` tab. Each deployment fetches both branches,
publishes `main` at the project root, and publishes `development` under
`/development/`. If one branch does not have `web/package.json` yet, the
workflow publishes a placeholder for that branch and continues deploying the
other branch.

Before the first deployment, set the repository's Pages source to GitHub
Actions in `Settings` -> `Pages`. The deployed project-page URL should be:

```text
https://<your-github-username>.github.io/HexBoard/
https://<your-github-username>.github.io/HexBoard/development/
```

Web MIDI SysEx requires a browser that supports Web MIDI, usually Chrome or
Edge, and a secure context such as `localhost` or HTTPS.
Use `Connect HexBoard` in the header. Discovery pairs compatible input and
output ports; if several boards are found, choose one from the device selector.
The app opens both selected ports and keeps device actions unavailable offline.
Device preset reads ACK `READ_BEGIN`, each `DATA_CHUNK`,
and `TRANSFER_END` so firmware can pace object transfers.

## Navigation

`src/navigation.ts` owns hash routes for the main modes and Learn sections:
`#/layouts`, `#/synth`, `#/apps`, `#/learn/practice`, `#/learn/courses`,
`#/learn/progress`, `#/manual`, and connected-only `#/calibration`. The Calibration tab and
workspace require an actual Advanced Hello identity; offline/original-board
connections fall back to layouts for that route. `#/apps` does so with an Advanced
connected. Learn's section, stable course ID, and stable lesson ID are
saved as JSON in localStorage, separately from the URL. Course and lesson
changes update that saved location without adding browser history. Explicit
section links take priority over the saved section while retaining the saved
course and lesson; `#/learn` restores the last Learn section and the base address
restores the last-used mode. Back/Forward switches modes or sections and stops
active lesson work. Imported course validation waits for IndexedDB hydration.
Storage failures leave mode and section navigation available.

Hash routing keeps mode and section links working under both GitHub Pages base paths
without a 404 fallback. Dialogs and course-editor previews do not change the URL.

## Source Ownership

| Path under `src/` | Responsibility |
| --- | --- |
| `App.tsx`, `views/DeviceConnect.tsx` | Top-level views, shared device connection state, and header/lesson connection controls |
| `views/TuningLayoutEditor.tsx`, `views/tuningEditor/` | Tuning, layout, scale/color editing and tuning libraries |
| `views/SynthPresetLibrary.tsx`, `views/classicSynth/` | Synth editor, preset libraries, and wavetable libraries |
| `editor/drafts.ts` | Browser draft values, discard baselines, and persistence |
| `editor/autosave.ts`, `editor/useAutosave.ts` | Coalesced draft writes, lifecycle flushing, and unchanged-value suppression |
| `catalogs/` | Musical models, import/export, object IDs, validation, and device encoding |
| `midi/presetSyncClient.ts`, `midi/webMidi.ts` | Request/transfer lifecycle and real MIDI ports |
| `midi/mockTransport.ts` | Internal offline transport and protocol test support |
| `protocol/` | Constants, SysEx framing, TLV, CRC32, and 8-to-7 packing |
| `components/` | Shared library actions, folders, and organization dialogs |
| `audio/` | Browser synth audition worklet and audio lifecycle |
| `animation.ts` | Visible animation scheduling, capped at 60 updates per second, with hidden/offscreen suspension |
| `views/Learn.tsx`, `learn/` | Tuning-aware scale practice, lazy device library, beat grading, delegated sessions, and LED hints |
| `manual/` | The Manual tab: lessons and reference on a simulated board, or coached on a connected one, for each HexBoard model ([below](#manual)). `manual/classic/generated/` is written only by `make manual-export`, and `manual/generated/` only by the Advanced firmware's |
| `apps/` | `.hbapp` file checks, the original HexBoard's app catalog, and the Apps page. `fakeAppBoard.ts` is a test board |
| `advanced/calibration/` | Connected-only Hall, velocity, pressure and diagnostic workflow; scoped SysEx client, validated records and charts |
| `advanced/synth/` | Classic sampler screen, shared sampler import/editing tools; Advanced engine editors, factory banks and typed clients |
| `catalogs/layoutKey.ts` | Shared generated/manual layout pitch resolution |

## Learning and Course Authoring

User courses and recoverable drafts use separate IndexedDB stores and self-contained v4 JSON export (v2/v3 imports remain supported).
The editor is under Manage courses, with live HexBoard phrase recording,
per-layout key/hand/finger cues, a tuning/layout selection dialog, and a canonical
piano roll with direct note creation, independent holds, time signatures, and
preview playback. Board and hand panels share the selected roll note. Lessons
retain goal/practice tempo. Lesson changes retain the
delegated session and gate physical held keys until release. The
[course format reference](../docs/course-format.md) owns the schema, matching,
scoring, storage, and recording contracts. No device library writes are needed.

The Learn tab defaults to a major scale on factory 12-EDO, with three starter
layouts. It also supports device tuning/layout/scale selection and JSON import
for EDO, equal-step, and cents-table tunings.
See [operation](../docs/web-app-guide.md#learning-your-first-scale),
[session protocol](../docs/delegated-control.md#acknowledged-sessions-and-manual-recovery),
and [the staged plan](../docs/learning-program-plan.md). Session teardown must
stop browser audio, discard held input, cancel timers, and send token-scoped exit.
No lesson action writes persistent device settings or catalog objects.
`learn/lessonColors.ts` uses the selected color mode, tuning period, root, and
custom palette with brighter target and held states for screen and device. LED writes use batches of up to 16 keys
with 10 ms between batches. Function keys stay in hardware indexing but are
omitted from the lesson SVG. A scoped display command temporarily matches the
OLED orientation to the selected layout.

`learn/scalePractice.ts` owns scale patterns and fixed-grid beat grading;
`learn/practiceMetronome.ts` schedules Web Audio clicks. Web MIDI receive
timestamps reach the evaluator in the performance clock domain. A note gets
credit only within its assigned half-beat window. Timing credit decreases
linearly from 1 at the beat to 0 at the window edge. The score is
`round(100 × total credit / (target count + extra attempts))`; missed notes
contribute zero. Grade bands are 90/75/50 (Excellent/Steady/Building), then
Keep practicing. Count-in attacks are ungraded. Overlapping notes are accepted; holding a key
does not count as another attack. Sounding keys carry across automatic runs.

`learn/deviceLibrary.ts` caches and serializes individual reads per transport.
Opening Learn lists tuning names only. Tuning selection reads its definition,
palette, and scoped layout/scale metadata. Layout selection reads its definition
and matching explicit map; scale selection reads its definition. There are no
`GeometryBundle` reads. Refresh replaces the cache. Generation guards discard
results after unmount, disconnect, or a newer selection.

`catalogs/deviceGeometry.ts` owns the decoder shared with the tuning editor.
`learn/tuningPractice.ts` maps degrees through the firmware reference-relative
pitch formula. Canonical fractional MIDI pitches (1e-8 semitone precision)
identify equivalent answers and feed the existing non-quantizing audio worklet.
Targets cover one selected scale period; imported MIDI assignments keep their
explicit semitone pitch. Live transpose and dynamic JI are outside this mode.

Run `npm test` for patterns, pitch/overlap rules, timing boundaries, scoring,
session entry/exit/re-entry, and LED batching. Version-2 sessions have no
heartbeat or timeout after entry; abandoned browsers require encoder hold.

## Manual

The Manual tab teaches a HexBoard's on-device controls, with or without a
board. `manual/ManualView.tsx` shows one model's manual at a time through a
kit (`manual/kit.ts`): its lessons and reference, a simulator of its firmware,
a picture of the board, and how to read where its menu is. A connected board
selects its own kit; otherwise the reader chooses. Each kit and its simulator
load only when shown. Neither simulator plays sound. Show me plays the current
step from where it begins. Progress is kept in localStorage.

With a board connected, *Follow along on my HexBoard* polls its menu position
(`0x5a`/`0x5b`, about every 150 ms) and ticks each step when the board's menu
moves and then shows what the step asks for, the same rule each firmware's
lesson check uses. The simulator stays as a picture of the step.

Do not edit either `generated/` folder; after exporting, run `npm test` here.

### HexBoard

`manual/classic/` is the HexBoard's kit. Its simulator is the firmware itself
compiled to WebAssembly against a simulated board
(`manual/classic/generated/simulator.mjs`): the screen, the lights and the
lists of tunings, layouts, scales and sounds are the firmware's own, from the
factory library. Drag round the knob, scroll over it or use the arrow keys to
turn it; click it or press Space to press. Lessons, the reference and the page
outline come from this repository's `manual/*.md` through `make manual-export`;
`make manual` checks the text and the exported copy against the firmware (see
the [developer guide](../docs/developer-guide.md#interactive-manual)).
`manual/classic/classic.test.ts` plays every lesson on the exported module.

### HexBoard Advanced

`manual/advancedKit.ts` wraps the Advanced's: its menu, sound editor and screen
renderer compiled to WebAssembly (`manual/generated/simulator.mjs`). Its keys
light as the board's LEDs would, from the firmware's own content and LED code
and a new board's factory tunings, layouts and scales. Drag the stick or use the
arrow keys (two together for a diagonal; letting go of either centres the
stick); the Press stick button or Space clicks, and a press held for half a
second is a hold. Its content comes from the Advanced firmware repository
(`manual/*.md`, checked against the real menu on every build) as
`manual/generated/manual.json`. After a firmware change, run
`make manual-export WEB_SOURCE=<this repository>` there;
`manual/manual.test.ts` plays every lesson on the exported module.

## Integration Contracts

- Firmware implements synth presets, wavetables, geometry preview, complete
  geometry bundle storage and geometry ordering. Negotiate capabilities;
  reserved profile/snapshot/backup object types are not implemented.
- Advanced advertises capability bit 23 for 256 tuning bundles, progressive
  four-record listings and 16-bit handles. Original HexBoard retains its 64-bundle
  protocol. Both use the same HGB files and 32 layouts/scales per tuning;
  Advanced uses its own compact on-device name index.
- Individual geometry objects are runtime previews. Persist a complete `HGB`
  bundle, then apply its active records. Opening or exporting a device tuning
  reads the complete stored bundle once. Rescue geometry is not an editable
  library item.
- Use firmware-native binary32 rounding for pitch previews and encoded values.
  Store each authoritative tuning quantity once; derive EDO step size,
  equal-step period, and cents-list period. Omit generated labels and colors
  from transfer bodies. See the protocol for field definitions and limits.
- Wavetable names are globally unique and preset dependencies match by name.
  Check device availability before preview/save; upload the dependency or
  require an alternate selection. Existing-device live selection uses its
  control frame rather than a complete preset transfer.
- Device writes finish only after the commit ACK. Reads ACK `READ_BEGIN`, every
  `DATA_CHUNK`, and `TRANSFER_END`. Re-list compact handles after catalog changes.
- Geometry reordering waits for two seconds of quiet before writing the compact
  ordering file. Identical ordering does not trigger another flash write.
- Drafts and saved browser records are separate. Draft entries retain both value
  and discard baseline; synth draft keys include the source library. Library
  copy/export uses saved records; editor export uses its draft. Track device-save
  fingerprints only after acknowledged writes or device reads in that connection.
- Connecting refreshes libraries without replacing the open synth draft. Offline
  edits never imply a device save; device preview/write controls require a real
  connection. Browser audio audition works with locally available wavetable data.
- Import compatibility is implemented in `catalogs/`: tuning bundle v2, tuning
  library v1, synth preset/library files, and wavetable files; tuning bundle v1
  and layout bundle v5 remain importable. Keep compatibility conversion at import.

## Verification

Run `npm test` and `npm run build` for app code changes. Run the
[factory generator](../factory-library/README.md) when factory content, encoding,
validation, or factory-derived browser assets change. Tests are colocated with
protocol, catalog, MIDI, draft, and view helpers.

For changes to device operations, exercise list/read/write/apply/delete/abort,
ACK/NACK failures, disconnects, dependency checks, and draft preservation on real
hardware as relevant. Mock transport coverage does not establish hardware timing
or flash behavior. See [architecture proposals](../docs/architecture-proposals.md)
for proposed editor and operation-service boundaries.

### Browser synth audition

The preset editor's Synth preview panel starts collapsed. Enable/Disable, Stop,
and the expansion toggle stay visible. Controller settings remain mounted but
hidden when collapsed; collapsing releases only local keyboard/chord notes and
keeps MIDI subscriptions active. A connected HexBoard is the default input, so
preview can be enabled without expanding the panel. Preview volume defaults to 80%. `audio/synthPreview.ts`
loads `audio/synth-preview-worklet.js` on the first note or MIDI-enable gesture.
The worklet is imported as a Vite URL asset, so production builds emit a
content-hashed filename under the configured base path. Keep it in the build
asset graph so the app and its audio-message handling update together.
`components/SynthMidiPreview.tsx` owns controller selection, ordinary Web MIDI
access (without SysEx), audio unlocking, and subscriptions. Connected HexBoard
input uses the existing transport subscription; other inputs use event listeners
that coexist with preset sync. Hotplug updates the input list. Teardown cancels
pending startup and releases held, sustained, and releasing MIDI voices without
closing MIDI ports shared with preset sync. Focus loss/hidden pages clear notes
and gate incoming messages until focus returns.

`audio/midiSynthPreview.ts` owns channel/note identities, velocity, per-channel
bend and RPN 0 bend sensitivity, CC1 modulation, CC64 sustain, and channel-mode
CC120/121/123 handling. Default bend range is ±2 semitones for ordinary controllers
and ±48 for HexBoard; the UI can override it, then received RPN messages override
it per channel. Identifiers remain distinct from numeric typing/lesson pitches.
The worklet retains each held note's velocity and bend through mono fallback and
arpeggio ordering. Poly/channel pressure, CC74, and MPE master-zone expression
are not modeled.

The worklet follows
firmware's 16-frame wavetable format, AHDSR timing, signed modulation targets,
phase warps, linear portamento, drive curve, and envelope-weighted polyphonic
attenuation. Actual sample bytes (including available mip levels) come from the
selected library record; generated Basic Shapes samples share the firmware's
factory generator. The browser bundle includes every editable `.hexwav` record
in `factory-library/wavetables/`, including authored tables and subfolders.
Library upgrades add missing defaults once without replacing same-name user
entries. Unavailable user wavetable data cannot be auditioned.

This is a sound approximation: browser sample rate, floating point processing,
mip selection, and voice transitions differ from firmware. It does not model
the piezo, analog output, or control scheduling. Typing/onscreen notes use 12 EDO;
hardware MIDI retains the controller's note and per-channel pitch bend.
Worklet tests render samples without an audio device and check pitch, modulation,
envelopes, table loading, and note lifecycle.

Course authoring helpers: `beatGrid.ts` owns straight/triplet divisions, `courseStructure.ts` owns outline moves, compatibility and embedded layout transposition, and `CourseMarkdown.tsx` renders safe course prose. Completion policies and content pages are defined in the [course format](../docs/course-format.md).

Shared styling lives in `src/styles.css`. Library dialogs must support Escape
dismissal and restore focus. Board previews must account for device rotation
and remain usable in small windows; source owns panel placement and scrolling.

## Built-in curriculum

`src/learn/curriculumCourses.ts` owns the ordered built-in registry: First Steps,
Isomorphic Movement, Rhythm Fundamentals, and Major Scale and Scale-Degree
Fluency. Courses use the same portable v4
format as user content. `curriculumKeys.ts` resolves manual-derived compact
scale/interval templates to physical buttons on each embedded starter layout,
including translated roots and duplicate positions. Built-in selector values
are namespaced separately from imported course IDs.

The [curriculum reference](../docs/curriculum.md) owns the current inventory,
planned courses, authoring guidance, manual interpretation, and acceptance.
`builtinCourses.test.ts` checks portable round-trips, every exercise on all
three layouts, timed runs, duplicates, translated physical geometry, and
rehearsal/performance pairs. Major-scale groups use scale degrees; variable
half-step sizes distinguish diatonic windows from literal shape translations.

The learner sidebar uses `CourseJourney.tsx` / `courseJourney.ts` for section
navigation and layout-specific exercise progress. Demonstrations return to ready
before assessment. `AchievementFeedback.tsx` / `achievementFeedback.ts` render
first-completion and independence rewards with optional, separately owned audio;
all reward voices stop with the Learn lifecycle. Built-in melody excerpts and
adaptations are documented in [Course repertoire](../docs/course-repertoire.md).


## Shared board contexts

`midi/boardContext.ts` owns connected identity, logical-key translation, recovery
and synth context. Learn and tuning/layout/library content remain shared. The
Advanced adapter uses atomic RAM preview and a lazy-loaded React calibration
workspace. Calibration uses the existing MIDI transport and capability bit 18, with
a five-second session owner, bounded replies and pull-paced capture pages. `RamSettingsSync` debounces edits for 400 ms, validates the complete batch, sends
only changed groups and records each acknowledgment. Held keys retry after release;
capture/guided/profile work pauses updates. Explicit Save is separate. It
imports no firmware sources or Web Serial APIs. Explicit Hall/response saves use
existing board storage. Connected Advanced also provides a SkyBow
editor with independent exciter/contact materials, per-note envelope/LFO
sources using a shared modulation capacity, a localized preparation pin,
irregular tension/bow texture, a shared formant Body EQ and an ordered singleton
FX rack with five distortion characters, programmable Volume Steps and a stereo
low/band/high-pass Filter. Global tilt, joystick and expression sources route
to continuous rack knobs; SkyBow also provides shared free-running
LFO routing. The shared DSP budget includes these connections. A short
mono sample import/trim editor includes baked fade-in/out editing, a waveform
envelope and actual-engine preview. Physical JSON v22
and synth wire v17 are paired with current Advanced firmware. Physical preset
imports accept only v22; earlier development formats are unsupported. Durable tuning
bundles and device synth-preset storage remain unavailable. Until hardware release, Advanced UI is hidden offline and
manual Advanced target selection is unavailable. Original synth drafts retain their
context. The app builds/tests independently of either firmware checkout;
keep these boundaries when moving it to a standalone repository later.

## Advanced synth editors

The Advanced Synth context offers SkyBow, LunaWave (wavetable) and a
capability-gated Sampler, with shared modulation and effects where supported. Updated Advanced firmware advertises capability bit 20. The Juno and DX7
engines were removed with their `hexboard.advanced.v2` presets and DX7 SysEx
import; such sounds no longer load and are left out of the browser library.
Explicit Load/Preview/Start saves the numeric startup
sound; ordinary drags update RAM. There is no macro system or compatibility loader for macro presets.

Workspaces and individual synth editors load on demand. The synth views use
`visualPreview.ts` and `SynthVisualPreview.tsx` for bounded live snapshots and
subscriptions to the displayed values, separate from editable presets and undo
history. Each engine's continuous preview has one visible animation clock capped
at 60 updates per second; SkyBow samples its motion at 30 Hz on that clock.
Moving waveform and filter plots reuse canvas surfaces, with backing pixels capped
at 2× display density and 2048×1024 per plot. They retain the waveform geometry,
colors and glow; unison and flow decorations use that same clock without seeking
native animation timelines. Drawing inputs are cached until they change, and
unmounted plots release their backing surfaces.

`stringDrive.ts` mirrors the Advanced SkyBow bridge saturation
(`saturateWave` and its per-block thresholds in HexBoard_Advanced
`physical_model.cpp`); update both together. The String response plot and the
motion preview share it. The plot subscribes only to Ring time, Release, Drive,
character and Irregularity, redraws only when those change, and has no clock.

The HexBoard Classic editor (`src/views/classicSynth/`) owns Classic's option
tables and value conversions in `classicSynthModel.ts`. Its drive curve and
Wave folding / Pulse width / Poly warp phase bends mirror the Classic firmware
(`applySynthDrive` in `SynthAudioTransport.cpp` and the phase-warp functions in
`SynthModulationCache.cpp`); `classicSynthModel.test.ts` checks them against
fixed-point transcriptions, so update all three together. Its pictures draw the
selected wavetable's own samples on `CanvasPlot` and have no clock of their own.
While the browser preview sounds, its worklet reports the newest voice's table
position and phase-warp amounts about 30 times a second (`voiceShape`, one final
`active: false` when silent); the editor redraws only when those settle to a new
value.

Keep React and React DOM on matching versions, at least 19.3.1. Development
performance tracks must release emitted timing records rather than accumulating
them for the lifetime of an animated editor tab.

Hidden pages and offscreen animation surfaces suspend visual work. Device
telemetry does not queue overlapping polls. Live expression/meter updates are
isolated from the editor shell; sampler loading telemetry belongs to its status
component. Identical performance polls preserve the shared config snapshot and
skip storage writes and editor notifications; external-clock tempo changes still
publish. Continuous meter/readout outputs disable live-region announcements;
operation status and errors keep their announcements. Audio rendering, sampler motion and MIDI retain their own timing and
are independent of the visual cap.

Browser autosaves coalesce edits after 400 ms of quiet (800 ms for sampler audio),
with at most one write in flight and one latest pending edit per writer. Pending
work flushes when the editor unmounts or the page becomes hidden. Local-storage
writes compare with the stored value; navigation, preferences and libraries skip
identical writes. Explicit saves, imports and earned lesson progress persist
immediately. Animation and unchanged telemetry never schedule draft saves.

The **Presets** pop-up manages an IndexedDB computer library, factory banks, and
a 3,072-entry device catalog per medium, grouped by engine and folder (32 sounds per folder). Device storage defaults to audio
SD with main-flash fallback. Presets embed active excitation PCM and discard unused
imports; switching sounds resets old sample undo references. Device auditioning
stays in the dialog and defers USB editor readback until closing. Names appear from top to bottom in small batches while a folder loads; rows keep their saved order. Slot loads
remember a compact startup reference instead of duplicating PCM into flash. The
resident sampler's kit/package storage is still separate. The Advanced repository
contains the native format, load-safety contract and measured load times in
`docs/synth-presets.md`.

For offline authoring and visual QA, `npm run dev` also serves
`/advanced-preview.html`. Engine previews work without a device connection;
connected engine availability follows advertised capabilities.

SkyBow provides Poly (eight held plus two tails), Mono Retrigger and
Legato (one reused object). A compact selector shares the arpeggiator row;
priority, glide and velocity behavior open in a pop-up. Captured absolute pitches
and pressure survive held-note fallback; outgoing MIDI remains polyphonic.
Optional `mono:{flags,glideMs}` belongs to v22 physical presets. The shared DSP
estimate accounts for the selected voice mode, sources, sample loops, feedback
features, Body and rack; over-budget additions are blocked. A return to Poly is
unavailable until the draft fits its eight-voice allowance.

**Test DSP budget** measures three registers for SkyBow. It mutes
output and uses a 99% render deadline ceiling. Measured profiles save with presets and startup recall;
revision 4 invalidates older qualifications, and sound edits invalidate the
measurement. Poly/mono allocations stay eight/one. The estimate is not measured whole-processor CPU utilization.

Joystick menu/play ownership is automatic. Pedal type, reversal and learned
endpoints are device-menu settings with explicit save; Web operation 52 reads
input state only. Joystick and Expression routes remain editable Web sources.


Engine-switch progress uses measured main-USB load-to-playable timings: about 3.5 seconds into SkyBow at eight voices. The bar finishes only after the device reports DAC and patch readiness.

`advanced/synth/ClassicSamplerEditor.tsx` is the Classic sampler screen, loaded when
it is first opened. Its parts are in `classicSampler/`: `desk.ts` holds the open file,
every sound's edits and history, conversion and sending, without React, and outlives
the screen, also unfinished Detailed editing; `sendPlan.ts` decides names, folders and replacements; `words.ts` holds
what the user reads about a conversion. Connect the board before opening a sound
of its library, or the sound is fitted to the offline size.

`sampler/classic/` owns the automatic conversion, its worker, the board preview and
the store of originals. `sampler/compact.mjs` is the only HBC1 encoder and
`classicClient.ts` adapts the standard ACK-paced preset-sync transport. Advanced
preparation and its device client remain independent. `SamplerEditor.tsx` with
`target="classic"` is the Classic screen's Detailed editing: it gets a converted
patch and returns an edited one. It opens no SoundFonts and sends nothing to the board.
See [Classic sampler](../docs/compact-sampler.md) for the conversion and runtime
limits and [preset sync](../docs/preset-sync-sysex.md#classic-compact-sampler) for
the negotiated capability and format.

To check the Classic screen without a board, open the app and choose **New sampler
sound**. `sampler-preview.html` opens the Advanced editor alone, and with
`?target=classic` an empty Detailed editing. Keep personal SoundFonts out of tests
and fixtures; `sampler/classic/testAudio.ts` generates audio.

`sampler/SamplerWaveform.tsx` and `loopEditing.ts` own the shared zoom, frame
controls, stereo seam measurements and length-preserving snap/match operations.
Display gain affects drawing only. `encode.mjs` bakes constant-period crossfades
and calibrates Advanced roots for integer loop-rate rounding, splitting recordings
by tracking slope when required. Fixed/zero-tracking loops with uncorrectable
rounding are rejected. WAV import retains native data until target preparation.
The tests verify odd/short periods, release-tail joins and serialized tuning for
both HBC and HBS pitch variants. See [loop operation](../docs/web-app-guide.md#sampler-loop-editing).

WAV imports label detected pitch or show an explicit uncertain C4 placeholder; measurement details expose detector confidence. Accepting a pitch suggestion updates an untouched automatic map; manually edited regions remain unchanged. Compact-loop suggestions can be auditioned and selected in a dialog before applying them to unlooped recordings; existing loops are preserved. Pitch and loop analysis results open in a dialog. Conversion reports identify recordings with uncertain or out-of-range loop measurements.

Sampler authoring uses a single Recording/Mapping workspace and a fixed audition dock. `sampler/authoring.ts` owns tiny-periodic search and reversible PCM edits; `SamplerMidiInput.ts` preserves channel/note identity for browser audition. See [the workflow guide](../docs/sampler-tuning.md).

Source pitch recognition uses short-frame normalized correlation with conservative precision refinement; rendered-loop verification retains its strict precision path. The Iowa pizzicato E2 regression fixture includes its source/license record. Native-rate filtering/downsampling is exposed only for Classic export.


Advanced wavetable attacks use `wavetableAttack.ts`, schema v8 (100 parameters /
168 words), and the shared `SampleEditor`. The editor disables looping and caps
clips at 4096 mono 16 kHz frames. `sampleEditing.ts` owns preparation and CRC32;
SkyBow retains its longer sample and loop settings. The six CC0
recordings, original OGG sources and provenance live in
`src/advanced/synth/attack-samples/`. Regenerate prepared PCM with
`npm run generate:attack-samples`; its resampler is pure and uses the pinned
Vorbis decoder. Portable v7 sounds require matching PCM/count/CRC. Device files
reference audio-owned immutable storage. Main/audio transfer operations 87–92
and serial asset kind 2 are defined by Advanced's web-control protocol.
