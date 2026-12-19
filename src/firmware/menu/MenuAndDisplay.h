#pragma once

#include "../FirmwareModule.h"
#include "DisplayTransport.h"

constexpr uint8_t CONTRAST_AWAKE = 63;
constexpr uint8_t CONTRAST_SCREENSAVER = 1;

extern HexBoardDisplay u8g2;
extern GEM_u8g2 menu;
extern bool screenSaverOn;
extern uint64_t screenTime;
extern const uint64_t screenSaverTimeout;
extern bool flashSaveScreenVisible;
extern bool displayNoticeVisible;
extern bool rotaryInvert;
extern bool commandEncoder;
extern GEMPage menuPageMain;
extern GEMPage menuPageTuning;
extern GEMPage menuPageLayout;
extern GEMPage menuPageScales;
extern GEMPage menuPageSynth;

void wakeDelegatedControlScreenForInput();
void setupMenu();
void populateStorageStatusMenuPage();
void setupGFX();
void screenSaver();
void wakeDisplayFromScreensaver();
void enterDisplayScreensaver();
void restoreInteractiveMenuDisplay();
void drawDelegatedControlScreen();
void restoreMenuAfterDelegatedControl();
bool servicePresetSyncTransfer();
void showFlashSaveScreen();
void showFlashSaveProgress(const char* task, uint16_t done, uint16_t total);
void closeFlashSaveScreen();
void dismissFlashSaveScreenForMenuInput();
void serviceFlashSaveScreen();
struct DisplayNoticeLine {
  const char* text;
  uint8_t y;
};
void showDisplayNotice(const DisplayNoticeLine* lines, uint8_t lineCount);
void showSynthPresetSaveRefusedNotice(const char* reason, const char* detail,
                                      const char* advice, const char* adviceDetail);
void showMissingWavetableNotice(const char* wavetableName);
void showMissingSamplerInstrumentNotice(const char* instrumentName);
bool serviceDisplayNotice();
void drawCenteredMenuHeaderTitle(const char* title);
void menuHome();
// A launcher row such as "Tuning:12 EDO": its fixed prefix and its whole,
// unscrolled value. False for any other row.
bool menuLauncherRowText(GEMItem* item, const char*& prefix, const char*& value);
void menuSynthOptionsHome();
bool handleVirtualListLauncherKey(byte keyCode);
void serviceVirtualListLauncherLabelScroll();
// Rewrites and redraws the Tuning/Layout/Scale/Sound launcher labels.
void refreshVirtualListLauncherLabels();
void refreshMenuChoicesForCurrentTuning();
void showOnlyValidKeyChoices();
void applyDeviceDisplayRotation();
void loadDeviceRotationFromCurrentLayout();
void updateLayoutAndRotate();
// Menu-side steps of app/SettingsApply's settings sync.
extern bool rotaryInvertPreference;
void updateEffectiveRotaryInvert();
byte normalizeSynthOutputVolumeCap(byte value);
void syncActiveSynthOutputVolumeMenuValue();
void updateLedDitherMenuVisibility();
void rebuildRuntimeStateFromCurrentSelection();
void updateSynthMenuVisibility();
void updateSerialDebugMenuVisibility();
void installHardwareSpecificMenuItems();
