# Tuning, layout and scale
summary: Choose the notes the board has, where they sit on the keys, and which of them light up.

## Choose a tuning {#tuning}
The **tuning** is the set of pitches the whole board uses: 12 EDO is the
ordinary twelve notes to the octave, and the list goes on through other equal
divisions and tunings you save from HexBoard Sync.

In the list, rest the highlight on a tuning for a moment and the board plays
it straight away, so you can try it on the keys before you decide. A hollow
diamond marks the one you are trying; a solid diamond stays on the one that is
chosen. Press to choose the highlighted tuning. Going back without pressing
keeps the tuning you had.

Choosing a tuning also loads its first layout and scale, and its own key, so
the board is playable at once.

step: Press the knob on Tuning to open the list.
show: click
until: page=Tuning list=yes

step: Turn three clicks down and rest there. Play a few keys: this tuning is only being tried.
show: cw 3
until: page=Tuning list=yes ~label="19 EDO"

step: Turn back up to the Back arrow at the top and press, leaving the tuning unchanged.
show: ccw 5; click
until: page=HexBoard label=Tuning
then: The tuning you had is playing again.

## Tune chords purely: Intonation {#intonation}
start: click
begin: Open Tuning from the main menu.
more: dynamic-ji

The first row of the Tuning list, **Intonation**, opens settings that apply to
every tuning. **Dynamic JI** retunes each new note slightly so that it forms a
pure interval with the note you have held longest. Chords ring smoother, and
single notes are untouched.

step: Turn up one click to Intonation.
show: ccw 1
until: page=Tuning label=Intonation

step: Press to open it.
show: click
until: page=Intonation

step: Press on Dynamic JI to switch it on, then hold one key and add others.
show: click
until: label="Dynamic JI" ~value=On
then: A JI Table row appears: the largest prime the pure intervals may use.

step: Press again to switch it off.
show: click
until: label="Dynamic JI" ~value=Off

## Choose a layout {#layout}
The **layout** decides which pitch each key plays: how far the pitch moves as
you go across a row and up to the next. The Layout list shows the layouts that
belong to the chosen tuning. It works like the Tuning list: rest on a row to
try it, and watch the key colours move.

step: Turn one click down to Layout.
show: cw 1
until: page=HexBoard label=Layout

step: Press to open the list.
show: click
until: page=Layout list=yes

step: Turn one click down and rest: the keys show the next layout.
show: cw 1
until: page=Layout list=yes ~label="Harmonic Table"

step: Press to choose it.
show: click
until: page=HexBoard label=Layout ~value="Harmonic Table"
then: Open the list again whenever you want your usual layout back.

## Turn the layout or the board {#orientation}
start: cw 1; click
begin: Open Layout from the main menu.

The first row of the Layout list, **Orientation**, turns and mirrors the
layout you are playing. **Layout Rot** turns the musical directions in steps
of 60 degrees. **Device Rot** turns the screen and the grid in quarter turns,
for holding the board sideways; every key keeps its pitch. The two **Flip**
rows mirror the layout.

In this list a value is edited like any other: press, turn, press.

step: Turn up one click to Orientation.
show: ccw 1
until: page=Layout label=Orientation

step: Press to open it.
show: click
until: page=Orientation

step: Press on Layout Rot to edit it.
show: click
until: label="Layout Rot" editing=yes

step: Turn one click: the colours turn with the layout.
show: cw 1
until: label="Layout Rot" editing=yes ~value="300 Deg"

step: Turn back to 0 Deg and press to finish.
show: ccw 1; click
until: label="Layout Rot" editing=no
then: Choosing a layout or tuning loads it as it was made, without these adjustments.

## Choose a scale {#scale}
A **scale** picks out some of the tuning's notes. Keys in the scale are lit
fully and the others are dimmed; every key still plays unless you lock the
scale (next lesson).

step: Turn two clicks down to Scale.
show: cw 2
until: page=HexBoard label=Scale

step: Press to open the list.
show: click
until: page=Scales list=yes

step: Turn down to Major and rest: the keys outside the scale dim.
show: cw 3
until: page=Scales list=yes ~label=Major

step: Press to choose it.
show: click
until: page=HexBoard label=Scale ~value=Major
then: All Notes, the first scale in the list, lights every key again.

## Key and Scale Lock {#scale-lock}
start: cw 2; click
begin: Open Scale from the main menu.

Two rows sit above the scales. **Key** moves the scale to another starting
note, without retuning anything. **Scale Lock** silences the keys outside the
scale, so you cannot play a wrong note.

step: Press on Key to edit it.
show: click
until: page=Scales label=Key editing=yes

step: Turn to another key and watch the lit keys move.
show: cw 1
until: label=Key editing=yes

step: Turn back and press to finish.
show: ccw 1; click
until: label=Key editing=no

step: Turn one click down to Scale Lock and press to switch it on.
show: cw 1; click
until: label="Scale Lock" ~value=On
hint: With All Notes chosen there is nothing to lock out. Choose a scale first to hear the difference.

step: Press again to switch it off.
show: click
until: label="Scale Lock" ~value=Off

## Transpose {#transpose}
**Transpose** shifts every key up or down by steps of the tuning, without
moving the layout. The colours and the scale move with the notes.

step: Turn down to Transpose.
show: cw 6
until: page=HexBoard label=Transpose

step: Press to edit it.
show: click
until: label=Transpose editing=yes

step: Turn one click: every key now plays one step away.
show: cw 1
until: label=Transpose editing=yes

step: Turn back to +/-0 and press to finish.
show: ccw 1; click
until: label=Transpose editing=no
