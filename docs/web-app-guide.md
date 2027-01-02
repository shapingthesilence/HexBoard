# HexBoard Sync User Guide

## Manual

The **Manual** tab teaches the board's own controls. It needs no connection:
the picture of the HexBoard in the middle runs the board's real menu, so its
screen and lights show what yours would.

- **Lessons** are short and in order. Read the text, then do each numbered step
  on the picture: turn the knob by dragging round it, scrolling over it or with
  the arrow keys, and press it by clicking it or with Space. A step is ticked
  when the menu reaches what it asks for. **Show me** plays the current step
  for you, and **Start over** resets the lesson.
- **Reference** lists every menu page and list. Each entry describes its rows
  and says how to reach it; **Show me** walks the picture there.
- Some lessons and pages offer further reading, such as how Dynamic JI works,
  behind a button marked **i**.

With a HexBoard connected, tick **Follow along on my HexBoard** to take a
lesson on the board itself. Sync then reads where the board's menu is, ticks
each step as you do it there, and keeps the picture one step ahead as a guide.
The picture shows example sounds and settings in place of yours. Lessons change
real settings on the board, such as brightness or the layout; each says what it
changes. A board whose firmware is too old to report its menu says so; update
it to follow along.

The buttons above the lesson list choose which HexBoard the Manual is for. A
connected board selects its own.

## HexBoard Advanced main-USB workflow

Advanced features appear only while an Advanced main board is connected. Choose
**Connect HexBoard** and grant browser MIDI/SysEx access. Main USB is sufficient;
display/audio USB and a separate serial connection are unnecessary.

