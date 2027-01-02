// The menu rows that name the current tuning, layout, scale, sound or wavetable
// and open a list to choose another. A name too long for the row scrolls.
#include "LauncherLabels.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/RuntimeDefaults.h"
#include "../hardware/GridState.h"
#include "../midi/MidiTransport.h"
#include "../model/ScalePalettePreset.h"
#include "../storage/PresetSync.h"
#include "../storage/SynthPresetStorage.h"
#include "../storage/SynthWavetableStorage.h"
#include "../synth/SynthAppEngine.h"
#include "../synth/SynthAudio.h"
#include "AppsMenu.h"
#include "CommandWheelOverlay.h"
#include "GeometryMenu.h"
#include "MenuAndDisplay.h"
#include "Screens.h"
#include "PlayedNotesOverlay.h"
#include "SynthAppMenu.h"
#include "SynthPresetMenu.h"
#include "SynthWavetableMenu.h"
#include "VirtualListMenu.h"

constexpr uint8_t VIRTUAL_LIST_LAUNCHER_VISIBLE_CHARS = 19;
constexpr uint64_t VIRTUAL_LIST_LAUNCHER_SCROLL_START_DELAY_MICROS = 1500000ULL;
constexpr uint64_t VIRTUAL_LIST_LAUNCHER_SCROLL_END_DELAY_MICROS = 1000000ULL;
constexpr uint64_t VIRTUAL_LIST_LAUNCHER_SCROLL_INTERVAL_MICROS = 250000ULL;

GEMPage* virtualListLauncherFocusedPage = nullptr;
GEMItem* virtualListLauncherFocusedItem = nullptr;
uint64_t virtualListLauncherFocusStartMicros = 0;
uint16_t virtualListLauncherScrollOffset = 0;
bool virtualListLauncherScrollApplied = false;
char virtualListLauncherValueBuffer[SYNTH_WAVETABLE_MENU_LABEL_LENGTH] = {};

char mainTuningMenuLabel[40] = "Tuning";
char mainLayoutMenuLabel[40] = "Layout";
char mainScaleMenuLabel[40] = "Scale";
char mainSynthPresetMenuLabel[48] = "Sound:Current";
char synthPresetMenuLabel[48] = "Sound:Current";

void updateMainMenuDynamicLabels() {
  snprintf(mainTuningMenuLabel,
           sizeof(mainTuningMenuLabel),
           "Tuning:%s",
           current.tuning().name ? current.tuning().name : "Current");
  snprintf(mainLayoutMenuLabel,
           sizeof(mainLayoutMenuLabel),
           "Layout:%s",
           current.layout().name ? current.layout().name : "Current");
  snprintf(mainScaleMenuLabel,
           sizeof(mainScaleMenuLabel),
           "Scale:%s",
           current.scale().name ? current.scale().name : "Current");
  snprintf(mainSynthPresetMenuLabel,
           sizeof(mainSynthPresetMenuLabel),
           "Sound:%s%s",
           currentSynthPresetRuntimeModified() ? "*" : "",
           currentSynthPresetDisplayName());
  snprintf(synthPresetMenuLabel,
           sizeof(synthPresetMenuLabel),
           "Sound:%s%s",
           currentSynthPresetRuntimeModified() ? "*" : "",
           currentSynthPresetDisplayName());
}

void restoreVirtualListLauncherLabels() {
  updateMainMenuDynamicLabels();
  updateCurrentSynthWavetableMenuLabel();
  updateSynthAppMenuLabel();
}

