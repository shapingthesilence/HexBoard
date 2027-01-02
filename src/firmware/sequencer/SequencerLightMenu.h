#pragma once

#include "../FirmwareModule.h"

namespace sequencer {

// Memory while the sequencer is open; see SequencerMemory.h.
bool allocateLightMenu(GEMPage& sequencerMenuPage);
void freeLightMenu();
void setupLightSettingsMenu();
void refreshLightSettingsMenu(bool redrawMenu);

}  // namespace sequencer
