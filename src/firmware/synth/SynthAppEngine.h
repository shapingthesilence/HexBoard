#pragma once

#include <atomic>
#include <cstdint>

#include "../engine/AppInterface.h"
#include "../storage/PersistentDataModels.h"
#include "SynthEngine.h"

// Plays notes with a synth app: an app in the engine region that makes the sound of
// each voice. The firmware keeps the notes, envelope, glide, vibrato and mix. The app
// is loaded by engine/AppHost.cpp. Core 0 only, except synthAppActive().

// The loaded app's functions and settings, which are in the region, or nullptr.
extern std::atomic<const HbSynth*> playingSynthApp;
__attribute__((always_inline)) inline bool synthAppActive() {
  return playingSynthApp.load(std::memory_order_acquire) != nullptr;
}

// The current sound's app and its settings. An empty name means the sound uses
// another engine. Sounds set it; syncSynthEngineSelection() loads it. It is kept
// when the app cannot be loaded, so saving the sound does not lose it.
const SynthAppReference& requestedSynthApp();
inline bool synthAppRequested() { return requestedSynthApp().name[0] != '\0'; }
void requestSynthApp(const SynthAppReference* app);  // nullptr for none
// Whether a sound with this app and these settings would be the same as the current one.
bool requestedSynthAppIs(const SynthAppReference& app);
// Leaves the current sound's app unloaded until a sound is chosen, after it crashed.
void holdSynthApp();
// Loads the requested app if it is installed and was approved on the board.
EngineLoad loadRequestedSynthApp();

// The loaded app's settings. There are none unless it is the current sound's app.
uint8_t synthAppParameterCount();
const HbParameter& synthAppParameter(uint8_t index);
uint8_t synthAppValue(uint8_t index);
void setSynthAppValue(uint8_t index, uint8_t value);

// For the loader, inside an audio pause.
bool synthAppHeld();
// What the app reads. Takes the requested sound's settings, or the app's own first
// ones where the sound has none.
const volatile uint8_t* prepareSynthAppValues(const HbSynth& app);
void startSynthAppEngine(const HbSynth& app);
void stopSynthAppEngine();
// Core 0, in every pass of the main loop: whether the app has kept Core 1 for a second.
bool synthAppHangs(uint32_t nowMicros);
