#include "SequencerMode.h"

#include <LittleFS.h>
#include "SequencerFileMenu.h"
#include "SequencerInput.h"
#include "SequencerLightMenu.h"
#include "SequencerManagedNotes.h"
#include "SequencerMemory.h"
#include "SequencerOverlay.h"
#include "SequencerPerformanceMonitor.h"
#include "SequencerPlaybackMenu.h"
#include "SequencerState.h"
#include "SequencerStorage.h"
#include "SequencerTools.h"
#include "SequencerTransport.h"
#include "SequencerUsbBackup.h"
#include "../menu/CommandWheelOverlay.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/Screens.h"
#include "../menu/VirtualListMenu.h"
#include "../synth/SynthAudio.h"

SequencerPhase sequencerPhase = SequencerPhase::Closed;

namespace {

void closeSequencer();

constexpr byte kSequencerMenuItemHeight = 10;
constexpr byte kSequencerMenuTopOffset = 22;
constexpr byte kSequencerMenuValuesLeftOffset = 78;
constexpr byte kSequencerMenuFilenameHeaderTop = 11;
constexpr byte kSequencerMenuFilenameHeaderTextX = 4;
constexpr byte kSequencerMenuFilenameHeaderDividerY = kSequencerMenuTopOffset - 2;

struct Data {
  GEMPage page{"Sequencer"};
  GEMItem keyboardItem{"Keyboard", closeSequencer};
  GEMAppearance appearance = {
    GEM_POINTER_ROW,
    GEM_ITEMS_COUNT_AUTO,
    kSequencerMenuItemHeight,
    kSequencerMenuTopOffset,
    kSequencerMenuValuesLeftOffset
  };
  char titleLabel[sequencer::kSequenceTitleLength] = "Sequencer";
  uint32_t titleSeenVersion = 0;
};
Data* data = nullptr;

bool sequencerDisplayOverlayActive() {
  return sequencer::performanceMonitorActive() ||
         sequencer::overviewActive() ||
         sequencer::hasSelectedStep() ||
         sequencer::toolMode() != sequencer::SequencerToolMode::Normal ||
         sequencer::sequencerIdleDisplayBlanked();
}

void refreshSequencerTitleRow(bool redrawIfVisible = false) {
  uint32_t titleVersion = sequencer::sequenceTitleVersion();
  const char* title = sequencer::sequenceTitle();
  if (titleVersion == data->titleSeenVersion && strcmp(data->titleLabel, title) == 0) {
    return;
  }

  snprintf(data->titleLabel, sizeof(data->titleLabel), "%s", title);
  data->titleSeenVersion = titleVersion;

  if (redrawIfVisible && sequencerModeActive() && menu.getCurrentMenuPage() == &data->page) {
    if (sequencerDisplayOverlayActive()) {
      sequencer::markOverlayDirty();
    } else {
      dismissCommandWheelOverlay();
      menu.drawMenu();
    }
  }
}

void copyFittingFilenameHeaderText(char* output, size_t outputLength) {
  if (outputLength == 0) {
    return;
  }

  output[0] = '\0';
  u8g2.setFont(GEM_FONT_BIG);
  const int maxWidth = static_cast<int>(u8g2.getDisplayWidth()) - (kSequencerMenuFilenameHeaderTextX * 2);
  for (size_t i = 0; data->titleLabel[i] != '\0' && i < outputLength - 1; ++i) {
    output[i] = data->titleLabel[i];
    output[i + 1] = '\0';
    if (u8g2.getStrWidth(output) > maxWidth) {
      output[i] = '\0';
      return;
    }
  }
}

// The two that hold the sequence come first. They stay after closing while there are
// unsaved changes, and then sit below whatever uses the memory next.
bool allocateMemory() {
  using namespace sequencer;
  return allocateState() && allocateStorage() && allocateManagedNotes() && allocateTransport()
      && allocateTools() && allocatePerformanceMonitor() && allocateInput() && allocateOverlay()
      && allocateUsbBackup() && allocate(data) && allocateFileMenu(data->page)
      && allocatePlaybackMenu(data->page) && allocateLightMenu(data->page);
}

void freeMemory() {
  using namespace sequencer;
  freeLightMenu();
  freePlaybackMenu();
  freeFileMenu();
  release(data);
  freeUsbBackup();
  freeOverlay();
  freeInput();
  freePerformanceMonitor();
  freeTools();
  freeTransport();
  freeManagedNotes();
  if (!sequenceDirty()) {
    freeStorage();
    freeState();
  }
}

void showSequencerPage() {
  deactivateVirtualListMenu();
  screenTime = 0;
  menu.setMenuPageCurrent(data->page);
  refreshSequencerTitleRow(false);
  dismissCommandWheelOverlay();
  menu.drawMenu();
}

void openSequencer() {
  const bool keptChanges = sequencer::sequenceDirty();
  if (!allocateMemory()) {
    freeMemory();
    sequencerPhase = SequencerPhase::Closed;
    const DisplayNoticeLine lines[] = { { "Not enough memory", 52 }, { "Restart and try again", 70 } };
    showDisplayNotice(lines, 2);
    return;
  }
  data->page.setAppearance(&data->appearance);
  data->page.addMenuItem(data->keyboardItem);
  sequencer::setupSequenceFileMenu();
  sequencer::setupPlaybackSettingsMenu();
  sequencer::setupLightSettingsMenu();
  panicStopOutput();
  const bool loaded = keptChanges || sequencer::loadRememberedSequence();
  sequencerPhase = SequencerPhase::Open;
  showSequencerPage();
  if (!loaded) sequencer::showStatusToast("Last file missing", "Started a new one");
}

// The Keyboard row. Its memory is freed on the next pass, when the menu is done with it.
void closeSequencer() {
  sequencer::exitUsbBackupMode();
  // A computer may have deleted or renamed the file, and then the only copy is in memory.
  if (sequencer::hasCurrentSequencePath() && !LittleFS.exists(sequencer::currentSequencePath())) {
    sequencer::markSequenceDirty();
  }
  sequencer::hidePerformanceMonitor();
  if (sequencer::transportRunning()) sequencer::toggleTransport();  // Also tells MIDI followers.
  panicStopOutput();
  sequencerPhase = SequencerPhase::CloseRequested;
  screenTime = 0;
  menuHome();
}

}  // namespace

