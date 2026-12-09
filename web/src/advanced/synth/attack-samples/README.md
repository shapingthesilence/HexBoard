# Wavetable attack recordings

The seventeen default attack layers are the WAVs of the *Attack Layers 1*
collection by Matthew Parker (matthewparkermusic.com), made for HexBoard's
default sounds. They are
kept unchanged in `sources/`, with their SHA-256 digests in `sources.json`.

`npm run generate:attack-samples` resamples each WAV to 32 kHz and applies the
import editor's own DC removal, normalization and closing fade. An attack holds
8192 words: a layer of 128 ms or less stays stereo, and a longer one is mixed
to mono (256 ms at most). Generated PCM and provenance live in
`factory-attacks.json`. The source WAVs are kept for reproducible offline
generation; they do not enter the audio firmware or the runtime bundle. Only
one selected clip occupies board SRAM.

The default Wavetable sounds carry their own attacks, as their author imported
them, in the factory pack, `../assets/factory-wavetable-pack.json`.
