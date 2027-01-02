# Reference

## HexBoard
The main menu: what the board shows when it starts, and where every other page
is reached from. Its first four rows show what is chosen and open the list to
change it.

- Tuning: The tuning in use. Opens the Tuning list.
- Layout: The layout in use. Opens the Layout list for the chosen tuning.
- Scale: The scale in use. Opens the Scales list, which also holds Key and Scale Lock.
- Sound: The sound loaded in the built-in synth, with a star when it has been changed since it was loaded or saved. Opens the Sounds list.
- Buzzer: Sends the built-in synth to the buzzer instead of the headphone jack. On a board without a jack, off silences the synth. Kept with the profile, not the sound.
- Lights & Colors: Opens the page for key colours, brightness and animation.
- Transpose: Shifts every key up or down by steps of the tuning, without moving the layout.
- Synth: Opens the built-in synth's settings.
- Profiles: Opens Auto-Save and the nine saved setups.
- Apps: Opens the list of apps: games and other small programs, and synths that make your sound another way.
- Settings: Opens MIDI, wheel and display settings, and Advanced.

## List: Tuning
The tunings on the board: the supplied ones in their own order, then yours,
which Sync can put in folders. Rest on a row to play that tuning before
choosing it (hollow diamond); press to choose it. The solid diamond marks the
chosen tuning. Choosing a tuning loads its first layout and scale and its own
key.
more: dynamic-ji

- Intonation: Shows the just-intonation mode (Fixed, Dyn JI, BPM JI or Dyn+BPM) and opens its settings, which apply to every tuning.

## List: Intonation
Retuning as you play, for every tuning. These belong to the profile and stay
as they are when you choose another tuning. With BPM Sync on, the page also
shows **Sound Tempo**, the tempo of the loaded sound, which is changed on the
Synth page.
more: dynamic-ji

- Dynamic JI: Tunes each new note to a pure interval with the note you have held longest.
- JI Table: The largest prime the pure intervals may use, from 3Limit to 41Limit. Shown while Dynamic JI is on.
- BPM Sync: Retunes notes to a grid set by the sound's Tempo and BPM Mult.
- BPM Mult: Multiplies the tempo used by BPM Sync. Shown while BPM Sync is on.

## List: Layout
The layouts that belong to the chosen tuning. Rest on a row to try it; press
to choose it. Trying a layout keeps the screen the way it is turned; choosing
it applies the layout's own rotation.

- Orientation: Shows Normal, Rotated, Flipped or Rot+Flp and opens the rotation and flip settings.

## List: Orientation
Adjustments to the layout you are playing. The profile keeps them; choosing a
layout or tuning loads that layout as it was made.

- Layout Rot: Turns the musical directions in steps of 60 degrees.
- Device Rot: Turns the screen and the grid in quarter turns, for holding the board another way round. Each key keeps its pitch.
- Flip L/R: Mirrors the layout left to right around the middle key.
- Flip U/D: Mirrors the layout top to bottom.

## List: Scales
Key and Scale Lock, then the scales that belong to the chosen tuning. Rest on
a scale to try it; press to choose it. **All Notes** includes every note.

- Key: The note the scale starts from. Press, turn, and press again. It moves the scale without retuning anything.
- Scale Lock: Silences the keys outside the scale and switches their lights off.

## List: Sounds
The sounds of the built-in synth, in folders. Rest on a sound to play it
(headphones); press to load it. The diamond marks the loaded sound. **Blank**
loads a plain starting sound. Opened from the main menu, loading returns
there; opened from Synth, it returns to Synth.

- Favorites: The sounds marked as favourites in HexBoard Sync, from every folder.

## List: Favorites
Up to 32 favourite sounds from every folder. Rest to try, press to load. Back
returns to the folders.

## List: Save Sound
Where to keep the sound you are playing. **New Sound** saves a new sound in the
folder you are looking at; pressing on an existing sound replaces it. A folder
holds up to 32 sounds and the board up to 512.

## List: Wavetables
The wavetables on the board. The diamond marks the one in use; press to load
the highlighted one. **Basic Shapes** is built in and always present. Import
more with HexBoard Sync.

