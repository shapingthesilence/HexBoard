#pragma once

#include "../FirmwareModule.h"
#include "LedColor.h"
#include "LedHsv.h"
#include "../config/FeatureFlags.h"
#include "../model/ScalePalettePreset.h"

inline float scaleLedLevel(float value, byte level) { return value * level / 255.0f; }

extern bool settingsFileMissingOnBoot;

void setupLEDs();
void clearLEDs();
void clearLEDsAndWait();
void runBootLedSelfCheckSplash();
void finishBootLedSelfCheck();
void setLEDcolorCodes();
LedColor RAM_FUNC(getLEDcode)(LedHsv c);
LedColor RAM_FUNC(getLedPerceptualRgb16)(LedHsv c);
LedColor RAM_FUNC(applyLedGamma16)(LedColor color);
bool RAM_FUNC(getBaseLedColorForPitchSteps)(int16_t pitchSteps, LedHsv& colorOut);
void RAM_FUNC(resetVelocityLEDs)();
void RAM_FUNC(resetWheelLEDs)();
LedColor RAM_FUNC(applyNotePixelColor)(byte x);
void lightUpLEDs();
// Lights owned by a running app, outside the keyboard's own frame.
void setDirectLight(byte pixel, LedHsv color);
void clearDirectLights();
void showDirectLights();
