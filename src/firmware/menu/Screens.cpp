// The screen itself, and everything that covers the menu for a while: notices,
// saving, transfers, a host's delegated control, update mode and the screen saver.
#include "Screens.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/PlatformCommon.h"
#include "../app/RuntimeDefaults.h"
#include "../hardware/GridState.h"
#include "../hardware/LedRender.h"
#include "../midi/MidiInput.h"
#include "../midi/MidiTransport.h"
#include "../storage/PresetSync.h"
#include "CommandWheelOverlay.h"
#include "DisplayRefreshPolicy.h"
#include "MenuAndDisplay.h"
#include "PlayedNotesOverlay.h"
#include "VirtualListMenu.h"

// Create an instance of the U8g2 graphics library with a coalescing DMA-backed
// framebuffer transport.
HexBoardDisplay u8g2(U8G2_R2, /* reset=*/U8X8_PIN_NONE);
bool screenSaverOn = 0;
uint64_t screenTime = 0;                         // GFX timer to count if screensaver should go on
const uint64_t screenSaverTimeout = (1u << 25);  // 2^25 microseconds ~ 33 seconds
bool flashSaveScreenVisible = false;
bool flashSaveScreenWokeDisplayFromSleep = false;
bool flashSaveScreenClosePending = false;
uint64_t flashSaveSavedScreenTime = 0;
uint64_t flashSaveScreenVisibleUntil = 0;
constexpr uint64_t FLASH_SAVE_SCREEN_MAX_VISIBLE_MICROS = 700000ULL;
bool displayNoticeVisible = false;
bool displayNoticeWokeDisplayFromSleep = false;
uint64_t displayNoticeSavedScreenTime = 0;
uint64_t displayNoticeVisibleUntil = 0;
constexpr uint64_t DISPLAY_NOTICE_MICROS = 2000000ULL;

constexpr uint8_t MODAL_SCREEN_FOOTER_BASELINE = 112;
uint8_t presetSyncDisplayedObjectType = 0xFF;
uint8_t presetSyncDisplayedDirection = 0;
uint8_t presetSyncDisplayedProgress = 0xFF;
uint16_t presetSyncDisplayedTransferId = 0;
uint32_t presetSyncDisplayedCompletedBytes = UINT32_MAX;
uint64_t presetSyncDisplayLastRefreshAt = 0;

void drawCenteredMenuHeaderTitle(const char* title) {
  if (!title) {
    title = "";
  }
  u8g2.setFont(GEM_FONT_BIG);
  const int titleWidth = u8g2.getStrWidth(title);
  const int centeredX = (static_cast<int>(u8g2.getDisplayWidth()) - titleWidth) / 2;
  u8g2.drawStr(centeredX > 0 ? centeredX : 0, 0, title);
}

void wakeDisplayFromScreensaver() {
  if (!screenSaverOn) {
    return;
  }
  screenSaverOn = false;
  u8g2.setPowerSave(0);
  u8g2.setContrast(CONTRAST_AWAKE);
}

void enterDisplayScreensaver() {
  screenSaverOn = true;
  u8g2.setContrast(CONTRAST_SCREENSAVER);
  u8g2.clearBuffer();
  u8g2.setPowerSave(1);
}

void wakeDelegatedControlScreenForInput() {
  screenTime = 0;
  wakeDisplayFromScreensaver();
  delegatedControlState.displayDirty = true;
}

void drawCenteredDelegatedText(const char* text, int y) {
  int textWidth = u8g2.getStrWidth(text);
  int x = (u8g2.getDisplayWidth() - textWidth) / 2;
  if (x < 0) {
    x = 0;
  }
  u8g2.drawStr(x, y, text);
}

