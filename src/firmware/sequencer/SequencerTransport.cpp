#include "SequencerTransport.h"

#include "SequencerManagedNotes.h"
#include "SequencerMemory.h"
#include "SequencerMidi.h"
#include "SequencerPlaybackSettings.h"
#include "SequencerState.h"
#include "../app/DiagnosticsTiming.h"

namespace sequencer {
namespace {

constexpr byte kPlaybackGroupCount = 16;
constexpr byte kMidiClocksPerStep = 6;

struct PlaybackExternalClockState {
  bool pendingGateSync = false;
  bool pendingTieBoundary = false;
  uint16_t gatePercent = kDefaultGatePercent;
  uint64_t startedAt = 0;
};

struct PlaybackGroup {
  bool active = false;
  int16_t pitchSteps[kMaxNotesPerStep] = {};
  byte noteCount = 0;
  int8_t sourceStep = kNoSelectedStep;
  PlaybackExternalClockState externalClock = {};
  uint64_t noteOffAt = 0;
};

struct ExternalClockState {
  byte pulseCount = 0;
  uint64_t lastPulseAt = 0;
  uint64_t stepDuration = 0;
  uint64_t pulseMicrosAccum = 0;
  byte pulseIntervalCount = 0;
};

struct Data {
  bool running = false;
  int8_t playingStep = kNoSelectedStep;
  int8_t pingPongDelta = 1;
  uint64_t nextStepAt = 0;
  uint64_t currentStepStartedAt = 0;
  uint64_t nextMidiClockAt = 0;
  ExternalClockState externalClock = {};
  PlaybackGroup playbackGroups[kPlaybackGroupCount];
};
Data* data = nullptr;

void resetExternalClockState() {
  data->externalClock = ExternalClockState{};
}

void resetInternalMidiClockState() {
  data->nextMidiClockAt = 0;
}

void primeInternalMidiClockIfNeeded() {
  if (data->running && shouldSendMidiClock()) {
    data->nextMidiClockAt = runTime;
  }
}

void serviceInternalMidiClock() {
  if (!data->running || !shouldSendMidiClock()) {
    return;
  }

  uint64_t clockPulseDuration = playbackStepDurationMicros() / kMidiClocksPerStep;
  if (clockPulseDuration == 0) {
    clockPulseDuration = 1;
  }

  if (data->nextMidiClockAt == 0) {
    data->nextMidiClockAt = runTime;
  }

  while (runTime >= data->nextMidiClockAt) {
    sendMidiClockPulse();
    data->nextMidiClockAt += clockPulseDuration;
  }
}

uint64_t currentStepDurationMicros() {
  if (usesExternalClock() && data->externalClock.stepDuration > 0) {
    return data->externalClock.stepDuration;
  }
  return playbackStepDurationMicros();
}

void clearPlaybackGroup(PlaybackGroup& group, bool stopNotes = true) {
  if (stopNotes) {
    for (byte i = 0; i < group.noteCount && i < kMaxNotesPerStep; ++i) {
      stopManagedNote(group.pitchSteps[i], SequencerManagedNoteRole::Playback);
    }
  }
  group = PlaybackGroup{};
}

void releaseAllPlaybackGroups() {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    if (data->playbackGroups[i].active) {
      clearPlaybackGroup(data->playbackGroups[i], true);
    }
  }
  stopPlaybackNotes();
}

byte nextPlayingStep() {
  byte activeSteps = activeStepCount();
  if (activeSteps <= 1) {
    return 0;
  }

  switch (playbackDirection()) {
    case kDirectionBackward:
      if (data->playingStep < 0 || data->playingStep >= static_cast<int8_t>(activeSteps)) {
        return static_cast<byte>(activeSteps - 1);
      }
      return static_cast<byte>((data->playingStep + activeSteps - 1) % activeSteps);

    case kDirectionPingPong:
      if (data->playingStep < 0 || data->playingStep >= static_cast<int8_t>(activeSteps)) {
        data->pingPongDelta = 1;
        return 0;
      }
      if (data->playingStep >= static_cast<int8_t>(activeSteps - 1)) {
        data->pingPongDelta = -1;
      } else if (data->playingStep <= 0) {
        data->pingPongDelta = 1;
      }
      return static_cast<byte>(data->playingStep + data->pingPongDelta);

    case kDirectionRandom:
      return static_cast<byte>(random(activeSteps));

    case kDirectionBrownian:
      if (data->playingStep < 0 || data->playingStep >= static_cast<int8_t>(activeSteps)) {
        return 0;
      }
      if (data->playingStep <= 0) {
        return 1;
      }
      if (data->playingStep >= static_cast<int8_t>(activeSteps - 1)) {
        return static_cast<byte>(activeSteps - 2);
      }
      return static_cast<byte>(data->playingStep + (random(2) == 0 ? -1 : 1));

    case kDirectionDrunk:
      if (data->playingStep < 0 || data->playingStep >= static_cast<int8_t>(activeSteps)) {
        return 0;
      }
      {
        int8_t candidate = static_cast<int8_t>(data->playingStep + static_cast<int8_t>(random(3)) - 1);
        if (candidate < 0) {
          candidate = 0;
        } else if (candidate >= static_cast<int8_t>(activeSteps)) {
          candidate = static_cast<int8_t>(activeSteps - 1);
        }
        return static_cast<byte>(candidate);
      }

    case kDirectionForward:
    default:
      if (data->playingStep < 0 || data->playingStep >= static_cast<int8_t>(activeSteps)) {
        return 0;
      }
      return static_cast<byte>((data->playingStep + 1) % activeSteps);
  }
}

bool stepHasPlayableNoteData(byte stepIndex) {
  if (stepIndex >= kStepCount) {
    return false;
  }
  const SequencerStep& target = step(stepIndex);
  return !target.tie && target.noteCount > 0 && target.gatePercent > 0;
}

int8_t findTieSourceStep(byte stepIndex, byte activeSteps) {
  if (stepIndex == 0 || stepIndex >= activeSteps || !step(stepIndex).tie) {
    return kNoSelectedStep;
  }
  for (int8_t sourceStep = static_cast<int8_t>(stepIndex - 1); sourceStep >= 0; --sourceStep) {
    if (stepHasPlayableNoteData(static_cast<byte>(sourceStep))) {
      return sourceStep;
    }
  }
  return kNoSelectedStep;
}

int findActivePlaybackGroup(byte sourceStep) {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    if (data->playbackGroups[i].active && data->playbackGroups[i].sourceStep == static_cast<int8_t>(sourceStep)) {
      return i;
    }
  }
  return -1;
}

