#pragma once

#include <cstdint>

// Which engine has the engine region and makes the sound: the wavetable engine,
// the sampler or a synth app. Core 0 only.

// Busy: Core 1 did not stop in time or a full-screen app runs, so nothing changed.
// Unavailable: what was asked for cannot be loaded.
enum class EngineLoad : uint8_t { Loaded, Busy, Unavailable };

// Loads the engine that the current sound asks for. If that engine's instrument is
// not available, the wavetable engine plays instead and the sound keeps asking for
// it, so saving the sound does not lose it.
void syncSynthEngineSelection();
// Makes the wavetable engine the current sound's engine, for choosing a wavetable.
// False if it could not be loaded; nothing may write its memory then.
bool useWavetableEngine();
