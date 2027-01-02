#include "SynthEngine.h"

#include "../engine/AppHost.h"
#include "../menu/MenuAndDisplay.h"
#include "../storage/Settings.h"
#include "SynthAppEngine.h"
#include "SynthAudioInternal.h"

namespace {
EngineLoad loadWavetables() {
  if (wavetableEngineLoaded) return EngineLoad::Loaded;
  if (appRunning()) return EngineLoad::Busy;
  const bool stopped = beginAudioPause();
  if (stopped) {
    unloadSynthEngine();
    loadWavetableEngine();
  }
  if (endAudioPause()) setAudioOutputMuteTarget(false);
  return stopped ? EngineLoad::Loaded : EngineLoad::Busy;
}
}  // namespace

void syncSynthEngineSelection() {
  EngineLoad loaded = EngineLoad::Unavailable;
  if (synthAppRequested()) loaded = loadRequestedSynthApp();
  else if (compactSamplerRequestedName()[0]) loaded = loadRequestedCompactSampler();
  if (loaded == EngineLoad::Unavailable) loadWavetables();
}

bool useWavetableEngine() {
  if (loadWavetables() != EngineLoad::Loaded) return false;
  // It may have been standing in for a sampler sound or an app that could not be loaded.
  if (!synthAppRequested() && !compactSamplerRequestedName()[0]) return true;
  requestCompactSampler("", nullptr);
  requestSynthApp(nullptr);
  markSettingsDirty();
  updateSynthMenuVisibility();
  return true;
}