bool virtualListLauncherLabelParts(GEMItem* item,
                                   char*& label,
                                   size_t& labelLength,
                                   const char*& prefix,
                                   const char*& value) {
  label = nullptr;
  labelLength = 0;
  prefix = "";
  value = "";

  if (item == &menuGotoTuning) {
    label = mainTuningMenuLabel;
    labelLength = sizeof(mainTuningMenuLabel);
    prefix = "Tuning:";
    value = current.tuning().name ? current.tuning().name : "Current";
  } else if (item == &menuGotoLayout) {
    label = mainLayoutMenuLabel;
    labelLength = sizeof(mainLayoutMenuLabel);
    prefix = "Layout:";
    value = current.layout().name ? current.layout().name : "Current";
  } else if (item == &menuGotoScales) {
    label = mainScaleMenuLabel;
    labelLength = sizeof(mainScaleMenuLabel);
    prefix = "Scale:";
    value = current.scale().name ? current.scale().name : "Current";
  } else if (item == &menuGotoMainSynthPresetLoad) {
    label = mainSynthPresetMenuLabel;
    labelLength = sizeof(mainSynthPresetMenuLabel);
    prefix = currentSynthPresetRuntimeModified() ? "Sound:*" : "Sound:";
    value = currentSynthPresetDisplayName();
  } else if (item == &menuGotoSynthPresetLoad) {
    label = synthPresetMenuLabel;
    labelLength = sizeof(synthPresetMenuLabel);
    prefix = currentSynthPresetRuntimeModified() ? "Sound:*" : "Sound:";
    value = currentSynthPresetDisplayName();
  } else if (item == &menuGotoSynthApp) {
    label = synthAppMenuLabel;
    labelLength = sizeof(synthAppMenuLabel);
    prefix = "App:";
    value = requestedSynthApp().name;
  } else if (item == &menuGotoSynthWavetableLoad) {
    label = currentSynthWavetableMenuLabel;
    labelLength = sizeof(currentSynthWavetableMenuLabel);
    prefix = "WT:";
    const char* name = loadedSynthWavetableName[0] ? loadedSynthWavetableName : currentSynthWavetableName;
    const char* folder = loadedSynthWavetableFolderPath[0] ? loadedSynthWavetableFolderPath : currentSynthWavetableFolderPath;
    if (!name || !name[0]) {
      name = SYNTH_WAVETABLE_BASIC_NAME;
    }
    if (!folder || !folder[0]
        || strcmp(folder, SYNTH_WAVETABLE_BUILTIN_FOLDER) == 0
        || strcmp(folder, SYNTH_WAVETABLE_ROOT_FOLDER) == 0) {
      snprintf(virtualListLauncherValueBuffer, sizeof(virtualListLauncherValueBuffer), "%s", name);
    } else {
      char folderLabel[SYNTH_WAVETABLE_MENU_LABEL_LENGTH] = {};
      synthPresetFolderLabel(folder, folderLabel, sizeof(folderLabel));
      snprintf(virtualListLauncherValueBuffer,
               sizeof(virtualListLauncherValueBuffer),
               "%s/%s",
               folderLabel,
               name);
    }
    value = virtualListLauncherValueBuffer;
  } else {
    return false;
  }
  return label && labelLength > 0 && value;
}

bool menuLauncherRowText(GEMItem* item, const char*& prefix, const char*& value) {
  char* label = nullptr;
  size_t labelLength = 0;
  return virtualListLauncherLabelParts(item, label, labelLength, prefix, value);
}

uint8_t launcherValueWindowLength(const char* prefix) {
  size_t prefixLength = strlen(prefix);
  if (prefixLength >= VIRTUAL_LIST_LAUNCHER_VISIBLE_CHARS) {
    return 0;
  }
  return static_cast<uint8_t>(VIRTUAL_LIST_LAUNCHER_VISIBLE_CHARS - prefixLength);
}

void writeVirtualListLauncherLabel(char* label,
                                   size_t labelLength,
                                   const char* prefix,
                                   const char* value,
                                   uint16_t offset) {
  if (!label || labelLength == 0) {
    return;
  }
  label[0] = '\0';

  uint8_t windowLength = launcherValueWindowLength(prefix);
  if (windowLength == 0) {
    snprintf(label, labelLength, "%.*s", VIRTUAL_LIST_LAUNCHER_VISIBLE_CHARS, prefix);
    return;
  }

  char visibleValue[VIRTUAL_LIST_LAUNCHER_VISIBLE_CHARS + 1] = {};
  size_t valueLength = strlen(value);
  if (valueLength <= windowLength) {
    snprintf(visibleValue, sizeof(visibleValue), "%s", value);
  } else {
    for (uint8_t i = 0; i < windowLength && offset + i < valueLength; ++i) {
      visibleValue[i] = value[offset + i];
    }
    visibleValue[windowLength] = '\0';
  }
  snprintf(label, labelLength, "%s%s", prefix, visibleValue);
}

void resetVirtualListLauncherScrollTracking(bool restoreLabels) {
  if (restoreLabels && virtualListLauncherScrollApplied) {
    restoreVirtualListLauncherLabels();
  }
  virtualListLauncherFocusedPage = nullptr;
  virtualListLauncherFocusedItem = nullptr;
  virtualListLauncherFocusStartMicros = 0;
  virtualListLauncherScrollOffset = 0;
  virtualListLauncherScrollApplied = false;
}

void redrawMenuAfterVirtualListLauncherScroll() {
  menu.drawMenu();
  if (!noteBadgeVisible) {
    noteOverlayDirty = true;
  }
}

static bool virtualListLauncherPageHidden() {
  return virtualListMenuIsActive()
         || delegatedControlState.active
         || presetSyncTransferActive
         || flashSaveScreenVisible
         || displayNoticeVisible  // The menu is drawn when it ends.
         || commandWheelOverlayActive()
         || noteBadgeVisible
         || noteOverlayVisible
         || screenSaverOn;
}

// An audition ends one loop after its list closes, so the labels drawn on the
// way out still name the auditioned item. Redraw them for the chosen one.
void refreshVirtualListLauncherLabels() {
  resetVirtualListLauncherScrollTracking(false);
  restoreVirtualListLauncherLabels();
  if (!virtualListLauncherPageHidden()) {
    menu.drawMenu();
  }
}

