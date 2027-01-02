#include "AppsMenu.h"

#include "../FirmwareModule.h"
#include "../engine/AppHost.h"
#include "../engine/AppStore.h"
#include "../sequencer/SequencerMode.h"
#include "../synth/SynthAppEngine.h"
#include "MenuAndDisplay.h"
#include "VirtualListMenu.h"

namespace {
struct AppRow {
  uint8_t objectId[AppImage::kObjectIdBytes];
  char name[20];  // The widest row.
  AppState state;
  bool sequencer = false;  // Part of the firmware, and not an app in the engine region.
};
// Read from flash when the list opens and freed when it closes.
std::vector<AppRow> rows;
bool rebuildPending = false;
uint8_t firstRow = 0;  // Highlighted when the list opens.

void readRows() {
  rows.clear();
  AppRow sequencer = { {}, "Sequencer", AppState::Ready, true };
  rows.push_back(sequencer);
  visitApps([](void*, uint16_t handle, const AppRecord& app) {
    // Firmware with this app built in offers its own.
    if (handle < BUILTIN_APP_HANDLE && isBuiltinApp(app.objectId())) return true;
    AppRow row = {};
    memcpy(row.objectId, app.objectId(), sizeof(row.objectId));
    snprintf(row.name, sizeof(row.name), "%s", app.name());
    row.state = app.state;
    rows.push_back(row);
    return true;
  }, nullptr);
}

uint16_t appRowCount(void*) { return rows.size(); }

bool appRowLabel(void*, uint16_t index, char* output, size_t outputLength) {
  snprintf(output, outputLength, "%s", rows[index].name);
  return true;
}

VirtualListMenuRowType appRowType(void*, uint16_t index) {
  return rows[index].state == AppState::Ready ? VirtualListMenuRowType::Button : VirtualListMenuRowType::Label;
}

bool appRowValue(void*, uint16_t index, char* output, size_t outputLength) {
  snprintf(output, outputLength, "%s", rows[index].state == AppState::Damaged ? "Damaged"
    : rows[index].state == AppState::New ? "New" : rows[index].state == AppState::Ready ? "" : "Update");
  return true;
}

// The open sequencer, or the synth app that the current sound plays with.
bool appRowIsCurrent(void*, uint16_t index) {
  if (rows[index].sequencer) return sequencerModeActive();
  return synthAppActive() && !memcmp(rows[index].objectId, requestedSynthApp().objectId, sizeof(rows[index].objectId));
}

// Starting a new app asks for a second press, and one that cannot run says why.
void selectAppRow(void*, uint16_t index) {
  if (rows[index].sequencer) requestSequencer();
  else requestApp(rows[index].objectId, true);
}

void closeAppsMenu(void*) { restoreInteractiveMenuDisplay(); }

void openList() {
  VirtualListMenuProvider provider;
  provider.title = "Apps";
  provider.getCount = appRowCount;
  provider.getLabel = appRowLabel;
  provider.getRowType = appRowType;
  provider.getValue = appRowValue;
  provider.isCurrent = appRowIsCurrent;
  provider.getInitialSelection = [](void*, uint16_t* index) { *index = firstRow; return true; };
  provider.select = selectAppRow;
  provider.close = closeAppsMenu;
  openVirtualListMenu(provider);
}
}  // namespace

void openAppsMenu() {
  readRows();
  firstRow = 0;
  openList();
}

void requestAppsMenuRebuild() { rebuildPending = true; }

void serviceAppsMenu() {
  uint16_t row;
  if (!virtualListMenuHighlightedRow(appRowCount, row)) {
    if (rows.capacity()) std::vector<AppRow>().swap(rows);
  } else if (rebuildPending) {
    // Stay on the same app, not on the same place: another may be there now.
    AppRow highlighted = {};
    if (row < rows.size()) highlighted = rows[row];
    readRows();
    firstRow = 0;
    for (size_t i = 0; i < rows.size(); ++i) {
      if (!memcmp(rows[i].objectId, highlighted.objectId, sizeof(highlighted.objectId))) firstRow = i;
    }
    openList();
  }
  rebuildPending = false;
}