## List: Apps
Small programs that take over part of the HexBoard. Press one to start it.
The first row opens the **Sequencer**, which has its own pages below.
**Echo**, a memory game, is built in; add others with HexBoard Sync. The first
time you pick an app that Sync added, press again to agree to run it.

A game uses the whole HexBoard. To leave it, hold the knob in for about a second
and a half: your sound and settings return.

A synth app plays your notes instead of the wavetable synth, and everything else
works as before. Starting one opens Synth, where the **App** row holds its own
settings. Save Sound keeps them, and from then on it is a sound like any other:
to stop using the app, load another sound. The diamond marks the app in use.

- Sequencer: Opens the 32-step sequencer. Its diamond shows that it is open.

## Sequencer
A 32-step sequencer that plays the built-in synth or sends MIDI, in your own
tuning. The first eight keys of the top four rows are the steps and the lower
keys play notes. Press a step, then play the notes it should hold. The key at
the top right starts and stops. The open sequence's name is at the top.

- Keyboard: Leaves the sequencer. Changes you have not saved stay until you switch the board off.
- File Management: Opens the page for saving and loading sequences.
- Playback Settings: Opens speed, length, direction and where the notes go.
- Seq Lights: Opens the colours of the steps.

## File Management
Sequences are files on the board, in folders if you like.

- New: Starts an empty sequence.
- Save: Saves over the file you loaded, or asks for a place and a name the first time.
- Save New: Saves as a new file and leaves the old one as it was.
- Load: Opens the list of saved sequences.
- Revert: Goes back to the last saved version, losing the changes since.
- Create Folder: Asks where, and for a name.
- Rename/Delete: Opens the list for renaming or deleting a file or folder.
- USB Backup: Opens the page for copying sequences to a computer and back.

## List: Save Sequence | List: Load Sequence | List: Create Folder | List: Rename/Delete
The folders and sequences on the board. Press a folder to open it. In Save and
Create Folder the first row puts it in the folder you are looking at. Deleting
always asks first, and deleting a folder deletes everything in it.

## USB Backup
Copies sequences between the board and the HexBoard Backup program on a
computer. Keep this page open meanwhile: the keys are off, and leaving ends the
session, after asking. During a session the last row is **Stop Session**.

- USB Backup Off: Whether a session is running.
- Host tool idle: What the computer is doing.
- Start Session: Stops playback and waits for the computer.

## Playback Settings
How the sequence runs and what plays it.

- Steps: How many of the 32 steps play. Saved with the sequence, like the next three.
- Direction: Forward, Backward, Ping-Pong, Random, Brownian (always to a step beside it) or Drunk (beside it, or the same again).
- Tempo: Beats per minute.
- Play Type: Where the notes go: OB Synth, the built-in synth, or MIDI.
- MIDI Sync: Opens the page for running in time with other gear.
- Tap Preview: On plays a step's notes when you select it.
- Monophonic: On keeps one note in each step: a new one replaces it.

## MIDI Sync
Running in time with other gear. The two Send rows work with the Internal clock.

- Clock Source: Internal uses Tempo. External MIDI follows the clock that comes in.
- Send Clock: On sends MIDI clock while the sequencer plays.
- Send Transport: On sends Start and Stop as well.

## Seq Lights
How the steps are lit. The keys you play notes on keep the colours of Lights &
Colors.

- Accent Every: Makes every second to eighth step brighter, counted from step 1, or Off.
- Step Color: Note gives a step the colour of its note. Regular gives every step the Step Hue.
- Step Hue: The colour for Regular.

## Lights & Colors
How the keys are lit.

- Color Mode: What a key's colour shows: Rainbow, Diatonic, Alt, Fifths, Piano, Alt Piano, Filament or Custom.
- Brightness: The level of every light, from Off upward. The lowest levels suit a dark room; some colours become very dark there.
- LED Limit: The most current the lights may draw. Above it the board dims all keys together. Off removes the cap and can make the board restart at very bright settings.
- Animation: What the lights do when you play: Off, Button, Octave, By Note, Star, Splash, Orbit, Beams, their reversed forms, or MIDI In.
- Rest Bright: The level of keys in the scale while they are not being played.
- Dim Bright: The level of keys outside the scale.