void drawDelegatedControlScreen() {
  if (!delegatedControlState.active) {
    return;
  }
  if (delegatedControlState.displayWakeRequested) {
    wakeDelegatedControlScreenForInput();
    delegatedControlState.displayWakeRequested = false;
  }
  if (screenSaverOn || !delegatedControlState.displayDirty.exchange(false, std::memory_order_acq_rel)) {
    return;
  }

  applyDeviceDisplayRotation();
  dismissCommandWheelOverlay();
  noteOverlayVisible = false;
  noteBadgeVisible = false;
  noteOverlayTemporaryWake = false;
  noteOverlayWokeDisplayFromSleep = false;
  noteBadgeText[0] = '\0';

  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_6x13_tf);
  char delegatedAppName[DELEGATED_APP_NAME_MAX + 1] = {};
  for (size_t i = 0; i < sizeof(delegatedAppName); ++i) {
    delegatedAppName[i] = delegatedControlState.appName[i].load(std::memory_order_relaxed);
    if (delegatedAppName[i] == '\0') {
      break;
    }
  }
  delegatedAppName[DELEGATED_APP_NAME_MAX] = '\0';
  drawCenteredDelegatedText("Delegated", 20);
  drawCenteredDelegatedText("Control Mode", 36);
  drawCenteredDelegatedText(delegatedAppName, 62);
  drawCenteredDelegatedText("Hold encoder", 94);
  drawCenteredDelegatedText("5 sec to exit", MODAL_SCREEN_FOOTER_BASELINE);
  u8g2.sendBuffer();
}

void restoreInteractiveMenuDisplay() {
  dismissCommandWheelOverlay();
  if (virtualListMenuIsActive()) {
    redrawVirtualListMenu();
  } else {
    menu.drawMenu();
  }
}

void restoreMenuAfterDelegatedControl() {
  if (!delegatedControlState.returnToMenuRequested) {
    return;
  }
  delegatedControlState.returnToMenuRequested = false;
  applyDeviceDisplayRotation();
  if (!screenSaverOn) {
    restoreInteractiveMenuDisplay();
  }
}

const char* presetSyncTransferObjectLabel(uint8_t objectType) {
  switch (objectType) {
    case PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET:
      return "Synth preset";
    case PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE:
      return "Wavetable";
    case PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE:
      return "Tuning bundle";
    case PRESET_SYNC_OBJECT_TYPE_GEOMETRY_ORDER:
      return "Geometry order";
    case PRESET_SYNC_OBJECT_TYPE_USER_TUNING:
      return "Tuning";
    case PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT:
      return "Layout";
    case PRESET_SYNC_OBJECT_TYPE_USER_SCALE:
      return "Scale";
    case PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP:
      return "Color map";
    case PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP:
      return "Button map";
    case PRESET_SYNC_OBJECT_TYPE_APP:
      return "App";
    default:
      return "Object";
  }
}

void resetPresetSyncTransferDisplayState() {
  presetSyncDisplayedObjectType = 0xFF;
  presetSyncDisplayedDirection = 0;
  presetSyncDisplayedProgress = 0xFF;
  presetSyncDisplayedTransferId = 0;
  presetSyncDisplayedCompletedBytes = UINT32_MAX;
  presetSyncDisplayLastRefreshAt = 0;
}

