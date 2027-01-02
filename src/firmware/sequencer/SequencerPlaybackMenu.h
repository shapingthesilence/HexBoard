#pragma once

#include "../FirmwareModule.h"

namespace sequencer {

// Memory while the sequencer is open; see SequencerMemory.h.
bool allocatePlaybackMenu(GEMPage& sequencerMenuPage);
void freePlaybackMenu();
void setupPlaybackSettingsMenu();

}  // namespace sequencer