void serviceVirtualListLauncherLabelScroll() {
  if (virtualListLauncherPageHidden()) {
    resetVirtualListLauncherScrollTracking(true);
    return;
  }

  GEMPage* currentPage = menu.getCurrentMenuPage();
  GEMItem* currentItem = currentPage ? currentPage->getCurrentMenuItem() : nullptr;
  bool focusChanged = currentPage != virtualListLauncherFocusedPage
                      || currentItem != virtualListLauncherFocusedItem;
  bool needsRedraw = false;
  if (focusChanged) {
    if (virtualListLauncherScrollApplied) {
      restoreVirtualListLauncherLabels();
      needsRedraw = true;
    }
    virtualListLauncherFocusedPage = currentPage;
    virtualListLauncherFocusedItem = currentItem;
    virtualListLauncherFocusStartMicros = runTime;
    virtualListLauncherScrollOffset = 0;
    virtualListLauncherScrollApplied = false;
  }

  char* label = nullptr;
  size_t labelLength = 0;
  const char* prefix = "";
  const char* value = "";
  if (!virtualListLauncherLabelParts(currentItem, label, labelLength, prefix, value)) {
    if (needsRedraw) {
      redrawMenuAfterVirtualListLauncherScroll();
    }
    return;
  }

  uint8_t windowLength = launcherValueWindowLength(prefix);
  size_t valueLength = strlen(value);
  if (windowLength == 0 || valueLength <= windowLength) {
    if (needsRedraw) {
      redrawMenuAfterVirtualListLauncherScroll();
    }
    return;
  }

  uint16_t maxOffset = static_cast<uint16_t>(valueLength - windowLength);
  uint64_t scrollDuration = static_cast<uint64_t>(maxOffset) * VIRTUAL_LIST_LAUNCHER_SCROLL_INTERVAL_MICROS;
  uint64_t cycleLength = VIRTUAL_LIST_LAUNCHER_SCROLL_START_DELAY_MICROS
                         + scrollDuration
                         + VIRTUAL_LIST_LAUNCHER_SCROLL_END_DELAY_MICROS;
  uint64_t cycleElapsed = (runTime - virtualListLauncherFocusStartMicros) % cycleLength;
  uint16_t nextOffset = 0;
  if (cycleElapsed < VIRTUAL_LIST_LAUNCHER_SCROLL_START_DELAY_MICROS) {
    nextOffset = 0;
  } else if (cycleElapsed < VIRTUAL_LIST_LAUNCHER_SCROLL_START_DELAY_MICROS + scrollDuration) {
    uint64_t scrollElapsed = cycleElapsed - VIRTUAL_LIST_LAUNCHER_SCROLL_START_DELAY_MICROS;
    nextOffset = static_cast<uint16_t>(
      std::min<uint64_t>((scrollElapsed / VIRTUAL_LIST_LAUNCHER_SCROLL_INTERVAL_MICROS) + 1, maxOffset)
    );
  } else {
    nextOffset = maxOffset;
  }
  if (nextOffset == 0 && !virtualListLauncherScrollApplied) {
    if (needsRedraw) {
      redrawMenuAfterVirtualListLauncherScroll();
    }
    return;
  }
  if (!virtualListLauncherScrollApplied || nextOffset != virtualListLauncherScrollOffset) {
    writeVirtualListLauncherLabel(label, labelLength, prefix, value, nextOffset);
    virtualListLauncherScrollOffset = nextOffset;
    virtualListLauncherScrollApplied = true;
    redrawMenuAfterVirtualListLauncherScroll();
  } else if (needsRedraw) {
    redrawMenuAfterVirtualListLauncherScroll();
  }
}

bool handleVirtualListLauncherKey(byte keyCode) {
  if (keyCode != GEM_KEY_OK && keyCode != GEM_KEY_RIGHT) {
    return false;
  }

  GEMPage* currentPage = menu.getCurrentMenuPage();
  if (!currentPage) {
    return false;
  }

  GEMItem* currentItem = currentPage->getCurrentMenuItem();
  if (currentItem == &menuGotoTuning) {
    openUserGeometryTuningMenu();
  } else if (currentItem == &menuGotoLayout) {
    openUserGeometryLayoutMenu();
  } else if (currentItem == &menuGotoScales) {
    openUserGeometryScaleMenu();
  } else if (currentItem == &menuGotoMainSynthPresetLoad) {
    openMainSynthPresetLoadMenu();
  } else if (currentItem == &menuGotoSynthPresetLoad) {
    openSynthPresetLoadMenu();
  } else if (currentItem == &menuGotoSynthPresetSave) {
    openSynthPresetSaveMenu();
  } else if (currentItem == &menuGotoSynthWavetableLoad) {
    openSynthWavetableLoadMenu();
  } else if (currentItem == &menuGotoSynthApp) {
    openSynthAppMenu();
  } else if (currentItem == &menuGotoApps) {
    openAppsMenu();
  } else {
    return false;
  }
  return true;
}
