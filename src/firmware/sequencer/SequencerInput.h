#pragma once

#include "../FirmwareModule.h"

namespace sequencer {

// Memory while the sequencer is open; see SequencerMemory.h.
bool allocateInput();
void freeInput();

int8_t buttonIndexToStep(byte buttonIndex);
int8_t stepToButtonIndex(byte stepIndex);
bool confirmClearHeld();
void resetInputState();
void serviceInput();
void handleButtonEvent(byte buttonIndex, bool pressed);

}  // namespace sequencer
