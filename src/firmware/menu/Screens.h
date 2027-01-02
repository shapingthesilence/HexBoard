#pragma once

#include "../FirmwareModule.h"
#include "DisplayTransport.h"

constexpr uint8_t CONTRAST_AWAKE = 63;
constexpr uint8_t CONTRAST_SCREENSAVER = 1;

extern HexBoardDisplay u8g2;
extern bool screenSaverOn;
extern uint64_t screenTime;
extern const uint64_t screenSaverTimeout;
extern bool flashSaveScreenVisible;
extern bool displayNoticeVisible;

void wakeDelegatedControlScreenForInput();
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
void showMissingSynthAppNotice(const char* appName);
bool serviceDisplayNotice();
void drawCenteredMenuHeaderTitle(const char* title);
void applyDeviceDisplayRotation();
// Shows how to copy the update file, then leaves the firmware.
void rebootToBootloader();