void drawPresetSyncTransferScreen(bool forceRedraw = false) {
  dismissCommandWheelOverlay();
  if (!presetSyncTransferScreenVisible) {
    presetSyncTransferScreenWokeDisplayFromSleep = screenSaverOn;
    presetSyncTransferSavedScreenTime = screenTime;
  }
  wakeDisplayFromScreensaver();
  noteOverlayVisible = false;
  noteBadgeVisible = false;
  noteOverlayTemporaryWake = false;
  noteOverlayWokeDisplayFromSleep = false;

  uint8_t objectType = 0;
  uint8_t direction = 0;
  uint16_t transferId = 0;
  uint32_t completedBytes = 0;
  uint32_t totalBytes = 0;
  if (presetSyncWriteTransfer.active) {
    objectType = presetSyncWriteTransfer.objectType;
    direction = 1;
    transferId = presetSyncWriteTransfer.transferId;
    completedBytes = presetSyncWriteTransfer.receivedBytes;
    totalBytes = presetSyncWriteTransfer.rawByteLength;
  } else if (presetSyncReadTransfer.active) {
    objectType = presetSyncReadTransfer.objectType;
    direction = 2;
    transferId = presetSyncReadTransfer.transferId;
    completedBytes = presetSyncReadTransfer.sentBytes;
    totalBytes = presetSyncReadTransfer.rawByteLength;
  }

  if (direction != 0 && totalBytes > 0) {
    const uint64_t now = readClock();
    uint8_t progress = static_cast<uint8_t>(std::min<uint64_t>(
      100,
      (static_cast<uint64_t>(completedBytes) * 100) / totalBytes));
    bool sameTransfer = presetSyncTransferScreenVisible
                        && objectType == presetSyncDisplayedObjectType
                        && direction == presetSyncDisplayedDirection
                        && transferId == presetSyncDisplayedTransferId;
    bool stateChanged = progress != presetSyncDisplayedProgress
                        || completedBytes != presetSyncDisplayedCompletedBytes;
    if (!forceRedraw
        && sameTransfer
        && (!stateChanged
            || (progress < 100
                && !displayRefreshDue(now, presetSyncDisplayLastRefreshAt)))) {
      return;
    }

    presetSyncDisplayedObjectType = objectType;
    presetSyncDisplayedDirection = direction;
    presetSyncDisplayedProgress = progress;
    presetSyncDisplayedTransferId = transferId;
    presetSyncDisplayedCompletedBytes = completedBytes;
    presetSyncDisplayLastRefreshAt = now;

    char titleText[28] = {};
    char progressText[8] = {};
    char byteText[28] = {};
    snprintf(titleText,
             sizeof(titleText),
             "%s %s",
             presetSyncTransferObjectLabel(objectType),
             direction == 1 ? "upload" : "download");
    snprintf(progressText, sizeof(progressText), "%u%%", progress);
    snprintf(byteText,
             sizeof(byteText),
             "%lu / %lu bytes",
             static_cast<unsigned long>(completedBytes),
             static_cast<unsigned long>(totalBytes));

    constexpr uint8_t barX = 8;
    constexpr uint8_t barY = 43;
    constexpr uint8_t barWidth = 112;
    constexpr uint8_t barHeight = 14;
    constexpr uint8_t barInnerWidth = barWidth - 4;
    uint8_t fillWidth = static_cast<uint8_t>(
      (static_cast<uint16_t>(barInnerWidth) * progress) / 100);

    u8g2.clearBuffer();
    u8g2.setFont(u8g2_font_6x13_tf);
    drawCenteredDelegatedText("MIDI SysEx", 15);
    drawCenteredDelegatedText(titleText, 31);
    u8g2.drawFrame(barX, barY, barWidth, barHeight);
    if (fillWidth > 0) {
      u8g2.drawBox(barX + 2, barY + 2, fillWidth, barHeight - 4);
    }
    drawCenteredDelegatedText(progressText, 73);
    drawCenteredDelegatedText(byteText, 91);
    drawCenteredDelegatedText("Please wait...", MODAL_SCREEN_FOOTER_BASELINE);
    // Preset-sync owns the UI while active, so drain the selected snapshot as
    // one bounded presentation instead of exposing it page-by-page over many
    // transfer-service iterations.
    u8g2.sendBufferAndWait();
    presetSyncTransferScreenVisible = true;
    return;
  }

  if (!forceRedraw && presetSyncTransferScreenVisible && presetSyncDisplayedDirection != 0) {
    return;
  }
  if (!forceRedraw
      && presetSyncTransferScreenVisible
      && presetSyncDisplayedDirection == 0
      && presetSyncDisplayedProgress == 0) {
    return;
  }
  presetSyncDisplayedDirection = 0;
  presetSyncDisplayedProgress = 0;

  char frameText[28];
  char messageText[18];
  snprintf(frameText, sizeof(frameText), "Frames: %lu", static_cast<unsigned long>(presetSyncTransferFrameCount));
  snprintf(messageText, sizeof(messageText), "Msg: 0x%02X", presetSyncTransferLastMessage);

  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_6x13_tf);
  u8g2.drawStr(8, 16, "MIDI SysEx");
  u8g2.drawStr(8, 32, "Transfer");
  u8g2.drawStr(8, 54, "Preset sync active");
  u8g2.drawStr(8, 72, frameText);
  u8g2.drawStr(8, 90, messageText);
  u8g2.drawStr(8, MODAL_SCREEN_FOOTER_BASELINE, "Please wait...");
  u8g2.sendBufferAndWait();
  presetSyncTransferScreenVisible = true;
}

void closePresetSyncTransferScreen() {
  if (!presetSyncTransferScreenVisible) {
    return;
  }
  presetSyncTransferScreenVisible = false;
  resetPresetSyncTransferDisplayState();
  screenTime = presetSyncTransferSavedScreenTime;
  if (presetSyncTransferScreenWokeDisplayFromSleep || screenTime > screenSaverTimeout) {
    enterDisplayScreensaver();
  } else if (delegatedControlState.active) {
    delegatedControlState.displayDirty = true;
    drawDelegatedControlScreen();
  } else {
    restoreInteractiveMenuDisplay();
  }
  presetSyncTransferScreenWokeDisplayFromSleep = false;
  presetSyncTransferSavedScreenTime = 0;
}