## Synth
The built-in synth. Rows come and go with Synth Mode, and a sampler sound
replaces the wavetable rows with the name of its samples. The sound of a synth app
replaces them with **App** and the app's name, which opens the app's own settings.

- Buzzer: The same switch as on the main menu: the buzzer instead of the headphone jack.
- Synth Mode: Off, MonoRtg (one note, restarted each time), MonoLeg (one note, sliding), MonoArp and PolyArp (arpeggios) or Poly (chords, up to eight notes).
- Volume: The loudest the output may be, 25% to 100%. The jack and the buzzer each remember their own.
- Arp Speed: The note value of each arpeggio step. Shown in the two arp modes.
- Arp Dir: The order of the arpeggio: Up, Down, UpDown, DownUp, Played, RevPlay or Random. Shown in the two arp modes.
- Arp Length %: How much of each step the note sounds; 100 holds to the next step. Shown in the two arp modes.
- Porta: The time a slide between notes takes, 0 ms to 4 s. Shown in the two mono modes.
- WT: The wavetable in use. Opens the Wavetables list.
- WT Pos: Which of the wavetable's sixteen shapes the sound starts on.
- Drive: Saturation after the voices are mixed: Off, Warm, Edge or Dirty.
- Amp Env: Opens the loudness envelope.
- FX Env 1: Opens the first modulation envelope.
- FX Env 2: Opens the second modulation envelope.
- LFO: Opens the repeating modulation source.
- Wheel FX: What the modulation wheel does to the built-in synth: vibrato, pitch, wavetable position, a phase warp, or one stage of the loudness envelope.
- Wheel Amt: How strongly the wheel does it, -100% to +100%.
- Vib Speed: The speed of vibrato, 1 Hz to 12 Hz, or Noise for an uneven vibrato.
- Tempo: Beats per minute, for the arpeggiator and the metronome.
- Metronome: Off, Beep (through the synth), Bright (pulsing the key lights) or Side Btns (flashing the command buttons).
- Time Sig: The metronome's beats per bar; the first is accented.
- Sound: The loaded sound. Opens the Sounds list and returns here.
- Save Sound: Opens the list for saving the sound you are playing.

## Amp Env
The loudness of each note over time. Times run from 0 ms to 4 s. With a
sampler sound every row starts at **Smpl**, the samples' own envelope.

- Attack: How fast a note fades in.
- Hold: How long it stays at full level before falling.
- Decay: How fast it falls to the Sustain level.
- Sustain: The level it keeps while the key is held.
- Release: How long it takes to fade after the key is let go.

## FX Env 1 | FX Env 2
A second and third envelope, each played once per note, that move something
other than loudness. With all times at 0 ms and Sustain at 0% an envelope does
nothing.

- Target: What the envelope moves: Off, Vibrato, Pitch, WT Pos, FoldWrp, DutyWrp or PolyWrp.
- Amount: How far, -100% to +100%. Negative pushes the other way.
- Attack: How fast the envelope rises.
- Hold: How long it stays at its peak.
- Decay: How fast it falls to the Sustain level.
- Sustain: The level it keeps while the key is held.
- Release: How long it takes to fall away after the key is let go.

## LFO
A source that swings back and forth without stopping.

- Target: What it moves: Off, Vibrato, Pitch, WT Pos, FoldWrp, DutyWrp or PolyWrp.
- Amount: How far, -100% to +100%, with fine steps near Off.
- Wave: The shape of the swing: Sine, Triangl, Saw, Square, Noise (stepped random) or Smooth (gliding random).
- Speed: 0.05 Hz to 20 Hz.

## Profiles
Nine saved setups of the whole board. Boot/Auto-Save is the one the board
starts with. Loading replaces the current setup at once; saving is immediate
and mutes the synth for an instant.

