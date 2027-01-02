# Saving and setup
summary: Profiles, MIDI, and looking after the board.

## Auto-Save and profiles {#profiles}
A **profile** is the whole setup: tuning, layout, scale, colours, MIDI
settings and the sound in use. The board keeps nine. **Boot/Auto-Save** is the
one it starts with; **Slot 1** to **Slot 8** are yours.

With **Auto-Save** on, changes are written to Boot/Auto-Save about ten seconds
after the last one, and only once you have stopped playing for a moment, so a
save never interrupts a phrase. The screen shows *Saving to flash* and the
synth is silent for an instant. Unplugging before that loses the changes.

step: Turn down to Profiles.
show: cw 8
until: page=HexBoard label=Profiles

step: Press to open it.
show: click
until: page=Profiles
then: Load rows come first, then Save rows. Loading a slot replaces the whole setup at once; saving to a slot is immediate.

step: Turn up to the Back arrow and press.
show: ccw 1; click
until: page=HexBoard

## MIDI and MPE {#midi}
start: cw 10; click
begin: Open Settings from the main menu.

The HexBoard sends MIDI whenever you play. In 12 EDO it
sends ordinary notes on **MIDI Channel**. In other tunings it can use **MPE**,
giving each note its own channel and pitch bend so a receiving synth plays the
exact pitch. **MPE Mode** on Auto does this only when the tuning needs it.

The receiving instrument must use the same bend range as **MPE Bend** (48
semitones unless you change it).

step: Turn one click down to MPE Mode.
show: cw 1
until: page=Settings label="MPE Mode"

step: Press to edit it, and turn one click to see the other choices.
show: click; cw 1
until: label="MPE Mode" editing=yes

step: Turn back to Auto and press to finish.
show: ccw 1; click
until: label="MPE Mode" editing=no

## Looking after the board: Advanced {#advanced}
start: cw 10; click
begin: Open Settings from the main menu.

The last row of Settings opens **Advanced**: the firmware version, **Invert
Encoder** (if the knob moves the menu the wrong way), **Storage Status**,
**Reset Defaults** and **Update Firmware**.

To update: connect the board to a computer, choose **Update Firmware**, and
copy the `.uf2` file to the **RPI-RP2** drive that appears. The board restarts
with the new firmware and keeps your sounds, tunings and settings.

step: Turn counterclockwise two clicks, round to Advanced.
show: ccw 2
until: page=Settings label=Advanced

step: Press to open it.
show: click
until: page=Advanced

step: Turn down to Storage Status and press.
show: cw 5; click
until: page="Storage Status"
then: Storage OK means everything saved on the board was read back. Otherwise the rows name what could not be read.

## With HexBoard Sync {#sync}
Everything on this page of the Manual is HexBoard Sync, the companion to the
board. Connect the HexBoard over USB and Sync can:

- make and edit tunings, layouts, scales and colour schemes, and save them to
  the board's lists (**Tunings & Layouts**);
- edit sounds with every control on one screen, import wavetables, and mark
  favourites (**Synth Editor**);
- teach lessons on the keys themselves (**Learn**).

While Sync sends something, the board's screen shows a transfer page and the
menu waits until it is done.
