# Lights and colours
summary: What the key colours mean, how bright they are and how they move.

## What the colours show: Color Mode {#color-mode}
start: cw 5; click
begin: Open Lights & Colors from the main menu.

**Color Mode** decides what a key's colour tells you. **Rainbow** gives every
note of the tuning its own hue. **Fifths** colours notes by their place in the
chain of fifths, so notes a fifth apart are neighbours in colour. **Piano** and
**Alt Piano** set naturals and accidentals apart like a piano's white and black
keys. **Diatonic** shows the seven natural notes in white, sharps in warm
colours and flats in cool ones. **Alt** colours each note by the interval it
makes with the key note. **Custom** shows a colour scheme made in HexBoard
Sync.

step: Press on Color Mode to edit it.
show: click
until: page="Lights & Colors" label="Color Mode" editing=yes

step: Turn through the modes and watch the keys.
show: cw 1
until: label="Color Mode" editing=yes

step: Go back to the one you want and press to keep it.
show: ccw 1; click
until: label="Color Mode" editing=no

## Brightness and power {#brightness}
start: cw 5; click
begin: Open Lights & Colors from the main menu.

**Brightness** sets the level of every light. **LED Limit** caps the current
the lights may draw: when a bright setting would take more, the board dims all
the keys together instead of overloading the USB supply. Leave it at 1.5 A
unless your supply is weaker; Off removes the cap and can make the board
restart at very bright settings.

step: Turn down two clicks to LED Limit.
show: cw 2
until: page="Lights & Colors" label="LED Limit"

step: Press to edit it, and turn one click lower.
show: click; ccw 1
until: label="LED Limit" editing=yes

step: Turn back and press to finish.
show: cw 1; click
until: label="LED Limit" editing=no

## Lights that follow your playing: Animation {#animation}
start: cw 5; click
begin: Open Lights & Colors from the main menu.

**Animation** is what the lights do when you play. **Button** lights the key
you press. **By Note** also lights every other key with the same pitch, and
**Octave** every key with the same note in any octave. **Star**, **Splash**,
**Orbit** and **Beams** send light out from the key. **MIDI In** lights the
keys for notes arriving over MIDI.

step: Turn down to Animation.
show: cw 3
until: page="Lights & Colors" label=Animation

step: Press to edit it, and turn one click.
show: click; cw 1
until: label=Animation editing=yes

step: Play a key to see it, then press to keep it.
show: key 65 400; click
until: label=Animation editing=no

## Resting and dimmed keys {#rest-dim}
Two more rows set levels relative to Brightness. **Rest Bright** is the level
of keys in the scale while you are not touching them. **Dim Bright** is the
level of keys outside the scale. Lower Rest Bright to make the keys you press
stand out; lower Dim Bright to make the scale stand out.
