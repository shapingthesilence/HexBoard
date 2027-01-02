#include "SynthEngine.h"

#include "../engine/AppHost.h"
#include "../menu/MenuAndDisplay.h"
#include "../storage/Settings.h"
#include "SynthAudioInternal.h"

namespace {
EngineLoad loadWavetables() {
  if (wavetableEngineLoaded.load(std::memory_order_relaxed)) return EngineLoad::Loaded;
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
  const EngineLoad loaded = compactSamplerRequestedName()[0] ? loadRequestedCompactSampler() : EngineLoad::Unavailable;
  if (loaded == EngineLoad::Unavailable) loadWavetables();
}

bool useWavetableEngine() {
  if (wavetableEngineLoaded.load(std::memory_order_relaxed)) return true;
  if (loadWavetables() != EngineLoad::Loaded) return false;
  requestCompactSampler("", nullptr);
  markSettingsDirty();
  updateSynthMenuVisibility();
  return true;
}
