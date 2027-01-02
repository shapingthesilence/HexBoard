#pragma once

#include "../FirmwareModule.h"

namespace sequencer {

// Memory while the sequencer is open; see SequencerMemory.h.
bool allocateOverlay();
void freeOverlay();

void markOverlayDirty();
void hideSelectedStepOverlay();
bool sequencerOverlayOwnsEncoderInput();
bool sequencerIdleDisplayBlanked();
void redrawSequencerIdleBlankDisplay();
void clearSequencerIdleDisplayBlanked();
void releaseSequencerOverlayForMenuDisplay();
void resetOverlayState();
bool overviewActive();
void showOverviewPage(bool advancePage);
void hideOverview();
void drawSequencerOverlay();

}  // namespace sequencer
