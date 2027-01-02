# First steps
summary: Play, and find your way around the menu with the knob.

## Meet your HexBoard {#meet}
The HexBoard has four things you use all the time:

- **The keys.** 133 hexagonal keys, each lit in its own colour. What a key
  plays depends on the tuning, layout and scale you choose.
- **The screen** at the top left, which shows the menu.
- **The knob**, just below the screen. Turn it to move through the menu and
  press it to choose.
- **The command buttons**: seven hexagonal buttons in a staggered column down
  the left side, below the knob. They set how hard notes play and bend or
  modulate them; they play no notes themselves.

![The board from above: the keys, and left of them the screen, the knob below it and the seven command buttons](board.svg)

When the board starts, its lights run a rainbow and the screen then shows the
**main menu**. Just play: every key sounds on the built-in synth and is sent as MIDI.

## Move through the menu {#move}
The highlighted row is the one the knob acts on. Turn the knob **clockwise** to
move the highlight down and **counterclockwise** to move it up, one row for
each click you feel.

step: Turn the knob one click clockwise, to Layout.
show: cw 1
until: page=HexBoard label=Layout
hint: Turn slowly: each click you feel is one row.

step: Turn two more clicks, to Sound.
show: cw 2
until: page=HexBoard label=Sound

step: Turn counterclockwise, back up to Tuning.
show: ccw 3
until: page=HexBoard label=Tuning
then: Past the last row the highlight comes round to the first, and past the first to the last.

## Open a page and come back {#pages}
A row with an arrow at its right edge opens another page. Press the knob to
open it. Every page below the main menu starts with a **Back** row, a small
arrow pointing left at the top: highlight it and press to return.

step: Turn to Lights & Colors.
show: cw 5
until: page=HexBoard label="Lights & Colors"

step: Press the knob to open it.
show: click
until: page="Lights & Colors"
hint: Press straight down and let go. The press counts when you let go.

step: Turn counterclockwise once, up to the Back arrow.
show: ccw 1
until: page="Lights & Colors" back=yes

step: Press to go back to the main menu.
show: click
until: page=HexBoard

## Change a value {#values}
start: cw 5; click
begin: Open Lights & Colors from the main menu.

A row with a value on the right changes in place. Press the knob to start
editing: the highlight shrinks to the value. Turn to try other values, which
take effect as you turn so you can see or hear them, and press again to keep
the one showing.

step: Turn to Brightness.
show: cw 1
until: page="Lights & Colors" label=Brightness editing=no

step: Press to edit it.
show: click
until: label=Brightness editing=yes

step: Turn one click either way and watch the keys.
show: cw 1
until: label=Brightness editing=yes
hint: At the end of the list of values the knob only goes the other way.

step: Set it where you like it, then press to keep it.
show: ccw 1; click
until: label=Brightness editing=no
then: With Auto-Save on, the board saves about ten seconds after your last change, once you have stopped playing for a moment.

## Switch something on and off {#switches}
start: cw 10; click
begin: Open Settings from the main menu (its last row).

A row with a small box is simply on or off: the box is ticked when it is on.
One press flips it, with no editing step.

step: Turn counterclockwise four clicks, past Back and round to ColorByKey.
show: ccw 4
until: page=Settings label=ColorByKey

step: Press to switch it off (or on, if it was off).
show: click
until: label=ColorByKey ~value=Off

step: Press again to switch it back.
show: click
until: label=ColorByKey ~value=On

## If a note gets stuck {#panic}
Hold the knob down for about **two seconds**. The HexBoard stops every note it
is playing and sending, on the built-in synth and over MIDI. This is the
fastest way out of a stuck note or a confused receiving instrument.

Nothing else changes: the menu stays where it was, and letting go after a
panic stop does not count as a press.

## When the screen goes dark {#sleep}
The screen switches itself off about 30 seconds after you last used the knob,
to spare the display. The board keeps playing. Turn or press the knob to wake
it; that turn or press also does what it normally does, so waking with a turn
moves the highlight one row.

Playing a note while the screen is asleep can bring up a large **Now Playing**
display of the notes you are holding. See *Note names on the screen* in
Playing controls.
