#pragma once

#include "../FirmwareModule.h"
#include "LauncherLabels.h"
#include "Screens.h"

extern GEM_u8g2 menu;
extern bool rotaryInvert;
extern bool commandEncoder;
extern GEMPage menuPageMain;
extern GEMPage menuPageTuning;
extern GEMPage menuPageLayout;
extern GEMPage menuPageScales;
extern GEMPage menuPageSynth;

void setupMenu();
void populateStorageStatusMenuPage();
void menuHome();
void menuSynthOptionsHome();
void loadDeviceRotationFromCurrentLayout();
void updateLayoutAndRotate();
// Menu-side steps of app/SettingsApply's settings sync.
extern bool rotaryInvertPreference;
void updateEffectiveRotaryInvert();
byte normalizeSynthOutputVolumeCap(byte value);
void syncActiveSynthOutputVolumeMenuValue();
void updateLedDitherMenuVisibility();
void audioDestinationChanged();
void rebuildRuntimeStateFromCurrentSelection();
void updateSynthMenuVisibility();
void updateSerialDebugMenuVisibility();
void installHardwareSpecificMenuItems();
