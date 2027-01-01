# Shaping the sound
summary: The built-in synth: how notes play, the wavetable, envelopes and movement.

## How notes play: Synth Mode {#synth-mode}
start: cw 7; click
begin: Open Synth from the main menu.

**Synth Mode** decides what the built-in synth does with the keys you hold:

- **Poly** plays chords, up to eight notes at once.
- **MonoRtg** plays one note at a time and starts each one afresh.
- **MonoLeg** plays one note at a time and slides between held notes.
- **MonoArp** and **PolyArp** step through the held notes in rhythm.
- **Off** silences the built-in synth. MIDI still goes out.

step: Turn one click down to Synth Mode.
show: cw 1
until: page=Synth label="Synth Mode"

step: Press to edit it.
show: click
until: label="Synth Mode" editing=yes

step: Turn to another mode and play a few notes.
show: ccw 3
until: label="Synth Mode" editing=yes ~value=MonoLeg

step: Press to keep it.
show: click
until: page=Synth editing=no
then: The page is drawn again with the rows for that mode, and the highlight returns to the top. A mono mode adds Porta below Volume: the time a slide between notes takes.

## Choose a wavetable {#wavetable}
start: cw 7; click
begin: Open Synth from the main menu.

A wavetable sound starts from a **wavetable**: sixteen wave shapes in a row.
The **WT** row shows the one in use and opens the list of wavetables on the
board. **WT Pos** then picks which of the sixteen shapes the sound starts on.

step: Turn down to WT.
show: cw 3
until: page=Synth label=WT

step: Press to open the wavetable list.
show: click
until: page=Wavetables list=yes

step: Turn to another wavetable and press to load it.
show: cw 1; click
until: page=Synth label=WT

step: Turn one click down to WT Pos and press to edit it.
show: cw 1; click
until: label="WT Pos" editing=yes

step: Turn through the shapes while you play, then press to keep one.
show: cw 2; click
until: label="WT Pos" editing=no

## Loudness over time: Amp Env {#amp-env}
start: cw 7; click
begin: Open Synth from the main menu.

The **Amp Env** page shapes each note's loudness. **Attack** is how fast it
fades in, **Hold** how long it stays at full level, **Decay** how fast it then
falls to the **Sustain** level, which lasts while you hold the key, and
**Release** how long it takes to fade once you let go.

step: Turn down to Amp Env.
show: cw 6
until: page=Synth label="Amp Env"

step: Press to open it.
show: click
until: page="Amp Env"

step: Press on Attack to edit it.
show: click
until: label=Attack editing=yes

step: Turn to a longer time and play: notes now fade in.
show: cw 1
until: label=Attack editing=yes

step: Press to keep it.
show: click
until: label=Attack editing=no
then: Too clicky? Raise Attack one step. Notes smearing together? Lower Release.

## Movement: LFO and FX envelopes {#motion}
start: cw 7; click
begin: Open Synth from the main menu.

Three sources can move the sound without your hands. The **LFO** swings back
and forth at a steady speed. **FX Env 1** and **FX Env 2** are extra envelopes
that play once per note. Each has a **Target** (vibrato, pitch, wavetable
position or one of three phase warps) and an **Amount**, which can be negative
to push the other way. Sources aimed at the same target add together.

step: Turn down to LFO.
show: cw 9
until: page=Synth label=LFO

step: Press to open it.
show: click
until: page=LFO

step: Press on Target to edit it.
show: click
until: label=Target editing=yes

step: Turn to another target, hold a note and listen, then press to keep it.
show: cw 1; click
until: label=Target editing=no
then: Off disconnects a source without losing its other settings.

## The arpeggiator {#arp}
start: cw 7; click
begin: Open Synth from the main menu.

In **MonoArp** and **PolyArp** the synth steps through the notes you hold, in
time with **Tempo**. Three rows appear for it: **Arp Speed** (the note value of
each step), **Arp Dir** (the order) and **Arp Length %** (how much of each step
the note sounds).

step: Turn to Synth Mode and press to edit it.
show: cw 1; click
until: label="Synth Mode" editing=yes

step: Turn to MonoArp and press to keep it.
show: ccw 2; click
until: page=Synth editing=no

step: Turn down to Arp Speed, hold a chord and listen.
show: cw 3
until: page=Synth label="Arp Speed"
then: The metronome (Metronome, further down this page) shares the same Tempo.

## Tempo and the metronome {#tempo}
start: cw 7; click
begin: Open Synth from the main menu.

**Tempo** is in beats per minute. **Metronome** can
**Beep** through the synth, pulse the key lights (**Bright**) or flash the
command buttons (**Side Btns**). **Time Sig** sets which beat is accented.

step: Turn down to Metronome.
show: cw 14
until: page=Synth label=Metronome

step: Press to edit it, and turn one click to Beep.
show: click; cw 1
until: label=Metronome editing=yes ~value=Beep

step: Turn back to Off and press to finish.
show: ccw 1; click
until: label=Metronome editing=no