- Auto-Save: Saves changes to Boot/Auto-Save by itself, about ten seconds after the last change and once you have stopped playing for a moment.
- Load Boot/Auto-Save: Returns to the setup last saved for startup.
- Load Slot 1: Loads the setup saved in slot 1.
- Load Slot 2: Loads the setup saved in slot 2.
- Load Slot 3: Loads the setup saved in slot 3.
- Load Slot 4: Loads the setup saved in slot 4.
- Load Slot 5: Loads the setup saved in slot 5.
- Load Slot 6: Loads the setup saved in slot 6.
- Load Slot 7: Loads the setup saved in slot 7.
- Load Slot 8: Loads the setup saved in slot 8.
- Save Boot/Auto-Save: Saves the current setup as the one the board starts with, now.
- Save Slot 1: Saves the current setup in slot 1.
- Save Slot 2: Saves the current setup in slot 2.
- Save Slot 3: Saves the current setup in slot 3.
- Save Slot 4: Saves the current setup in slot 4.
- Save Slot 5: Saves the current setup in slot 5.
- Save Slot 6: Saves the current setup in slot 6.
- Save Slot 7: Saves the current setup in slot 7.
- Save Slot 8: Saves the current setup in slot 8.

## Settings
How the board talks to other instruments, how the wheels feel, and what the
screen shows while you play.

- MIDI Channel: The channel notes go out on when MPE is not in use.
- MPE Mode: Auto uses MPE only when the tuning needs it; Disable never does; Force always does.
- MPE Bend: The pitch-bend range MPE notes assume, in semitones. The receiving instrument must match it.
- MPE Low Ch: The lowest channel MPE notes use.
- MPE High Ch: The highest channel MPE notes use.
- MPE Low Priority: Gives each new MPE note the lowest free channel. Off reuses the channel released longest ago, so a fading note keeps its pitch; leave it off unless a receiver needs the other.
- Extra MPE: Also sends per-note pressure and controller 74 with each MPE note. Leave it off unless the receiving instrument uses them.
- CC 74 Value: The value sent for controller 74 (timbre) when Extra MPE is on.
- RolandMT32: Sends a program change choosing an MT-32 instrument on the receiving device.
- GeneralMidi: Sends a program change choosing a General MIDI instrument on the receiving device.
- Vel Wheel: How fast the velocity buttons move their value, from TooSlow to Instant.
- PB Wheel: How fast the pitch-bend buttons move their value.
- Mod Wheel: This label appears twice. The first, after PB Wheel, is how fast the modulation buttons move their value. The second, after Pitch Bend, chooses Springy (returns to rest when released) or Sticky (stays) for the modulation wheel.
- Pitch Bend: Springy (returns to rest when released) or Sticky (stays) for the pitch-bend wheel.
- ColorByKey: Makes the key colours start from the chosen key instead of from C.
- DisplayNotes: What the screen shows for played notes: Off, Label (note names), Number (scale step and octave) or MIDI (note number).
- Advanced: Opens maintenance settings.

## Advanced
Maintenance and system settings.

- Firmware 2.0: The firmware version.
- Hardware: The board revision the firmware detected.
- Invert Encoder: Reverses which way the knob moves the menu.
- Button Encoder: Lets the command buttons turn the menu: hold the bottom one, then press the top one for up or the second for down.
- Boot Anim: The rainbow the lights run at startup. Off starts fastest.
- Storage Status: Opens the report of what the board could read from its storage at startup.
- Reset Defaults: Returns every setting to the factory default.
- Update Firmware: Restarts the board as an RPI-RP2 drive; copy a .uf2 file to it to install firmware.
- Serial Debug: Opens diagnostic output settings, for support.
- LED Test: Lights every key red, green, blue or white while the row is being edited.
- Color Dither: Shows in-between brightness levels by flickering faster than the eye. Can show at very low brightness.
- Frame Coarse us: The dithered frame period in steps of 100 microseconds. Shown while Color Dither is on.
- Frame Fine us: The same period in steps of 4 microseconds. Shown while Color Dither is on.

## Storage Status
What the board found when it read its storage at startup. Each row names
something that could not be read; the board uses a safe default in its place.

- Storage OK: Everything was read.

## Serial Debug
Diagnostic messages over USB, for development and support. Leave it off unless
you are asked to switch it on. It is off again after a restart.

- Enabled: Switches diagnostic output on.
- General Log: Messages about what the firmware is doing.
- Min Heap: The least free memory seen.
- Audio Stats: How much time audio rendering takes.
