#pragma once

#include "../FirmwareModule.h"

// The text of each row. Its GEMItem in MenuAndDisplay.cpp points at it.
extern char mainTuningMenuLabel[40];
extern char mainLayoutMenuLabel[40];
extern char mainScaleMenuLabel[40];
extern char mainSynthPresetMenuLabel[48];
extern char synthPresetMenuLabel[48];

extern GEMItem menuGotoTuning;
extern GEMItem menuGotoLayout;
extern GEMItem menuGotoScales;
extern GEMItem menuGotoMainSynthPresetLoad;
extern GEMItem menuGotoSynthPresetLoad;
extern GEMItem menuGotoSynthPresetSave;
extern GEMItem menuGotoSynthWavetableLoad;
extern GEMItem menuGotoApps;
extern GEMItem menuGotoSynthApp;

void updateMainMenuDynamicLabels();
void restoreVirtualListLauncherLabels();
void resetVirtualListLauncherScrollTracking(bool restoreLabels);
// A launcher row such as "Tuning:12 EDO": its fixed prefix and its whole,
// unscrolled value. False for any other row.
bool menuLauncherRowText(GEMItem* item, const char*& prefix, const char*& value);
// Opens the chosen row's list. False for any other row.
bool handleVirtualListLauncherKey(byte keyCode);
void serviceVirtualListLauncherLabelScroll();
// Rewrites and redraws the Tuning/Layout/Scale/Sound launcher labels.
void refreshVirtualListLauncherLabels();
