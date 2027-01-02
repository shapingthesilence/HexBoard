#include "SynthAppMenu.h"

#include "../FirmwareModule.h"
#include "../storage/Settings.h"
#include "../synth/SynthAppEngine.h"
#include "MenuAndDisplay.h"
#include "VirtualListMenu.h"

char synthAppMenuLabel[40] = "App:";

// The rows are read from the app in the engine region, so each of these checks that
// it is still there: Sync can change the sound while the list is open.
namespace {
// What the list was opened for.
uint8_t listedApp[sizeof(SynthAppReference::objectId)];
bool listedAppActive = false;

uint16_t rowCount(void*) { return synthAppParameterCount(); }

bool rowLabel(void*, uint16_t index, char* output, size_t outputLength) {
  if (index >= synthAppParameterCount()) return false;
  snprintf(output, outputLength, "%s", synthAppParameter(index).name);
  return true;
}

bool rowValue(void*, uint16_t index, char* output, size_t outputLength) {
  if (index >= synthAppParameterCount()) return false;
  const HbParameter& parameter = synthAppParameter(index);
  const uint8_t value = synthAppValue(index);
  if (parameter.choices) snprintf(output, outputLength, "%s", parameter.choices[value]);
  else snprintf(output, outputLength, "%u", static_cast<unsigned>(value));
  return true;
}

void adjustRow(void*, uint16_t index, int delta) {
  if (index >= synthAppParameterCount()) return;
  // Clockwise raises the value, as on the Synth page. Lists report it as -1.
  const int next = synthAppValue(index) - delta;
  if (next < 0 || next > synthAppParameter(index).maximum) return;
  setSynthAppValue(index, static_cast<uint8_t>(next));
  markSettingsDirty();
}
}  // namespace

void updateSynthAppMenuLabel() {
  snprintf(synthAppMenuLabel, sizeof(synthAppMenuLabel), "App:%s", requestedSynthApp().name);
}

void openSynthAppMenu() {
  VirtualListMenuProvider provider;
  provider.title = requestedSynthApp().name;
  provider.getCount = rowCount;
  provider.getLabel = rowLabel;
  provider.getRowType = [](void*, uint16_t) { return VirtualListMenuRowType::Value; };
  provider.getValue = rowValue;
  provider.adjust = adjustRow;
  provider.close = [](void*) { menuSynthOptionsHome(); };
  memcpy(listedApp, requestedSynthApp().objectId, sizeof(listedApp));
  listedAppActive = synthAppActive();
  provider.emptyLabel = synthAppActive() ? "No settings" : "App not loaded";
  openVirtualListMenu(provider);
}

void refreshSynthAppMenu() {
  if (!synthAppMenuIsOpen()) return;
  if (listedAppActive == synthAppActive() && !memcmp(listedApp, requestedSynthApp().objectId, sizeof(listedApp))) {
    redrawVirtualListMenu();  // Stay on the same row.
  } else {
    openSynthAppMenu();
  }
}

bool synthAppMenuIsOpen() {
  uint16_t row;
  return virtualListMenuHighlightedRow(rowCount, row);
}