void showFlashSaveScreen() {
  dismissCommandWheelOverlay();
  if (!flashSaveScreenVisible) {
    flashSaveScreenWokeDisplayFromSleep = screenSaverOn;
    flashSaveSavedScreenTime = screenTime;
  }
  flashSaveScreenVisibleUntil = readClock() + FLASH_SAVE_SCREEN_MAX_VISIBLE_MICROS;
  flashSaveScreenClosePending = false;
  wakeDisplayFromScreensaver();
  noteOverlayVisible = false;
  noteBadgeVisible = false;
  noteOverlayTemporaryWake = false;
  noteOverlayWokeDisplayFromSleep = false;

  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_7x14B_tf);
  const char* saveLine = "Saving to flash.";
  const char* muteLine = "Audio muted.";
  int16_t saveX = static_cast<int16_t>((128 - u8g2.getStrWidth(saveLine)) / 2);
  int16_t muteX = static_cast<int16_t>((128 - u8g2.getStrWidth(muteLine)) / 2);
  u8g2.drawStr(saveX > 0 ? saveX : 0, 54, saveLine);
  u8g2.drawStr(muteX > 0 ? muteX : 0, 82, muteLine);
  u8g2.sendBuffer();
  flashSaveScreenVisible = true;
}

// Replaces the flash-save screen text with a counted task during long writes.
void showFlashSaveProgress(const char* task, uint16_t done, uint16_t total) {
  if (!flashSaveScreenVisible) {
    showFlashSaveScreen();
  }
  flashSaveScreenVisibleUntil = readClock() + FLASH_SAVE_SCREEN_MAX_VISIBLE_MICROS;
  char count[16] = {};
  snprintf(count, sizeof(count), "%u / %u", static_cast<unsigned>(done), static_cast<unsigned>(total));
  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_7x14B_tf);
  const char* lines[] = {task, count, "Audio muted."};
  const uint8_t y[] = {40, 62, 90};
  for (uint8_t i = 0; i < 3; ++i) {
    int16_t x = static_cast<int16_t>((128 - u8g2.getStrWidth(lines[i])) / 2);
    u8g2.drawStr(x > 0 ? x : 0, y[i], lines[i]);
  }
  u8g2.sendBufferAndWait();
}

static void closeFlashSaveScreenNow() {
  if (!flashSaveScreenVisible) {
    return;
  }
  flashSaveScreenVisible = false;
  flashSaveScreenClosePending = false;
  screenTime = flashSaveSavedScreenTime;
  if (flashSaveScreenWokeDisplayFromSleep || screenTime > screenSaverTimeout) {
    enterDisplayScreensaver();
  } else if (presetSyncTransferActive) {
    drawPresetSyncTransferScreen(true);
  } else if (delegatedControlState.active) {
    delegatedControlState.displayDirty = true;
    drawDelegatedControlScreen();
  } else {
    restoreInteractiveMenuDisplay();
  }
  flashSaveScreenWokeDisplayFromSleep = false;
  flashSaveSavedScreenTime = 0;
  flashSaveScreenVisibleUntil = 0;
}

void closeFlashSaveScreen() {
  if (!flashSaveScreenVisible) {
    return;
  }
  if (readClock() < flashSaveScreenVisibleUntil) {
    flashSaveScreenClosePending = true;
    return;
  }
  closeFlashSaveScreenNow();
}

void dismissFlashSaveScreenForMenuInput() {
  if (!flashSaveScreenVisible) {
    return;
  }
  flashSaveScreenVisible = false;
  flashSaveScreenClosePending = false;
  flashSaveScreenWokeDisplayFromSleep = false;
  flashSaveSavedScreenTime = 0;
  flashSaveScreenVisibleUntil = 0;
}

void serviceFlashSaveScreen() {
  if (flashSaveScreenVisible && flashSaveScreenClosePending && readClock() >= flashSaveScreenVisibleUntil) {
    closeFlashSaveScreenNow();
  }
}