bool nextStepContinuesSource(byte stepIndex, byte activeSteps) {
  byte nextStep = static_cast<byte>(stepIndex + 1);
  return nextStep < activeSteps && findTieSourceStep(nextStep, activeSteps) == static_cast<int8_t>(stepIndex);
}

bool stepContinuesGroup(int8_t stepIndex, byte activeSteps, const PlaybackGroup& group) {
  if (stepIndex < 0 || stepIndex >= static_cast<int8_t>(activeSteps) || group.sourceStep < 0) {
    return false;
  }
  return findTieSourceStep(static_cast<byte>(stepIndex), activeSteps) == group.sourceStep;
}

void releasePlaybackGroupsForStepBoundary(int8_t nextStepIndex, byte activeSteps) {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    PlaybackGroup& group = data->playbackGroups[i];
    if (!group.active ||
        (usesExternalClock() && group.externalClock.pendingGateSync && group.noteOffAt == 0) ||
        (usesExternalClock() && group.externalClock.pendingTieBoundary) ||
        runTime < group.noteOffAt) {
      continue;
    }
    // Boundary note-offs happen before the next non-tied step starts; ties keep the source alive.
    if (stepContinuesGroup(nextStepIndex, activeSteps, group)) {
      continue;
    }
    clearPlaybackGroup(group, true);
  }
}

void servicePlaybackGroups() {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    PlaybackGroup& group = data->playbackGroups[i];
    if (group.active &&
        !(usesExternalClock() && group.externalClock.pendingGateSync && group.noteOffAt == 0) &&
        !(usesExternalClock() && group.externalClock.pendingTieBoundary) &&
        runTime >= group.noteOffAt) {
      clearPlaybackGroup(group, true);
    }
  }
}

