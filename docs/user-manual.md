# HexBoard User Manual

## What HexBoard Is

HexBoard is a 140-button hexagonal MIDI controller and instrument. It can act as:

- A USB and serial MIDI controller
- A microtonal and isomorphic keyboard
- A standalone synth with mono retrigger, mono legato, polyphonic, and arpeggiated playback
- A visual performance surface with per-key LEDs, animations, scales, and color modes

This manual focuses on playing and configuring HexBoard. HexBoard Sync's
**Manual** tab teaches the same controls as short lessons on a simulated board
and lists every menu page; see the [HexBoard Sync guide](web-app-guide.md#manual).

## Basic Hardware Layout

The playing surface has:

- `133` musical note buttons
- `7` command buttons in the offset bottom-left column area
- A rotary encoder with a push switch
- A monochrome OLED menu display
- One LED under each button

The seven command buttons are for live controls such as velocity, modulation, and pitch bend. They do not play notes.

## Power-Up And Normal Operation

When you power on HexBoard, it loads your saved setup while running a smooth rainbow splash, then fades into the normal resting LED state. The OLED menu appears when startup is complete and its controls are ready to use.

If saved settings are missing or unreadable, HexBoard uses safe defaults and
reports the problem under `Settings` -> `Advanced` -> `Storage Status`. Save a
profile to keep the fallback setup, or make changes with Auto-Save enabled.
Saving is unavailable if onboard storage cannot be opened.

On first boot with no saved settings yet, the board also lights all LEDs at a moderate white level for about `2 seconds` before the rainbow splash. This helps you spot missing pixels, weak LEDs, or uneven white balance.

## Playing Notes

Most buttons are note buttons. What each button plays depends on:

- The selected tuning
- The selected layout
- The selected key
- The transpose value
- Whether scale lock is enabled

If `Scale Lock` is off, every note button can play. If `Scale Lock` is on, only notes in the active scale respond.

Most layouts repeat each pitch on several buttons. When MIDI goes out on one
channel (MPE off), two buttons with the same pitch are one note to the
receiving instrument: it starts with the first button and stops when the last
one is released. Pressing the second button does not restart it. The onboard
synth plays each button separately, and so does MPE output.

### Played Note Display

The `DisplayNotes` option in `Settings` controls the OLED played-note overlay.
Set it to `Off`, `Label`, `Number`, or `MIDI`. `Label` shows the active tuning's note
labels with octave numbers, including custom labels.
Custom note labels are limited to `7` characters. The Scales menu’s `Key` selector
uses the tuning’s degree labels, with numeric root steps when no label is available.
`Number` shows scale step and octave values such as `7.4`. `MIDI` shows the
current MIDI note number, such as `60` for middle C in standard tuning.

While the menu is visible, the top-right corner shows only the most recent held
note. During very rapid playing, the displayed note may lag slightly behind. If
the OLED screensaver is active,
playing a note can wake a larger `Now Playing` display that shows up to `6`
unique played notes from lowest to highest. Turning or pressing the encoder
returns to the menu display.
While the velocity, modulation, or pitch-bend readout is active, played notes
stay in the compact badge instead of taking over the whole screen.
If the OLED was asleep and notes are still held when that readout clears,
HexBoard returns to the larger `Now Playing` display until the notes are
released.
Recognized chord names appear near the bottom of that larger display only for
`12 EDO`. In Sequencer mode, the same display applies to lower-grid audition
notes when no step is selected; if selected-step edit focus was closed and the
sequencer display is blank, audition notes use the larger overlay and return to
blank afterward instead of redrawing the menu. Selected-step entry, tap preview,
and transport playback keep the Sequencer screens focused instead.
`DisplayNotes` defaults to `Label`.

## Live Performance Controls

### Command Buttons

The seven reserved command buttons are split into three groups:

- Top group of `3`: velocity wheel controls
- Middle single button: toggles whether the bottom group controls modulation or pitch bend
- Bottom group of `3`: modulation or pitch-bend wheel controls

The wheel behavior depends on menu settings:

- `Springy`: returns to its default value when released
- `Sticky`: holds its last value

When a command-wheel value changes, the OLED briefly shows a full-screen
readout with the control name, the current value, and a simple meter. Velocity
and modulation show raw `0`-`127` values. Pitch bend shows a centered percentage
from `-100%` to `+100%`. The readout updates smoothly while a held wheel button
moves the value, and clears after about `3 seconds`, or sooner if another menu,
list, Sequencer, delegated-control, save, or transfer screen updates the
display. Command-wheel feedback does not reset the OLED menu screensaver timer;
the menu still falls asleep about `30 seconds` after the last encoder action.

### Rotary Encoder

The encoder controls the OLED menu:

- Turn: move up or down in menus
- Press: confirm / enter
- Hold for about `2 seconds`: panic stop

The panic stop sends note-off style cleanup and clears active output. It is the fastest way to recover from stuck notes or a hung performance state.

## OLED Menu Overview

The OLED menu powers down after about `30 seconds` without encoder/menu
activity. Turning or pressing the encoder wakes it. Temporary note,
command-wheel, delegated-control, save, and transfer screens may wake the panel
long enough to show feedback, then return it to sleep if the menu timer had
already expired.

The main menu includes:

- `Tuning:<current>`
- `Layout:<current>`
- `Scale:<current>`
- `Sound:<current sound>`
- `Buzzer`
- `Lights & Colors`
- `Transpose`
- `Synth`
- `Profiles`
- `Apps`
- `Settings`

If your firmware includes the optional Sequencer, a `Sequencer` item appears
above `Apps`. For sequencer information, see the
[Sequencer Manual](sequencer/manuals/sequencer_manual.txt). These versions also
include `File Management` -> `USB Backup` for
using the desktop HexBoard Backup GUI with saved `.hbseq` sequences.

`Sound:<current sound>` opens the `Sounds` list from the top level. Sounds are
the HexBoard's saved synth presets, whether they play a wavetable or a sampler
instrument. If the current sound has changed since it was loaded or saved, its
name is shown with a leading `*`.
Resting on an item in the `Sounds`, `Tuning`, `Layout` or `Scales` list for
200 ms auditions it, so you can play it before choosing it. Press to choose
the highlighted item; leaving the list without choosing returns to what was
chosen, which keeps its diamond meanwhile. The auditioned sound shows
headphones; an auditioned tuning, layout or scale shows a hollow diamond. An audition is never saved, even
with Auto-save on, and a restart starts with the chosen item. Auditioning a
layout keeps the screen's current rotation; choosing it applies the layout's
rotation. Changing the key in `Scales` while a scale is auditioned keeps that
scale. Sampler sounds with a different instrument take about 0.2 s to switch.
Library browsers show an arrow beside folders, and a diamond at the right of a
row marks the loaded item. Long names scroll when you leave the selection on them.

### Tuning

Use this section to choose the tuning for the whole board. Supplied factory
tunings appear at the root in their original order, and additional saved
tunings can be organized into folders. The active tuning shows a diamond at the right
edge of its row when it appears in the list. Selecting a tuning also loads the
first linked layout, scale, colors, and custom key assignments so the
board is immediately playable.

The first row, `Intonation`, shows the current just-intonation mode (`Fixed`,
`Dyn JI`, `BPM JI`, or `Dyn+BPM`) and opens a page with:

- `Dynamic JI`
- `JI Table` when `Dynamic JI` is on
- `BPM Sync`
- `BPM Mult` and `Sound Tempo` when `BPM Sync` is on

These are profile settings: they apply to every tuning and stay as they are
when you choose another tuning. Back returns to the tuning list.

`JI Table` selects the maximum prime limit used by Dynamic JI ratio matching:
`3Limit`, `5Limit`, `7Limit`, and higher options through `41Limit`. Lower-limit
tables restrict the prime factors; higher-limit tables offer more interval
choices.

Dynamic JI tunes each new note against the oldest held note, preserving that
note's existing adjustment when the original anchor is released. Matching uses
actual frequency ratios across registers, including in non-octave tunings such
as Bohlen-Pierce. Powers of two extend the ratio search without changing the
tuning's layout or treating its repeat period as 1200 cents. An arbitrary
non-rational period is approximated by JI like other intervals.

Simple ratios within a quarter of a nominal tuning step are preferred. If none
is close enough, Dynamic JI chooses the nearest ratio using a denser Pythagorean
fallback that stays within every selectable prime limit. Notes therefore remain
in a JI relationship to the anchor instead of falling back to static tuning.
Fallback corrections can exceed a quarter step, especially in very fine tunings.

`BPM Sync` retunes notes to a grid set by the current sound's `Tempo`
(`Synth` -> `Tempo`) multiplied by `BPM Mult`. `Sound Tempo` shows
that tempo; it changes with the sound, not here. With both JI modes on,
subsequent notes inherit the held anchor's BPM correction. If a BPM grid is too
coarse to represent a note or the tuning reference above zero, that note skips
BPM correction.

When MPE is active, Dynamic JI and BPM Sync send the closest MIDI note for
the final retuned pitch, then use pitch bend only for the remaining fractional
part. The onboard synth uses the computed JI cents directly, so its JI pitch
resolution is not limited by the `MPE Bend` setting.

Scala `.scl` and cents-table tunings imported through HexBoard Sync can be
selected and played like other tunings.

Changing tuning also resets:

- Layout to the first saved layout linked to that tuning
- Scale to the first saved scale linked to that tuning
- Key to the tuning’s saved default key

### Layout

Use this page to choose how pitch moves across the hex grid. Factory and saved
layouts linked to the active tuning appear in a list. The active layout shows a diamond at
the right edge of its row when it appears in the list.

Choosing a layout remaps button pitches, loads its custom key assignments when
present, and loads the layout as authored, including its rotations and flips.

The first row, `Orientation`, shows `Normal`, `Rotated`, `Flipped`, or
`Rot+Flp` and opens a page with:

- `Layout Rot`, which turns the musical axes in 60-degree steps
- `Device Rot`, which turns the screen and grid in 90-degree steps, for
  example to hold the board sideways to suit a rotated layout; each key keeps
  its pitch
- `Flip L/R`, which mirrors the layout around the middle key, physical button `65`
- `Flip U/D`, which mirrors the layout vertically across the grid

These adjust the current layout. The profile keeps them across restarts, and
choosing a layout or tuning loads that layout as authored again. Back returns
to the layout list.

### Scale

This menu begins with `Key`, then `Scale Lock`, followed by the scale choices.
Select `Key` to edit it with the encoder; back finishes editing.
Select `Scale Lock` to toggle its checkbox.
`Key` moves the scale root without retuning notes. `All Notes` includes every
degree; the legacy `None` alias is omitted. Factory and saved scales linked to the
active tuning appear in a list. The active scale shows a diamond at the right edge of its row
when it appears in the list.

Choosing a scale updates scale membership while keeping the current user tuning,
layout, color map, and button map active.

When `Scale Lock` is enabled, out-of-scale notes stop responding to presses.

### Lights & Colors

This page controls LED appearance.

Options include:

- `Color Mode`
- `Brightness`
- `LED Limit`
- `Animation`
- `Rest Bright`
- `Dim Bright`

`Brightness` includes `Faint` and `Extra Dim` below `Dimmer` for low-light
use and comparison. At these levels, some palette colors may become very dark.

Available color modes are `Rainbow`, `Diatonic`, `Alt`, `Fifths`, `Piano`, `Alt Piano`, `Filament`, and `Custom`. `Custom` shows a scale-degree color scheme loaded from the web editor. The animation list includes button, octave, by-note, star, splash, orbit, beams, reversed variants, and MIDI-in highlighting.

`Settings` -> `ColorByKey` moves the palette origin with the selected musical
key for every palette-derived color mode. When it is off, those colors remain
anchored to C. Direct per-button colors in `Custom` mode remain attached to
their assigned buttons.

Buttons whose tuned notes fall outside the playable MIDI range remain unlit so
they are not mistaken for playable keys, and pressing them produces no MIDI or
synth response or animation. LED animations started by other playable keys can
still light them. An active per-button color override in `Custom` mode takes
precedence and keeps its assigned resting color.

`LED Limit` helps prevent power problems by lowering LED output when a bright setting would draw too much current. This matters most in bright modes such as `Filament` and `Diatonic`. `Off` leaves the LEDs uncapped and can cause resets at extreme brightness. The numbered limits use hardware-specific calibration tables for `V1.1` and `V1.2` boards. The factory default is `1.5 A`, calibrated to provide a similar actual USB-side draw on both hardware revisions and stable behavior on most power supplies.

### Transpose

`Transpose` shifts sounded pitch and palette-derived key colors while keeping
the physical layout in place. Scale highlighting and `Scale Lock` follow each
button's transposed note in the selected key and scale. Explicit per-key custom
color overrides stay fixed.

### Synth

This page controls the onboard synth.

Options include:

- `Synth Mode`: `Off`, `MonoRtg`, `MonoLeg`, `MonoArp`, `PolyArp`, `Poly`
- `Volume`
- `Buzzer` on hardware `V1.2`
- `Arp Speed`, `Arp Dir`, and `Arp Length %` in either arp mode
- `Porta` when a mono mode is selected
- `WT:...` current-wavetable load menu
- `WT Pos`
- `Drive`
- `Amp Env`
- `FX Env 1`
- `FX Env 2`
- `LFO`
- `Wheel FX`
- `Wheel Amt`
- `Vib Speed`
- `Tempo`
- `Metronome`
- `Time Sig`
- `Sound:<current sound>`
- `Save Sound`

On hardware `V1.1`, the onboard synth plays through the piezo buzzer when the
synth is active. There is no headphone-jack output path, and the `Synth` page
has no `Buzzer` toggle.

On hardware `V1.2`, the headphone jack is active by default and an extra
`Buzzer` toggle appears. Turning `Buzzer` on switches synth output to the piezo
instead of the jack.

The main menu also has a `Buzzer` toggle below `Sound`. On hardware `V1.2` it
is the same jack/piezo switch. On hardware `V1.1`, where the piezo is the only
output, turning it off silences the onboard synth. The choice is saved with
the profile, not with the sound, so it never marks a sound as changed.

`Volume` limits the active synth output from `25%` to `100%` in `5%` steps. The
headphone jack and piezo each have their own saved value, so changing `Buzzer`
recalls the volume for that output.

#### Synth Terms In Plain Language

The onboard synth is a simple sound generator inside HexBoard. It is separate
from MIDI output, so you can use the onboard synth, external MIDI gear, or both.
Turning the synth `Off` does not disable external MIDI. The onboard synth follows
HexBoard's tuning directly; MPE settings are for external MIDI receivers.

`Synth Mode` chooses how notes are played:

- `Off`: no onboard synth sound
- `MonoRtg`: one note at a time, restarting the amp envelope when the active note changes
- `MonoLeg`: one note at a time, sliding to newly held notes without restarting the amp envelope while another note is still held
- `MonoArp`: cycles through held notes rhythmically
- `PolyArp`: cycles one note per step, allowing release tails to overlap
- `Poly`: plays chords, up to `8` notes at a time - a bit quieter due to headroom needed

In `Poly`, playing more than `8` overlapping notes causes HexBoard to reuse an
existing voice while favoring the lowest held note.

`Porta` appears for the two mono modes. It sets the pitch-glide time from
`0 ms` through `4 s`. With `MonoRtg`, the envelope restarts but the pitch can
still glide. With `MonoLeg`, held note changes keep the envelope running and
use the selected glide time.

`Arp Speed`, `Arp Dir`, and `Arp Length %` appear in both arp modes.
Length sets when each note is released, as 1–100% of the step duration;
100% holds until the next step. Release-envelope tails may continue afterward.
Mono retriggers and arp voice replacements have a brief fade to reduce clicks. The arpeggiator sorts by the
actual assigned note/frequency for `Up`, `Down`, `UpDown`, and `DownUp`; it can
also follow `Played`, `RevPlay`, or `Random` order. `Played` means the order in
which held notes were pressed, not the physical button numbers. A button mapped
to a chord adds all of its notes to the arpeggio, as do notes the sequencer plays
on the built-in synth. MIDI output still sends the chord's notes together.

`WT:...` shows the currently loaded wavetable and opens its library.
Basic Shapes is the built-in rescue table. Supplied factory wavetables appear
in the root directory, while user-imported wavetables can be organized into
folders. Factory wavetables other than Basic Shapes can be edited or erased. The active
wavetable shows a diamond at the right edge of its row when it appears in the
list. The factory image includes:

- `Basic Shapes`: sine, triangle, saw, and square anchors
- `Classic`: strings and clarinet anchors
- `Vowels`: the factory vowel wavetable
- `HarshDigitalBois`: bright or sync-like MP waves
- `RustyBlade`: buzzy and rough MP waves
- `RoundThe808`: rounded and 808-like MP waves
- `GlassyBells`: glassy and bell-like MP waves

Everything in this list except Basic Shapes can be edited or erased like an
imported wavetable. Reinstall the Factory UF2 to restore the supplied library.

User-imported wavetables appear in the same `WT:...` browser after they are
saved through the web app. New imports default to `Root` unless another folder
is selected. When connected, the app uploads them for immediate audition. If a
preset references a wavetable name that is not installed on the HexBoard, the
synth loads `Basic Shapes` and shows the required name for two seconds with an
instruction to upload it using HexBoard Sync. Wavetable names are unique across
the whole device; folders organize the library but do not affect preset
matching.

`WT Pos` chooses the starting frame for wavetable waveforms. On device, the menu
shows frames `1` through `16`; frame `1` is the first frame and frame `16` is
the last frame. These menu positions land directly on the named frame; modulation
can still add to or subtract from this base position, so setting `WT Pos` above
frame `1` lets a negative envelope or LFO amount move backward through the
wavetable.

Every sound uses one of two engines. Wavetable sounds play a wavetable; sampler
sounds play recordings, and the sound you load chooses the engine. To make a
sampler sound, choose **New sampler sound** in HexBoard Sync's Synth editor and
open a SoundFont or your own recordings. Sync fits the sound into the HexBoard's
memory, and **Send to HexBoard** saves it. See the
[Sync guide](web-app-guide.md#classic-sampler). Each sampler sound holds its own samples, so copying or
sharing the sound takes them along, and deleting the sound deletes
them. `Save Sound` and `Save as new` on the HexBoard copy the playing samples
into the saved sound. The HexBoard holds up to 128 sampler sounds, or about 90 if
every one fills the sample memory. In the `Sounds` list, the diamond on the right
marks the loaded sound.

With a sampler sound loaded, the `Synth` page shows `Smpl: <name>` (fixed by
the sound), and hides the wavetable, `WT Pos`, `Wheel FX`, `FX Env` and `LFO`
items. Its `Amp Env` page starts every stage at `Smpl`, each sample's own
envelope; choosing a value replaces that stage for the whole sound, and
choosing `Smpl` again restores it. New notes use the change. The mod wheel adds
vibrato to sampler sounds: `Wheel Amt` sets how deep and `Vib Speed` how fast.
Engine changes briefly mute audio; held keys need a fresh press afterward. If a sampler sound's samples
can't be read, the HexBoard shows `Resend sound` and plays the wavetable
engine instead: send it again from Sync.

`Drive` adds soft saturation after the voices are mixed:

- `Off`: clean output, and the factory default
- `Warm`: a clear push that adds body
- `Edge`: obvious bite and clipping
- `Dirty`: stronger saturation for rougher synth tones

`Amp Env` opens the amp-envelope page. `Attack`, `Hold`, `Decay`, `Sustain`,
and `Release` shape the loudness of each note. Envelope time choices run from
`0 ms` to `4 s`, including `3 ms` between `0 ms` and `5 ms` for
Attack, Hold, Decay, and Release in all three envelopes.

- `Attack`: how quickly the sound fades in after pressing a note
- `Hold`: how long the envelope stays at full level before decaying
- `Decay`: how quickly the first hit settles down to the held level
- `Sustain`: how loud the note stays while you keep holding it
- `Release`: how long the sound fades out after you let go

`FX Env 1` and `FX Env 2` open separate modulation-envelope pages. Each page has
`Target`, `Amount`, `Attack`, `Hold`, `Decay`, `Sustain`, and `Release`.

`Off` disconnects a modulation target without changing its envelope or amount.

`LFO` opens the synth LFO page. `Target` uses the oscillator targets shared with the wheel and FX envelopes;
`Amount` is bipolar from `-100%` through `Off` to `+100%`, with fine `1%`
steps around `Off`; `Wave` selects `Sine`, `Triangl`, `Saw`, `Square`, `Noise`,
or `Smooth`; and `Speed` ranges from `0.05 Hz` to `20 Hz`, with extra slow
choices below `1 Hz` for gradual wavetable or phase-warp movement. `Noise` is
stepped random modulation; `Smooth` glides between random levels.

`Target` chooses `Off`, `Vibrato`, `Pitch`, `WT Pos`, `FoldWrp`, `DutyWrp`, or
`PolyWrp`. The wheel, both FX envelopes, and the LFO can choose the same target;
their amounts add together and clamp at the maximum effect depth instead of
replacing each other.

`Amount` controls how strongly the envelope affects the target, with the same
fine low-depth choices as the LFO amount. Positive amounts push the target in
one direction; negative amounts use the same AHDSR shape and push the target in
the opposite direction. Pitch, phase warp, and wavetable position
return smoothly to their base values as the FX envelope falls back to zero. Negative
`Vibrato` is different: vibrato is the resting sound, and the envelope pulls it
down as the envelope level rises. The default FX envelope times are `0 ms`, and
default sustain is `0%`, so the FX envelopes do nothing until you shape them.

`Wheel FX` chooses how the mod wheel affects the onboard synth:

- `Vibrato`: adds pitch vibrato to the active synth voices
- `Pitch`: bends pitch up with positive wheel or FX amounts, and down with negative amounts. Full-depth pitch modulation spans about `+/-24` semitones.
- `WT Pos`: scans the selected wavetable forward or backward from the base `WT Pos`
- `FoldWrp`: applies the original folded phase-warp color movement across the onboard waveforms
- `DutyWrp`: shifts the two halves of the oscillator cycle in opposite directions for a sharper duty-style phase warp
- `PolyWrp`: applies a smoother polynomial phase warp that bends most strongly inside each half-cycle
- `Amp Atk`, `Amp Hold`, `Amp Dec`, `Amp Sus`, `Amp Rel`: modulate the corresponding volume-envelope parameter. These wheel-only targets appear after `PolyWrp`.

For volume-envelope targets, the wheel raises the saved value toward `4 s`
for times or `100%` for Sustain with positive `Wheel Amt`. Negative amounts lower
the saved value toward zero. Returning the wheel to
zero restores the saved value. The wheel is sampled at 20 Hz. Each new attack captures its Attack, Hold, Decay,
and Sustain settings; each new release captures its Release setting. Existing
envelopes keep the settings they started with.
The saved preset values do not change.

External MIDI still receives normal mod-wheel `CC 1` messages. `Vib Speed` sets
the onboard vibrato LFO speed from `1 Hz` to `12 Hz` for wheel or envelope
vibrato. The `Noise` speed after `12 Hz` uses smooth random vibrato at the same
12 Hz rate. `Wheel Amt` ranges from `-100%` to `+100%`; negative amounts reverse
the modulation direction, and `Off` disables it.

`Tempo` is shared by the arpeggiator and metronome. `Metronome` has four modes:

- `Off`: no metronome
- `Beep`: a short metronome beep on each beat through the active synth output
- `Bright`: strongly dims the LED frame between beats and returns toward the selected brightness on each beat
- `Side Btns`: the seven side command buttons flash green on the first beat and red on the other beats

`Time Sig` sets the metronome accent cycle and beat length. The first beat of
each measure is accented.

The top-level `Sound:<sound>` item and the `Sound:<sound>` item inside
`Synth` both open the `Sounds` list. The library holds up to
`512` named presets in up to `32` folders, with up to `32` presets in each
folder. Saving into a full folder or a full library is refused. Each settings profile remembers its selected
synth preset or `Blank` state. Auto-save and manual profile saves also preserve
unsaved synth edits without overwriting the named preset, so the preset label
can still show as modified after restart. On
the device, sounds appear in a folder browser; `Save Sound` -> `New Sound` saves
into the currently open folder. In the load list, `Favorites` is always the first
item. It lists presets marked as favorites in HexBoard Sync from every folder
(up to `32`); press back to return to the folders. The browser shows the first `23` characters of each
name. After a firmware-only update, the first time the preset list opens the
HexBoard counts `Moving presets` and `Indexing presets` while it reorganizes
the preset files and builds its preset index. With a large library this can take a minute or more;
leave the HexBoard powered until the menu returns. The supplied presets are organized into `Basses`,
`Leads`, `Pads`, and `Plucks`. They can be changed or erased like any other
preset. The web app
shows folders with preset counts. Search
narrows the preset list within the selected folder. Load a preset from
its name, copy it with the row's `→ HexBoard` or `→ Browser` button, or use its
more-actions menu for rename, move, export, and
delete. The app can also create foldered presets.
`Rename / Move` changes a saved Browser or HexBoard preset in place, so changing
its name or folder does not require making a copy and deleting the old preset.
If the destination already contains a preset with the same name, the app shows
which preset will be replaced and requires confirmation. `Delete` also requires
confirmation and states that it cannot be undone.

Use the selection boxes in either preset library for batch work. The batch
actions appear after at least one preset is selected. `Select shown`
selects the presets visible under the current folder filter. The selected
presets can be copied together to the other library or exported as one JSON
library file. `Import files` accepts several individual preset files, a
bulk library file, or both in one file selection. Before a batch import or copy,
the app lists how many existing destination presets will be replaced and waits
for confirmation.

The load list also includes `Blank`. Loading from the top-level `Sound` item
returns to the main menu; loading or saving from `Synth` returns to
`Synth`. Loading a preset changes only the current synth parameters and
wavetable reference, which can still be preserved by profile auto-save. The
currently loaded catalog preset shows a diamond at the right edge of its row
in the load list; `Blank`, `New Sound`, and
the unselected `Current` state are not marked.

Short `Attack` feels immediate. Long `Attack` fades in. `Hold` keeps the initial
peak longer before decay. Low `Sustain` makes a note fade away even while you
hold it. High `Sustain` keeps the note steady. Short `Release` stops quickly.
Long `Release` leaves a tail after release.

#### Beginner Synth Recipes

Use these as starting points, then adjust by ear.

| Sound | Synth Mode | Wavetable / WT Pos | Attack | Hold | Decay | Sustain | Release | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plucky | `Poly` or `MonoRtg` | `Basic Shapes` around frame `1` to `11` | `0 ms` or `5 ms` | `0 ms` | `50 ms` to `200 ms` | `0%` or `10%` | `50 ms` to `200 ms` | Fast start, quick fade, little held level |
| Smooth pad | `Poly` | `Basic Shapes` at frame `1` or `Classic` at frame `1` | `200 ms` to `1 s` | `0 ms` | `500 ms` to `1 s` | `75%` or `100%` | `500 ms` to `2 s` | Slow fade-in and long release |
| Lead | `MonoRtg` or `MonoLeg` | `Basic Shapes` around frame `11` to `16` | `0 ms` or `10 ms` | `0 ms` to `50 ms` | `50 ms` to `200 ms` | `75%` or `100%` | `50 ms` to `200 ms` | Use `Porta` for glide or keep it at `0 ms` for immediate melodies |
| Chime or bell | `Poly` | `GlassyBells` or `RoundThe808` | `0 ms` or `5 ms` | `0 ms` | `500 ms` to `1 s` | `0%` | `500 ms` to `2 s` | Rings out after the initial hit |
| Arpeggio | `MonoArp` | `Basic Shapes` around frame `11` or `HarshDigitalBois` | `0 ms` or `5 ms` | `0 ms` | `50 ms` to `200 ms` | `0%` to `25%` | `20 ms` to `100 ms` | Use `Arp Speed`, `Arp Dir`, and `Tempo` for rhythm |

For a sharper sound, use `Basic Shapes` at a higher `WT Pos` frame or one of
the `HarshDigitalBois` or `RustyBlade` frames, and keep `Attack` short. For a
smoother sound, use `Basic Shapes` near frame `1` or `Classic`, then increase
`Attack` and `Release`.

If a sound feels too clicky, raise `Attack` one step. If notes smear together,
lower `Release`. If a pluck does not fade away enough, lower `Sustain` or lower
`Decay`. If a held note disappears too quickly, raise `Decay`.

To add motion without touching the mod wheel, put one FX envelope on a short
transient and leave the wheel on the effect you want under your hand. For
example, `Wheel FX` = `FoldWrp`, `FX Env 1 Target` = `Vibrato`, `Amount` = `+50%`,
`Decay` around `100 ms`, and `Sustain` = `0%` adds a short vibrato chirp at the
start of each note. For a falling pitch tail, try `FX Env 2 Target` = `Pitch`,
`Amount` = `-25%`, `Sustain` = `100%`, and a longer `Release`.

### Profiles

HexBoard supports `9` profile slots:

- `Boot/Auto-Save`
- `Slot 1`
- `Slot 2`
- `Slot 3`
- `Slot 4`
- `Slot 5`
- `Slot 6`
- `Slot 7`
- `Slot 8`

How it behaves:

- `Auto-Save` is at the top of the `Profiles` menu
- Load rows appear next: `Load Boot/Auto-Save`, `Load Slot 1`, and so on
- Save rows appear below the load rows: `Save Boot/Auto-Save`, `Save Slot 1`, and so on
- Auto-save always snapshots the current setup back into the `Boot/Auto-Save` profile
- Loading a slot immediately replaces the current setup, including its tuning,
  layout, scale, color mode, MIDI settings, and selected wavetable
- Saving stores the current setup, including those tuning, layout, and wavetable
  selections, in the chosen slot

### Apps

`Apps` lists small programs that take over part of the HexBoard. Some are built in;
install, update and remove others with HexBoard Sync. Press the encoder on one to start
it. There are two types.

**Synth apps** play your notes in place of the wavetable synth. Everything else works as
before: layouts, scales, lights, MIDI, the wheels, the arpeggiator and `Amp Env`.
Starting one opens `Synth`, where the `App` row has its own settings. Save it with
`Save Sound`; from then on it is one of your sounds. To stop using the app, load another
sound. `App not loaded` means that the app is not installed, or that you have not started
it since it was installed or updated: open it under `Apps`. Until then the sound plays
with the wavetable synth, and nothing in it is lost.

**Games and other full-screen apps** use the whole HexBoard. MIDI playing, the synth, the
menus and HexBoard Sync are unavailable until you leave.

To leave a full-screen app, hold the encoder button for about `1.5` seconds. Your sound and
settings return as they were. Turn on Auto-save, or save your profile, before
starting one if you have changes to keep.

`Echo` is a memory game. The keys form six colored areas. Watch and listen to the
sequence, then press the same areas in the same order. Each area is one large
button: use one finger or several. Each round adds
one step. Press the encoder to start over. The best round is kept until you leave.

| Beside an app | Meaning |
| --- | --- |
| `New` | Installed or replaced since you last picked it. The first press shows `New or changed app`; press again to start it |
| `Update` | It does not match your firmware. Select it to see whether to update the app or the HexBoard |
| `Damaged` | It cannot start. Install it again with HexBoard Sync |

Install only apps you trust: an app can change anything saved on the HexBoard. If you
see `New` and did not install or update that app, delete it with HexBoard Sync.

If an app stops responding, HexBoard restarts by itself within a few seconds and
shows `App stopped responding`.

### Settings

`Settings` is one scrolling page. Its rows appear in this order:

- `MIDI Channel`
- `MPE Mode`
- `MPE Bend`
- `MPE Low Ch`
- `MPE High Ch`
- `MPE Low Priority`
- `Extra MPE`
- `CC 74 Value`
- `RolandMT32`
- `GeneralMidi`
- `Vel Wheel`
- `PB Wheel`
- `Mod Wheel`
- `Pitch Bend`
- `Mod Wheel`
- `ColorByKey`
- `DisplayNotes`
- `Advanced`

The first ten rows control how HexBoard talks to external MIDI gear and music
software. Most users can leave `MPE Mode` on `Auto`. Use `MPE Bend`, `MPE Low
Ch`, and `MPE High Ch` when matching HexBoard to an MPE synth or plugin.
`RolandMT32` and `GeneralMidi` send preset-selection messages for compatible
external devices.

`Vel Wheel`, `PB Wheel`, and the first `Mod Wheel` row set how quickly the
command-button wheels move. Speed choices run from `TooSlow`, `Turtle`, `Slow`,
`Medium`, `Fast`, `Cheetah`, and `VeryFast` to `Instant`. All three default to
`Medium`.

`Pitch Bend` and the second `Mod Wheel` row choose whether each control is
`Springy` or `Sticky`. `Springy` returns to its default value when released;
`Sticky` holds its last value.

`ColorByKey` makes palette-derived color modes follow the selected musical key.
When it is off, their color origin remains anchored to C. `DisplayNotes`
controls the played-note display described above.

#### Advanced

Select `Advanced` for these maintenance and system rows:

- Firmware version label
- `Hardware`
- `Invert Encoder`
- `Button Encoder`
- `Boot Anim`
- `Storage Status`
- `Reset Defaults`
- `Update Firmware`
- `Serial Debug`
- `LED Test`
- `Color Dither`
- `Frame Coarse us` and `Frame Fine us` (when dithering is on)

`Invert Encoder` reverses the normal encoder direction for your hardware.
`Button Encoder` enables command-button rotation (off by default). Hold the
bottom command button and press the top command button for counterclockwise/
menu up, or the second command button from the top for clockwise/menu down.
Each press moves one step, independent of `Invert Encoder`. While enabled, the
bottom command button remains usable for its normal command-wheel function as
well as acting as the modifier; the top two command buttons are used only for
menu navigation while it is held. Release the bottom command button to use all
three normally. This shortcut is available in music and sequencer modes,
outside transfers; delegated control retains its own button handling.

`Boot Anim` controls the startup LED animation; turn it off for the fastest,
quietest visual boot. `Storage Status` shows `Storage OK` or the storage issues
found during startup.

`Serial Debug` provides diagnostic output for development and support. Leave it
disabled during normal use unless a troubleshooting guide asks you to enable
it. The page initially shows `Enabled`; turning it on reveals `General Log`,
`Min Heap`, and `Audio Stats`. These choices reset when HexBoard restarts.
Support tools can enable diagnostics temporarily and restore the previous choices
when finished. Diagnostic choices do not change saved presets or library content.

`LED Test` is temporary and is not saved in profiles. Enter it and scroll
through `Red`, `Green`, `Blue`, or `White` to light every LED immediately.
Leaving the selector resets it to `Off` and restores the normal LED display.

`Color Dither` is a saved profile toggle, off by default. Off uses 8-bit
output; on uses 10-bit temporal dithering to show intermediate brightness.
Dithering can show flicker at very low brightness. Compare it using `Faint`
or `Extra Dim` in `Lights & Colors` while viewing the normal palette.
`LED Test` uses direct RGB brightness, so its full-board colors are brighter
than gamma-corrected palette colors at the same brightness setting.

With dithering on, `Frame Coarse us` and `Frame Fine us` adjust the same saved
frame period, from `4328` to `6000` microseconds. Coarse adjustments use `100`
microseconds and fine adjustments use `4`. Turning the encoder previews the
change live; confirm to save it using the normal profile/auto-save behavior.
The default is `4328`. Turning dithering off hides the timing controls but
retains their value. Larger values slow refresh. Keep palette and brightness
fixed when comparing flicker; the best timing may differ between boards or LEDs.

### External Delegated Control

Some external software can temporarily take over HexBoard as a button-and-light surface. In that mode, normal playing, arpeggiation, control wheels, and built-in LED animations are paused while the host controls the surface.

Delegated control is only for compatible host software. It is not shown in the OLED menu, is not saved in profiles, and starts disabled every time HexBoard boots. Host-driven LEDs still respect `Brightness` and `LED Limit`.

Compatible hosts can assign MIDI output to individual keys. These assignments
remain available while delegated mode is in use and reset after a power cycle
or host reset.

When delegated mode starts, the OLED shows `Delegated Control Mode` and, when
provided by the host, the controlling app name. The normal menu is disabled.
Encoder turns and encoder button press/release events are sent to the host; the
saved `Invert Encoder` setting reverses the normal direction selected for the
detected hardware revision. The OLED
screensaver still blanks the display after inactivity and only encoder activity
wakes it again. Hold the encoder button for about `5` seconds to force HexBoard
out of delegated mode.

### Companion Web App

HexBoard Sync edits tunings, layouts, scales, colors, key assignments, synth
presets, and wavetables. You can keep drafts in the browser, export backups,
preview changes on a connected board, and save them to its library.

See the [HexBoard Sync guide](web-app-guide.md) for connection, editing, and
library workflows.

## Saving Settings

HexBoard saves settings to onboard storage.

What to expect:

- Changes become ready to save immediately
- If `Auto-Save` is enabled, HexBoard saves about `10 seconds` after the last
  change, once no key or command button has been held for a second. It never
  interrupts playing: changes wait until you pause, and while the sequencer
  is running they wait until it stops
- Unplugging before that pause loses the unsaved changes; save a profile to
  keep them at once
- Changing a setting back to its saved value needs no save and causes no mute
- Manual profile saves happen immediately
- While saving, the OLED briefly shows `Saving to flash.` and `Audio muted.`
- Saving may mute the onboard synth and pause controls very briefly
- If stored data cannot be read, HexBoard uses a safe fallback and reports the
  affected item under `Settings` -> `Advanced` -> `Storage Status`
- If onboard storage is unavailable, saving remains disabled until the next
  restart

## Microtonal And MPE Behavior

HexBoard supports standard `12 EDO` and many non-12-EDO tunings. Depending on the tuning and menu settings, HexBoard may:

- Send normal single-channel MIDI
- Use multiple MIDI channels for wider note ranges
- Use MPE for microtonal pitch bends

In `Auto` mode, standard `12 EDO` generally stays in normal MIDI mode, while
microtonal setups may switch to MPE automatically. The `MIDI Channel` row is the
note channel for single-channel mode. In MPE mode, channel `1` is the zone
master and notes begin at `MPE Low Ch` (channel `2` by default), so a saved and
displayed `MIDI Channel` of `1` does not mean MPE notes will be sent on channel
`1`.

For DAW, plugin, and hardware synth setup, including pitch-bend range matching
and channel-zone examples, see the [MPE Microtonal Setup Guide](mpe-microtonal-setup.md).

## Factory Defaults

Important factory defaults include:

- Tuning: factory-library `12 EDO (Normal)`
- Layout: its `Wicki-Hayden` layout
- Device Rot: `0`
- Scale: chromatic / none
- MIDI channel: `1`
- MPE mode: `Auto`
- Active synth preset: `Lo-Fi Synth Strings`
- Synth: `Poly`
- Synth output volume: `100%` for headphone and piezo
- Wavetable: `/Classic`
- WT Pos: frame `1`
- Drive: `Off`
- Wheel FX: `FoldWrp`
- Wheel Amt: `100%`
- Vibrato speed: `6 Hz`
- Amp Env Hold: `0 ms`
- FX Env 1: `Vibrato`, `+100%`, `0 ms` attack, `0 ms` hold, `0 ms` decay, `0%` sustain, `0 ms` release
- FX Env 2: `Pitch`, `+100%`, `0 ms` attack, `0 ms` hold, `0 ms` decay, `0%` sustain, `0 ms` release
- Synth presets: `16` editable factory presets organized by sound category
- Boot animation: `On`
- Metronome: `Off`
- Time signature: `4/4`
- LED brightness: `Dim`
- LED limit: `1500 mA`
- Animation: `Button`
- Display notes: `Label`
- Auto-save: `On`

## Updating Firmware

Use `HexBoard_Factory.uf2` for a factory installation. It erases all saved
settings, presets, wavetables, tunings, layouts, sequences, and installed apps, then
installs a complete factory library. Use `HexBoard_Update.uf2` to update firmware without
changing your library. Settings from version 32 onward are preserved through supported migrations;
new options receive their defaults. Older unsupported or damaged settings may
return to defaults. Compatible presets, wavetables, tunings, and sequences
remain available. Installed apps stay too, but some may need a newer version before
they run again. HexBoard Sync shows which ones.

If stored content cannot be read after an update, HexBoard continues with safe
defaults and reports the affected item under `Settings` -> `Advanced` ->
`Storage Status`. If onboard storage is unavailable, it starts with the built-in
12 EDO tuning and `Basic Shapes`, and saving remains disabled until the next
restart.

[HexBoard Sync](web-app-guide.md#firmware-updates) tells you when there is a new
version, picks the file for your board and walks you through the steps.

To update by hand:

1. Plug your HexBoard into your computer.
2. Navigate to `Settings` -> `Advanced` -> `Update Firmware` in the menu.
3. The HexBoard shows `Ready to update! Copy the .uf2 file to the RPI-RP2 drive on your computer.`
4. Drag the `.uf2` file onto the `RPI-RP2` drive.
5. The HexBoard will automatically reboot with the new firmware.

Need bootloader recovery?

Hold the bootloader button while plugging it in:

- Hardware `1.1`: The button is next to the USB port.
- Hardware `1.2`: The button is hidden on the bottom. Press it with a paperclip near the ports while plugging the board in.

The board should appear as a removable USB drive. Drag the `.uf2` firmware file onto that drive, and the drive should eject when the board reboots into the new firmware.

## Troubleshooting

### Stuck notes

- Hold the encoder for about `2 seconds` to trigger panic stop

### Notes do not play

Check:

- `Scale Lock` is not hiding the notes you expect
- The synth is not set to `Off` if you expect onboard sound
- Your MIDI host is listening on the selected channel
- Your MPE range matches the receiving software or hardware

### LEDs changed but pitch did not

That is expected when you only changed color, brightness, or animation settings. Pitch changes come from tuning, layout, key, scale lock, and transpose settings.

### The board resets when lots of LEDs turn white

That usually means the LED draw is too high for the current power source. Lower `Brightness`, lower `Rest Bright`, or (most importantly) set `LED Limit` in `Lights & Colors` to a safer value such as `500 mA`, `1.0 A`, or the factory-default `1.5 A`.

### The board feels laggy when plugged into a sleeping or closed computer

If HexBoard is powered by a sleeping or closed computer, its USB MIDI
connection may become slow or unavailable. Wake the computer, connect to an
active MIDI host, use a powered hub, or use a battery bank if you need stable
USB power without a live MIDI receiver.

### A tuning change reshuffled everything

That is expected. HexBoard resets layout, scale, and key to known-valid values when the tuning changes.
