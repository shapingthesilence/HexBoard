# How Dynamic JI works

In an equal tuning such as 12 EDO every interval is a compromise: a major
third is a little wide, a fifth a little narrow. The beating you hear in a
held chord comes from those small errors. **Just intonation** (JI) tunes
intervals to simple whole-number ratios, such as 5:4 for a major third, which
do not beat. The catch is that a keyboard tuned justly in one key is out of
tune in the others.

**Dynamic JI** keeps the keyboard as it is and adjusts notes as you play them.

## What it does

- The note you have held longest is the **anchor**.
- Each note you add while the anchor sounds is moved to a simple ratio against
  it, if one lies within a quarter of a step of the tuning. If none is that
  close, it takes the nearest ratio from a denser set of fifth-based ratios,
  so it is still in a pure relationship with the anchor.
- When you release the anchor, the notes still held keep the adjustment they
  have.

A melody played one note at a time is not changed. Chords and held notes are.

## JI Table

**JI Table** (in Tuning › Intonation, once Dynamic JI is on) sets the largest
prime number the ratios may use, from **3Limit** to **41Limit**. 3Limit allows
only ratios built from fifths and octaves. 5Limit adds pure thirds, the
classic choice for major and minor chords. 7Limit adds the flat seventh of
barbershop harmony, and higher limits add subtler intervals. A lower limit
gives fewer, more familiar adjustments; a higher one gives more choices.

## With BPM Sync

**BPM Sync** is a separate setting on the same page: it retunes notes to a
grid set by the sound's Tempo multiplied by **BPM Mult**. With both switched
on, new notes inherit the anchor's BPM correction.

## Over MIDI

The built-in synth plays the adjusted pitches exactly. With MPE active, the
board sends the closest MIDI note and the rest as that note's pitch bend, so
the receiving instrument needs MPE and the same bend range as **MPE Bend** in
Settings.