Sync offers new firmware as described under
[Firmware Updates](#firmware-updates).

When there are factory sounds the board has not been offered, a card under its
name says so. **Add sounds…** lists them by folder and adds them beside the
sounds the board has, which stay as they are; a sound already in its folder
under the same name is kept. The synth stops while they are added and then plays
again. **Not now** rests the card for a week, and the sounds stay in the menu
under the board's name. **No, thanks** turns these sounds down for good. The
board remembers what it was offered, so another computer does not ask again and
a sound you deleted does not come back. **Restore factory content** in the
Library still adds every factory sound. A board that needs a firmware update is
offered that first.

Open **Calibration → Hall setup**. Release every key, start, wait for the press
instruction, sweep keys firmly, then release and finish. Check coverage before
**Save Hall calibration**; all 133 keys need calibration for full-board use.
Only calibrated keys play or generate lesson input. Saved measurements load at
restart; starting a sweep replaces current RAM measurements.

Continue to **Velocity**. Its Velocity menu says who chooses the engine:
**From sound** (the default) plays the engine each sound was saved with, and
**Threshold Strike** or **Fixed Velocity** plays that one for every sound (sounds
saved with the retired Expressive Strike, Distance Window or Peak Gesture name
Threshold Strike). The board keeps the choice with your other preferences, and
the settings below it are those of the engine that plays. To calibrate the
engine your sound doesn't use, choose it, then choose **From sound** again.
Each engine keeps its own thresholds and pressure, and a saved profile keeps
both, so switching engines brings back that engine's settings; the velocity
curves stay as they are. A sound chooses only its engine: your calibration for
that engine plays. Loading a profile never changes the engine, and switching
engines changes no setting, so saved settings stay saved.
**Suggested settings** asks, then returns the engine that plays to a fresh board's
settings (board B's calibration from December 15): Threshold Strike's include
both velocity curves, Fixed Velocity's its level. The other engine's stay.
The thresholds sit on a picture of the key's travel, top of the key at the left
(the first millimetre when they are all shallow, as Fixed Velocity's are): drag a
marker or click its depth to type one. The bright line is the monitored key's
depth now. Valid edits automatically apply to RAM after about 400 ms without
another change. Held keys defer updates until release; the status shows pending
and acknowledged settings. Threshold Strike supports guided soft-to-hard strikes
and independently editable attack/release curves. Guided strikes replace the
attack curve only when every level is finished; **Cancel** keeps the curve you had.

The **Velocity curve** maps a strike's average speed between two thresholds to its
velocity. Its speed axis is logarithmic: each step across doubles the speed, so
soft and hard strikes get equal room, and moving a threshold slides strikes along
the curve instead of bending it. Stretches between points are straight on this
axis; drag the diamond on a stretch across its line to bend it as the synth
curves bend (Shift for finer), double-click it (or **Straighten**) to make it
straight again. The diamond sits on the curve as far from one end as from the
other, and stays under the pointer while dragged. The board
plays the drawn curve as up to 32 short straight pieces, within about half a
velocity step. Drag a point; double-click empty space to add one (up to eight) and
a point to remove it (at least four). Arrow keys move the focused point by 5% of
its speed or 4 velocity steps (Shift: 1% and 1), or a focused diamond's bend.
**Even spacing** keeps the end points and spreads the rest evenly by ratio,
unbent. The selected point's velocity and speed can be typed; a speed may be typed
in mm/s or as a time such as `12 ms`, read across the current thresholds. **Use
last strike** moves the selected point to the latest strike's speed. Recent
strikes show as dots (gold for attacks, violet for releases); the latest has a
dashed line, and a ring where the current edits would put it. The axis fits the
points and recent strikes and holds still while a point is dragged. A curve set
before curves were drawn this way (or by guided calibration) plays slightly
differently from its line; a dashed line shows what the board plays, and **Play as
drawn** sends the drawn one.

**Pressure** follows the Velocity step's layout. **Play** shows the monitored
key's pressure, depth and how far it is into the pressure range, with its last
few seconds as a line. **Range** chooses **Off**, **Full travel** (pressure from
the top of the key, full at **Full** or at the key's firmest press if that comes
first) or **Damper zone** (pressure from **Start**, below where notes play). The
depths sit on the same travel picture as the thresholds, with the note depth as a
faint mark; drag a marker, click its value to type one, or set it to the monitored
key's depth. In Damper zone each key is full at its own firm press from Hall
setup; **Full at** lowers that share. **Pressure curve** shapes what a key sends
across its range, in the same editor as the velocity curve: points and diamonds,
added, removed, bent and nudged the same way, played by the board as up to 32
straight pieces. It always runs from none at the start of the range to full at
its end, so those two points stay put; up to six more go between. The axis names
where the range starts and ends on the key. Type a point's place in the range or
the pressure it sends, move it to the monitored key's place, or choose
**Linear**, **Soft start** or **Fast start**. Each engine keeps its own pressure
curve. The upright line and dot are the monitored key now.

**Save settings** writes one of eight response profiles after pending edits are
acknowledged. The board starts with profile 1, so the header and the Save panel
say when the board plays edits that are not saved, or are saved only to another
profile, and a restart would bring back profile 1. Hall saves are separate.
Release keys before saving; explicit saves briefly pause scanning. Invalid edits
keep the last valid RAM settings until corrected.

**Diagnostics** retains live Hall, velocity and pressure readings, scanner
timing/fault telemetry and LED baseline/recovery checks. Recorded strikes,
neighbor traces and capture export are removed. Monitoring and automatic edits
write no flash.
Closing Calibration releases its tools; a lost connection expires after five
seconds. Use **Reconnect Calibration** after an error. Leave this tab before
starting Learn or previewing a layout.

The shared tuning/layout editor sends active content as one validated RAM preview.
**Save to HexBoard** also saves complete HGB tuning bundles on Advanced. The
connected library supports download/export, folders/order and deletion. Explicit
library writes pause and resume Advanced synth playback; release held keys first.
Normal preview remains in RAM. On the OLED, choose Tuning, Layout or Scale, then
right to apply. **Settings → Save content setup** explicitly remembers those
selections for reboot; preview/selection alone never writes flash.
Held notes release their original assignment after edits. Learn shares lessons
and logical IDs; lesson navigation uses the on-screen controls. The physical
joystick navigates the on-device OLED menu.
Original HexBoard command navigation remains unchanged; command slots are fixed.

Stop in Learn. For an abandoned Advanced lesson, use Web stop in Main Bring-up,
Serial `web stop`, or restart. Connected identity selects synth controls.

The Advanced **SkyBow** editor appears only while an Advanced main
board is connected. Leave Calibration, open Synth Editor and choose **Start
synth**. Playback shows stopped, starting or running status. **Retry synth
connection** recovers interrupted synth communication.

The compact **Poly / Mono / Legato** selector sits beside Arp. Its chevron opens
note priority, glide time/timing, and legato velocity options. Mono retriggers the
attack; Legato preserves the vibrating string and envelopes while keys overlap.
Releasing the selected key returns to another held key. These modes affect the
onboard SkyBow engine; outgoing MIDI stays polyphonic. Mono has its
own one-string DSP allowance. Reduce processing before returning to Poly if its
eight-voice budget would be exceeded.

Joystick pitch bend/modulation automatically yields to navigation while the
device menu is open. Configure pedals on the device under **Settings → Pedal
setup**, including type, polarity, low/high learning, and **Save pedal**. These
are device settings rather than Web App controls; Expression remains an
assignable modulation source.

Choose **Strike** or **Bow** above the exciter pad. Strike uses Hardness and
Resonance; Bow replaces these axes with Speed and Force and starts without a
pluck. Marble material has its own pad in Contact. The Resonator pad controls
string Stiffness and Loss. Higher stiffness gives more stretched partials.

On desktop, Exciter and Resonator sit beside the string, with Contact below
both pads and String response below the string. Body EQ stays in the FX rack;
its Intensity and Focus use compact sliders. The pads are centered, with the
Exciter and Resonator knobs below them. Active controls stay visible. The
Exciter dropdown chooses **Strike**, **Natural bow**, **Clean bow** or
**Sample**. Natural bow is a stick-slip bow: pressure moves it from airy to
raucous and speed sets loudness. Clean bow is the original, smoother bow that
earlier bowed presets keep. Changing the exciter briefly silences sounding
notes while Advanced loads that exciter's code. On smaller
monitors, the two pads lead into full-width String workspace, String response
and Contact rows; the pads stack on narrow phones.
Drag **Strike/Bow**, **Pickup L**, **Pickup R**, the pin or marble drop center
along the string; arrow keys adjust focused handles. Motion preview replay
and pause controls sit above the string. Hollow pickup markers show base
positions. **Stereo width** moves from mono to separate
pickups. **Pin pressure** engages a preparation above zero: drag horizontally for position and
vertically for pressure, or use its knobs. Strong pressure can buzz and mute
the string. **Irregularity** adds correlated pitch wandering; zero is stable.
Pin is available with Strike/Sample. With Bow, Irregularity becomes contact
texture. The **String response** picture shows **Drive**: on the left, how
the bridge saturation bends the signal against a clean diagonal; on the right, a
struck note ringing out over Ring time and Release, driven in color with the
clean note behind it. Warm rounds peaks, Edge clips them flat and Fold wraps
them back down. The saturation runs inside the string loop and is capped at the
dashed ceiling, so loud notes are shaped hardest and the quiet tail rings clean;
the top quarter of Drive lowers the ceiling. Level compensation is not drawn.
**Body EQ** shapes formants before the effects; its pad changes Size
and Wood–Metal Color, Intensity blends the EQ, and Focus sharpens its bands. Try Wooden Cabinet, Glass Chamber,
Pinned Piano and Drifting Wire.

The Advanced LunaWave Attack dropdown includes six CC0 impact recordings and
three generated textures, plus Click, Tonal pop and Air puff. Import audio or
Edit attack opens the shared sample editor for trimming, normalization and
fades; drop an audio file on it or choose one. Clips are 32 kHz and at most
256 ms in mono or 128 ms in stereo: untick **Stereo** to mix a stereo file to
mono and keep twice the length. Fade in starts at 0 ms so the first transient
is kept. Preview in synth auditions the clip through the whole sound, and the
headphone button beside the attack picture plays it on its own through the
computer, at the pitch it has on middle C. The **Attack level** knob on the
layer controls the blend and accepts modulation. With **Key tracking** off the
clip plays at the same pitch on every key; with it on the clip tracks the played
note and selected tuning, taking the clip as recorded at middle C (the built-in attacks
follow from their own pitch). **Pitch** transposes the clip by up to three
octaves in either mode. Recording partials retain their internal relationships. Use
the tuned body for independently tuned partials. Portable sounds include the
clip; native device presets reference the uploaded immutable asset.

Drag knobs vertically; hold Shift for fine adjustment. To type a value, click
the number under a knob, or press Enter on a focused knob. Enter or clicking
away applies it and Escape cancels. A bare number uses the unit shown; add one
to use another (`7.5`, `1 st`, `2k`, `300 ms`, `-6 dB`, `3/2`). The knob moves to
the nearest value it can show, so cents offsets land within a tenth of a cent.
While a source is armed, typing sets that route's depth: percent of the range,
or cents swing on pitch knobs (Offset, Fine, Detune and partial offsets). The
chips under a LunaWave pitch knob, its right-click source list and a route's
Depth box read in the same pitch units instead of percent. The sticky toolbar
keeps sources visible in SkyBow and LunaWave. Click a source to arm
it: available destinations glow faintly in its color, and unavailable or
full-route targets do not glow. Drag a destination knob for signed modulation
depth, then release to return to editing values. Double-click (or Shift-click)
a source to lock it so you can assign several knobs in a row; click it again,
press Escape, or click anywhere the source cannot move to finish. Other ways to add a route:

- Drag a source button onto a knob. The route starts at +25%; targets that
  cannot take the source fade while you drag.
- Option/Alt-drag a knob to set the depth of the most recently selected source
  while editing values.

The arrow beside **Envelope** and **LFO** opens that source's graphical editor
without arming it; **Assign to controls** arms it. Hovering a source highlights
the knobs it already modulates and fades the rest.

Source rings show depth and direction; a white dot shows the combined value.
Drag a ring, or the source chip under the knob, to change that route's depth.
Click a chip (or right-click/long-press a ring) for its menu: the trash can at the
top left removes the modulation, the switch beside it bypasses it (keeping its
depth and modifiers), and the inverting arrows beside the depth flip its
direction. In that menu, drag the depth number up or down like a chip, click it
to type, or use the chevrons beside it for one step (Shift for ten). With a chip
focused, arrow keys adjust depth and Delete removes it.
A knob with several modulations shows one chip at a time and a colored dot for
each source above it: click a dot to choose which modulation the chip edits. A
route you have just added is the one shown. In LunaWave the source at the top
of that popup is a menu: pick another source to hand it the connection with its
depth and modifiers. **Curve** reads the source through one of the sound's
four curves instead of linearly (the pen draws that curve; a chip shows ∿ and
the curve's number). **+ Modifier** lets another source scale the connection
without opening the Matrix; each modifier has a source, a curve (Linear or
Curve 1–4) and a depth knob, and starts at 100%. The **Matrix** button, centred
under the source chips beside Undo/Redo, lists every connection, with the same source menu, a depth
slider, its curve and the modifiers for each; each row's trash can removes
that connection and its switch bypasses it.
X/Y tilt is bidirectional around neutral by default. Click the arrow beside
**X tilt** or **Y tilt** to change that for the sound: **Bipolar** swings both
ways, **Unipolar** rises from zero, with **Rises when tilting** choosing either
way, the positive way only or the negative way only. The Expression meters
show which way is positive. The choice applies to everything that tilt is
routed to in the sound, including FX.

SkyBow shares a DSP budget across Velocity, Pressure, Release, tilt,
Env, LFO, Joystick, Expression, sample loops and sound/FX processing.
Each target permits four sources, with 32 connections total. The small budget
bar previews proposed additions. It fills along a fixed gradient: the engine's
own colour for most of the bar, warming (toward the Strike handle's orange in
SkyBow, toward pink in LunaWave) and reaching red only at the very
end, so a colour always marks the same share of the budget. It flashes with the status line when a change is refused; that notice clears after a few seconds, or sooner once the budget comes back down. Reduce processing or remove an assignment when
it is full. Its estimate describes render work; Test DSP budget measures the
complete patch on the board while muted.

**Undo / Redo** restores sound edits, including preset loads, modulation, Body EQ,
effects and samples. Each drag is one step, with up to 64 steps in this session.
Use Ctrl/⌘ Z to undo and Ctrl/⌘ Shift Z (or Ctrl Y) to redo while focused in
the sound editor. Text fields keep their native undo behavior. Restored settings
apply to connected hardware in RAM.

Contact offers Bounce, Rattle, Mute and Marbles. **Note on / Note off** controls
when it starts; longer Release time gives release gestures more time. Marbles
has Rate (up to 60/s), Timing randomness, Drop center/spread and Strength. Its
material row sits below the other Contact controls and is independent of the main exciter. String animations
approximate the latest reported key; replay is visual only.

The **Performance** row places Velocity, Arp, Hold, BPM and Tap above the
modulation tools. Select **Performance** or **Modulation** to fold that row.
Select its name again to reopen it. Sync remembers the choice in this browser
across both engines. Folding Modulation ends source assignment and keeps
Undo, Redo and the DSP meter available. The Velocity menu describes each engine; Threshold Strike,
marked Default, is the fresh-session default. When the board waits to be
started, **Start synth** pulses. Advanced synth sounds recall
their saved velocity engine and arpeggiator. The Performance row's Velocity menu
is the sound's engine, saved with it; it plays unless Calibration's Velocity menu
chose one engine for every sound. Pressure Bow uses Fixed Velocity. Changing detector
still requires released keys and uses its remembered thresholds. Calibration
keeps its separate explicit save workflow; full-travel pressure reaches 100%
at each calibrated firm endpoint.

Click **Arp** to enable it, and the adjacent direction/rate control to edit it.
**Play** chooses direction, division, range, gate and swing. **Pattern** edits
up to 32 steps with rests, ties, accents, chance, repeats and Euclidean rhythm
fills. **Behavior** selects source-key or fixed expression, MIDI/synth routing,
internal or USB MIDI clock, and tempo sync. **Sync LFO rate** uses the Performance BPM and division for the active synth, including both LunaWave LFOs. Hold keeps
the released chord; Clear held notes forgets it. The next chord replaces a held
chord after all previous keys have been released. Settings apply immediately;
Escape/Done closes the popup. Arrow keys move between tabs and steps.

Each Advanced synth draft keeps its performance settings across engine switches.
A sound with no saved arpeggiator opens with Arp off. Playback runs on Advanced without the browser. **Save to instrument** explicitly stores
performance settings and velocity selection while synthesis is stopped; Export
and Import transfer them independently of sound presets. Extremely fast chord
patterns/repeats are bounded by the instrument's note budget. These controls
are not a promise that every patch has passed a maximum-rate hardware test.

A gain sits on each side of the FX rack card, from silence through 0 dB to
+12 dB. **Input gain**, above the card, sets the level into the first effect:
how hard each voice drives the rack. Drag a source to Input gain, or right-click it to assign one. LFO and a Pressure-driven Mod Spring can give each voice a different input level. Other available sources include tilt, joystick and expression. **Output gain**, below the card, follows the
last effect and is followed only by the linked output limiter, so turning a
sound down there never changes how hard its effects are driven; it is a plain
setting and cannot be modulated. SkyBow keeps its own
**Level** as the level of each note going into the rack, where it can be
modulated per note; LunaWave's Amp section no longer shows one, since Input
gain does the same job (a sound that stored a Level or routes onto it still
plays with them). The volume rocker
changes the DAC's analog level for headphones and
speaker; on the speaker the board also drives its limiter harder as the volume
rises, up to +8 dB at the top step. The FX rack's **＋ Add** adds Distortion, Reverb, Volume Steps, Chorus,
Filter, Ensemble, EQ, Bitcrusher or Delay, with one instance each. The rack holds
eight of the nine at once. Effects run in
numbered order down the card. The switch at the left of each effect's title
bypasses it: the switch slides off and the card dims, and its settings and
place in the order are kept. A bypassed effect still counts toward the DSP
budget, so switching it back on is never refused. **EQ** draws its response with a handle for each
of four bands: a low shelf (corner 40 to 800 Hz), two bells (40 Hz to 16 kHz,
width Q 0.3 to 8) and a high shelf (corner 1 to 16 kHz), each 12 dB either way.
Each shelf has a **Q** from 0.3 to 2: 0.71 is the steepest shelf with no
overshoot, and above it the shelf overshoots at its corner. Drag a handle
across for frequency and up or down for gain; Option-drag, Shift-drag or scroll on a band
to change a bell's width or a shelf's Q, and double-click a band to flatten
it. **Edit bands…** opens a larger window with the same picture and a Freq,
Gain and Width or Q knob for every band, plus **Reset**, which returns every
band to flat at its starting frequency and Q. **Bitcrusher** has **Bit depth**
(1 to 16 bits), **Sample rate** (500 Hz to 44.1 kHz), both continuous and
modulatable, and **Mix**. At one or two bits only loud signals cross the first
step, so single quiet notes drop out; raise Input gain to push more through.
**Delay** has **Time** (10 ms to 3 s; a change bends the repeats that are
sounding, as tape does), **Feedback** (up to 97%), **Mix** and **Tone**: flat
in the middle, each repeat darker below it and thinner above it. The **Sync**
switch keeps the repeats in time with the tempo (the board's, or a MIDI
clock it follows): Time then picks a note length instead, from 1/32 to a bar,
with triplets and dotted notes, and its readout names it. The knob's travel is
shared equally among the thirteen lengths, so the position it had as a time
picks the length at the same place (300 ms becomes a dotted eighth). A length
too long for three seconds at a slow tempo plays at half. **Mode** is Stereo, each side repeating on its own side,
or Ping-pong L or Ping-pong R, bouncing from side to side and starting on the
left or the right. Two centred knobs sit above Mode. **Offset** makes one
side's repeats late, which spreads them wide: right of centre the right side,
left of centre the left, up to 30 ms. **Skew** makes one side's repeats take
longer than the other's, and reads that side's time: a little makes each
repeat later than the last, a lot gives the sides different rhythms, up to
twice as long. With Sync on, Skew steps that side through the next three note
lengths after Time's and reads the note. These, and Ping-pong R, need firmware
after 1.0.8; on a 1.0.8 board they are greyed out and the rest of the Delay
works as before. Time and the Sync switch share the
card's first row, with Feedback, Mix and Tone on the next. All four knobs take
modulation like the other effects'; a source on Time bends the repeats, or
with Sync on steps through the note lengths. Filter **Resonance** now reads as Q and reaches down
to 0.3 (sounds saved earlier keep the Q they had). Distortion has Warm, Clip, Fold, Diode and Crush
characters. **Drive** adds up to 48 dB of gain before the shaper, and the
effect turns its own output down as Drive rises so the knob changes character
more than loudness; **Output** then trims the distorted signal by up to 18 dB
either way. Reverb **Decay** runs from 50 ms to 8 s and **Room size** from 10%
to 100%: a short decay in a small room is a tight space, and the same decay in
the full room is that room's first reflections. Sounds saved before Room size
existed keep the room their decay used to imply. Volume Steps keeps Tempo/Depth in the rack; **Edit sequence** opens
six patterns, 1–16 paintable levels, timing division and edge softness. It runs
at its own tempo, with no MIDI clock synchronization yet. To reorder, drag an
effect by its title bar: a line shows where it will land, and Escape cancels.
The ↑ and ↓ buttons move it one place. Changes apply after a one-second
cooldown with a brief fade when needed. Delay remains unavailable.

The material pads show recognizable corner materials and separately positioned
axis names. Body EQ's Size/Color pad moves shared formants; Intensity controls
shaping and Focus narrows the peaks/dips. This is a stronger spectral body
character, not a second string or convolution engine. Pin pressure zero turns
the pin off. Bow's Irregularity control becomes **Bow texture**, varying contact
speed; its pin stays unavailable. Clearance travel concentrates on contact.
Animated marbles show representative collisions at high rates, not every hit.

**Sample** in the Exciter selector opens an audio import/trim editor. Import a
recording, select up to four seconds, set Fade in / Fade out with the sliders
or millisecond fields, optionally normalize, and set Excitation strength. The dashed waveform envelope shows the fades. They are baked
into the sample when applied; preview edits use the original selection while
the editor stays open, so repeated previews do not stack fades. **Preview in string** sends it through the device
engine. Import requires released keys and briefly stops/restarts the synth;
preview uses a 220 Hz note with normal release. Samples are mono at 16 kHz,
embedded in the preset, and held in device RAM. The live **Direct sample** slider
on the Exciter panel accepts modulation and adds the
material-filtered recording alongside the string. Zero gives string-only
output; full adds the direct component without removing the string. Body EQ,
effects and output protection still follow both components. Device flash storage, multisampling and sample streaming
are not implemented.

**Save on computer** stores presets in this browser. Export/Import uses JSON
v22; earlier development formats are unsupported. Drafts survive navigation and
reconnection. Under **Load sound**, **Editor → HexBoard** sends the editor's
sound to the board again and **HexBoard → Editor** brings the sound the board is
playing into the editor (Undo restores what was there). When the sound in the
editor has unsaved changes, or was never saved, the button shows a warning mark
and asks before replacing it. After **Save to Browser** or **Save to HexBoard**, the place it
was saved and the message fade out and in four times so the save is noticed; **Start synth** applies
and starts it. A **Level** meter beside them shows the board's output before its
volume control, with a mark at the recent peak, and reads **Limiting** when the
output limiter is turning the sound down. Durable Advanced device preset saving and Z-impact excitation
remain pending. Refresh after a firmware/editor update if the protocol is
reported unsupported.

## Returning to Your Place

The app remembers your last main tab, Learn section, course, and lesson in this
browser. Opening the base website address restores that location. Returning to
Learn from another main tab also restores your last Learn location.

Main modes and Learn sections have short bookmarkable URLs: `#/layouts`,
`#/synth`, `#/learn/practice`, `#/learn/courses`, and `#/learn/progress`.
A Courses link restores your last course and lesson in this browser. `#/learn`
opens your last Learn section; the base website address opens your last-used
mode. Browser Back and Forward move between modes and Learn sections. Individual
courses and lessons are saved locally rather than included in the URL.

Switching tabs or putting the laptop to sleep pauses lesson playback. Your page
and lesson remain selected, including after a browser reload. Start playback
again when ready, and reconnect HexBoard if needed. In-progress attempts and
active device sessions are not resumed automatically. Dialogs and temporary
practice controls are not included in the URL.

If the board disconnects during a lesson, a connection panel appears above the
keyboard with **Reconnect HexBoard**. Plug the board back in and use that button;
connection errors and any device selection appear in the same panel. Your course,
lesson, and course layout stay selected. Once connected, use **Start · hints**
or **Start · no hints** to restart the attempt. You can also connect from this
panel when opening a lesson without a board.

## Learning Your First Scale

Open **Learn → Scale practice** to practice scales. It starts with the bundled
**12 EDO (Normal)** tuning and major scale. Wicki-Hayden, Harmonic Table, and
Gerhard are available without downloading anything.

Use **Scale practice**, **Courses**, and **Progress** to navigate. Learn opens on
**Courses** the first time, then returns to the section you used last.
Scale practice uses the same lesson screen and side buttons as a course
exercise. The left panel holds the side-button guide, **Play freely** and
**Stop lesson**, the
**Scale**, **Root**, **Pattern**, and **Octave** choices, **Color mode**,
**Key labels**, **Contrast**, **Repeat runs**, **Fade hints after clean runs**,
and **Settings**. Choosing a scale previews its
exact exercise pitches immediately, including every duplicate key in the
selected register; other notes stay dimly colored. Changing the scale, root,
octave, or pattern during a run returns to Start without closing the HexBoard
session. **Settings** opens one pop-up with **Tuning** and **Layout**, the
tuning library, on-screen testing when no HexBoard is connected, and **Help**.

Start, restart, and repeat with the side buttons, as in courses: orange
**Start · hints**, yellow **Start · no hints**, and cyan **Hear example**.
When a HexBoard is connected, pressing a side-button guide entry in the browser
also opens the board session. Release all hardware keys before starting. When
disconnected, use **Settings → Try on screen**.

### Loading from HexBoard

Connecting loads only the tuning names. Choose a tuning under **Settings → Tuning → On HexBoard**
to read its definition, palette, and layout/scale names. Choose a layout to read
that layout and its key assignments; choose a scale in the left panel to read its degrees. Learn
never downloads the full library or a complete tuning bundle from the device.
Previously read items are cached for this connection, including across visits
to Learn. **Settings → Refresh tuning names** clears that cache and returns to 12-EDO; use
it after changing the device library. Disconnected or failed reads are reported
and can be retried. Selections load before practice begins.

Device loading requires firmware advertising scoped geometry lists. Older
firmware can still use bundled/imported tunings with supported learning
sessions; the app explains when an update is needed. Learn reads stored
content and does not change device presets, scales, or settings.

Sound comes from the browser during the lesson. **Hear example**
demonstrates the pattern. Play notes in order; you can hold one while pressing the next.
**Color mode** can change during practice: Rainbow, Custom, Alt, Fifths, Piano,
Alt Piano, Filament, or Diatonic. Colors use the selected tuning and root.
Custom uses its stored degree palette and selected layout's per-key colors.
The next pitch becomes much brighter with a solid outline; any matching key
counts. Held keys brighten and have a dashed outline on screen. Function keys are hidden. Absolute brightness comes from the HexBoard’s saved
hardware setting. **Contrast** changes the brightness of background keys
relative to targets; lower contrast keeps more of the pitch colors visible.
The default is 50%; saved contrast preferences are retained.
Targets use full Learn brightness before the board’s normal processing.
Contrast is saved as your browser preference, separate from courses.

Until a **scale shape** is chosen, every copy of the first note is lit. The
shape is one key for each scale note, chosen as the tightest cluster around a
copy of the first note; it works the same way in every tuning and layout. Press
a copy of the first note in a run to build the shape there, or use **Show a
shape** beside the legend (and **Hear example**, which plays it) to start from
the shape nearest the middle of the board. Once chosen, the shape stays lit
between runs; playing the first note on another copy moves it, keeping the
same shape when it fits there. **Another shape** cycles through other compact
ways to play the scale around the same root, when the layout has them.

With hints on, the board follows the shape. The next note is brightest, the
key you just played stays brighter as a trail (outlined on screen), the rest of
the shape is softly lit, and every other key dims further, including other
copies of scale notes. On screen, an arrow points from the key you just played
to the next key. Its number is the size of that move in the tuning's own steps,
for example 2 or 1 in 12 EDO and 5 or 3 in 31 EDO; tunings with unequal steps
and keys off the step grid show cents instead. Other copies still count when
played. A wrong press briefly flashes the key white, with a red outline on screen.
Without hints the shape stays hidden and the note strip shows only position
dots.

**Fade hints after clean runs** (on by default) trims the hints as your clean
streak grows: after two clean runs in a row only the shape and trail stay lit,
and after four only the shape's roots. Any mistake brings every hint back
immediately, and the streak restarts. **Key labels** switches the on-screen keys,
note strip and cues between note names and scale degrees (1, 2, 3 …, repeating
every octave or tuning period).

Choose a **Pattern**: ascending, descending, up and down, down and up,
or **Thirds** (skip one scale note each time). Round trips play the
turning note once. Runs cover one period of the chosen scale. The heading above
the key map names the root, scale, tuning, layout, and pattern.

The **Tempo** slider above the note strip sets the timing. Its slowest position,
**Free**, is free timing; any BPM uses the metronome. The tempo stays the same
when you change scales.

- **Free timing** waits for correct answers and counts extra
  attempts. Timing starts with the first correct attack and stops at the last
  correct attack, excluding the final held note. The final correct attack completes the run.
- **Metronome** tempos give four count-in
  clicks before every run. A correct press immediately highlights the next
  note; play it on its assigned click. If you miss, the cue advances when that
  beat's window closes. Each run shows a score out of 100, a grade, misses,
  and extra attempts. A
  complete pattern also shows its first-to-last attack time. The score rewards
  correct notes close to their assigned beat and penalizes misses and extras.
  Use speakers or wired headphones for consistent timing; device/browser
  latency still affects the result.

**Repeat runs** is on by default so you can keep moving up and down the scale.
In free timing, the next run starts as soon as you finish: play the first note
again. A key still held from the previous run does not count; press it again.
With a metronome tempo, the clicks keep going: only the first run counts in,
and each later run starts on the next bar's high click. A run that does not
fill whole bars rests until the bar ends (up and down rests one beat in 4/4).
Each run's score shows in the feedback line as the next one begins. The last
run's time, score, and mistakes stay below the key map. Turn **Repeat runs** off to stop after each run; the result
then appears over the bottom of the key map with a suggestion and
**Repeat without hints** / **Repeat with hints**. Color mode and
contrast remain adjustable during practice. Below the key map, **Streak** counts
clean runs in a row. Personal bests are saved in this browser for each tuning,
layout, scale, root, and pattern: the longest streak, the fastest clean
free-timing run, and the best score at each metronome tempo. A new best is
announced in the feedback line. Course progress is saved separately, as
described below.

Under **Settings → Import tuning bundle**, open JSON exported from the editor. EDO,
equal-step, and Scala cents-table tunings are supported, including non-octave
periods. Audio plays the actual fractional pitches without rounding to MIDI
semitones. Choose a **Root** and move the run with **Octave** − / +. Tunings
whose period is not 1200 cents label this control **Period**. For microtonal
labels, `[0]` means the register around the tuning's degree zero, `[-1]` the
period below it, and `[1]` the period above; the stored reference sets frequency.
This register number need not be a Western octave number. Tunings with more
than 12 degrees per period, and tunings read from HexBoard, choose the root from
a list.

Layouts honor rotation, mirroring, disabled keys, pitch overrides, and direct
MIDI assignments. Command and one-button chord keys are unavailable for scale
answers. Missing pitches block starting; change the register, scale, root, or
layout to fit the board. Pitches outside the browser lesson's MIDI-equivalent
0–127 range are unavailable. Live device transpose and dynamic just-intonation
retuning are not imported; practice uses the stored static tuning definition.
Imported bundles last for this visit to Learn.

The lesson uses its selected layout; saved device settings are not replaced.
The web map rotates with the layout, and current firmware temporarily rotates
the board's OLED to match. The saved OLED orientation returns on exit.
Normal instrument playing and controls return after **Stop lesson**,
or after leaving Learn or hiding the browser tab. Moving between
lessons or Learn sections keeps the connection active. Lesson changes stop
old audio and wait for all held keys to be released before the next run. Sessions have no heartbeat
or automatic timeout. If the browser crashes or disconnects before exit is
delivered, hold the encoder for about five seconds. Release the encoder and
all keys, then start another lesson; restarting the board is not part of the
normal recovery workflow. Update the app and firmware together for version-2
sessions.

### Courses and Progress

Under **Courses**, start with **1 · First Steps on HexBoard**. The four included
courses build from a first note to shape translation, rhythmic phrases, and major-scale fluency;
see [Built-in course paths](#built-in-course-paths) below. Choose a lesson from
the always-visible **Your course path**, or use **Continue** after finishing or on a
reading page. Course introductions appear before the first lesson and include the
**Layout** choice; pick the layout set on your HexBoard. You can change it later
with the **Settings** button at the bottom of the left panel. It opens one
pop-up with the layout, **Display & sound**, **Courses** (create, copy, edit,
export, import, delete), on-screen testing when no HexBoard is connected, and
**Help**. Exercises are numbered in order; reading pages are not
numbered.
Each practice lesson explains what to listen for and what to play.
**Hear example** is available before starting a run. Untimed board practice
resumes after the example. Timed lessons wait so you can read the instructions
and listen at your own pace. Press orange **Start · hints** or yellow
**Start · no hints** when ready; the metronome then counts in one bar. If
you listen after finishing a lesson, the completed result remains on screen
and **Continue** stays available. The result appears over the bottom of the key
map, so finishing a run never moves the keys. Long phrases scroll the note strip
to keep the current note in view; timed strips show each note's length in beats.
When HexBoard is connected, **Start Course on HexBoard** opens a board session
from the introduction, including when the first lesson is a reading page. A
reading page opened directly has **Start on HexBoard**. In a course session,
four of the seven side buttons are used, with an unused button between actions:

| Button | Action |
| --- | --- |
| 1, blue | Continue: next exercise after finishing, or past a reading page |
| 3, cyan | Hear example |
| 5, yellow | Start, restart, or repeat without hints |
| 7, orange | Start, restart, or repeat with hints |

Scale practice uses the same buttons except Continue. Unavailable actions go dark. Continue lights only when its matching web
button is available. The compact side-button guide in Learn follows the physical
stagger and shows the unused buttons as blank spaces. Its labeled buttons are
clickable and keyboard accessible: use them to hear examples, start/repeat with
or without hints, and advance. Starting from an exercise also opens the HexBoard
session when needed. Courses and Scale practice use these controls instead of a
separate transport bar and hints checkbox. A repeat after Step or
slower timed practice moves to the lesson's goal tempo. Moving between lessons
keeps the session open. Untimed practice starts after all held playable keys are
released; timed lessons wait for a Start press. Reading pages keep the session open.
The built-in courses use standard 12-EDO and include all three starter layouts.
User-authored courses and Scale practice can use other tunings.
Equivalent-pitch buttons count unless an authored route exercise requires keys.

Single-note lessons allow overlapping notes. Chord lessons require all listed
pitches held together, with unrelated notes released. Keep shared notes held
when changing chords. On screen, click a key to hold it and click again to
release it. On HexBoard, press and release normally.

Moving to another lesson turns hints on again.
**Repeat without hints** restarts the exercise with the target cue and exercise strip hidden. The key labels
and tuning colors remain visible. **Progress** saves completed attempts, best
mistake count, and independent completion for each lesson and layout in this
browser. An **Independent** star means a complete run with zero mistakes and no
hints or demonstration during that run; it is not a claim of lasting mastery.
The **Progress** page groups exercises by section, shows a course summary, and
lists each exercise's result per layout (✓ completed, ★ Independent) with the best
score and tempo for timed exercises.
**Export progress** creates a backup; **Restore progress** merges a backup
without removing newer achievements. **Reset course progress** clears every
result for the selected course on all layouts after you confirm; other courses are
untouched. Export first if you may want the results back. No account or device
writes are required.

**Play freely** in Scale practice lets you explore the selected tuning/layout without starting a
run or recording a score. It uses a connected HexBoard when available;
otherwise, click the screen keys. You can also keep playing after a run ends.
Start a run with the side buttons, or use **Stop lesson** to end free play. Changing lessons still requires releasing held
physical keys before the new lesson starts.

When hints are on and the author supplied finger assignments, the same two-hand
visualization used in the editor appears below the course board. It follows the
current target; a finger assigned to exactly one pitch takes that note's color.
A finger shared by multiple pitches uses a neutral highlight. Held notes from
an earlier chord dim when the target advances, while common tones remain lit.

### Built-in course paths

The included pathway has four courses:

| Course | What you play |
| --- | --- |
| **1 · First Steps on HexBoard** | 12 exercises and two short pages: first notes, Au clair de la lune, octaves, duplicate pitches, playing with a click, and a phrase of Ode to Joy |
| **2 · Moving Around an Isomorphic Keyboard** | 17 untimed exercises, an introduction, and free exploration: intervals, duplicate positions, and familiar Au clair / Twinkle phrases moved to another key |
| **3 · Rhythm Fundamentals** | 26 exercises and three pages: pulse, quarters/eighths, rests, syncopation, 3/4 with a pickup (Amazing Grace), simultaneous notes, triplets, 6/8 (Row, Row, Row Your Boat), and familiar melody phrases |
| **4 · Major Scale and Scale-Degree Fluency** | 24 exercises, three pages, and free exploration: scale groups, degrees 1–7, musical patterns, Joy to the World's descending scale, and Twinkle in D major |

Aim for one section in a short visit, then finish with a tune you enjoy.
Recall a familiar phrase before listening at the start of your next visit.
Course 4 introduces degree numbers as positions in the scale; they are different
from finger numbers. It builds C major before moving the same relationships to
D major, and teaches the new route without a clock before its final performance.

Start with one layout and keep it while learning a phrase. The courses suggest
compact routes for Wicki-Hayden, Harmonic Table, and Gerhard. Matching duplicates
still count. Duplicate-discovery and route-choice exercises light matching
buttons equally. A translated pattern can recommend a different duplicate;
one pitch does not have one permanently assigned button across the curriculum.

First Steps introduces duplicates before intervals or timing. C♯, E♭, and F
have duplicates on all three starter layouts; some pitches, including C4 on
Wicki-Hayden, occur only once. An octave is a different pitch, not an exact
substitute in these exercises.

Timed goals are 60–70 quarter notes per minute. **Practice tempo** offers
20–300 BPM; its bottom **Step** position waits for correct notes without a
metronome and skips rests. **Hear example** uses the goal BPM in Step mode.
Slower practice receives feedback, but timed completion requires reaching the
authored goal and passing score. These courses assess attacks, not releases;
follow written rests and long notes by listening as well as watching the score.
The count-in is one bar of the lesson's meter: four clicks in 4/4, three in
3/4. The first beat of each bar clicks louder. In 6/8 the click ticks every
eighth note, six per bar, with ONE loudest and FOUR slightly louder; BPM still
counts quarter notes.
With hints on, the on-screen hexagon outlines begin shrinking two quarter-note
beats before each note and reach its key when the note is due.

First Steps asks for one final passing performance; the other three final
checkpoints request two consecutive clean runs. Rehearse with hints,
then use **Repeat without hints** on the board or in Learn after a
run. Independent completion is tracked separately; guidance does not prevent
ordinary completion. Key labels and colors remain when hints are off.

**Your course path** stays open in its own box. Scroll inside the box
to find a lesson without pushing the controls below it down the page. The selected
lesson stays in view as you advance. The outline shows completion for the selected
layout, groups lessons into sections, and distinguishes reading, exploration,
completed practice, and Independent stars. Reading and unscored exploration do
not count against the exercise total. Choose any lesson in the path to revisit it;
**Continue** advances after a run. A course introduction offers **Continue** at
the first unfinished exercise when that layout has progress.

On laptop windows at least 1000 pixels wide and 600 pixels tall, course
exercises fit the available screen height. Start, example, and lesson navigation
stay visible, with the course list scrolling inside its own box. **Lesson
settings** groups layout, display, sound, and course management; its summary
shows the selected layout. Open it when you need to change a setting.
**Practice tempo** stays visible above the key map, beside the lesson status.
The slider shows the goal BPM beside its current value and marks the target on
the track. It is locked during a run; adjust it before starting or after
finishing.

Lesson instructions stay above the key preview in a compact reading panel sized
to the longest built-in lesson at the available width. Its height stays the same
between lessons. Longer imported text can scroll inside the panel; the timed
start reminder stays visible above the board. Recommended fingers sit beside
the keyboard on laptops. Run scores and required-key details appear below it;
repeat and next-lesson actions remain visible after completion. Narrower or
shorter windows use the stacked layout and may need page scrolling.

A newly completed lesson receives a brief checkmark overlay and soft chime.
Earning independence adds a star and a different chime. The overlay clears after
about five seconds without requiring a click. Results and repeat/next actions
remain below the preview, and the course path keeps earned checkmarks and stars.
Repeating an already earned achievement does not replay the reward. Slow
rehearsals, unfinished clean-run
requirements, and exploration do not produce a completion award. Under **Display
& sound**, turn off **Achievement sounds** to keep only the visual feedback.
Reduced-motion preferences disable the celebration animation. Rewards use browser
audio and stop when you stop, change lessons, leave Learn, or hide the tab.

Course instructions refer to the physical HexBoard. When disconnected,
**Settings → Without a HexBoard → Try on screen** is available for testing lesson
behavior with clickable keys. It is secondary to the normal learning workflow.

All built-in courses support **Make a copy** and **Export course**. Use a copy
to change teaching content or button choices. Built-ins cannot be edited or
deleted directly. More courses are planned; the [curriculum inventory](curriculum.md)
distinguishes included material from future authoring work.

### Creating and Sharing Courses

Use **Stop lesson** below the side buttons to end a lesson and return HexBoard to normal playing without unplugging it. Saved progress is kept.

Open **Courses → Settings → Courses** for **Create course**, **Make a copy**,
**Edit course**, **Export course**, and **Import course…**. Authoring
controls are available while a course is active. Creating, copying, editing, or
resuming a draft stops the lesson and releases HexBoard before opening the
editor, so you can record phrases immediately. Courses are saved in this browser;
export a backup or share the `.hexcourse.json` file with another player.

In the editor, open **Course Settings**. Tuning and layout choices are on that same page.
The selection window overlays the editor. Choose **Browser library** or
**Connected HexBoard library**, select a tuning, check the supported layouts,
and optionally require one layout. Click **Use selected layouts** to copy those
definitions into the course. Lessons use their authored notes rather than a
selected scale; one internal scale definition remains in the exported bundle
only for tuning-file compatibility. Other layouts loaded elsewhere in Learn are not added.
The exported course includes those tuning, palette, scale, and layout
definitions, including custom key assignments. Recipients can play immediately
even if the definitions are absent from their HexBoard. Importing never
replaces device data.

**Record** above the piano roll turns your HexBoard into the authoring input. Release all
keys before starting. In **Lesson Settings**, choose **Melody** to capture every note press (overlap is
fine), or **Chords** to group notes until you release the whole chord. Choose
**Metronome** timing and a tempo first to hear clicks and capture beat lengths.
**Snap** defaults to eighth notes; choose quarter, sixteenth, or triplet notes
in the shared toolbar above the piano roll to match the phrase.
Step spacing supports straight and triplet divisions, up to eight quarter notes. **Stop recording**
replaces the current lesson's steps with the captured phrase. The actual keys
become preferred keys, with duplicates initially accepted. Add pauses as rest
steps and adjust beat lengths afterward. Encoder hold, hiding the tab, or a
lost connection stops recording and keeps captured notes in the open draft.
Edits autosave into a recovery draft after a brief pause and when you leave the
editor. **Save course** updates the saved course.

For small songs or segments, add one lesson per manageable phrase. Each step
can contain a note, a chord, or a timed rest. New lessons and added steps start blank. In standard 12-EDO,
the text box in **Phrase tools** can replace them
in one action. For example:

```text
C4 D4:0.5 E4:0.5 G4:2 -:1 [C4 E4 G4]:2
```

This plays C, two shorter notes, G for two beats, a one-beat rest, and a C major
chord. A missing length means one beat. **Hear example** in the player auditions
the phrase at your selected practice tempo, including its note holds.

The editor centers on three actions:

1. **Place a note** in the piano roll with a double-click or Command/Ctrl-click.
   Drag to change pitch or position; drag the right edge to change length.
   Select a note and press Backspace or Delete to remove it. Deletion leaves
   silence and keeps later notes in place. Simultaneous notes form a chord.
2. **Choose a key** on the board directly below the roll. Only matching pitches
   can be assigned. The preferred key lights as the target; non-recommended duplicates retain ordinary background color and brightness. Keys are guidance by default. Enable
   **Require recommended keys throughout this lesson** in **Lesson Settings**
   to make all assigned keys mandatory. Switch layout tabs to author each layout's cues.
3. **Choose a finger** by clicking either hand. Numbers run from 1 (thumb) to
   5 (little finger). This is advice; the board cannot detect the player's finger.

The roll adds room as the phrase grows or you scroll toward its end. The compact X and Y sliders above it adjust beat spacing and pitch-row height independently. Choose
quarter-, eighth-, or sixteenth-note snapping, including triplets (straight eighth notes by default). Drag empty space to select several notes and drag a selected note to move the group. Command/Ctrl+C copies the selection; Command/Ctrl+V attaches a copy to the cursor until you click to place it. Escape cancels. Each layout’s button, hand, and finger recommendations are copied too. Transposing a pasted group moves its recommended buttons by one shared board displacement per layout, preserving the shape. Buttons that cannot fit are cleared; hand/finger advice remains. Switching layout tabs keeps the same pitches visible in the piano roll, clamping only at its range limits.
Free-timing lessons use the same roll with quarter-note steps; moving or deleting
notes closes silent gaps, and note lengths stay at one quarter note.
You do not need to add steps
before placing notes. Blank timed steps are rests; blank free-timing steps
must be filled or removed before saving. Each saved practice lesson needs a played note.

Set a lesson's meter in the compact toolbar above the piano roll. It defaults
to 4/4 and controls the roll's bar guides; for example, 6/8 contains six eighth
notes per bar. Tempo always counts quarter notes per minute. The meter also sets the practice
click: a one-bar count-in, a louder first beat in each bar, and eighth-note
clicks in compound meters such as 6/8.

Clicking or creating a piano-roll note plays a short preview. Dragging to a different pitch previews that pitch; horizontal dragging does not repeatedly retrigger it.

**Play** above the piano roll auditions the phrase with a moving playhead and sounding board
keys. **Stop** stops it immediately. The same compact toolbar owns BPM, meter,
and the snap grid used by both recording and piano-roll edits. Playback includes chords, rests,
microtonal pitches, and holds that overlap later notes. Free-timing lessons use
even quarter notes at 80 BPM for preview. Holds affect playback by default. Enable **Grade note releases and durations**
in **Lesson Settings** to assess articulation too, then choose a forgiving
release tolerance in beats (default 0.25). Early, late, or missing releases
prevent completion. On-screen duration practice uses one click to hold and
another to release. Step practice remains untimed. The player uses approaching hexagonal outlines on the
key map to show when to play. Each outline starts two quarter-note beats before its
target time; upcoming outlines can overlap for faster notes and chords.

To allow flexible answers, select a step and use **Accepted answers** below the
roll. Choose **Any listed voicing** for a set such as `[C4 E4 G4] [E4 G4 C5]`,
or **Pitch classes in a range** for any inversion or any C within a chosen range.
The roll still supplies the demonstration. A changed pitch group clears its
answer rule; check it again after editing or recording a replacement phrase.
When grading duration, note lengths follow the authored alternative voice order
(or pitch-class order). Shared chord tones must be rearticulated; write a single
long note for a sustained voice.

For creative activities, select **Free play / exploration** in **Lesson Settings**.
Set the duration, pitch range, optional scale classes, and optional highlighted
chord tones. Enable **Repeating accompaniment** for a chord loop or a single
sustained drone. Learners can play their own ideas until the timer ends, with no
target sequence or grade. Outside notes remain audible with gentle feedback.
Stopping or leaving the activity also stops its accompaniment. **Guided practice ·
no grade** is still available for unscored practice of a fixed phrase.

Timed lessons have an authored **Goal tempo** and learner-selected **Practice
tempo** (20–300 BPM). Slower runs receive normal timing scores, but completion
requires reaching the goal tempo, satisfying every step, and scoring at least
the authored passing score (75 by default). Hints-off, mistake-free passing runs can also earn Independent. Progress
retains best passing score and highest passed tempo. Only changes to a lesson’s
graded exercise invalidate its results; changing prose, playback holds, or
other lessons preserves them.

The always-visible **Course outline** can drag lessons between sections or move a whole section. **+ Add lesson** inserts directly below the active lesson, inherits its section, and opens **Lesson Settings**. Use each lesson’s **…** menu to duplicate or delete it. Rename the active lesson in the title field above the piano roll. In **Lesson Settings**, **Section** accepts an existing section or a new name, and **Markdown page** creates introductions or explanations with no grade or completion requirement. **Course introduction** in **Course Settings** accepts Markdown too and appears first when a learner selects the course, with a green **Start Course** button. Markdown pages have no separate lesson explanation. Supported formatting includes headings, lists, quotes, code, emphasis, and web links.

**Lesson layout** in Lesson Settings can require one of the course’s included layouts. Otherwise the learner can switch between allowed layouts during practice; switching restarts the run, waits for held hardware keys to be released, and uses the new layout’s cues. Include only one layout in Course Settings to limit the entire course to it.

Applying a tuning that cannot represent existing lesson pitches shows **Incompatible Tuning: Clear Notes/Buttons/Fingers?**. **Revert** is focused by default and preserves the course. **Clear** asks for confirmation again before clearing practice notes and their button/finger assignments. Titles and Markdown pages remain, and Undo can restore the draft.

**Lesson Settings** also contains the optional grading controls: guided practice can run without a grade; timed lessons can require a passing score such as 90. **Require recommended keys throughout this lesson** applies the physical-key requirement to all assigned notes. Turn off **Track independence** when completing once is sufficient. **Require clean repetitions** adds a consecutive-run requirement. A failed run, stopping, changing lessons/layouts, or changing hints resets that streak. Tempo and repetition fields may be cleared while typing; leaving a blank or out-of-range field restores their prior values.

**Preview as learner** tests the current draft—even when its active lesson has no notes yet—and returns to the editor without saving learner progress. **Layout compatibility** in **Course Settings** appears only when something needs attention. Its highlighted summary and a warning on the Course Settings button flag missing notes or button assignments without blocking saving. Choose a layout in **Transpose layout** and set its offset in tuning steps. The saved number is the offset from its original course mapping; set it to zero to restore that mapping. Lesson pitches stay fixed.

Course and draft storage uses IndexedDB in this browser. **Manage courses**
lists courses with only an unsaved draft, along with deletion and shared-file import/export. Opening a saved course for editing prompts you to resume its recovery draft or discard it and edit the saved version. The editor
has Undo/Redo, lesson duplication/reordering, step reordering, and note-order
controls. **Close** warns about unsaved edits and offers to keep the draft,
discard it, or keep editing. Export a draft backup before clearing browser data.
A saved course and its recovery draft are separate; importing an update keeps
existing drafts. For a matching course ID, choose **Update existing**, **Keep
both**, or **Cancel import**. Updates preserve compatible lesson progress.
Exported course files omit learner progress; back it up in **Progress**.

## Connecting and Editing

A browser-based HexBoard Sync app lets you edit and sync tunings, layouts,
colors, custom key assignments, synth presets, and user wavetables.

Device connection requires a Web MIDI-capable browser, usually Chrome or Edge, and must be
opened from `localhost` or a secure HTTPS address. Connect HexBoard by USB and
select `Connect HexBoard` in the top bar. While not connected, you can edit
and save browser drafts and import or export files. Once connected, the button
becomes a chip with the board's name; its menu switches to another connected board
and has **Look for boards again**. If several compatible boards are found before
you connect, the chip reads **Choose a HexBoard** and its menu lists them. Problems,
such as no board being found, appear beside the button.

### Firmware Updates

When the connected board is behind its newest release, a card under its name says
an update is ready. **Update…** opens a guide that downloads the right file, says
what to do on the board, reconnects when the board comes back and confirms the
version it then has. **What's new** in the guide has the change log of every
version since the one on the board, newest first. **Not now** rests the card for a
week, or until the next release; the update stays in the menu under the board's name. Sync asks GitHub
for the newest release when a board connects, and offers nothing if it cannot
reach it. Boards with a modified version name are left alone.

The guide also says how to recover a board that will not start after an update:
hold its bootloader button while plugging in USB, then copy the file again. On a
HexBoard Advanced that is the button next to the USB port that is closer to the
top edge of the board than to the left edge.

An original HexBoard on 2.0 beta 4 or later gets the Update file, which keeps its
library. One on an earlier beta gets the Factory file, which erases the sounds,
tunings and settings saved on the board; the card and the guide say so first.
For a release with a separate Sequencer version, tick the box beside the download if
your board has the Sequencer menu. In later releases every board has the Sequencer.

Boards on firmware 1.3 or earlier cannot connect to Sync. When no board is found,
a card offers the same guide for them.

Editing uses normal page scrolling: libraries, sidebars, and controls move with
the page. Synth save actions stay available as you edit. On laptop windows at
least 1000 pixels wide and 600 pixels tall, Learn keeps its key map and playback
controls in the workspace. Progress scrolls the lesson list while keeping course
selection and backup controls available. Smaller windows allow page scrolling;
narrow windows stack the panels.

## Tunings, Layouts, And Colors

In the tuning/layout editor, you can create EDO tunings, equal-step tunings,
Scala `.scl` imports, vector layouts, scales, custom scale-degree colors, and
per-button pitch, color, direct-MIDI, or chord overrides.

Every editor (Tunings & Layouts, the Classic synth editor, and each Advanced
engine) starts with the same bar: **Library**, the **Name** and **Folder** of
the open item, its save state for this browser and the HexBoard, then
**Save to Browser**, **Save to HexBoard**, and a more-actions menu. In the
Advanced engines an asterisk beside **Name** and **Unsaved changes** show that
the sound differs from what was last saved or loaded, and a save that would
replace a stored sound asks first: **Overwrite**, **Save as new** (keeps both,
under the next free number) or **Cancel**. A save replaces the sound you loaded
or last saved only while it keeps that name: type a new name and it is saved as
a new sound without asking, unless another sound in the folder already has
that name. Sound files can also be dropped
anywhere on the open Advanced sound library to import them. Choose
**New folder…** in the Folder field of the tuning and Classic sound editors to
create a browser folder for the open item; use `/` for subfolders. In the
Advanced engines, click **Folder** to list every folder, with the current one
first and ticked. Click one, or type: folders that match move to the top, and
a name no folder has yet is offered as a new one. Escape, or leaving the field
empty, keeps the current folder. **Rename / Move** in every library chooses
folders the same way. The bar stays at the top while you scroll.

In SkyBow and LunaWave, the **up** and **down** arrows beside **Library** open
the previous or next sound without opening the library, and the **shuffle**
button opens another of your saved sounds at random, playing each once before
any repeats. They move through the library the open sound came from (HexBoard,
browser or factory presets; hover to see which), in the order it lists them.
Press an arrow several times quickly to skip ahead. If the open sound has
changes that are not saved, Sync asks before dropping them. The first press
after connecting reads the HexBoard's library, which takes a few seconds.

Every sound and tuning library has selection boxes. **Select shown** ticks
what the current folder and search show; tick or untick rows to adjust. With
something selected, copy it to the other library, export it as one file, or
choose **Delete selected**. Sync then names what will be deleted and where
from, and deletes only when you confirm; Enter or Escape keeps everything. In
SkyBow and LunaWave, a folder that loses its last sound disappears and the
library shows **All**. The Browser tuning library keeps at least one tuning.

`Library` opens the tuning library over the editor. Choose a tuning to close
the library and edit it, or use the **×** button at the top right or Escape to
return to the current tuning. Switch freely between `Tuning`, `Layout`, and
`Scale & color` at the top of the settings panel. The board shows your changes
as you edit. The whole board fits the available window height. The button editor
appears below the preview and opens without shrinking it; scroll the page to edit
a key. Undo, redo and, when connected, the live-preview controls sit in the
bar beside the save actions. Valid, in-range numeric edits
update the preview as you type. Empty, incomplete, or out-of-range drafts remain
editable without changing the preview, then restore or clamp when you leave the
field. Names and descriptions likewise apply their
length and fallback rules only after you leave the field. Note labels are
edited individually in the note-label grid or together under `Edit labels as text`.
In `Scale & color`, click the note chips to include or exclude degrees. All Notes
is protected; create a scale to choose a subset of notes. Reorder layouts and
scales to choose which loads first with the tuning; All Notes can be reordered
but cannot be edited or deleted. The `Pitch anchor` statement groups the anchored
tuning degree, frequency, and scientific-pitch MIDI key, for example
`A4 = 440 Hz · A (degree 9)`. Changing the anchored degree retunes
the labeled notes without renaming or rotating them. `Default key` appears
separately under `Scale defaults` and chooses the scale key selected when the
tuning is first loaded. The app does not infer note names or reference positions
from the tuning size.
The compact board mode selector highlights one active mode: `Select` edits
keys, `Paint` applies a color by clicking or dragging, and `Pick color` copies
a key’s color and returns to Paint. Hover a mode for a short explanation.
Undo and Redo sit beside Save to Browser and apply to layout transforms and
paint strokes. Painting selects
`Custom` color mode and can target individual keys or scale-degree colors.
Painting a scale degree clears matching per-key color overrides in the active
layout. Turn on `Key numbers` when you need hardware key numbers.

Use `Key inspector` to choose a tuned note, a fixed MIDI note/channel, a chord
of up to four tones, or `Off`. Chord intervals can use tuning steps or MIDI
semitones. You can override pitch and color independently; `Advanced pitch
details` shows the derived tuning information. `Reset all key overrides`
restores the selected key to its layout and palette.

Shift-click selects a range; Control-click or Command-click toggles individual
keys. The primary key is gold and other selected keys are green. The primary
key is also the center for transforms. `Deselect All` clears the selection.

`Device rotation` changes the board's displayed orientation. Use the layout
transform controls for transposition, 60-degree rotation, and mirroring.
`Whole layout` moves the layout and its overrides together; `Selected keys`
changes only the selection's overrides. Mirrors follow the displayed board
orientation. Overrides moved beyond the visible board are retained and can
return with later transforms or undo. Undo/redo also covers painting, with one
continuous brush stroke treated as one action.

Both editors autosave drafts after a brief pause and when you leave the editor,
keeping them in this browser when you switch items or reload the page.
`Save to Browser` updates the saved library item; `Discard draft` returns
to the saved or originally opened version. Library copies and exports use the
saved item. The editor’s export action includes its current draft. Browser
storage is local to this browser; export files for a portable backup.

## Previewing And Saving

`Preview on HexBoard` applies the current edit without saving it permanently.
`Live preview` keeps compatible edits audible on the connected instrument.
The status distinguishes browser drafts, saved browser items, and device saves.
`Save to HexBoard` saves the complete tuning, then applies its active
layout, scale, colors, and key assignments so the preview and device
menu agree. The saved tuning appears in the on-device `Tuning`, `Layout`, and
`Scales` browsers. Original HexBoard stores up to 64 complete tunings; Advanced
stores up to 256. Device names appear progressively as each batch arrives.
Both models use the same exported tuning files, including palettes and linked
layouts and scales. On Advanced, root items appear directly alongside named
folders in the device menu, without an extra `/` directory step. Tuning division and scale-cycle lengths
may be from 1 through 1024. Each tuning may contain up to 32 layouts and 32
scales.

The editor's `Color mode` selector is saved with each tuning and is
applied when that tuning loads. The supplied `12 EDO (Normal)` tuning defaults
to `Rainbow`.

## Tuning Libraries

The tuning library shows **Browser Library** and **HexBoard
Library** side by side, each with search,
folder chips and its own list. `New`, `Import files` and `Folders` sit in the
window's header; **Refresh** sits on the HexBoard Library.

In Library, click a tuning name to edit it, or drag tuning rows to reorder them. Each row's
`→ HexBoard` or `→ Browser` button copies it to the other library. The item’s more-actions menu
contains rename, move, export, and delete. `Export file` saves a
portable tuning file to the computer, and older exported tuning files remain
importable. Uploads and downloads show progress while the transfer is active.
If HexBoard has no usable stored tunings, the app shows a
built-in rescue-tuning notice instead of presenting that read-only rescue as an
editable library item.

`Rename / Move` updates a tuning in place in either library. The app
shows the final folder and name before saving. If that destination is occupied,
it identifies the tuning that will be replaced and requires confirmation;
deletion happens only after the renamed tuning has saved. Direct `Delete`
actions also require confirmation.

Selection boxes provide the same batch workflow as the synth preset library.
Select the tunings shown by the current folder filter, then copy them together
to the other library, export them as one tuning-library file, or delete them
after one confirmation that lists them. `Import
files` accepts several individual tuning files and bulk tuning-library files in
one selection. A single warning summarizes any destination tunings that a batch
copy or import will replace.

Library folder rows begin with the visually distinct system views `All` and
`Root`, followed by user folders. New folders belong to the
computer library and stay available between sessions. An empty computer folder
can be deleted from the `Folders` menu; move or delete its tunings first when it
is not empty. HexBoard folders are derived from the saved items on the device,
so a device folder disappears automatically after its last item is moved or
deleted.

## Synth Presets And Wavetables

In the synth editor, you can manage synth presets and user wavetables. Presets
can be saved on the computer, uploaded to HexBoard, downloaded from HexBoard,
exported/imported as JSON, edited, deleted, and organized into folders.
**Library** in the editor bar opens the sound library; use **Sounds** and
**Wavetables** in its header to switch
between the two libraries. Click a sound to load it: the library stays open so
you can audition several, and the sound open in the editor is highlighted. Click the star on a sound to favorite it (HexBoard
sounds need a connection); **★ Favorites** then lists starred sounds from every
folder. `New sound` starts a preset and closes the library. Opening a preset restores its draft, if
one exists. Name, folder, and favorite controls share the editor bar with
**Save to Browser** and **Save to HexBoard**. Choose **New folder…** from the
Folder field to create a browser folder and select it for the current draft.
Use `/` in the name for subfolders; saving the sound remains a separate action.
The sound’s more-actions menu contains export, `Load current HexBoard sound`,
and `Discard draft`; `Other drafts` resumes unfinished sounds. Connecting does
not replace your open sound. Previewing or saving to HexBoard requires a connection.

Both engines share one library.
A sampler sound holds its samples, so copying it between the HexBoard and
Browser Library, exporting it or importing it always takes them
along. **Export file** saves a sampler sound as one `.hexsound` file to share;
a library export of several sounds embeds each sound's samples; import accepts both.
**New sampler sound**, in the editor bar and in the library, opens the
[sampler](#classic-sampler), where you make a sound from a SoundFont or recordings.
It needs no HexBoard, but is hidden while a connected one has no sampler. The sound
editor of a sampler sound offers what the board offers: Playback, an **Amp envelope** whose
stages start at `Smpl` (each sample's own values), **Vibrato** (`Wheel
amount`, `Vibrato speed`) and **Drive**. Turning a stage replaces it for the
whole sound; tick `Smpl` to restore it. **Edit samples** opens the sound in the
sampler, which can also play it in the browser. The sound editor itself can't, so
its test keyboard is hidden; **Preview on HexBoard** works once the sound is saved on
the HexBoard. The
Browser Library keeps samples in the browser's IndexedDB storage.

Preset names are limited to 23 characters, the length the HexBoard's preset
list shows. The HexBoard Library holds up to 512 presets in up to 32 folders,
with up to 32 presets in each folder. A save, move or batch copy that would
exceed a limit is stopped before anything is sent, and the status line names
the full folder or limit. A batch copy that would not fit copies nothing.

The editor uses the same violet Wavetable look as the Advanced LunaWave editor. Playback
sits on top; `Arpeggiator rate`, `Arpeggiator direction`, `Note length` and
`Tempo` appear only in the two arp modes, and `Portamento` only in the two mono
modes. Below it are the **Oscillator**, **Volume envelope** and **Drive**
panels, with **Motion sources** (Mod wheel, LFO, Mod envelope 1 and 2) in a
column beside them. Narrower windows stack the groups. Synth mode lists the
playing modes only; a sound saved with `Off` shows it until you pick another
mode. Arp and mono settings appear in the same row without changing its height. All sound controls stay
visible on one scrollable page; save actions stay at the top while scrolling.
Settings are knobs: drag up or down, or focus one and use the arrow keys. Each
knob steps through the same values the instrument stores, and its reading shows
the time, rate or percentage.

The oscillator draws all 16 frames of the selected wavetable. Drag the stack up
or down, or use `Wavetable position`, to choose the set frame. Beside it is the
cycle being played. While the browser preview sounds a note, both pictures
follow the newest voice live: the stack highlights the frame modulation has
reached, unbent, and the cycle beside it adds any Wave folding, Pulse width or
Poly warp it is getting. When nothing plays, both show the set frame. A row of
chips lists the oscillator targets and each route's full effect: Pitch reaches
±24 semitones at 100%. If the preview is
unavailable and the required wavetable is on the connected HexBoard, choose
**Copy wavetable from HexBoard** to add it to Browser Wavetables and restore
the pictures.

Drag the volume envelope's handles to set attack, hold, decay with sustain, and
release; stages are straight lines as on the instrument, with compressed time
spacing so short stages stay visible. Drive shapes the mix of every playing
note after the volume envelope: its picture shows the instrument's soft clip
and the played frame through it, and each step (Warm, Edge, Dirty) raises the
level going into that clip. Each motion source shows its shape and its target,
amount and settings. Click a source's name to light up the knobs and chips it
moves; routed knobs also show a ring in that source's color.
Choose `Off` as a modulation target to bypass it while keeping its settings.
After Poly warp, the Mod wheel target menu offers the five volume-envelope
parameters. Wheel depth raises the saved value toward 4 seconds (times) or
100% (Sustain) with positive Mod wheel amount. Amount knobs range from
−100% to +100%; negative amounts reverse oscillator modulation and lower
volume-envelope values toward zero. All envelope time knobs include
3 ms between 0 and 5 ms; previously saved times retain their meaning.
Both arp modes expose `Note length` (1–100% of a step). `Poly arpeggiator`
plays one note per step with overlapping release tails; the regular arpeggiator
uses a single voice with a brief fade between notes.
Choose **Import Wavetable...** in the oscillator’s Wavetable dropdown to open
the import menu. Wavetables can be imported from Serum/Vital `.wav` files or HexBoard
`.hexwav` files, uploaded, downloaded, exported, renamed, moved, and selected
for the open preset. Short HexBoard wavetable files are expanded to fit the
instrument automatically.

Preset and wavetable libraries use the same `All` and `Root` system views.
The `Folders` menu creates and deletes empty computer folders; folders persist
between browser sessions. The built-in `Basic Shapes` fallback appears in
`Root` like the other root-level wavetables. New wavetable imports start in
`Root` unless another folder is selected.
All seven editable factory device wavetables, including NotPiano, are bundled
for browser preview alongside Basic Shapes. Existing browser libraries gain
missing defaults on upgrade while keeping same-name user entries.

`HexBoard Wavetables` is refreshed from the connected device; if a preset
references a computer-only wavetable, previewing or saving that preset to HexBoard requires
uploading the same-name wavetable or selecting an alternate first. Wavetable
names are unique across folders, and `Basic Shapes` is reserved for the
built-in fallback.

Expand **Synth preview** in the preset editor to hear the current patch through
your browser. It starts hidden and opens a compact piano layout with raised
black keys and typing-key labels. Hold the onscreen keys or their labeled typing
keys; use Octave, Mod, or Chord to test the sound. **Preview Vol** defaults to 80%.
Collapsing the panel releases keyboard notes while keeping hardware preview
enabled. Stop and leaving the browser window stop playback. Editing text does not
trigger notes. Typing and onscreen notes use 12 EDO independently of the device's
tuning layout.

With a connected HexBoard, click **Enable synth preview** beside the plus button
to play through the browser without expanding the panel. **Connected HexBoard**
is selected automatically. HexBoard must send notes over USB MIDI; its current tuning and layout determine the notes. To use another MIDI
controller, expand **Synth preview**, click **Find MIDI controllers**, allow
browser MIDI access, select its input, and enable preview. This also works without connecting a HexBoard.
The current editor draft sounds through your computer, including edits you have
not sent or saved to the board. The board may still play its own internal sound;
turn that off on the board if you want to hear only the browser preview.

Velocity, sustain pedal (CC64), modulation wheel (CC1), and per-channel pitch
bend are supported. Match **Pitch bend ± semitones** to your controller: ordinary
MIDI defaults to 2, while HexBoard's factory MPE Bend is 48. If you change MPE
Bend on the board, match it here too. Received MIDI bend-range messages (RPN 0)
set each channel's range automatically. See [MPE setup](mpe-microtonal-setup.md)
for HexBoard's output choices. The Octave control affects typing and onscreen
notes only.

Stop clears sounding notes while leaving synth preview enabled for the next
attack. Enable/Disable and Stop remain visible beside the plus button when Synth
preview is collapsed; the keyboard, volume, and MIDI settings are hidden. MIDI
controllers keep playing the current draft. Leaving the Synth tab
disables preview.
Changing inputs or disconnecting the selected input also stops MIDI notes;
enable preview again after reconnecting. Losing browser focus or hiding the
page clears notes and ignores MIDI until you return. Hardware preview needs a
browser with Web MIDI support, such as Chrome or Edge, on HTTPS or localhost.

The preview uses the selected wavetable and synth settings to approximate the
instrument's sound, including envelopes, modulation, drive, and playback mode.
Your speakers and HexBoard's piezo will sound different. No connection is needed
for Basic Shapes or wavetables available on the computer; download device-only
wavetables before auditioning them. Browser audition does not send notes or
write presets to HexBoard.

## Transfer Feedback

Large transfers, such as full preset saves or wavetable imports, show their
direction and progress on HexBoard. Audio and controls may pause briefly while
HexBoard saves the transferred item. Individual live synth edits do not show a
transfer screen or mute the audio.

For onboard controls and recovery, see the [user manual](user-manual.md).
For app development, see the [web README](../web/README.md).

Advanced Marbles mode repeats irregular spatial strikes into the existing
string. Drag Drop center above the string, adjust Drop spread, and move Impact
hardness from rubber to steel. Contact strength sets hit energy; Marbles sets
average rate. Hits persist through bounded release tails. Mechanical modes
retain their clearance/mass/gravity controls.

The Advanced **Striker material** pad controls hardness × resonance for the
initial strike, independently of string stiffness/loss. Bow replaces that pad
with force × speed. Marble material has its own pad in Contact.
**Timing randomness** makes arrivals regular at zero and introduces bounded,
correlated variation as it rises. Neutral **Strike · …** presets keep the string
unchanged for material comparisons.

Click the arrow beside **Envelope** or **LFO** in the Advanced synth toolbar to
open its source editor. Shape the envelope with draggable handles or ADSR knobs; Pluck, Swell
and Gate provide quick starting points. LFO offers six shapes, free-running or
note-restarted timing, phase, delay, fade-in and smoothing, and **Bipolar**
(−1 to +1) or **Unipolar** (0 to +1). With Phase at zero every shape starts at
the knob's own setting, so a note does not jump as it begins: bipolar shapes
start at their centre and unipolar ones at their lowest point (a square starts
high when bipolar, and a falling ramp at its top when unipolar). The picture
shows exactly one cycle from the Phase setting, as the board plays it, and says
how long that cycle lasts; Random shows eight values. **Smoothing** shows in
the picture too. For Random it is glide: the part of each step spent easing
from the last value to the next, so full Smoothing is one continuous curve
through the random values and none is steps. The board draws new pseudo-random
values for every note (the picture's eight are only an illustration). Every control is in view. Choose **Assign to controls**, then drag a
parameter knob to set modulation depth. Releasing it returns to normal editing.
You can also right-click any knob to list the sources that can modulate it:
pick one to add it (or open the one already there) and set its depth. When the
knob has any modulation, **Remove all modulation** at the bottom of that list
clears every one of them at once (one Undo brings them back).
Both sources can shape voice level before the voices are mixed. Source settings
and assignments save with the sound. Their meters show a labeled last-key
preview; the instrument generates modulation independently for every note.
Envelope and LFO share SkyBow’s DSP budget with the other sources and
sound processing. At capacity, existing routes remain editable; remove an assignment to make room
for another destination.

In Contact, **Contact starts → Note off** leaves held notes clean, then starts
Mute, Bounce, Rattle or Marbles when you release the key. Note on keeps the
existing held-note and tail behavior. Increase Release to give release-triggered
contact more time to sound. Marbles makes its first hit immediately on release,
then uses the configured rate and timing randomness.

## Fixed-distance Hall cap study (Advanced)

Open **Calibration → Cap study**, select the Hall keys on the board diagram,
and choose **Start cap study**. The count follows your selection; keys are measured
in selection order. Default caps run from 0 to 4 mm in 0.2 mm steps. Distances
can be edited before starting and must increase from 0.

Work through every selected key with the current cap before changing caps:

1. Fit the indicated cap and choose **Start this cap**.
2. For 0 mm, choose **Cap in place** for each key. A resting signal cannot prove
   that the fixture has been placed, so this step requires your confirmation.
3. For later caps, release the indicated key, then press it firmly against the
   cap. Two fresh readings near its measured rest are required before a press
   is accepted. The next key is selected automatically when sampling completes.
4. Keep holding steadily. By default, the app waits for one second with at most
   six ADC counts of peak-to-peak variation, then collects three blocks of five
   fresh readings and averages them. Movement restarts collection. Stability and
   averaging settings can be adjusted before the study.
5. When all keys at that distance are done, change caps and start the next pass.

**Pause study** keeps finished measurements and discards only the incomplete hold.
Resume confirms the current cap and repeats the unfinished key. A connection error
pauses automatically; reconnect Calibration, then resume. **Redo last completed
key** removes and repeats only that measurement. **End study and keep results**
allows exporting an incomplete study.

Export **CSV** for curve fitting; it matches the original wide raw-ADC format,
with distance rows and one column per key. Only rows complete for all selected
keys are exported. Export **JSON** for every completed measurement, including
partial cap rows, individual ADC samples, frame/timestamp provenance, block means,
peak-to-peak variation, standard deviation and sampling settings.

Use released neighbors and verify contact with the physical cap. Steadiness
cannot establish the achieved distance. Readings are live MIDI snapshots, not
consecutive scanner frames, and raw measurements do not require existing Hall
calibration. No device calibration, LUT or flash is changed. Results remain while
switching Calibration sections; export before leaving Calibration, reloading the
page or starting another study.

## Per-key raw damper expression (Advanced)

Updated Advanced main firmware keeps note and velocity travel on the global LUT,
but Damper zone pressure uses raw ADC movement up to each key's captured firm
endpoint. Run Hall setup with untouched rest followed by a firm sweep and save
Hall calibration after the update. Legacy Hall data lacks raw endpoints; missing
or insufficient spans produce a readiness warning and zero damper output.

In Pressure, choose Damper zone, set its shared nominal Start, and adjust
**Full at**. At 100%, saturation is each key's captured firm press; a smaller
share reaches full output earlier.
The response curve adjusts feel after normalization. Full Travel is normalized to each key’s captured maximum pressed distance; its depth cap can make pressure saturate earlier. Missing maximum calibration gives zero full-travel output. Older response profiles reset damper saturation
to 100% during migration, while retaining their supported settings and curves.
Save explicitly to retain edits; no endpoint learning or flash writes occur
during play. Pressure is relative movement, not measured force.

## Advanced String motion preview

The Advanced String panel animates an approximation of the last reported key:
strike decay, bow motion, material/drive and contacts affect the drawing.
**Motion preview** identifies it as a visual model. The triangle replays a
visual gesture without playing audio; pause disables motion. Animation also
pauses off-screen and respects reduced-motion preferences. Pickup and strike
handles remain draggable.

## Advanced synths and preset voice tests

Choose SkyBow or LunaWave in Synth. Both have Env 1, Env 2,
LFO 1 and LFO 2 in the modulation toolbar and a side FX rack on desktop.
The DSP budget governs modulation assignments.

Use **Test voice limit** after finishing a patch and its effects. Playback is muted while the device finds the largest passing count within the 99% render budget, including two release-tail slots. The result saves with the preset. Any edit returns to eight voices until you test again. SkyBow currently stops at eight because of its allocation ceiling. **Cancel voice test** stops the measurement.

Every engine editor shares one frame: Undo and Redo, the modulation sources (Velocity, Pressure, Release, X tilt, Y tilt, Env 1–2, LFO 1–2, Joystick, Expression and Mod Spring), with the budget on the row beneath, then one header row: the engine's name, a single status line (a dot shows whether it is playing), the output meter, the audio storage choice, **Start synth** / **Stop synth** and **Load sound**. A source shows how many controls it modulates once it has any. Tilt meters read in degrees.

**Mod Spring** is a source in every engine: a weighted spring driven by key
**Pressure** (one spring per note), by **Rock** (how fast the board rocks left
or right) or by **Shake** (how hard it is shaken up and down). Open its arrow
to choose the input, which side of rest it may reach, and its **Return**,
**Weight** and **Bounce**; the picture shows its answer to a standard gesture
and a meter beside it follows the displayed note. Those settings belong to the
sound. Assign it like any other source. Pressure can drive Input gain per voice. Rock and Shake drive the shared effects. It replaces
SkyBow's Pitch Spring panel: SkyBow now has a **Pitch** knob
in String response (±200 cents) that every source can move, so Mod Spring on
Pitch is the old pitch spring and the LFO on Pitch is vibrato. Sounds that
used the Pitch Spring open with that route already made.

In LunaWave, **Frame spread** now sits with the other Unison controls.

Connection starts the selected synth. Choosing another engine tab loads that
engine's draft onto the HexBoard and starts playback. Each engine keeps its
edits when you switch away. The header button stops the current synth and
starts it again. Loading a sound from the HexBoard's own preset menu updates
Sync after you confirm on the board. Flick right a second time when the OLED
asks to replace the Sync sound.

Right-click an assignment to bypass it, enable it again, or change its source
while keeping the depth. A bypassed assignment keeps its depth with the sound:
it survives a rename, Undo, saving in the browser and exported files. The
HexBoard stores only what plays, so a sound read back from the board returns
without its bypassed assignments. Each LFO's editor has **Free / Sync to
tempo**; synced, its Rate knob steps through note divisions (1/4 to 1/128)
instead of hertz. It is the same setting as **Sync LFO rate** under
Performance, applies to every LFO in the sound and is saved with it.

In LunaWave, the pencil on the resonator picture opens the saved custom
partials; **Bell** and **Wood** there copy those partials in as a starting
point. Its **Pitch movement** menu is beside Air, and the knob that moves the partials is **Pitch**. The signal flow has an on/off switch
on each stage, and on Osc 2, Attack & noise and Sub for comparing a sound with
and without a layer: off sends that layer's levels and their modulation as
zero and keeps both with the sound. The resonator uses the
played pitch, and Key tracking is bipolar around middle C over two octaves in
each direction. Osc 2 joins after Osc 1's warp and unison.


**Library** shows browser and HexBoard sounds side by side. Open **Factory presets**
to try a sound or copy it to **Factory copies** in your browser. Close the
picker to return to your sounds. In Wavetable, **Tables & attacks** opens the
asset library. With a board connected, **Restore factory content** in the
Wavetable factory picker adds missing sounds and assets, keeping existing sounds.
Search sounds, organize folders and favorites, rename/move entries, and import or
export JSON. Save current as new preserves a separate sound; Update
selected sound explicitly replaces its settings. Active sample excitation is
stored with the preset, while dormant imports are discarded on a sound switch.

HexBoard groups sounds by engine and folder: 32 folders of up to 32 presets for each of SkyBow and LunaWave (2,048 presets per medium, subject to free storage bytes). SD is preferred
when available, with internal flash fallback; the storage selector can choose
either library. Load leaves the library open for auditioning. The last audition is
read into the editor when closing, so browsing does not repeatedly download PCM. Names appear from top to bottom in small batches while a folder loads; rows keep their saved order.
Resident multi-zone sampler kits retain their separate prepared-kit workflow.
Envelope/LFO editors still open from their toolbar buttons and FX stay in the
side rack.


### Advanced sampler experiment

A device advertising Sampler support adds **EmberTape**, its sampler, to the Advanced engine
selector. After connecting, **Playing on HexBoard** shows the active sampler
sound. Turn a knob to hear changes immediately on the board. Piano sounds
show a **Piano mix** with independent **Room** and **Sympathetic resonance**
bypass. **Output effects** adds room decay, tone and width, ensemble, and
drive. **Save settings to sound** briefly pauses playback to keep the changes
with the HBS sound. **Browse sounds** selects another device instrument.

To create a sound, add mono/stereo PCM16/24/32 or float WAV files, including ordinary
PCM/float WAVE_FORMAT_EXTENSIBLE files. Instrument fills pitch ranges from
editable roots. Kit maps recordings to playing keys. Slices cuts the selected
recording at detected hits (adjust **Sensitivity**) or into 2–64 equal parts,
previewing the cut points. The slices are added as new one-shot recordings on
free keys; the original and the rest of the kit stay.

WAV import uses embedded root metadata first, then pitch detection, then a note
written in the file name (for example `glock_G4`, C4 = 60). When detection and
the file name disagree, the Sample view offers the file-name note; libraries
number octaves differently, so check by ear. Set **Original pitch** as a note,
octave and cents. Pitch warnings apply only to Instrument mapping.

The sound autosaves in this browser and returns after a reload, separately
for Advanced and Classic. **New** starts an empty sound (Undo brings the
previous one back). Rename or **Remove** the selected recording in the Sample
view. Undo history is not kept across reloads; export to keep a sound.

The shared **Region ADSR** panel provides direct sliders and exact time/percent
entry. Choose a region there, use **Edit all regions** for linked changes, or
**Copy ADSR to all** to copy the selected envelope in one action.

In Kit/Slices, click a key in the HexBoard preview to choose its sample and
color, assign the selected recording, clear it or audition it. Pressing an
assigned preview key plays it, and the audition dock shows one pad per assigned
key; computer keys A W S E… play the pads in order. Drag a recording
onto a key to remap it directly. Map recordings in order provides a starting
assignment. The preview follows the Advanced board's 133 playing keys and
excludes command positions. Kit/Slices use the assigned recording's root pitch
rather than the tuning layout's notes/chords. Undo restores sample/key edits.

Quick shape exposes Attack, Release, Tone and Expression. Export sound writes
a prepared HBS2 package. Send to HexBoard stops playback, transfers and validates
the package, then Start synth loads it. Audio storage defaults to SD, with internal
audio flash as an explicit option. Check space reports capacity; Initialize audio
flash is an explicit erase operation and never runs at boot. Enable fast USB
uploads grants optional Web Serial access to the Advanced main port; MIDI uploads
remain available. Main uses fixed buffers for large instruments. The 12 MiB audio
flash partition accepts resident instruments; streamed/larger instruments use SD.
The current resident engine accepts up
to 5.5 MiB of prepared PCM. The compact mono piano now passes the hardware
16-held-note target with four release tails, continuous microtonal retunes and
±2-semitone bends. Its short reader accepts subtle spectral artifacts to keep
the playback cost practical; this does not qualify every bank or an effects rack.

For the directly copied CC0 piano, choose **Browse sounds → KW upright · compact**
and **Play on HexBoard**. Loading progress shows how many recordings are ready and
allows four-note audition while the rest load. Pressing a key prioritizes its
recording; release cancels a waiting note. Fully loaded sounds enable 16 notes.
Stopping and starting the same sound reuses its loaded recordings for a quick
restart. Changing source or powering off requires loading again.

The piano finds the original KW 2022-02-21 WAVs inside the copied folder and
loads seven mono roots per velocity layer with the authored bass loops, using
5.38 MiB. A verified prepared PCM cache on the card speeds future cold loads;
the original recordings remain available as a fallback. No new USB sample upload
or hand-edited activation file is required.
**Save to SD card** and **Send to HexBoard** are two ways to do the same thing:
both store the sound in the folder and under the name you gave it, and ask before
replacing another. **Saved sampler patch** is the sound an earlier version of Sync
sent. Source selection is held in RAM.

The Advanced editor supports SD streaming and named instrument libraries; internal
flash libraries are browsed through Sync. The standalone joystick library retains SD. Compact piano notes cover A0–C8 and continuous ±2 bends;
very large held upward retunes beyond the captured root's octave are unsupported.
The Advanced repository's `docs/sampler.md` gives the current workflow and
`docs/sampler-loading-qualification-2026-10-26.md` records current loading tests;
`docs/sampler-streaming.md` describes the larger streaming instrument design.

### Filter and global FX modulation

Use **+** in the FX rack to add **Filter**, then select Low-pass, Band-pass or
High-pass. Cutoff, Resonance and Mix use the same knobs as the other cards; drag
its header to change where it sits in the signal chain. Mode sits beside Mix;
the small graph above the controls follows cutoff, resonance, mix and global
modulation. Drag its point across for cutoff and up or down for resonance; the
magnifier at its lower right opens a larger graph with the same controls. The
limiter remains last.

SkyBow and LunaWave share the FX rack: Distortion, Reverb, Volume
Steps, Chorus, Filter, Ensemble, EQ, Bitcrusher and Delay. LunaWave's signal flow shows the rack
as its own stage with its share of the DSP budget. LunaWave places it after the voice mix; the clean sub
joins afterward and stays dry. Rack settings save with the wavetable preset.
Sampler Room uses the same stereo-reverb network, with Decay in milliseconds,
Tone and Width controls. Browser audition follows the same delay network.

Click a selected modulation source again to deselect it in every engine.
Shift-click locks assignment until another click or Escape; source settings
remain available through their separate caret buttons.

In SkyBow or LunaWave, select X/Y tilt, Joystick, Expression or LFO 1 in the
source toolbar and drag an FX knob to set signed modulation depth. Release
returns to editing values. Available FX knobs glow while a global source is selected. FX use a shared LFO clock even
when individual notes restart their own LFO. Per-note sources cannot control the
shared rack. Classic editors offer a small FX source selector for tilt, joystick
and expression. Discrete selectors and step patterns cannot be modulated.

In any synth with an FX rack, click a source label below an effect knob and
choose **Remove**. You can also focus the label and press **Delete** or
**Backspace**. Removing a route frees its capacity.

FX assignments share the SkyBow DSP/connection budget and save with the
patch. Removing an effect clears all routes to that effect. Expression pedal input
uses slower noise filtering appropriate to foot control; configure type and
travel under the device's **Settings → Pedal setup**.

## Sampler Loop Editing

This section is about Advanced's Sampler and Classic's
[Detailed editing](#detailed-editing). You rarely need it on Classic, where Sync makes the loops.

Use the Sampler workspaces: **Sample** for trim, pitch, PCM editing and loops; **Map** for regions or physical key assignments; **Sound** for envelopes and, on Advanced, tone and response. A fixed audition dock stays visible; in Advanced's Kit/Slices it shows the assigned pads. Tuning and loop suggestions stay inline; PCM repair and instrument setup use focused dialogs. On Advanced, **Setup** chooses sustain design, voices/tails, source channels and room enable, and its button summarizes the current choices. See [tiny-loop editing and audition](sampler-tuning.md#tiny-periodic-loops-and-pcm-edits).

Classic and Advanced share the same waveform and loop tools. WAV imports keep
their native sample rate and frame positions until export. **Zoom to loop** fits
the loop; **View loop start/end** shows a boundary at sample-level scale. Use
**+ / −**, the pan arrows or the overview strip to navigate. Stereo channels have
separate traces and zero lines. Individual samples appear when zoomed in.
**Display gain** only magnifies the drawing; it does not change sound volume.

In Recording view, drag a gold marker to create or resize a loop directly, or choose **Drag to create loop** and drag across the waveform. The visible **Lock loop length / pitch** control starts off for a new/full-length loop, allowing independent boundary edits. Enable it to move the whole loop. Moving either loop marker while locked, nudging,
snapping or constraining the trim moves both loop boundaries together, retaining
the exact frame count. Use **−1 / +1 frame**, type frame positions, or focus a
handle and use Left/Right; Shift moves 16 frames. Typed positions commit on Enter
or leaving the field; Escape cancels. End markers are exclusive.

**Snap to zero** searches nearby crossings with matching direction. With length
locked, it requires a matching pair at that length. **Match seam** compares both
channels' local waveform shapes and avoids replacing the loop with nearby silence.
Neither tool guarantees a click-free result for every recording: zero values
with opposing slopes or different stereo phases can still make an audible seam.
Use the raw seam/slope readouts and audition the result.

**Crossfade frames** blends across the seam without shortening the loop's
repetition period. The fade is limited to a quarter of the loop and needs at
least two frames; very short loops should use matched boundaries. Crossfades
are baked into exported PCM for both models, including loops at the recording's
end and loop-until-release tails.

Unlock length when you deliberately want to resize a loop. The readout shows
duration, repetition frequency and the cents change from the loop's original
length. Repetition frequency is not necessarily the note's fundamental: a loop
can contain several waveform cycles. Root MIDI accepts 0.001-semitone steps
(0.1 cent); correct source root tuning remains necessary.

Classic retains the native rate or a rate matched to the reduced integer loop
length. Advanced calibrates each pitched recording's root to compensate for
whole-frame rounding at 44.1 kHz, including pitch variants and different key
tracking slopes. Fixed/zero-tracking loops that cannot retain pitch are rejected
with a specific error rather than exported detuned. These preparations preserve
source tuning through conversion; device clock and playback resolution still
set the final hardware accuracy.

## Classic Sampler

The sampler turns a SoundFont or your own recordings into a sound for an original
HexBoard. Sync fits the sound into the board's memory by itself.

1. In the Synth editor, choose **New sampler sound**.
2. Choose **Open SoundFont or WAV…** and pick a file. Its first sound opens, ready
   to play.
3. Click another sound in the list, or type in **Find a sound…**.
4. Change what you like, then choose **Send to HexBoard**. The sound is saved there
   and ready to play.

You can do all of this without a HexBoard except sending. Sync then makes sounds for the
HexBoard you connected last, or small enough for any, and fits them again when you connect
yours. **Save file** keeps the open sound as a `.hexsound` file until you can send it. Your work stays while you use other
parts of Sync, also in Detailed editing. Closing or reloading the page drops what you
have not sent, so the browser asks first.

### What You Can Open

- A SoundFont (`.sf2`, `.sf3`) or a `.dls` file.
- An SFZ instrument: choose **SFZ folder…** and the whole folder it came in. Its
  recordings have to be WAV files.
- One or more WAV recordings, which become one sound. Sync finds their notes from the
  file, the sound or the file name. Several recordings without a note, such as drum hits,
  become a kit. Several recordings of the same note count as soft and hard playing.
- A `.hexsound` file.

You can also drop files or a folder on the page. Sync opens one SoundFont at a time.
Opening another drops changes that you have not sent, and asks first.

### Hear It

Play with the keys or drum pads at the foot of the page, the computer keys
`A W S E D…`, or your HexBoard (**HexBoard keys**). Until you send the sound, your
HexBoard also plays its own current one, so turn it down if you hear both. Once it has
exactly this sound, it plays and the page stays silent.

Under **Hear**, **HexBoard** is what your HexBoard will play. **Original** is the file before
Sync fitted it, at about the same loudness. Originals from SoundFonts play one note at a
time. **Hear changes** plays a note of the **HexBoard** version whenever something changes.

The preview plays like the HexBoard's headphone jack in Poly mode. It leaves out the
wheels, the arpeggiator and the mono modes.

### What Changed To Fit

A HexBoard holds far less sound than most SoundFonts use. **What changed to fit** lists
what Sync did, such as using fewer recordings or making the sound less bright. It opens by
itself when you may hear a loss. HexBoard keys always play at full strength, so soft and
hard versions of a note become one.

Every sound has the same room to itself. **Uses …% of the room for one sound** shows how
much of it this one takes; a full one is fine.

### Shape The Whole Sound

| Control | What it does |
| --- | --- |
| **Volume** | Sounds start at matching levels. Go up to 12 dB quieter or 3 dB louder. |
| **Tone** | Darker or brighter. |
| **Fade in** | A softer start, up to 2 s. |
| **Ring after release** | How long notes sound after you let go. A recording that ends cannot ring longer. |
| **Fine tune**, **Octave** | Move all notes. |
| **While a key is held** | **As recorded**; **Keep sounding** holds the note for as long as you press; **Fade away** lets it die in the time you choose. |
| **Main notes** | Gives the notes you play most the most memory. The others still play, less faithfully. |

**Keep sounding** and **Main notes** fit the sound again, which can take a few seconds. You
can keep playing meanwhile. **Undo** and **Redo** cover every change to a sound, and **Reset
all** puts every control back and removes single-note fixes.

If a control says it is *Set to … in this sound's Amp envelope*, that setting in the sound
editor replaces it. Choose **Use this control instead** to change that.

### Drum Kits

A kit shows its drums by name; press one to hear it. Untick the drums you don't need, or
choose **Basic 10** for the ones most beats use. The button shows a smaller number when the
kit lacks some of them. Fewer drums sound closer to the original. The keys of the others are
silent. Kits have no **Fine tune**, **Octave**, **Main notes** or **Keep sounding**.

### Fix One Note

Play the note that sounds wrong, then choose **Quieter**, **Louder**, **Flatter** or
**Sharper** under **Fix one note**. Neighboring keys often use the same recording and change
with it; the text below the buttons says which.

### Send To HexBoard

**Name** has room for 23 characters. Sounds from a SoundFont or SFZ folder go in a folder
named after it, and loose recordings in `Sampler`; change **Folder** if you like. If the
folder already has a sound with that name, Sync asks whether to replace it or keep both.

A sound you sent or opened from your HexBoard shows **Update on HexBoard**. This replaces it
there and keeps its other settings, such as Drive. **Send as a new sound** leaves the old one
alone.

To send several sounds, tick them in the list and choose **Send … ticked sounds**. Sync adds
a number when two have the same name, and continues in another folder when one is full (32
sounds). Sounds that fail stay ticked, with the reason, and the others are still sent.
**Stop** ends after the current sound. A HexBoard holds up to 128 sampler sounds, or about 90
large ones. When it is full, Sync stops and says how many were sent; the rest stay ticked.

**← Sounds** goes back to the sound editor, which opens the sound you sent last.

### Change It Later

Choose the sound in the library, then **Edit samples**. This browser keeps the original
files of sounds you sent, up to 200 MB, and drops those you sent longest ago. With the
original, every control is where you left it. Without it, Sync opens the recordings from
your HexBoard: you can still shape them, but lost detail can't come back. **Open the
original file** brings it back if you have the file, and **SFZ folder…** does for an SFZ
instrument; the controls then start fresh. If the file has no sound of that name, or several,
pick the right one in the list. It is then sent as a new sound.

Keep your SoundFonts and recordings. Clearing the browser's data deletes its copies, and a
`.hexsound` file holds only the fitted sound.

### Detailed Editing

**Detailed editing…** opens the fitted sound's recordings, loops, key ranges and envelopes
one by one, with up to 16 recordings and 32 key ranges. You can add WAV recordings there.

- **1 · Sample**: trim, pitch and [loops](#sampler-loop-editing). **Reduce size…** saves memory.
- **2 · Map**: which keys each recording plays.
- **3 · Sound**: **Region ADSR** for the envelopes. **Edit all regions** changes them together,
  and **Copy ADSR to all** copies the selected one.

You can leave this page and come back to it unfinished; only going back adds your edits to
the sound. **← Back to simple controls** takes your edits along. **Keep sounding**, **Main notes** and
the choice of drums are then off, because they would undo those edits. **Start over from the
original** drops the edits and turns them on again; Undo brings the edits back.

If the edits no longer fit, the page says what to do: shorten a recording or remove one.
**← Back without these edits** leaves them out. The keys here sound slightly different from the
HexBoard; go back to hear exactly what it plays.

### If It Does Not Sound Right

| You hear | Try |
| --- | --- |
| A big piano or orchestra sounds dull or uneven | **Main notes** for the octaves you play |
| A large SFZ set sounds far from the original | **Main notes**, or a smaller set. Large sets lose the most. |
| A kit sounds rough or its drums sound alike | Keep fewer drums |
| A long note turns into a quiet, steady tone, or never ends | **Fade away** |
| A note stops while you hold it | **Keep sounding** |
| Organs or strings from a `.dls` file die away | **Keep sounding** |
| Notes end differently after you let go | **Ring after release**. The HexBoard fades in a straight line, so endings are never quite the same. |
| A slow pad or electric piano pulses | **Main notes**, or another version of the sound. Some still pulse. |

- *This sound is silent*: its recordings have nothing to hear. Try another sound.
- *Too large for this HexBoard*: it was made for a HexBoard with more memory. Open its
  original file, and Sync makes it fit.
- *Your HexBoard is full*, or *has no room for another sampler sound*: delete some sounds in the library first.
- *The sampler needs newer firmware*: update the HexBoard. **Save file** keeps your sound.

Memory, voices and how the conversion works are described in
[Classic sampler](compact-sampler.md).

## Apps

**Apps** lists the programs on an original HexBoard: the ones built into its firmware
and the ones you installed. It is hidden while a HexBoard Advanced is connected.

- **Install app…** opens an `.hbapp` file from the app's author. Sync checks the file
  and shows its version and size before you confirm. A file for an app that is already
  installed updates or replaces it. The synth is silent during the transfer.
- An app is program code with full control of the HexBoard. Sync cannot tell who made
  it or what it does, so install only files you trust.
- Start apps on the board, under `Apps` on the main menu; Sync cannot start one. The first
  time after installing or updating, the board asks you to press again.
- **Delete** removes an installed app. Built-in apps change only with the firmware.
- A **synth app** plays your notes its own way, and the sounds you save with it are in the
  sound library like any other. Sync shows the app's name and the settings that every
  sound has; change the app's own settings on the board, under `Synth`. Copies and exported
  files keep them. To play such a sound, a HexBoard needs the app, started once from `Apps`.

If the cable comes out or the power fails, the HexBoard keeps the earlier version or
the complete new one. Connect again to see which, and repeat the installation if needed.

After a firmware update, an app that no longer fits stays in the list with the reason.
Install a newer version or delete it. Sync does not copy apps from the board, so keep
the `.hbapp` files: they are your backup.

## Sample Tuning And Automatic Loops

Advanced's Sampler and Classic's [Detailed editing](#detailed-editing) share
**Sample → Tune & analyze**. See
[Sample tuning and loop suggestions](sampler-tuning.md) for reference-tone
audition, fractional roots, confidence, and converted-loop verification.

### Advanced wavetable Osc 2

Open **Osc 2 → Waveform** and choose **Wavetable · linked** to follow Osc 1’s Frame, or **Wavetable · independent** to show a separate **Position** knob. Raise Osc 2 Level to hear it. Drag Position or assign it a modulation source to scan Osc 2 independently. A hollow pink ring tracks the independent position, including modulation. The matching dashed pink trace shows Osc 2’s waveform alongside Osc 1’s solid trace. Switching back to linked retains the independent setting and its modulation assignments. Try a fifth (ratio 3/2) for a distinct second pitch, or detune slightly for beating. To use Osc 2 only as a phase modulator, lower its Level to zero and raise Phase mod. Selecting or importing a table changes both readers.

### Advanced wavetable warp, drive and sub

**Warp** bends where in the cycle the oscillator reads, by **Amount**:
**Bend +** pulls the cycle early, **Bend −** late and **Bend ±** toward the
middle; **Mirror** plays it forward then back; **PWM** widens one half and
narrows the other; **Sync** restarts the cycle at a ratio. **Custom** follows a
curve you draw: choose it and press **Draw curve…**. The Fold and Poly warps
are gone; sounds that used them open with Warp off and their other settings as
they were.

**Drive → Custom** shapes each note through a drawn curve in the same way
(across is the level going in, up the level coming out; the negative half is
mirrored). In the curve window, drag a point to move it, drag the diamond on a
stretch to bend it, double-click empty space to add a point (up to eight) and
double-click a point to remove it. The buttons along the top are starting
shapes. The sound follows the curve as you draw.

**Sub** has four shapes on picture buttons: sine, triangle, square and saw.

While a source is being assigned to **Frame**, or its dot is picked under the
Frame knob, a line in that source's color runs along the frame axis from the
frame's dot as far as the modulation can carry it (both ways for a source that
swings both ways).

### Advanced wavetable voice filter

Open **Filter → Mode** to choose the response for each note. **Notch** carves a moving gap. **Bell** raises or lowers a band while preserving the surrounding sound. **Hollow low-pass** keeps bass, cuts a band above cutoff and leaves some treble. **High shelf** and **Low shelf** raise or lower everything above or below the cutoff. The bell and both shelves show an **Amount** knob, 12 dB either way, which can be modulated. On the filter graph, drag the point across for cutoff and up or down for resonance; for the bell and shelves up or down is the amount instead, and Option-drag (or Shift-drag) changes resonance; sounds saved with the earlier Bell boost and Bright shelf keep how they sounded (the bright shelf as a low shelf at −12 dB). Low-pass, Band-pass, High-pass and Off are also available.

Try assigning pressure to cutoff and holding two notes while pressing into one. The response graph follows cutoff and shows both sides when Stereo spreads them apart. The clean sub skips this stage.

### Advanced wavetable tables

Use the menu in the top corner of the large wavetable viewer to select a default
or **Import WAV…**; choose a file or drop one on the import window. Serum/Vital
WAV table exports are supported, with automatic cycle-size metadata detection.
Check the picture before using the table: a WAV does not always say where one
cycle ends, so the dashed source frame and the solid prepared frame should both
show one clean cycle. If a frame looks cut off, shifted or like noise, change
Samples per source frame under More options, and scrub **Preview frame** to
check the whole table. Choose blending, nearest-frame reduction or spectral
morphing, then **Use table**. With a HexBoard connected the window stays open
with a progress bar while the table is sent, and closes when it is ready to
play. More options contains frame size/range, stereo channel, normalization, DC
removal, phase alignment and smoothing. Edit import settings creates a copy.

Pitch **Offset** knobs (and the attack's **Pitch**) read in semitones while the
HexBoard's tuning is 12 equal steps to the octave, and in cents in every other
tuning. The stored value is the same either way, and you can type either unit.

HexBoard Classic defaults use the retained original WAV masters, including Vowels
and NotPiano, plus individual source cycles. Basic Shapes remains built in.
Imported tables keep 16 playable frames, smooth pitch protection and Brightness.
The table viewer follows the actual prepared audio. Unison Edge blend weights the
outer copies; Start phase offers Random, Reset and Evenly spread. Near table ends,
the fan moves inward while keeping its width and spacing.

Sources and choices stay in this browser. Export a sound or table to move it to
another browser. Connecting and starting a sound uploads its table when needed;
this pauses audio. The board retains the last complete table across engine
switches. Uploaded tables are durable on SD or explicit audio flash and can be
reused after reboot; unavailable storage fails without a volatile fallback.
A standalone table catalog remains planned. See Advanced's `docs/wavetable-import.md`
for fidelity, prepared format and maintenance transport ownership.
