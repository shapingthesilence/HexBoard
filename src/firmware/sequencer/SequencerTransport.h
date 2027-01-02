#pragma once

#include "../FirmwareModule.h"

namespace sequencer {

// Memory while the sequencer is open; see SequencerMemory.h.
bool allocateTransport();
void freeTransport();

bool transportRunning();
int8_t playingStepIndex();
void startTransport();
void stopTransport();
void toggleTransport();
void serviceTransport();
void releasePlaybackNotesForPanic();
void releasePlaybackForStep(byte stepIndex);
void handlePlaybackSettingsChanged(bool resetDirectionState);
void handleMidiSyncSendSettingsChanged();
void handleExternalMidiClock();
void handleExternalMidiStart();
void handleExternalMidiStop();
void handleExternalMidiContinue();

}  // namespace sequencer
