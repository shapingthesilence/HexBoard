# Playing controls
summary: The command buttons, and what the screen shows while you play.

## The command buttons {#command-buttons}
The seven buttons down the left side work in three groups, from the top:

- **Three velocity buttons** set how hard notes play. They work like a wheel:
  hold the top button and the value climbs toward its highest, hold the bottom
  one and it falls toward its lowest, hold the middle one and it heads for the
  middle. Holding two neighbours together aims half way between them. Velocity
  stays where you leave it.
- **One toggle button** chooses what the bottom group controls: modulation or
  pitch bend.
- **Three wheel buttons** move the modulation or pitch-bend wheel in the same
  way.

![The seven command buttons: three for velocity, one toggle, three for the wheel](commands.svg)

When a wheel moves, the screen shows its name, value and a meter for about
three seconds.

## Wheel speed and feel {#wheels}
start: cw 10; click
begin: Open Settings from the main menu.

In Settings, **Vel Wheel**, **PB Wheel** and the first **Mod Wheel** row set
how fast each wheel moves while its button is held, from TooSlow to Instant.
**Pitch Bend** and the second **Mod Wheel** row choose what happens when you
let go: **Springy** returns to rest and **Sticky** stays where it is.

step: Turn counterclockwise six clicks, past Back and round to Pitch Bend.
show: ccw 6
until: page=Settings label="Pitch Bend"

step: Press to edit it, and turn one click to Sticky.
show: click; cw 1
until: label="Pitch Bend" editing=yes ~value=Sticky

step: Turn back to Springy and press to finish.
show: ccw 1; click
until: label="Pitch Bend" editing=no

## Note names on the screen {#display-notes}
start: cw 10; click
begin: Open Settings from the main menu.

While you play, the top right corner of the menu shows the note you last
pressed. **DisplayNotes** chooses how: **Label** for note names, **Number**
for the scale step and octave, **MIDI** for the MIDI note number, or **Off**.
If the screen is asleep, playing wakes a larger **Now Playing** display of up
to six held notes; in 12 EDO it names the chord.

step: Turn counterclockwise three clicks, round to DisplayNotes.
show: ccw 3
until: page=Settings label=DisplayNotes

step: Press to edit it, and turn one click.
show: click; cw 1
until: label=DisplayNotes editing=yes

step: Play a key and look at the corner of the screen, then press to keep it.
show: key 65 400; click
until: label=DisplayNotes editing=no

## Turn the menu without the knob {#button-encoder}
With **Button Encoder** switched on in Settings › Advanced, the command
buttons can stand in for turning the knob. Hold the bottom command button and
press the top one to move up, or the second from the top to move down, one row
for each press.