void requestSequencer() {
  if (sequencerModeActive()) showSequencerPage();
  else sequencerPhase = SequencerPhase::OpenRequested;
}

void serviceSequencerMode() {
  if (sequencerPhase == SequencerPhase::CloseRequested) {
    freeMemory();
    sequencerPhase = SequencerPhase::Closed;
  } else if (sequencerPhase == SequencerPhase::OpenRequested) {
    openSequencer();
  }
  if (sequencerModeActive()) {
    refreshSequencerTitleRow(true);
    sequencer::serviceUsbBackup();
    if (sequencer::isUsbBackupActive()) {
      return;
    }
    sequencer::serviceInput();
    sequencer::serviceTransport();
    sequencer::serviceManagedNotes();
  }
}

void handleSequencerButtonEvent(byte buttonIndex, bool pressed) {
  if (sequencerModeActive()) {
    if (sequencer::isUsbBackupActive()) {
      return;
    }
    if (sequencer::handleFileMenuButtonEvent(buttonIndex, pressed)) {
      return;
    }
    sequencer::handleButtonEvent(buttonIndex, pressed);
  }
}

bool handleSequencerRotaryTurn(int8_t direction) {
  if (sequencerModeActive()) {
    if (sequencer::isUsbBackupActive()) {
      return false;
    }
    if (sequencer::handleFileMenuRotaryTurn(direction)) {
      return true;
    }
    if (!sequencer::sequencerOverlayOwnsEncoderInput()) {
      sequencer::releaseSequencerOverlayForMenuDisplay();
      return false;
    }
    if (sequencer::performanceMonitorActive()) {
      return true;
    }
    return sequencer::handleRotaryTurn(direction);
  }
  return false;
}

bool handleSequencerEncoderClick() {
  if (sequencerModeActive()) {
    if (sequencer::isUsbBackupActive()) {
      return false;
    }
    if (sequencer::handleFileMenuEncoderClick()) {
      return true;
    }
    if (!sequencer::sequencerOverlayOwnsEncoderInput()) {
      sequencer::releaseSequencerOverlayForMenuDisplay();
      return false;
    }
    if (sequencer::performanceMonitorActive()) {
      return true;
    }
    return sequencer::handleEncoderClick();
  }
  return false;
}

void drawSequencerModeDisplay() {
  if (sequencerModeActive()) {
    sequencer::serviceSequenceFileMenu();
    if (sequencer::fileNamingActive()) {
      sequencer::drawFileMenuOverlay();
      return;
    }
    if (sequencer::toolMode() == sequencer::SequencerToolMode::StatusMessage) {
      sequencer::drawSequencerOverlay();
      return;
    }
    if (sequencer::fileWorkflowActive() || menu.getCurrentMenuPage() != &data->page) {
      sequencer::releaseSequencerOverlayForMenuDisplay();
      return;
    }
    sequencer::drawSequencerOverlay();
  }
}

void drawSequencerMenuFilenameHeader() {
  if (!sequencerModeActive() || menu.getCurrentMenuPage() != &data->page) {
    return;
  }

  refreshSequencerTitleRow(false);

  char visibleTitle[sequencer::kSequenceTitleLength] = "";
  copyFittingFilenameHeaderText(visibleTitle, sizeof(visibleTitle));

  u8g2.setDrawColor(1);
  u8g2.setFontPosTop();
  u8g2.setFont(GEM_FONT_BIG);
  u8g2.drawStr(kSequencerMenuFilenameHeaderTextX, kSequencerMenuFilenameHeaderTop, visibleTitle);
  u8g2.drawHLine(0, kSequencerMenuFilenameHeaderDividerY, u8g2.getDisplayWidth());
  u8g2.setDrawColor(1);
}

void restoreSequencerDisplayAfterPlayedNotesOverlay() {
  if (sequencerModeActive()) {
    sequencer::serviceSequenceFileMenu();
    if (sequencer::fileNamingActive()) {
      sequencer::drawFileMenuOverlay();
      return;
    }
    if (sequencer::performanceMonitorActive() ||
        sequencer::overviewActive() ||
        sequencer::hasSelectedStep() ||
        sequencer::toolMode() != sequencer::SequencerToolMode::Normal) {
      sequencer::markOverlayDirty();
      sequencer::drawSequencerOverlay();
      return;
    }
    if (sequencer::sequencerIdleDisplayBlanked()) {
      sequencer::redrawSequencerIdleBlankDisplay();
      return;
    }
  }
  restoreInteractiveMenuDisplay();
}

void handleSequencerExternalMidiRealtime(uint8_t status) {
  if (!sequencerModeActive()) {
    return;
  }

  switch (status) {
    case 0xF8:
      sequencer::handleExternalMidiClock();
      break;
    case 0xFA:
      sequencer::handleExternalMidiStart();
      break;
    case 0xFB:
      sequencer::handleExternalMidiContinue();
      break;
    case 0xFC:
      sequencer::handleExternalMidiStop();
      break;
    default:
      break;
  }
}
