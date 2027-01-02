#pragma once

#include "../FirmwareModule.h"

// The sequencer is part of every build. Its memory is in use only while it is open;
// see SequencerMemory.h. Everything here is Core 0 only.
enum class SequencerPhase : uint8_t { Closed, OpenRequested, Open, CloseRequested };
extern SequencerPhase sequencerPhase;

// Always inlined: the key scan runs from RAM and must not call into flash.
__attribute__((always_inline)) inline bool sequencerModeActive() { return sequencerPhase == SequencerPhase::Open; }

// Opens it on the next main loop pass, outside the caller's menu. Its Keyboard row leaves.
void requestSequencer();
// Main loop, unless it is closed.
void serviceSequencerMode();

void handleSequencerButtonEvent(byte buttonIndex, bool pressed);
bool handleSequencerRotaryTurn(int8_t direction);
bool handleSequencerEncoderClick();
void drawSequencerModeDisplay();
void drawSequencerMenuFilenameHeader();
void restoreSequencerDisplayAfterPlayedNotesOverlay();
void handleSequencerExternalMidiRealtime(uint8_t status);