int allocatePlaybackGroup() {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    if (!data->playbackGroups[i].active) {
      return i;
    }
  }

  byte earliest = 0;
  for (byte i = 1; i < kPlaybackGroupCount; ++i) {
    if (data->playbackGroups[i].noteOffAt < data->playbackGroups[earliest].noteOffAt) {
      earliest = i;
    }
  }
  clearPlaybackGroup(data->playbackGroups[earliest], true);
  return earliest;
}

void startStepNotes(byte stepIndex, uint64_t stepDuration) {
  const SequencerStep& target = step(stepIndex);
  if (target.noteCount == 0 || target.gatePercent == 0 || target.tie) {
    return;
  }
  if (target.probability == 0) {
    return;
  }
  if (target.probability < 100 && static_cast<byte>(random(100)) >= target.probability) {
    return;
  }

  int groupIndex = allocatePlaybackGroup();
  if (groupIndex < 0) {
    return;
  }

  PlaybackGroup& group = data->playbackGroups[groupIndex];
  group = PlaybackGroup{};
  group.active = true;
  group.sourceStep = static_cast<int8_t>(stepIndex);

  uint64_t playbackStartedAt = (data->currentStepStartedAt != 0) ? data->currentStepStartedAt : runTime;
  group.externalClock = PlaybackExternalClockState{};
  group.externalClock.gatePercent = target.gatePercent;
  group.externalClock.startedAt = playbackStartedAt;
  group.noteOffAt = playbackStartedAt + ((stepDuration * static_cast<uint64_t>(target.gatePercent)) / 100ULL);
  uint64_t stepBoundary = playbackStartedAt + stepDuration;
  bool nextStepContinues = nextStepContinuesSource(stepIndex, activeStepCount());
  if (usesExternalClock() && nextStepContinues) {
    group.externalClock.pendingTieBoundary = true;
    group.noteOffAt = 0;
  } else if (usesExternalClock() && data->externalClock.stepDuration == 0) {
    group.externalClock.pendingGateSync = true;
    group.noteOffAt = 0;
  } else if (nextStepContinues && group.noteOffAt < stepBoundary) {
    group.noteOffAt = stepBoundary;
  }

  for (byte i = 0; i < target.noteCount && i < kMaxNotesPerStep; ++i) {
    if (startManagedNote(target.pitchSteps[i], target.velocity, SequencerManagedNoteRole::Playback)) {
      group.pitchSteps[group.noteCount++] = target.pitchSteps[i];
    }
  }

  if (group.noteCount == 0) {
    clearPlaybackGroup(group, false);
  }
}

void continueTiePlayback(byte stepIndex, uint64_t stepDuration) {
  byte activeSteps = activeStepCount();
  int8_t sourceStep = findTieSourceStep(stepIndex, activeSteps);
  if (sourceStep < 0) {
    return;
  }

  int groupIndex = findActivePlaybackGroup(static_cast<byte>(sourceStep));
  if (groupIndex < 0) {
    return;
  }

  PlaybackGroup& group = data->playbackGroups[groupIndex];
  if (usesExternalClock()) {
    group.externalClock.pendingTieBoundary = true;
    group.noteOffAt = 0;
    return;
  }

  uint64_t tieNoteOffAt = ((data->currentStepStartedAt != 0) ? data->currentStepStartedAt : runTime) + stepDuration;
  if (group.noteOffAt < tieNoteOffAt) {
    group.noteOffAt = tieNoteOffAt;
  }
}

void advanceStep(uint64_t stepDuration) {
  byte activeSteps = activeStepCount();
  byte nextStep = nextPlayingStep();
  releasePlaybackGroupsForStepBoundary(static_cast<int8_t>(nextStep), activeSteps);
  data->playingStep = static_cast<int8_t>(nextStep);
  if (step(nextStep).tie) {
    continueTiePlayback(nextStep, stepDuration);
    return;
  }
  startStepNotes(nextStep, stepDuration);
}

void rescheduleNextStepFromCurrentStart() {
  if (data->currentStepStartedAt == 0) {
    data->currentStepStartedAt = runTime;
  }
  data->nextStepAt = data->currentStepStartedAt + playbackStepDurationMicros();
}

void recordExternalClockPulse() {
  if (data->externalClock.lastPulseAt != 0 && runTime > data->externalClock.lastPulseAt) {
    uint64_t pulseDuration = runTime - data->externalClock.lastPulseAt;
    if (pulseDuration > 0 && data->externalClock.pulseIntervalCount < 255) {
      data->externalClock.pulseMicrosAccum += pulseDuration;
      ++data->externalClock.pulseIntervalCount;
    }
  }
  data->externalClock.lastPulseAt = runTime;
}

