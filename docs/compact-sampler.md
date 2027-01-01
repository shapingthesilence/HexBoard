# Classic Sampler

The RP2040 HexBoard has a resident mono sampler alongside the wavetable engine.
Every Classic sound uses the wavetable or the sampler engine. Users make
sampler sounds in HexBoard Sync from SoundFonts (SF2, SF3), DLS files, SFZ
folders and WAV recordings. The [Sync guide](web-app-guide.md#classic-sampler)
describes the screen and how to use it.

## Sounds On The Board

On the board, the loaded sound chooses the engine: a sampler sound plays the
samples stored inside it, and any other sound uses the wavetable engine.
**Save Sound** over another sound, or **Save as new**, copies the playing
samples into that sound; deleting a sampler sound deletes its samples.
Changes briefly mute playback and clear
voices. Keys held through the change require a fresh press. Tuning, layout,
pitch bend, the board arpeggiator, volume and jack/piezo routing remain available.
Sampler envelopes come from the converted samples, unless the sound's `Amp
Env` sets a stage: each set stage replaces that stage in every region when a
note starts (release stays at least 4 ms), and `Smpl` keeps the region's own.
The mod wheel always adds vibrato (`Wheel Amt` sets the depth, `Vib Speed` the
rate, at the wavetable engine's depth); the wavetable LFO, FX envelopes and
other wheel targets do not apply. The shared output drive still applies.

Samples live inside their sound: there are no separate sample files. A sampler
sound can therefore be copied between HexBoards and browsers, exported and shared
as one `.hexsound` file. If a sound's samples cannot be read, the board shows
**Resend sound** and plays the wavetable engine with the sound's wavetable.

The current engine follows the normal settings/profile save policy through the
profile's synth preset or draft; a sampler draft names the sound whose
samples it plays. AutoSave is respected. Sounds are stored immediately and
survive firmware-only updates.

## Capacity And Playback Limits

| Resource | Limit |
| --- | --- |
| Voice slots, including releases | 8 |
| Mono signed PCM16 sample pool | 81,920 bytes / 40,960 frames |
| Recordings per sound | 16 |
| Non-overlapping pitch/velocity regions | 32 |
| Sampler sounds (each holds its samples) | 128 of the 512 sounds; about 90 if every one fills the pool |

Recordings are shared by voices. File size also includes bounded metadata;
the maximum complete file is 84,032 bytes. Earlier development firmware has a
49,152-byte pool. The board reports its size, and Sync converts for the connected
board. Without one it uses the pool of the board connected last, which the browser
remembers, or `compactLimits.pcmBytes` (49,152 bytes), and says which of the two. A
stored sound that is larger raises that to its own size.

A board refuses a sound larger than its pool. The sampler screen converts the
original again when it has it; otherwise it tries to reduce the stored recordings,
and asks for the original file if that would lose too much. A plain copy from the
library is not converted and is refused with a message.

The reader supports forward sustain loops, loop-until-release, one-shots,
amplitude delay/attack/hold/decay/sustain/release, gain, key tracking, velocity
ranges and fractional pitch. Every envelope stage, release included, is a
straight line. Note-off release is at least 4 ms. One-shots ignore
note-off. Release tails share the eight slots and can be stolen with a short fade.
Velocity is fixed for ordinary Classic keys and captured for internal preview /
sequencer notes; it does not imply Advanced pressure or lift sensing.

Playback uses linear interpolation. Source increments span 1/65,536 through 64
frames per output sample; the encoder narrows map bounds if needed. Transposition
changes duration normally. High transpositions can alias. Playback is mono. Tone
filters, pressure response, room reverb, custom modulators, patch response/arp
recall, round robin, choke groups and fixed-key maps are not implemented by this
runtime. A kit is stored as narrow pitch regions. Large-instrument flash streaming
is not implemented.

## Conversion

`web/src/advanced/synth/sampler/classic/` turns any preset or map of recordings
into one HBC1 instrument that fits. It does not refuse a sound for its size or for
its number of layers, recordings or regions. It is used by Classic only; Advanced
keeps `prepare.mjs` and `encode.mjs`.

| File | Owns |
| --- | --- |
| `openFiles.ts` | Opening files and listing their sounds; building a map or a kit from loose WAVs |
| `classicConverter.ts`, `classic.worker.ts` | The worker that holds the open file, and the order of its work |
| `convert.mjs` | The conversion, for pitched sounds, and its result |
| `source.mjs`, `listen.mjs` | Playing the source and measuring loudness, tone and pitch |
| `menu.mjs`, `envelope.mjs`, `audio.mjs` | Candidate recordings with their predicted error and size; envelope fitting; loops and resampling |
| `kit.mjs`, `drumNames.mjs` | Drum kits |
| `changes.mjs` | What was given up, as codes and numbers |
| `shape.mjs` | Whole-sound controls and single-note fixes on a converted sound |
| `board.mjs`, `board.worklet.ts`, `BoardPreview.ts` | The board preview |
| `sourceStore.ts` | Originals kept in the browser |

`convert(source, { pool, keys?, sustain?, drums? })` takes `{ bank, presetId }` or
`{ patch }` and returns `{ bytes, patch, changes, silent, kit, sourceGain }`. The same input
gives the same bytes.

1. The source is played with the SoundFont synthesizer, at velocity 127, or at 100
   when the middle key uses other recordings or settings there: a layer for the very
   hardest hits is not the usual sound. Simultaneous layers, the filter, vibrato and
   stereo are heard as they play.
2. A pitched sound is tried with 1 to 16 recordings. Every stretch of keys has a
   menu of choices (the original recording or the played note, start length, loop
   and sample rate), each with a predicted error and a size. The pool is shared
   where it lowers the error most. More recordings must earn their place.
3. A kit gives the most useful drums their own recording; the others borrow the
   closest one, at the pitch that fits best. Every key with a sound is a drum, also
   beyond the ends of a piano. A source is a kit when its preset or
   map is marked as one, or when it has more than 7 keys and more than half of them
   start a new recording, counting keys 21 to 108. An envelope can shorten a recording but not lengthen it,
   so missing ring counts against borrowing.
4. Level, envelope and release are fitted to the source per region, as the board's
   straight lines. The outermost regions also serve the preset's keys that lie far
   from its recordings. The source is heard for 3.2 s, but a note that goes on for
   longer there does not fade out here either. Where a note does last and the
   source's dies away, the change `outlasts` says so.
5. All sounds get the same loudness: the loudest 300 ms of the middle key at -10 dB,
   or of the loudest drum in a kit, unless a peak would then pass -0.6 dB. Before
   that, a region more than 6 dB louder than the middle one (12 dB in a kit) is
   turned down to that, so that one strong recording does not make the sound quiet.
6. `compact.mjs` writes the file. It is the only HBC1 encoder. It names a sound without
   a name, because the board takes one for a sound without samples.

Highs and times in `changes` are those of notes around middle C, or of the middle drum
of a kit, and `shortened` is the greatest cut. What is said of the original does not
depend on what was kept.

`keys` makes a range count most, `sustain` keeps held notes sounding, and `drums`
lists the keys to keep in a kit; the keys of the others stay silent. A `keys` range
or `drums` list that matches nothing is ignored, and so is `sustain` for a kit.
`silent` is true when the source cannot be heard; the editor then offers no sending.
`sourceGain` is the gain at which a player of the source is as loud as the board
preview, so that the two can be compared.

`importSFZ` renders simultaneous SFZ layers into one recording by default, which
Advanced uses. The Classic worker passes `keepLayers` to get them apart.

The worker converts one sound at a time. The sound on screen goes first, then ticked
ones; a newer request for a waiting sound replaces it. Opening another file starts
another worker and ends the first once the file has been read, so an unreadable
file costs nothing. Do not destroy the SoundFont synthesizer between conversions:
that empties the bank they share.

### Shaping

`shape(applyFixes(patch, fixes), settings)` works on the converted patch, never on a
shaped one, because the controls would add up. Neutral settings leave the bytes as
they are. Tone keeps the loudness, which can take a region's gain up to what Volume
allows and no further. `prepareCompactPatch` then encodes the result. HBC1 cannot give one
recording two tunings, so a pitch fix moves every key that plays the recording while
a level fix moves one region; `keysFixedWith` names the keys. Fix keys are those of
the converted patch, before Octave.

Keep sounding, Main notes and Drums to keep change the conversion instead, and run
it again. They need the original, and are off after Detailed editing.

### Board Preview

`board.mjs` repeats the firmware's integer arithmetic for the reader, envelopes,
voice stealing, gain by voice count, clipping, Drive and Amp Env. It plays Poly
mode at the jack, at full volume with the wheels at rest; mono modes, arpeggiator,
portamento, vibrato and pitch bend during a note are not modelled. Three things
differ on purpose: stopping all notes fades over 512 samples, loading a sound lets
held notes finish on the old one, and releasing a key whose voice was already
taken does not protect an earlier, still ringing note of that key from being taken
too. `board.test.ts` holds levels and checksums taken from the firmware's own
functions. A change to `CompactSamplerCodec.h`, the envelopes, voice allocation or
output stage has to be made in `board.mjs` too, and those values taken again.
Detailed editing still uses `PatchPreview`, which interpolates and limits
differently from the board.

`BoardPreview` asks for an audio context at the board's 40,690 Hz. If the browser
refuses, the worklet converts to the rate it gets.

### Originals In The Browser

After a send, `sourceStore.ts` keeps the source files, the sound's place in them, its
settings and fixes, and a checksum of the samples sent, in the IndexedDB database
`hexboard-sampler-sources`. Each file is stored once, up to 200 MB in all; the file
sent longest ago goes first, with every sound made from it. Failing to store never
fails a send; it removes the entry of the version before, which no longer matches. An
original is reopened only when the board's samples still match the checksum. Otherwise,
or when it could not be read, it stays and the player can still open it. A sound edited in detail reopens with the board's samples as its edited
version. Deleting a sound from the board in Sync deletes its original, unless the
browser's library still holds the sound.

### Known Limits

- Large SFZ sets lose the most. Main notes or a smaller set helps.
- Full General MIDI kits lose detail. Keeping fewer drums helps.
- Long decays settle on a quiet steady tone. Fade away ends them.
- Keys that the preset was not made for play its outermost recordings, far from their
  pitch. They can sound longer or shorter than in the source.
- Releases are straight lines, so they die away differently from most sources. A
  curved release would need new firmware.
- Slow pads and some electric pianos still pump.
- Sources are judged by notes held for 3.2 s. Later changes do not count.
- Some DLS files store a sustain level that the reader takes as silence. Held notes
  then die away; Keep sounding holds them.
- SFZ recordings have to be WAV files.

## Runtime And Ownership

Browser `sampler/compactAudio.mjs` fits recordings that Detailed editing changed
or added. It mixes stereo so that the sides cannot cancel. A sound too large for
the pool first loses data that cannot be reached after a continuous loop, keeping
loop-until-release tails. If that is not enough, it estimates a rate floor from
six times root frequency and 98% spectral energy in significant 2,048-frame
Hann-windowed probes, including the loudest transient. Native rates cap these
floors. Integer loop lengths set exact rate ratios; a bounded search distributes
remaining frames. A final RMS check rejects loss above 1.5 dB. Smaller corrections
stay within 1.5 dB and available peak headroom. When the floors need more than the
pool, it stops with an error instead of making the sound muffled. Converted sounds
already fit and pass through unchanged.

`synth/CompactSampler.cpp` owns preparation, selection, runtime directory and
private readers. Core 0 merges a region's envelope with the sound's overridden
stages when it picks the region for a note; Core 1 copies that envelope when it
starts the reader. Vibrato is refreshed every 32 samples, and each voice's
vibrato step is recomputed only then or when its pitch changes, so eight voices
cost about 2% of the render budget more than without vibrato (911 µs versus
895 µs per 64-sample block, budget 1,572 µs, measured with
`test_synth_performance.py`). `CompactSamplerCodec.h` contains the bounded, host-testable
format validator and sample reader. Recordings fill the [engine region](developer-guide.md#engine-region) from its
start, replacing the wavetable engine's code, tables and samples. Returning to the
wavetable engine brings them back before audio resumes. Settings code must not
write anything there while the sampler plays.
Engine choice is dispatched once per 64-sample buffer. Both engines share the
same inlined output stage, mute ramps, DMA and output caps.

Core 0 validates the complete file and CRCs before replacement. It fades output,
requests a pause, and waits for Core 1 acknowledgement at a completed block
boundary before replacing workspace. DMA is then held idle while content is
loaded and verified again. Preparation can allocate bounded metadata buffers;
rendering performs no allocation or filesystem I/O. Rotary polling continues
while rendering is paused. Voice-freed notifications carry generation identity
so an ended old sample cannot release a newly assigned owner.

A sampler sound's preset file (`/presets/<bucket>/<id>.hsp`) is the header and
HSP v13 record followed by the complete HBC1 instrument; the record CRC covers
only the record and the instrument keeps its own CRCs. The record carries the
instrument's name (empty for wavetable sounds) and the amp envelope override
mask. `CompactSampler.cpp` keeps the requested name and the object id of the
sound file holding the instrument, and loads it from
`syncCompactSamplerSelection()`. Every rewrite of a sound copies its instrument
into the new file before the atomic rename; at most 128 sounds may hold one.
Transfers stream into the existing temporary-file mechanism and are validated
before the sound is stored, so an interrupted or rejected transfer leaves the
stored sound intact. Abandoned transfers use the existing preset-sync timeout
and restore muted output. Loading is read-only. Mount and content failures
retain normal operation and report exact paths/stages; boot never formats or
repairs storage. Invalid boot selections use the wavetable fallback. Settings
version 37 dropped version 36's `SamplerSlot` byte. See
[settings ownership](developer-guide.md#settings-and-persistence) and the
[wire/format contract](preset-sync-sysex.md#classic-compact-sampler).

## Verification Tools

`scripts/compact_sampler.py` installs user-supplied `.hexsound` files with ACK
pacing, plays each one and checks its instrument byte for byte on readback. It requires
`mido` and `python-rtmidi`; `scripts/test_synth_performance.py` additionally needs
`pyserial`. Files and output reports can live outside the repository:

```sh
python3 scripts/compact_sampler.py --install /path/to/Sound.hexsound --output /tmp/install.json
python3 scripts/test_synth_performance.py --output /tmp/sampler-performance.json --max-cpu-percent 90
```

The audio suite identifies sampler runs and exercises the real allocator,
eight voices, releases, retriggers and stealing. Its expression phases sweep
fractional pitch at 100 Hz, combining ±2 semitones and independent ±18-cent
retunes. These phases do not claim unsupported wavetable effects in the sampler.
Pass `--jack` or `--piezo` to choose the output; the suite restores the
previous route afterward. Use a sustained synthetic patch
covering the phrase for full voice coverage;
short one-shots can legitimately end before a peak measurement.

Host codec tests cover malformed metadata, CRCs, loop wrap interpolation,
release tails, extreme reader increments and browser-produced files under
address/undefined-behavior sanitizers. Qualification applies to the actual tested
build, patch and output. Timing tests do not replace physical playing and listening.
Web tests in `sampler/classic/` use generated audio: size limits, repeatable output,
pitch and loop joins, kits, silence, every control, the worker's order, and the board
preview against the firmware's values. `compact.test.ts` covers the encoder's rate
budgets, level retention and stereo cancellation. They measure sound and do not
replace listening: check a piano, strings, a plucked sound, an organ, a kit, a pad and
an SFZ on a Classic, with chords for clipping and sounds compared in level.

In Detailed editing, the shared [tuning and loop analysis
tools](sampler-tuning.md) include precise anchors, reference audition and
converted-loop checks. Planned native expression and effects are described
separately in the [sampler roadmap](sampler-roadmap.md).