// Shows centered lines for two seconds, then restores the previous screen.
void showDisplayNotice(const DisplayNoticeLine* lines, uint8_t lineCount) {
  dismissFlashSaveScreenForMenuInput();
  dismissCommandWheelOverlay();
  displayNoticeWokeDisplayFromSleep = screenSaverOn;
  displayNoticeSavedScreenTime = screenTime;
  displayNoticeVisibleUntil = readClock() + DISPLAY_NOTICE_MICROS;
  wakeDisplayFromScreensaver();
  noteOverlayVisible = false;
  noteBadgeVisible = false;
  noteOverlayTemporaryWake = false;
  noteOverlayWokeDisplayFromSleep = false;

  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_6x13_tf);
  for (uint8_t i = 0; i < lineCount; ++i) {
    if (lines[i].text && lines[i].text[0]) {
      drawCenteredDelegatedText(lines[i].text, lines[i].y);
    }
  }
  u8g2.sendBuffer();
  displayNoticeVisible = true;
}

namespace {
// "Upload <kind>" / quoted name on one or two lines / where / fallback.
void showMissingSoundSourceNotice(const char* heading, const char* missingName, const char* advice, const char* fallback) {
  const char* name = missingName && missingName[0] ? missingName : "Unknown";
  size_t nameLength = strnlen(name, SYNTH_WAVETABLE_NAME_LENGTH - 1);
  char firstNameLine[22] = {};
  char secondNameLine[18] = {};
  if (nameLength <= 18) {
    snprintf(firstNameLine, sizeof(firstNameLine), "\"%s\"", name);
  } else {
    snprintf(firstNameLine, sizeof(firstNameLine), "\"%.*s", 18, name);
    snprintf(secondNameLine, sizeof(secondNameLine), "%.*s\"", 13, name + 18);
  }
  const DisplayNoticeLine lines[] = {
    {heading, 17},
    {firstNameLine, static_cast<uint8_t>(secondNameLine[0] ? 39 : 46)},
    {secondNameLine, 56},
    {advice, 80},
    {fallback, 104},
  };
  showDisplayNotice(lines, 5);
}
}  // namespace

void showMissingWavetableNotice(const char* wavetableName) {
  showMissingSoundSourceNotice("Upload wavetable", wavetableName, "with HexBoard Sync", "Using Basic Shapes");
}

void showMissingSamplerInstrumentNotice(const char* instrumentName) {
  showMissingSoundSourceNotice("Resend sound", instrumentName, "with HexBoard Sync", "Using wavetable");
}

void showMissingSynthAppNotice(const char* appName) {
  showMissingSoundSourceNotice("App not loaded", appName, "Open it under Apps", "Using wavetable");
}

void showSynthPresetSaveRefusedNotice(const char* reason, const char* detail,
                                      const char* advice, const char* adviceDetail) {
  const DisplayNoticeLine lines[] = {
    {"Sound not saved", 17},
    {reason, 46},
    {detail, 63},
    {advice, 87},
    {adviceDetail, 104},
  };
  showDisplayNotice(lines, 5);
}

bool serviceDisplayNotice() {
  if (!displayNoticeVisible) {
    return false;
  }
  if (readClock() < displayNoticeVisibleUntil) {
    return true;
  }

  displayNoticeVisible = false;
  displayNoticeVisibleUntil = 0;
  screenTime = displayNoticeSavedScreenTime;
  if (displayNoticeWokeDisplayFromSleep || screenTime > screenSaverTimeout) {
    enterDisplayScreensaver();
  } else if (delegatedControlState.active) {
    delegatedControlState.displayDirty = true;
    drawDelegatedControlScreen();
  } else {
    restoreInteractiveMenuDisplay();
  }
  displayNoticeWokeDisplayFromSleep = false;
  displayNoticeSavedScreenTime = 0;
  return false;
}

bool servicePresetSyncTransfer() {
  if (!presetSyncTransferActive) {
    return false;
  }

  drawPresetSyncTransferScreen();
  if (processIncomingMIDI()) {
    drawPresetSyncTransferScreen();
  }

  uint64_t now = readClock();
  if (now >= presetSyncTransferDeadline) {
    sendToLog("Preset-sync SysEx transfer window timed out.");
    presetSyncCancelReadTransfer();
    presetSyncCancelWriteTransfer();
    presetSyncTransferActive = false;
  } else if ((now - presetSyncTransferLastActivity) >= PRESET_SYNC_TRANSFER_IDLE_MICROS
             && !presetSyncReadTransfer.active
             && !presetSyncWriteTransfer.active) {
    presetSyncTransferActive = false;
  }
  if (!presetSyncTransferActive) {
    closePresetSyncTransferScreen();
  }
  return presetSyncTransferActive;
}