void updatePendingExternalGateSyncEstimate() {
  if (data->externalClock.pulseIntervalCount == 0) {
    return;
  }

  uint64_t estimatedStepDuration =
    (data->externalClock.pulseMicrosAccum * kMidiClocksPerStep) / data->externalClock.pulseIntervalCount;
  if (estimatedStepDuration == 0) {
    return;
  }

  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    PlaybackGroup& group = data->playbackGroups[i];
    if (!group.active || !group.externalClock.pendingGateSync) {
      continue;
    }
    group.noteOffAt =
      group.externalClock.startedAt + ((estimatedStepDuration * group.externalClock.gatePercent) / 100ULL);
  }
}

void resolvePendingExternalGateSync(uint64_t stepDuration) {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    PlaybackGroup& group = data->playbackGroups[i];
    if (!group.active || !group.externalClock.pendingGateSync) {
      continue;
    }
    group.externalClock.pendingGateSync = false;
    uint64_t resolvedNoteOffAt =
      group.externalClock.startedAt + ((stepDuration * group.externalClock.gatePercent) / 100ULL);
    if (resolvedNoteOffAt > 0) {
      group.noteOffAt = resolvedNoteOffAt;
    }
  }
}

bool advanceExternalClockState(uint64_t& stepDuration) {
  updatePendingExternalGateSyncEstimate();

  data->externalClock.pulseCount = static_cast<byte>((data->externalClock.pulseCount + 1) % kMidiClocksPerStep);
  if (data->externalClock.pulseCount != 0) {
    return false;
  }

  stepDuration = currentStepDurationMicros();
  if (data->currentStepStartedAt != 0 && runTime > data->currentStepStartedAt) {
    uint64_t measuredStepDuration = runTime - data->currentStepStartedAt;
    if (measuredStepDuration > 0) {
      data->externalClock.stepDuration = measuredStepDuration;
      stepDuration = measuredStepDuration;
    }
  }

  resolvePendingExternalGateSync(stepDuration);
  data->externalClock.pulseMicrosAccum = 0;
  data->externalClock.pulseIntervalCount = 0;
  return true;
}

void resolvePendingExternalTieBoundaries(byte activeSteps) {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    PlaybackGroup& group = data->playbackGroups[i];
    if (!group.active || !group.externalClock.pendingTieBoundary) {
      continue;
    }
    if (group.externalClock.startedAt >= data->currentStepStartedAt) {
      continue;
    }

    bool currentStepContinuesSource =
      data->playingStep >= 0 &&
      step(static_cast<byte>(data->playingStep)).tie &&
      findTieSourceStep(static_cast<byte>(data->playingStep), activeSteps) == group.sourceStep;

    if (currentStepContinuesSource) {
      group.noteOffAt = 0;
      continue;
    }

    group.externalClock.pendingTieBoundary = false;
    group.noteOffAt = runTime;
  }
}

}  // namespace

bool allocateTransport() { return allocate(data); }
void freeTransport() { release(data); }

bool transportRunning() {
  return data && data->running;
}

int8_t playingStepIndex() {
  return data->playingStep;
}

void startTransportInternal(bool sendMidiTransport) {
  stopPreviewNotes();
  releaseAllPlaybackGroups();
  resetExternalClockState();
  resetInternalMidiClockState();
  data->running = true;
  data->playingStep = kNoSelectedStep;
  data->pingPongDelta = 1;
  data->currentStepStartedAt = runTime;
  data->nextStepAt = usesExternalClock() ? 0 : runTime;
  if (sendMidiTransport && shouldSendMidiTransport()) {
    sendMidiTransportStart();
  }
  primeInternalMidiClockIfNeeded();
}

void stopTransportInternal(bool sendMidiTransport) {
  bool wasRunning = data->running;
  data->running = false;
  data->playingStep = kNoSelectedStep;
  data->pingPongDelta = 1;
  data->nextStepAt = 0;
  data->currentStepStartedAt = 0;
  resetExternalClockState();
  resetInternalMidiClockState();
  stopPreviewNotes();
  releaseAllPlaybackGroups();
  if (wasRunning && sendMidiTransport && shouldSendMidiTransport()) {
    sendMidiTransportStop();
  }
}

