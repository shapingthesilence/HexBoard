# Wavetable attack recordings

The seventeen default attack layers are the WAVs of the *Attack Layers 1*
collection by Matthew Parker (matthewparkermusic.com), made for HexBoard's
default sounds. They are
kept unchanged in `sources/`, with their SHA-256 digests in `sources.json`.

`npm run generate:attack-samples` resamples each WAV to 32 kHz and applies the
import editor's own DC removal, normalization and closing fade. An attack holds
8192 words: a layer of 128 ms or less stays stereo, and a longer one is mixed
to mono (256 ms at most). A layer marked `stereoStart` in `sources.json`
also gets its first 128 ms in stereo ("Bread stereo" and so on), because the
default sounds play those parts in stereo. Generated PCM and provenance live in
`factory-attacks.json`. The source WAVs are kept for reproducible offline
generation; they do not enter the audio firmware or the runtime bundle. Only
one selected clip occupies board SRAM.

The default Wavetable sounds play these recordings with Start/Length/Fade/Gain
settings (the one-off `node scripts/convert-factory-pack.mjs` moved them
from the clips their author imported, which the pack still carries so copies
of the earlier defaults play).
