# How A Note Plays

What happens between a finger and a sound, and where to find each step. Paths are in
`src/firmware/`.

The board's chip has two processors, called cores. **Core 0** does everything except
sound: keys, menu, MIDI, lights, saving. **Core 1** only calculates sound. That is why a
slow screen or a busy USB port does not make the sound crackle.

## On Core 0

`loop()` in `app/Runtime.cpp` runs these in order, again and again. Nothing in it may
wait, because a wait anywhere delays every key.

1. **Scan.** `readHexes()` (`hardware/GridScanRotary.cpp`) reads all keys. Each has an
   entry in `h[]`, its `buttonDef` (`hardware/GridState.h`): whether it is pressed, its
   note, frequency, MIDI channel and colors.
2. **Dispatch.** The same function looks for keys that changed and sends each press to
   whoever owns it: delegated control, a command button, the sequencer, a chord button,
   or a plain note.
3. **MIDI.** `tryMIDInoteOn()` (`midi/NoteDispatch.cpp`) picks a channel, sends the pitch
   bend that tunes the note, then the note.
4. **Synth.** `trySynthNoteOn()` (`synth/SynthVoiceAllocation.cpp`) finds one of the
   eight voices, or takes the oldest. `setSynthFreq()` sets its pitch and
   `beginEnvelopeAttack()` tells Core 1 to start it.
5. **Lights.** `lightUpLEDs()` (`hardware/LedRender.cpp`) draws every key's color for
   its current state.

The note and frequency in `h[]` were worked out earlier. Changing the tuning, layout,
key or scale recalculates them for all keys; `model/PitchAssignment.h` lists which
function to call after which change.

## On Core 1

`serviceAudioDmaBuffers()` (`synth/SynthAudioTransport.cpp`) keeps two blocks of 64
samples filled. Hardware plays one while the other is calculated, at 40,690 samples a
second. A block must be ready in 1,572 microseconds or there is a gap in the sound.

For each sample, `renderAudioOutputLevels()` (`synth/SynthAudio.cpp`) goes through the
voices:

1. Every 32 samples, take the latest command from Core 0 (start, release, reset), move
   the envelopes on, and work out what the wheel, LFO and effect envelopes do now
   (`synth/SynthModulationCache.cpp`).
2. Step the voice's **phase**, its position in one cycle of the wave. A higher note takes
   larger steps.
3. Bend the phase for the Fold, Duty and Poly warp effects, and read the wavetable there.
4. Multiply by the envelope, and add the voice to the mix.

`finishSynthMix()` then applies drive and volume and prepares the jack or buzzer level.
A sampler sound takes the other path, `renderCompactSamplerMix()`
(`synth/CompactSampler.cpp`), with the same voices and envelopes, and so does the sound of
a [synth app](apps.md#synth-apps) (`synth/SynthAppEngine.cpp`).

## Three Rules That Look Strange

**Code that runs for every note or sample is marked `RAM_FUNC` or `WAVE_FUNC`.** Reading
from flash is very slow on this board. Those marks keep the code in RAM. A `switch` or a
constant table can end up in flash without looking like it, so the build checks the
renderer.

**The cores never wait for each other.** Core 0 writes a command, then a number that says
a new one is there; Core 1 looks at the number. `SynthAudioInternal.h` has a table of
which core may write what. A mistake here sounds like a stuck or missing note once an
hour, so check that table before adding a shared variable.

**Much of the math uses whole numbers.** The chip has no hardware for decimals. A name
ending in `Q8` holds the value times 256, `Q4` times 16.

## Changing The Sound

| To change | Open |
| --- | --- |
| How voices are chosen, mono, arpeggio | `synth/SynthVoiceAllocation.cpp` |
| Envelope shape and times | `synth/SynthEnvelopes.cpp` |
| Wheel, LFO, effect envelopes, warps | `synth/SynthModulationCache.cpp` |
| Wavetables and pitch | `synth/SynthOscillatorBank.cpp` |
| Mixing, drive, volume, metronome | `synth/SynthAudio.cpp` |
| Output, pausing the sound | `synth/SynthAudioTransport.cpp` |
| A new waveform | No code: add a `.hexwav` to `factory-library/wavetables/`, or import one in HexBoard Sync |

Measure after any change to the renderer: `python3 scripts/test_synth_performance.py`
plays the heaviest sounds on a connected board and reports the time left. See
[Automated synth DSP workload](developer-guide.md#automated-synth-dsp-workload).