void startTransport() {
  startTransportInternal(false);
}

void stopTransport() {
  stopTransportInternal(false);
}

void toggleTransport() {
  if (data->running) {
    stopTransportInternal(true);
  } else {
    startTransportInternal(true);
  }
}

void serviceTransport() {
  if (!data->running) {
    return;
  }
  // After a pause of a step or more, such as a save, go on from here instead of playing
  // every missed step. The clock moves with the steps, so followers stay in time.
  if (!usesExternalClock() && data->nextStepAt != 0 && runTime > data->nextStepAt) {
    const uint64_t late = runTime - data->nextStepAt;
    if (late >= playbackStepDurationMicros()) {
      data->nextStepAt += late;
      if (data->nextMidiClockAt != 0) data->nextMidiClockAt += late;
    }
  }
  serviceInternalMidiClock();
  if (usesExternalClock()) {
    servicePlaybackGroups();
    return;
  }
  if (data->nextStepAt == 0) {
    data->currentStepStartedAt = runTime;
    data->nextStepAt = runTime;
  }
  if (runTime >= data->nextStepAt) {
    data->currentStepStartedAt = data->nextStepAt;
    advanceStep(playbackStepDurationMicros());
    rescheduleNextStepFromCurrentStart();
  } else {
    servicePlaybackGroups();
  }
}

void releasePlaybackNotesForPanic() {
  if (!data) return;
  stopTransport();
  stopAllManagedNotes();
}

void releasePlaybackForStep(byte stepIndex) {
  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    PlaybackGroup& group = data->playbackGroups[i];
    if (group.active && group.sourceStep == static_cast<int8_t>(stepIndex)) {
      clearPlaybackGroup(group, true);
    }
  }
}

void handlePlaybackSettingsChanged(bool resetDirectionState) {
  normalizePlaybackSettings();
  resetExternalClockState();
  resetInternalMidiClockState();
  if (resetDirectionState) {
    data->pingPongDelta = 1;
  }

  if (!data->running) {
    return;
  }

  byte activeSteps = activeStepCount();
  if (data->playingStep >= static_cast<int8_t>(activeSteps)) {
    releaseAllPlaybackGroups();
    data->playingStep = kNoSelectedStep;
    data->pingPongDelta = 1;
    data->currentStepStartedAt = runTime;
    data->nextStepAt = usesExternalClock() ? 0 : runTime;
    primeInternalMidiClockIfNeeded();
    return;
  }

  for (byte i = 0; i < kPlaybackGroupCount; ++i) {
    PlaybackGroup& group = data->playbackGroups[i];
    if (group.active && group.sourceStep >= static_cast<int8_t>(activeSteps)) {
      clearPlaybackGroup(group, true);
    }
  }

  if (usesExternalClock()) {
    data->nextStepAt = 0;
  } else {
    rescheduleNextStepFromCurrentStart();
  }
  primeInternalMidiClockIfNeeded();
}

void handleMidiSyncSendSettingsChanged() {
  normalizePlaybackSettings();
  resetInternalMidiClockState();
  primeInternalMidiClockIfNeeded();
}

void handleExternalMidiClock() {
  if (!usesExternalClock()) {
    return;
  }

  recordExternalClockPulse();
  if (!data->running) {
    return;
  }

  uint64_t stepDuration = 0;
  if (!advanceExternalClockState(stepDuration)) {
    return;
  }

  data->currentStepStartedAt = runTime;
  advanceStep(stepDuration);
  resolvePendingExternalTieBoundaries(activeStepCount());
  servicePlaybackGroups();
}

void handleExternalMidiStart() {
  if (!usesExternalClock()) {
    return;
  }

  startTransport();
  data->currentStepStartedAt = runTime;
  advanceStep(currentStepDurationMicros());
  servicePlaybackGroups();
}

void handleExternalMidiStop() {
  if (!usesExternalClock()) {
    return;
  }

  stopTransport();
}

void handleExternalMidiContinue() {
  if (!usesExternalClock()) {
    return;
  }

  startTransport();
  data->currentStepStartedAt = runTime;
  advanceStep(currentStepDurationMicros());
  servicePlaybackGroups();
}

}  // namespace sequencer