void setupGFX() {
  u8g2.begin();                      // Menu and graphics setup
  u8g2.setBusClock(1000000);         // Speed up display
  u8g2.setPowerSave(0);
  u8g2.setContrast(CONTRAST_AWAKE);  // Set contrast
  sendToLog("U8G2 graphics initialized.");
}

void applyDeviceDisplayRotation() {
  const byte hostRotation = delegatedControlState.displayRotation.load(std::memory_order_relaxed);
  const byte effectiveRotation = delegatedControlState.active && hostRotation < 4 ? hostRotation : deviceRotation;
  switch (displayRotationFromDeviceRotation(effectiveRotation)) {
    case 0:
      u8g2.setDisplayRotation(U8G2_R0);
      break;
    case 1:
      u8g2.setDisplayRotation(U8G2_R1);
      break;
    case 2:
      u8g2.setDisplayRotation(U8G2_R2);
      break;
    default:
      u8g2.setDisplayRotation(U8G2_R3);
      break;
  }
}

void drawCenteredBootloaderLine(uint8_t y, const char* text, bool bold) {
  u8g2.setFont(bold ? u8g2_font_7x14B_tf : u8g2_font_6x13_tf);
  int16_t x = static_cast<int16_t>((128 - u8g2.getStrWidth(text)) / 2);
  u8g2.drawStr(x > 0 ? x : 0, y, text);
}

void drawBootloaderInstructionLine(uint8_t y,
                                   const char* before,
                                   const char* boldText,
                                   const char* after) {
  u8g2.setFont(u8g2_font_6x13_tf);
  uint16_t beforeWidth = u8g2.getStrWidth(before);
  uint16_t afterWidth = u8g2.getStrWidth(after);
  u8g2.setFont(u8g2_font_6x13B_tf);
  uint16_t boldWidth = u8g2.getStrWidth(boldText);
  int16_t x = static_cast<int16_t>((128 - (beforeWidth + boldWidth + afterWidth)) / 2);
  if (x < 0) {
    x = 0;
  }
  u8g2.setFont(u8g2_font_6x13_tf);
  u8g2.drawStr(x, y, before);
  x += beforeWidth;
  u8g2.setFont(u8g2_font_6x13B_tf);
  u8g2.drawStr(x, y, boldText);
  x += boldWidth;
  u8g2.setFont(u8g2_font_6x13_tf);
  u8g2.drawStr(x, y, after);
}

void drawBootloaderReadyScreen() {
  wakeDisplayFromScreensaver();
  noteOverlayVisible = false;
  noteBadgeVisible = false;
  noteOverlayTemporaryWake = false;
  noteOverlayWokeDisplayFromSleep = false;

  u8g2.clearBuffer();
  drawCenteredBootloaderLine(22, "Ready to update!", true);
  drawBootloaderInstructionLine(52, "Copy the ", ".uf2", " file");
  drawBootloaderInstructionLine(76, "to the ", "RPI-RP2", " drive");
  drawCenteredBootloaderLine(100, "on your computer.", false);
  // This is the one transition where the framebuffer must reach the panel
  // before control leaves the firmware permanently.
  u8g2.sendBufferAndWait();
}

void rebootToBootloader() {
  dismissCommandWheelOverlay();
  drawBootloaderReadyScreen();
  clearLEDsAndWait();
  rp2040.rebootToBootloader();
}

void screenSaver() {
  bool temporaryDisplayWake = noteOverlayTemporaryWake || commandWheelOverlayTemporaryWakeActive();
  if (temporaryDisplayWake) {
    if (screenTime <= screenSaverTimeout) {
      screenTime = screenTime + lapTime;
    }
    wakeDisplayFromScreensaver();
    return;
  }

  if (screenTime <= screenSaverTimeout) {
    screenTime = screenTime + lapTime;
    wakeDisplayFromScreensaver();
  } else {
    if (!screenSaverOn) {
      bool commandOverlayWasActive = commandWheelOverlayActive();
      if (commandOverlayWasActive && wakePlayedNotesOverlayForHeldNotes()) {
        dismissCommandWheelOverlay();
        return;
      }
      dismissCommandWheelOverlay();
      enterDisplayScreensaver();
    }
  }
}
