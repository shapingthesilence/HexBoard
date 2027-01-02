#include "SequencerFileMenu.h"

#include <ctype.h>
#include <string.h>

#include "../app/DiagnosticsTiming.h"
#include "../app/RuntimeDefaults.h"
#include "../hardware/LedRender.h"
#include "../menu/CommandWheelOverlay.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/PlayedNotesOverlay.h"
#include "../menu/VirtualListMenu.h"
#include "../storage/Settings.h"
#include "../storage/SynthPresetStorage.h"
#include "SequencerManagedNotes.h"
#include "SequencerMemory.h"
#include "SequencerOverlay.h"
#include "SequencerStorage.h"
#include "SequencerStringUtils.h"
#include "SequencerTools.h"
#include "SequencerTransport.h"
#include "SequencerUsbBackup.h"

namespace sequencer {
namespace {

constexpr size_t kBrowserTitleLength = 20;
constexpr size_t kBrowserLabelLength = 28;
constexpr uint16_t kNoRowIndex = 0xFFFFu;
constexpr uint16_t kBrowserCacheRows = 8;
constexpr float kNamingBlueHue = 250.0f;
constexpr byte kNamingBlueValue = 211;

enum class BrowserMode : byte {
  None,
  Load,
  SaveNew,
  CreateFolder,
  Manage
};

enum class RowKind : byte {
  SaveHere,
  CreateHere,
  NewFolder,
  ThisFolder,
  Folder,
  File
};

enum class NamingTarget : byte {
  None,
  Sequence,
  Folder,
  RenameSequence,
  RenameFolder
};

enum class NamingAction : byte {
  InsertChar,
  Backspace,
  Cancel
};

struct BrowserRow {
  RowKind kind = RowKind::File;
  bool isFolder = false;
  char path[kSequencePathLength] = "";
  char label[kBrowserLabelLength] = "";
};

struct NamingKey {
  byte buttonIndex = 0;
  NamingAction action = NamingAction::InsertChar;
  char character = '\0';
};

const NamingKey kNamingKeys[] = {
  { 1, NamingAction::InsertChar, 'A' },
  { 2, NamingAction::InsertChar, 'B' },
  { 3, NamingAction::InsertChar, 'C' },
  { 4, NamingAction::InsertChar, 'D' },
  { 5, NamingAction::InsertChar, 'E' },
  { 6, NamingAction::InsertChar, 'F' },
  { 7, NamingAction::InsertChar, 'G' },
  { 8, NamingAction::InsertChar, 'H' },
  { 10, NamingAction::InsertChar, 'I' },
  { 11, NamingAction::InsertChar, 'J' },
  { 12, NamingAction::InsertChar, 'K' },
  { 13, NamingAction::InsertChar, 'L' },
  { 14, NamingAction::InsertChar, 'M' },
  { 15, NamingAction::InsertChar, 'N' },
  { 16, NamingAction::InsertChar, 'O' },
  { 17, NamingAction::InsertChar, 'P' },
  { 21, NamingAction::InsertChar, 'Q' },
  { 22, NamingAction::InsertChar, 'R' },
  { 23, NamingAction::InsertChar, 'S' },
  { 24, NamingAction::InsertChar, 'T' },
  { 25, NamingAction::InsertChar, 'U' },
  { 26, NamingAction::InsertChar, 'V' },
  { 27, NamingAction::InsertChar, 'W' },
  { 28, NamingAction::InsertChar, 'X' },
  { 30, NamingAction::InsertChar, 'Y' },
  { 31, NamingAction::InsertChar, 'Z' },
  { 32, NamingAction::InsertChar, ' ' },
  { 33, NamingAction::InsertChar, '-' },
  { 34, NamingAction::InsertChar, '1' },
  { 35, NamingAction::InsertChar, '2' },
  { 36, NamingAction::InsertChar, '3' },
  { 37, NamingAction::InsertChar, '4' },
  { 38, NamingAction::InsertChar, '5' },
  { 41, NamingAction::Backspace, '\0' },
  { 42, NamingAction::InsertChar, '6' },
  { 43, NamingAction::InsertChar, '7' },
  { 44, NamingAction::InsertChar, '8' },
  { 45, NamingAction::InsertChar, '9' },
  { 46, NamingAction::InsertChar, '0' },
  { 82, NamingAction::Cancel, '\0' }
};

void actionRenameCallback();
void actionDeleteCallback();
void actionCancelCallback();
void confirmDeleteCallback();
void cancelDeleteCallback();
void promptCallback();
void usbBackupStatusCallback();
void startUsbBackupCallback();
void stopUsbBackupCallback();
void usbBackupPromptCallback();
void confirmUsbBackupExitCallback();
void cancelUsbBackupExitCallback();
void confirmUsbBackupStopCallback();
void cancelUsbBackupStopCallback();
void newSequenceCallback();
void saveSequenceCallback();
void saveNewCallback();
void loadCallback();
void revertCallback();
void createFolderCallback();
void manageCallback();

struct Data {
  explicit Data(GEMPage& page) : sequencerPage(page) {}

  GEMPage& sequencerPage;
  GEMPage* lastMenuPage = nullptr;
  bool fileUiActive = false;
  BrowserMode browserMode = BrowserMode::None;
  char browserPath[kSequencePathLength] = "";
  char browserTitle[kBrowserTitleLength] = "Sequences";
  char emptyLabel[kBrowserLabelLength] = "No Sequences";
  char actionTargetPath[kSequencePathLength] = "";
  bool actionTargetIsFolder = false;
  char deleteTargetPath[kSequencePathLength] = "";
  bool deleteTargetIsFolder = false;
  char promptLineOne[kBrowserLabelLength] = "";
  char promptLineTwo[kBrowserLabelLength] = "";
  char promptLineThree[kBrowserLabelLength] = "";
  char promptLineFour[kBrowserLabelLength] = "";
  char usbBackupStatusLineOne[kBrowserLabelLength] = "USB Backup Off";
  char usbBackupStatusLineTwo[kBrowserLabelLength] = "Host tool idle";
  NamingTarget namingTarget = NamingTarget::None;
  char namingBuffer[kSequenceNameLength + 1] = "";
  byte namingLength = 0;
  char renameSourcePath[kSequencePathLength] = "";
  char namingErrorOne[20] = "";
  char namingErrorTwo[20] = "";
  bool browserCountsValid = false;
  BrowserMode browserCountsMode = BrowserMode::None;
  char browserCountsPath[kSequencePathLength] = "";
  uint16_t cachedActionCount = 0;
  uint16_t cachedFolderCount = 0;
  uint16_t cachedFileCount = 0;
  uint16_t cachedTotalCount = 0;
  bool browserRowsValid = false;
  BrowserMode browserRowsMode = BrowserMode::None;
  char browserRowsPath[kSequencePathLength] = "";
  uint16_t browserRowsFirstIndex = kNoRowIndex;
  uint16_t browserRowsCount = 0;
  BrowserRow browserRows[kBrowserCacheRows];
  GEMPage fileMenuPage{"File Management", sequencerPage};
  GEMItem fileMenuLink{"File Management", fileMenuPage};
  GEMItem newItem{"New", newSequenceCallback};
  GEMItem saveItem{"Save", saveSequenceCallback};
  GEMItem saveNewItem{"Save New", saveNewCallback};
  GEMItem loadItem{"Load", loadCallback};
  GEMItem revertItem{"Revert", revertCallback};
  GEMItem createFolderItem{"Create Folder", createFolderCallback};
  GEMItem manageItem{"Rename/Delete", manageCallback};
  GEMPage usbBackupPage{"USB Backup", fileMenuPage};
  GEMPage usbBackupExitPage{"Leave Backup?", usbBackupPage};
  GEMPage usbBackupStopPage{"Stop Session?", usbBackupPage};
  GEMItem usbBackupLinkItem{"USB Backup", usbBackupPage};
  GEMItem usbBackupStatusOneItem{usbBackupStatusLineOne, usbBackupStatusCallback};
  GEMItem usbBackupStatusTwoItem{usbBackupStatusLineTwo, usbBackupStatusCallback};
  GEMItem usbBackupStartItem{"Start Session", startUsbBackupCallback};
  GEMItem usbBackupStopItem{"Stop Session", stopUsbBackupCallback};
  GEMItem usbBackupExitPromptOneItem{"Leaving this page", usbBackupPromptCallback};
  GEMItem usbBackupExitPromptTwoItem{"will close", usbBackupPromptCallback};
  GEMItem usbBackupExitPromptThreeItem{"USB Backup.", usbBackupPromptCallback};
  GEMItem usbBackupExitPromptFourItem{"Continue?", usbBackupPromptCallback};
  GEMItem usbBackupExitYesItem{"Yes, Leave", confirmUsbBackupExitCallback};
  GEMItem usbBackupExitNoItem{"No, Stay", cancelUsbBackupExitCallback};
  GEMItem usbBackupStopPromptOneItem{"Stopping this", usbBackupPromptCallback};
  GEMItem usbBackupStopPromptTwoItem{"session ends", usbBackupPromptCallback};
  GEMItem usbBackupStopPromptThreeItem{"any transfer.", usbBackupPromptCallback};
  GEMItem usbBackupStopPromptFourItem{"Continue?", usbBackupPromptCallback};
  GEMItem usbBackupStopYesItem{"Yes, Stop", confirmUsbBackupStopCallback};
  GEMItem usbBackupStopNoItem{"No, Stay", cancelUsbBackupStopCallback};
  GEMPage actionPage{"File Action?"};
  GEMItem actionPromptOneItem{promptLineOne, promptCallback};
  GEMItem actionPromptTwoItem{promptLineTwo, promptCallback};
  GEMItem actionPromptThreeItem{promptLineThree, promptCallback};
  GEMItem actionPromptFourItem{promptLineFour, promptCallback};
  GEMItem actionRenameItem{"Rename", actionRenameCallback};
  GEMItem actionDeleteItem{"Delete", actionDeleteCallback};
  GEMItem actionCancelItem{"Cancel", actionCancelCallback};
  GEMPage deletePage{"Delete File?"};
  GEMItem deletePromptOneItem{promptLineOne, promptCallback};
  GEMItem deletePromptTwoItem{promptLineTwo, promptCallback};
  GEMItem deletePromptThreeItem{promptLineThree, promptCallback};
  GEMItem deletePromptFourItem{promptLineFour, promptCallback};
  GEMItem deleteYesItem{"Yes, Delete", confirmDeleteCallback};
  GEMItem deleteCancelItem{"Cancel", cancelDeleteCallback};
};
Data* data = nullptr;

template <typename Operation>
bool runFlashSafeFileMenuWrite(Operation operation) {
  beginFlashSafeWrite();
  bool ok = operation();
  endFlashSafeWrite();
  return ok;
}

void openBrowser(BrowserMode mode);
void showBrowser();
void returnToSequencerMenu();
void openActionPage();
void actionRenameCallback();
void actionDeleteCallback();
void actionCancelCallback();
void confirmDeleteCallback();
void cancelDeleteCallback();
void promptCallback();
void usbBackupStatusCallback();
void startUsbBackupCallback();
void stopUsbBackupCallback();
void usbBackupPromptCallback();
void confirmUsbBackupExitCallback();
void cancelUsbBackupExitCallback();
void confirmUsbBackupStopCallback();
void cancelUsbBackupStopCallback();

bool safeBrowserPath(const char* path) {
  return path != nullptr && sequencePathIsSafeStoragePath(path) && !sequencePathIsFile(path);
}

bool entryNameIsHidden(const char* name) {
  return name == nullptr || name[0] == '\0' || name[0] == '.';
}

void formatEntryLabel(const char* path, bool isFolder, char* output, size_t outputLength) {
  extractSequenceDisplayName(path, output, outputLength);
  if (output[0] == '\0') {
    copyBoundedString(output, outputLength, isFolder ? "Folder" : "Sequence");
  }
  if (isFolder) {
    appendBoundedString(output, outputLength, "/");
  }
}

void folderDisplayName(const char* path, char* output, size_t outputLength) {
  if (sequencePathIsRoot(path)) {
    copyBoundedString(output, outputLength, "Sequences");
    return;
  }
  extractSequenceDisplayName(path, output, outputLength);
  if (output[0] == '\0') {
    copyBoundedString(output, outputLength, "Folder");
  }
}

bool browserIncludesFiles() {
  return data->browserMode == BrowserMode::Load || data->browserMode == BrowserMode::Manage;
}

void suggestNewSequenceName(char* output, size_t outputLength) {
  if (outputLength == 0) {
    return;
  }
  output[0] = '\0';

  for (unsigned number = 0; number <= 9999; ++number) {
    char candidate[kSequenceNameLength + 1] = "";
    char leaf[32] = "";
    char path[kSequencePathLength] = "";
    if (number == 0) {
      copyBoundedString(candidate, sizeof(candidate), "New");
    } else {
      snprintf(candidate, sizeof(candidate), "New %03u", number);
    }
    snprintf(leaf, sizeof(leaf), "%s%s", candidate, kSequenceFileExtension);
    joinSequencePath(data->browserPath, leaf, path, sizeof(path));
    if (!LittleFS.exists(path)) {
      copyBoundedString(output, outputLength, candidate);
      return;
    }
  }

  copyBoundedString(output, outputLength, "New");
}

uint16_t browserActionRowCount() {
  switch (data->browserMode) {
    case BrowserMode::SaveNew:
      return 2;
    case BrowserMode::CreateFolder:
      return 1;
    case BrowserMode::Manage:
      return sequencePathIsRoot(data->browserPath) ? 0 : 1;
    case BrowserMode::Load:
    case BrowserMode::None:
    default:
      return 0;
  }
}

void invalidateBrowserRowsCache() {
  data->browserRowsValid = false;
  data->browserRowsMode = BrowserMode::None;
  data->browserRowsPath[0] = '\0';
  data->browserRowsFirstIndex = kNoRowIndex;
  data->browserRowsCount = 0;
}

void invalidateBrowserCache() {
  data->browserCountsValid = false;
  data->browserCountsMode = BrowserMode::None;
  data->browserCountsPath[0] = '\0';
  data->cachedActionCount = 0;
  data->cachedFolderCount = 0;
  data->cachedFileCount = 0;
  data->cachedTotalCount = 0;
  invalidateBrowserRowsCache();
}

bool browserCacheMatches(BrowserMode cachedMode, const char* cachedPath) {
  return cachedMode == data->browserMode && strcmp(cachedPath, data->browserPath) == 0;
}

uint16_t minBrowserIndex(uint16_t lhs, uint16_t rhs) {
  return lhs < rhs ? lhs : rhs;
}

uint16_t maxBrowserIndex(uint16_t lhs, uint16_t rhs) {
  return lhs > rhs ? lhs : rhs;
}

bool actionRow(uint16_t index, BrowserRow& row) {
  if (data->browserMode == BrowserMode::SaveNew) {
    if (index == 0) {
      row.kind = RowKind::SaveHere;
      copyBoundedString(row.label, sizeof(row.label), "Save Here");
      return true;
    }
    if (index == 1) {
      row.kind = RowKind::NewFolder;
      row.isFolder = true;
      copyBoundedString(row.label, sizeof(row.label), "New Folder");
      return true;
    }
  } else if (data->browserMode == BrowserMode::CreateFolder) {
    if (index == 0) {
      row.kind = RowKind::CreateHere;
      row.isFolder = true;
      copyBoundedString(row.label, sizeof(row.label), "Create Here");
      return true;
    }
  } else if (data->browserMode == BrowserMode::Manage && !sequencePathIsRoot(data->browserPath)) {
    if (index == 0) {
      row.kind = RowKind::ThisFolder;
      row.isFolder = true;
      copyBoundedString(row.path, sizeof(row.path), data->browserPath);
      copyBoundedString(row.label, sizeof(row.label), "This Folder...");
      return true;
    }
  }
  return false;
}

bool scanDirectoryEntry(Dir& dir, BrowserRow& row) {
  row = BrowserRow{};
  const bool isFolder = dir.isDirectory();

  String entryName = dir.fileName();
  if (entryNameIsHidden(entryName.c_str())) {
    return false;
  }
  if (!isFolder && !sequencePathIsFile(entryName.c_str())) {
    return false;
  }

  joinSequencePath(data->browserPath, entryName.c_str(), row.path, sizeof(row.path));
  if (!sequencePathIsSafeStoragePath(row.path)) {
    return false;
  }
  row.kind = isFolder ? RowKind::Folder : RowKind::File;
  row.isFolder = isFolder;
  formatEntryLabel(row.path, isFolder, row.label, sizeof(row.label));
  return row.label[0] != '\0';
}

bool scanDirectoryEntry(bool wantFolder, Dir& dir, char* path, size_t pathLength, char* label, size_t labelLength) {
  BrowserRow row;
  if (!scanDirectoryEntry(dir, row) || row.isFolder != wantFolder) {
    return false;
  }
  copyBoundedString(path, pathLength, row.path);
  copyBoundedString(label, labelLength, row.label);
  return true;
}

void ensureBrowserCounts() {
  if (data->browserCountsValid && browserCacheMatches(data->browserCountsMode, data->browserCountsPath)) {
    return;
  }

  data->cachedActionCount = 0;
  data->cachedFolderCount = 0;
  data->cachedFileCount = 0;
  data->cachedTotalCount = 0;
  invalidateBrowserRowsCache();

  if (!fileSystemExists || !safeBrowserPath(data->browserPath)) {
    data->browserCountsValid = true;
    data->browserCountsMode = data->browserMode;
    copyBoundedString(data->browserCountsPath, sizeof(data->browserCountsPath), data->browserPath);
    return;
  }

  data->cachedActionCount = browserActionRowCount();
  Dir dir = LittleFS.openDir(data->browserPath);
  while (dir.next()) {
    BrowserRow row;
    if (!scanDirectoryEntry(dir, row)) {
      continue;
    }
    if (row.isFolder) {
      ++data->cachedFolderCount;
    } else if (browserIncludesFiles()) {
      ++data->cachedFileCount;
    }
  }

  data->cachedTotalCount =
    static_cast<uint16_t>(data->cachedActionCount + data->cachedFolderCount + data->cachedFileCount);
  data->browserCountsValid = true;
  data->browserCountsMode = data->browserMode;
  copyBoundedString(data->browserCountsPath, sizeof(data->browserCountsPath), data->browserPath);
}

int compareEntryKey(const char* label, const char* path, const char* otherLabel, const char* otherPath) {
  int labelCompare = compareSequenceNamesIgnoreCase(label, otherLabel);
  if (labelCompare != 0) {
    return labelCompare;
  }
  return strcmp(path, otherPath);
}

bool findSortedEntry(bool wantFolder, uint16_t rank, BrowserRow& row) {
  char previousLabel[kBrowserLabelLength] = "";
  char previousPath[kSequencePathLength] = "";
  bool havePrevious = false;

  for (uint16_t iteration = 0; iteration <= rank; ++iteration) {
    bool found = false;
    char bestLabel[kBrowserLabelLength] = "";
    char bestPath[kSequencePathLength] = "";

    Dir dir = LittleFS.openDir(data->browserPath);
    while (dir.next()) {
      char candidatePath[kSequencePathLength] = "";
      char candidateLabel[kBrowserLabelLength] = "";
      if (!scanDirectoryEntry(wantFolder,
                              dir,
                              candidatePath,
                              sizeof(candidatePath),
                              candidateLabel,
                              sizeof(candidateLabel))) {
        continue;
      }
      if (havePrevious &&
          compareEntryKey(candidateLabel, candidatePath, previousLabel, previousPath) <= 0) {
        continue;
      }
      if (!found || compareEntryKey(candidateLabel, candidatePath, bestLabel, bestPath) < 0) {
        copyBoundedString(bestLabel, sizeof(bestLabel), candidateLabel);
        copyBoundedString(bestPath, sizeof(bestPath), candidatePath);
        found = true;
      }
    }

    if (!found) {
      return false;
    }

    copyBoundedString(previousLabel, sizeof(previousLabel), bestLabel);
    copyBoundedString(previousPath, sizeof(previousPath), bestPath);
    havePrevious = true;
  }

  row.kind = wantFolder ? RowKind::Folder : RowKind::File;
  row.isFolder = wantFolder;
  copyBoundedString(row.path, sizeof(row.path), previousPath);
  copyBoundedString(row.label, sizeof(row.label), previousLabel);
  return true;
}

bool findNextSortedEntry(bool wantFolder,
                         bool havePrevious,
                         const char* previousLabel,
                         const char* previousPath,
                         BrowserRow& row) {
  bool found = false;
  BrowserRow best;

  Dir dir = LittleFS.openDir(data->browserPath);
  while (dir.next()) {
    BrowserRow candidate;
    if (!scanDirectoryEntry(dir, candidate) || candidate.isFolder != wantFolder) {
      continue;
    }
    if (havePrevious &&
        compareEntryKey(candidate.label, candidate.path, previousLabel, previousPath) <= 0) {
      continue;
    }
    if (!found || compareEntryKey(candidate.label, candidate.path, best.label, best.path) < 0) {
      best = candidate;
      found = true;
    }
  }

  if (!found) {
    return false;
  }
  row = best;
  return true;
}

void appendBrowserCacheRow(const BrowserRow& row) {
  if (data->browserRowsCount >= kBrowserCacheRows) {
    return;
  }
  data->browserRows[data->browserRowsCount++] = row;
}

void appendSortedRowsToBrowserCache(bool wantFolder, uint16_t firstRank, uint16_t rowCount) {
  BrowserRow previous;
  bool havePrevious = false;
  const uint16_t stopRank = static_cast<uint16_t>(firstRank + rowCount);

  for (uint16_t rank = 0; rank < stopRank; ++rank) {
    BrowserRow current;
    if (!findNextSortedEntry(wantFolder, havePrevious, previous.label, previous.path, current)) {
      return;
    }
    if (rank >= firstRank) {
      appendBrowserCacheRow(current);
    }
    previous = current;
    havePrevious = true;
  }
}

void populateBrowserRowsCache(uint16_t startIndex) {
  ensureBrowserCounts();
  invalidateBrowserRowsCache();

  data->browserRowsValid = true;
  data->browserRowsMode = data->browserMode;
  copyBoundedString(data->browserRowsPath, sizeof(data->browserRowsPath), data->browserPath);
  data->browserRowsFirstIndex = startIndex;

  if (startIndex >= data->cachedTotalCount) {
    return;
  }

  const uint16_t windowEnd =
    minBrowserIndex(static_cast<uint16_t>(startIndex + kBrowserCacheRows), data->cachedTotalCount);

  for (uint16_t index = startIndex;
       index < windowEnd && index < data->cachedActionCount && data->browserRowsCount < kBrowserCacheRows;
       ++index) {
    BrowserRow row;
    if (actionRow(index, row)) {
      appendBrowserCacheRow(row);
    }
  }

  const uint16_t folderStart = data->cachedActionCount;
  const uint16_t folderEnd = static_cast<uint16_t>(folderStart + data->cachedFolderCount);
  if (windowEnd > folderStart && startIndex < folderEnd && data->browserRowsCount < kBrowserCacheRows) {
    const uint16_t firstIndex = maxBrowserIndex(startIndex, folderStart);
    const uint16_t lastIndex = minBrowserIndex(windowEnd, folderEnd);
    appendSortedRowsToBrowserCache(true,
                                   static_cast<uint16_t>(firstIndex - folderStart),
                                   static_cast<uint16_t>(lastIndex - firstIndex));
  }

  const uint16_t fileStart = folderEnd;
  const uint16_t fileEnd = static_cast<uint16_t>(fileStart + data->cachedFileCount);
  if (windowEnd > fileStart && startIndex < fileEnd && data->browserRowsCount < kBrowserCacheRows) {
    const uint16_t firstIndex = maxBrowserIndex(startIndex, fileStart);
    const uint16_t lastIndex = minBrowserIndex(windowEnd, fileEnd);
    appendSortedRowsToBrowserCache(false,
                                   static_cast<uint16_t>(firstIndex - fileStart),
                                   static_cast<uint16_t>(lastIndex - firstIndex));
  }
}

bool browserRowsCacheCovers(uint16_t index) {
  return data->browserRowsValid && browserCacheMatches(data->browserRowsMode, data->browserRowsPath) &&
         index >= data->browserRowsFirstIndex &&
         index < static_cast<uint16_t>(data->browserRowsFirstIndex + data->browserRowsCount);
}

uint16_t browserRowCount(void*) {
  ensureBrowserCounts();
  return data->cachedTotalCount;
}

bool rowForIndex(uint16_t index, BrowserRow& row) {
  row = BrowserRow{};
  ensureBrowserCounts();
  if (index >= data->cachedTotalCount) {
    return false;
  }

  if (!browserRowsCacheCovers(index)) {
    populateBrowserRowsCache(index);
  }
  if (!browserRowsCacheCovers(index)) {
    return false;
  }

  row = data->browserRows[index - data->browserRowsFirstIndex];
  return true;
}

bool browserLabel(void*, uint16_t index, char* output, size_t outputLength) {
  if (outputLength == 0) {
    return false;
  }
  output[0] = '\0';

  BrowserRow row;
  if (!rowForIndex(index, row)) {
    return false;
  }
  copyBoundedString(output, outputLength, row.label);
  return output[0] != '\0';
}

VirtualListMenuRowType browserRowType(void*, uint16_t index) {
  BrowserRow row;
  if (!rowForIndex(index, row)) {
    return VirtualListMenuRowType::Button;
  }
  return row.kind == RowKind::Folder ? VirtualListMenuRowType::Link : VirtualListMenuRowType::Button;
}

void updateBrowserTitle() {
  switch (data->browserMode) {
    case BrowserMode::SaveNew:
      snprintf(data->browserTitle, sizeof(data->browserTitle), "Save Sequence");
      copyBoundedString(data->emptyLabel, sizeof(data->emptyLabel), "No Folders");
      break;
    case BrowserMode::CreateFolder:
      snprintf(data->browserTitle, sizeof(data->browserTitle), "Create Folder");
      copyBoundedString(data->emptyLabel, sizeof(data->emptyLabel), "No Folders");
      break;
    case BrowserMode::Manage:
      snprintf(data->browserTitle, sizeof(data->browserTitle), "Rename/Delete");
      copyBoundedString(data->emptyLabel, sizeof(data->emptyLabel), "No Files");
      break;
    case BrowserMode::Load:
    case BrowserMode::None:
    default:
      snprintf(data->browserTitle, sizeof(data->browserTitle), "Load Sequence");
      copyBoundedString(data->emptyLabel, sizeof(data->emptyLabel), "No Sequences");
      break;
  }
}

void setBrowserPath(const char* path) {
  if (path != nullptr && safeBrowserPath(path) && LittleFS.exists(path)) {
    copyBoundedString(data->browserPath, sizeof(data->browserPath), path);
  } else {
    copyBoundedString(data->browserPath, sizeof(data->browserPath), kSequenceStorageRoot);
  }
  invalidateBrowserCache();
}

void statusForPath(const char* lineOne, const char* path) {
  char label[20] = "";
  extractSequenceDisplayName(path, label, sizeof(label));
  if (label[0] == '\0') {
    folderDisplayName(path, label, sizeof(label));
  }
  showStatusToast(lineOne, label);
}

bool guardSequencerStorageForUsbBackup(const char* actionLineTwo) {
  if (!isUsbBackupActive()) {
    return true;
  }
  showStatusToast("USB Backup", actionLineTwo);
  return false;
}

void returnToSequencerMenu() {
  deactivateVirtualListMenu();
  data->fileUiActive = false;
  data->browserMode = BrowserMode::None;
  data->namingTarget = NamingTarget::None;
  invalidateBrowserCache();
  menu.setMenuPageCurrent(data->sequencerPage);
  dismissCommandWheelOverlay();
  menu.drawMenu();
}

void showBrowser() {
  updateBrowserTitle();
  VirtualListMenuProvider provider;
  provider.title = data->browserTitle;
  provider.getCount = browserRowCount;
  provider.getLabel = browserLabel;
  provider.getRowType = browserRowType;
  provider.select = [](void*, uint16_t index) {
    BrowserRow row;
    if (!rowForIndex(index, row)) {
      return;
    }

    if (row.kind == RowKind::SaveHere) {
      char suggestedName[kSequenceNameLength + 1] = "";
      suggestNewSequenceName(suggestedName, sizeof(suggestedName));
      data->namingTarget = NamingTarget::Sequence;
      copyBoundedString(data->namingBuffer, sizeof(data->namingBuffer), suggestedName);
      data->namingLength = static_cast<byte>(strlen(data->namingBuffer));
      data->renameSourcePath[0] = '\0';
      data->namingErrorOne[0] = '\0';
      data->namingErrorTwo[0] = '\0';
      resetOverlayState();
      return;
    }

    if (row.kind == RowKind::CreateHere || row.kind == RowKind::NewFolder) {
      char suggestedName[kSequenceNameLength + 1] = "";
      for (unsigned number = 1; number <= 9999; ++number) {
        char leaf[32] = "";
        char path[kSequencePathLength] = "";
        snprintf(leaf, sizeof(leaf), "Folder %03u", number);
        joinSequencePath(data->browserPath, leaf, path, sizeof(path));
        if (!LittleFS.exists(path)) {
          extractSequenceDisplayName(path, suggestedName, sizeof(suggestedName));
          break;
        }
      }
      if (suggestedName[0] == '\0') {
        copyBoundedString(suggestedName, sizeof(suggestedName), "FOLDER");
      }
      data->namingTarget = NamingTarget::Folder;
      copyBoundedString(data->namingBuffer, sizeof(data->namingBuffer), suggestedName);
      data->namingLength = static_cast<byte>(strlen(data->namingBuffer));
      data->renameSourcePath[0] = '\0';
      data->namingErrorOne[0] = '\0';
      data->namingErrorTwo[0] = '\0';
      resetOverlayState();
      return;
    }

    if (row.kind == RowKind::ThisFolder) {
      copyBoundedString(data->actionTargetPath, sizeof(data->actionTargetPath), row.path);
      data->actionTargetIsFolder = true;
      deactivateVirtualListMenu();
      openActionPage();
      return;
    }

    if (row.kind == RowKind::Folder) {
      setBrowserPath(row.path);
      updateBrowserTitle();
      resetVirtualListMenuSelection();
      return;
    }

    if (row.kind == RowKind::File && data->browserMode == BrowserMode::Load) {
      if (loadSequenceFromPath(row.path, true)) {
        returnToSequencerMenu();
        statusForPath("Loaded", row.path);
      } else {
        showStatusToast("Error Loading", "Read failed");
      }
      return;
    }

    if (row.kind == RowKind::File && data->browserMode == BrowserMode::Manage) {
      copyBoundedString(data->actionTargetPath, sizeof(data->actionTargetPath), row.path);
      data->actionTargetIsFolder = false;
      deactivateVirtualListMenu();
      openActionPage();
      return;
    }
  };
  provider.back = [](void*) -> bool {
    if (!sequencePathIsRoot(data->browserPath)) {
      char parent[kSequencePathLength] = "";
      extractSequenceParentPath(data->browserPath, parent, sizeof(parent));
      setBrowserPath(parent);
      updateBrowserTitle();
      resetVirtualListMenuSelection();
      return true;
    }
    return false;
  };
  provider.close = [](void*) {
    returnToSequencerMenu();
  };
  provider.emptyLabel = data->emptyLabel;
  openVirtualListMenu(provider);
}

void openBrowser(BrowserMode mode) {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  if (!fileSystemExists || !ensureSequenceStorageRoot()) {
    showStatusToast("No Storage", "Flash unavailable");
    return;
  }

  data->fileUiActive = true;
  data->browserMode = mode;
  data->actionTargetPath[0] = '\0';
  data->deleteTargetPath[0] = '\0';
  data->renameSourcePath[0] = '\0';
  data->namingTarget = NamingTarget::None;

  char startPath[kSequencePathLength] = "";
  if (hasCurrentSequencePath()) {
    extractSequenceParentPath(currentSequencePath(), startPath, sizeof(startPath));
  } else {
    copyBoundedString(startPath, sizeof(startPath), kSequenceStorageRoot);
  }
  setBrowserPath(startPath);
  showBrowser();
}

void newSequenceCallback() {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  newBlankSequence();
  returnToSequencerMenu();
  showStatusToast("New", "Blank sequence");
}

void saveSequenceCallback() {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  if (hasCurrentSequencePath()) {
    const char* savedPath = currentSequencePath();
    if (saveSequenceToCurrentPath()) {
      returnToSequencerMenu();
      statusForPath("Saved", savedPath);
    } else {
      showStatusToast("Error Saving", "Flash failed");
    }
    return;
  }
  openBrowser(BrowserMode::SaveNew);
}

void saveNewCallback() {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  openBrowser(BrowserMode::SaveNew);
}

void loadCallback() {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  openBrowser(BrowserMode::Load);
}

void revertCallback() {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  const bool hadPath = hasCurrentSequencePath();
  char path[kSequencePathLength] = "";
  if (hadPath) {
    copyBoundedString(path, sizeof(path), currentSequencePath());
  }
  if (revertSequence()) {
    returnToSequencerMenu();
    if (hadPath) {
      statusForPath("Reverted", path);
    } else {
      showStatusToast("Reverted", "Blank sequence");
    }
  } else {
    showStatusToast("Error Loading", "Read failed");
  }
}

void createFolderCallback() {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  openBrowser(BrowserMode::CreateFolder);
}

void manageCallback() {
  if (!guardSequencerStorageForUsbBackup("Stop session first")) {
    return;
  }
  openBrowser(BrowserMode::Manage);
}

void promptCallback() {
}

void refreshUsbBackupMenu(bool redrawMenu) {
  if (isUsbBackupActive()) {
    char statusLineOne[kBrowserLabelLength];
    char statusLineTwo[kBrowserLabelLength];
    getUsbBackupStatusLines(statusLineOne, sizeof(statusLineOne),
                            statusLineTwo, sizeof(statusLineTwo));
    copyBoundedString(data->usbBackupStatusLineOne, sizeof(data->usbBackupStatusLineOne), statusLineOne);
    copyBoundedString(data->usbBackupStatusLineTwo, sizeof(data->usbBackupStatusLineTwo), statusLineTwo);
    data->usbBackupStartItem.hide();
    data->usbBackupStopItem.show();
  } else {
    copyBoundedString(data->usbBackupStatusLineOne, sizeof(data->usbBackupStatusLineOne), "USB Backup Off");
    copyBoundedString(data->usbBackupStatusLineTwo, sizeof(data->usbBackupStatusLineTwo), "Host tool idle");
    data->usbBackupStartItem.show();
    data->usbBackupStopItem.hide();
  }

  data->usbBackupStatusOneItem.setTitle(data->usbBackupStatusLineOne);
  data->usbBackupStatusTwoItem.setTitle(data->usbBackupStatusLineTwo);

  if (redrawMenu && menu.getCurrentMenuPage() == &data->usbBackupPage) {
    dismissCommandWheelOverlay();
    menu.drawMenu();
  }
}

void usbBackupStatusCallback() {
}

void usbBackupPromptCallback() {
}

void startUsbBackupCallback() {
  if (enterUsbBackupMode()) {
    stopTransport();
    stopAllManagedNotes();
    resetOverlayState();
    showStatusToast("USB Backup", "Run host tool");
  } else {
    showStatusToast("USB Backup", "FS unavailable");
  }
  refreshUsbBackupMenu(true);
}

void stopUsbBackupCallback() {
  if (!isUsbBackupActive()) {
    exitUsbBackupMode();
    showStatusToast("USB Backup", "Session closed");
    refreshUsbBackupMenu(true);
    return;
  }

  menu.setMenuPageCurrent(data->usbBackupStopPage);
  dismissCommandWheelOverlay();
  menu.drawMenu();
  data->lastMenuPage = &data->usbBackupStopPage;
}

void confirmUsbBackupExitCallback() {
  exitUsbBackupMode();
  refreshUsbBackupMenu(false);
  menu.setMenuPageCurrent(data->fileMenuPage);
  dismissCommandWheelOverlay();
  menu.drawMenu();
  data->lastMenuPage = &data->fileMenuPage;
  showStatusToast("USB Backup", "Session closed");
}

void cancelUsbBackupExitCallback() {
  menu.setMenuPageCurrent(data->usbBackupPage);
  refreshUsbBackupMenu(false);
  dismissCommandWheelOverlay();
  menu.drawMenu();
  showStatusToast("USB Backup", "Session active");
  data->lastMenuPage = &data->usbBackupPage;
}

void confirmUsbBackupStopCallback() {
  exitUsbBackupMode();
  menu.setMenuPageCurrent(data->usbBackupPage);
  refreshUsbBackupMenu(false);
  dismissCommandWheelOverlay();
  menu.drawMenu();
  showStatusToast("USB Backup", "Session closed");
  data->lastMenuPage = &data->usbBackupPage;
}

void cancelUsbBackupStopCallback() {
  menu.setMenuPageCurrent(data->usbBackupPage);
  refreshUsbBackupMenu(false);
  dismissCommandWheelOverlay();
  menu.drawMenu();
  showStatusToast("USB Backup", "Session active");
  data->lastMenuPage = &data->usbBackupPage;
}

void guardUsbBackupMenuExit() {
  GEMPage* currentPage = menu.getCurrentMenuPage();
  if (data->lastMenuPage == &data->usbBackupPage &&
      currentPage != &data->usbBackupPage &&
      currentPage != &data->usbBackupExitPage &&
      currentPage != &data->usbBackupStopPage &&
      isUsbBackupActive()) {
    menu.setMenuPageCurrent(data->usbBackupExitPage);
    dismissCommandWheelOverlay();
    menu.drawMenu();
    data->lastMenuPage = &data->usbBackupExitPage;
    return;
  }
  data->lastMenuPage = currentPage;
}

void refreshActionPage() {
  char displayName[kBrowserLabelLength] = "";
  extractSequenceDisplayName(data->actionTargetPath, displayName, sizeof(displayName));
  if (displayName[0] == '\0') {
    copyBoundedString(displayName, sizeof(displayName), data->actionTargetIsFolder ? "Folder" : "File");
  }

  copyBoundedString(data->promptLineOne, sizeof(data->promptLineOne), data->actionTargetIsFolder ? "Folder:" : "File:");
  copyBoundedString(data->promptLineTwo, sizeof(data->promptLineTwo), displayName);
  copyBoundedString(data->promptLineThree, sizeof(data->promptLineThree), "");
  copyBoundedString(data->promptLineFour, sizeof(data->promptLineFour), "Choose action.");

  data->actionPromptOneItem.setTitle(data->promptLineOne);
  data->actionPromptTwoItem.setTitle(data->promptLineTwo);
  data->actionPromptThreeItem.setTitle(data->promptLineThree);
  data->actionPromptFourItem.setTitle(data->promptLineFour);
  data->actionPage.setTitle(data->actionTargetIsFolder ? "Folder Action?" : "File Action?");
}

void openActionPage() {
  refreshActionPage();
  data->fileUiActive = true;
  menu.setMenuPageCurrent(data->actionPage);
  data->actionPage.setCurrentMenuItemIndex(4);
  dismissCommandWheelOverlay();
  menu.drawMenu();
}

void actionRenameCallback() {
  if (data->actionTargetPath[0] == '\0') {
    showBrowser();
    return;
  }

  extractSequenceDisplayName(data->actionTargetPath, data->namingBuffer, sizeof(data->namingBuffer));
  data->namingLength = static_cast<byte>(strlen(data->namingBuffer));
  copyBoundedString(data->renameSourcePath, sizeof(data->renameSourcePath), data->actionTargetPath);
  data->namingTarget = data->actionTargetIsFolder ? NamingTarget::RenameFolder : NamingTarget::RenameSequence;
  data->actionTargetPath[0] = '\0';
  data->namingErrorOne[0] = '\0';
  data->namingErrorTwo[0] = '\0';
  resetOverlayState();
}

void actionDeleteCallback() {
  if (data->actionTargetPath[0] == '\0') {
    showBrowser();
    return;
  }

  copyBoundedString(data->deleteTargetPath, sizeof(data->deleteTargetPath), data->actionTargetPath);
  data->deleteTargetIsFolder = data->actionTargetIsFolder;
  data->actionTargetPath[0] = '\0';

  char displayName[kBrowserLabelLength] = "";
  extractSequenceDisplayName(data->deleteTargetPath, displayName, sizeof(displayName));
  if (displayName[0] == '\0') {
    copyBoundedString(displayName, sizeof(displayName), data->deleteTargetIsFolder ? "Folder" : "File");
  }

  copyBoundedString(data->promptLineOne, sizeof(data->promptLineOne), data->deleteTargetIsFolder ? "Delete folder:" : "Delete file:");
  copyBoundedString(data->promptLineTwo, sizeof(data->promptLineTwo), displayName);
  copyBoundedString(data->promptLineThree, sizeof(data->promptLineThree), "This cannot be");
  copyBoundedString(data->promptLineFour, sizeof(data->promptLineFour), "undone.");

  data->deletePromptOneItem.setTitle(data->promptLineOne);
  data->deletePromptTwoItem.setTitle(data->promptLineTwo);
  data->deletePromptThreeItem.setTitle(data->promptLineThree);
  data->deletePromptFourItem.setTitle(data->promptLineFour);
  data->deletePage.setTitle(data->deleteTargetIsFolder ? "Delete Folder?" : "Delete File?");
  menu.setMenuPageCurrent(data->deletePage);
  data->deletePage.setCurrentMenuItemIndex(4);
  dismissCommandWheelOverlay();
  menu.drawMenu();
}

void actionCancelCallback() {
  data->actionTargetPath[0] = '\0';
  data->actionTargetIsFolder = false;
  showBrowser();
}

bool deleteFolderRecursive(const char* folderPath) {
  if (!sequencePathIsSafeStoragePath(folderPath) || sequencePathIsRoot(folderPath) ||
      !LittleFS.exists(folderPath)) {
    return false;
  }

  while (true) {
    char childPath[kSequencePathLength] = "";
    bool childIsFolder = false;
    bool foundChild = false;

    Dir dir = LittleFS.openDir(folderPath);
    while (dir.next()) {
      String entryName = dir.fileName();
      if (entryNameIsHidden(entryName.c_str())) {
        continue;
      }
      joinSequencePath(folderPath, entryName.c_str(), childPath, sizeof(childPath));
      childIsFolder = dir.isDirectory();
      foundChild = true;
      break;
    }

    if (!foundChild) {
      break;
    }
    if (childIsFolder) {
      if (!deleteFolderRecursive(childPath)) {
        return false;
      }
    } else if (!LittleFS.remove(childPath)) {
      return false;
    }
  }

  return LittleFS.rmdir(folderPath);
}

void clearCurrentPathIfDeleted(const char* path, bool isFolder) {
  if (!hasCurrentSequencePath()) {
    return;
  }
  if ((isFolder && sequencePathIsWithinFolder(currentSequencePath(), path)) ||
      (!isFolder && strcmp(currentSequencePath(), path) == 0)) {
    clearCurrentSequencePath();
    markSequenceDirty();  // The only copy is now the one in memory.
  }
}

void confirmDeleteCallback() {
  if (data->deleteTargetPath[0] == '\0') {
    cancelDeleteCallback();
    return;
  }

  char deletedPath[kSequencePathLength] = "";
  copyBoundedString(deletedPath, sizeof(deletedPath), data->deleteTargetPath);
  const bool deletedFolder = data->deleteTargetIsFolder;
  data->deleteTargetPath[0] = '\0';
  data->deleteTargetIsFolder = false;

  bool deleted = false;
  if (deletedFolder) {
    char parent[kSequencePathLength] = "";
    extractSequenceParentPath(deletedPath, parent, sizeof(parent));
    deleted = runFlashSafeFileMenuWrite([&]() {
      return deleteFolderRecursive(deletedPath);
    });
    if (deleted) {
      clearCurrentPathIfDeleted(deletedPath, true);
      setBrowserPath(parent);
    }
  } else {
    deleted = runFlashSafeFileMenuWrite([&]() {
      return LittleFS.remove(deletedPath);
    });
    if (deleted) {
      clearCurrentPathIfDeleted(deletedPath, false);
    }
  }

  if (deleted) {
    invalidateBrowserCache();
    showBrowser();
  } else {
    showBrowser();
  }
}

void cancelDeleteCallback() {
  data->deleteTargetPath[0] = '\0';
  data->deleteTargetIsFolder = false;
  showBrowser();
}

void setNamingError(const char* lineOne, const char* lineTwo) {
  copyBoundedString(data->namingErrorOne, sizeof(data->namingErrorOne), lineOne);
  copyBoundedString(data->namingErrorTwo, sizeof(data->namingErrorTwo), lineTwo);
}

void finishNamingToBrowser() {
  data->namingTarget = NamingTarget::None;
  data->namingBuffer[0] = '\0';
  data->namingLength = 0;
  data->renameSourcePath[0] = '\0';
  data->namingErrorOne[0] = '\0';
  data->namingErrorTwo[0] = '\0';
  invalidateBrowserCache();
  showBrowser();
}

bool commitNaming() {
  if (data->namingTarget == NamingTarget::None) {
    return false;
  }
  if (data->namingLength == 0) {
    setNamingError("Name Empty", "Enter a name");
    return true;
  }

  char targetPath[kSequencePathLength] = "";
  if (data->namingTarget == NamingTarget::Sequence || data->namingTarget == NamingTarget::RenameSequence) {
    char fileLeaf[32] = "";
    snprintf(fileLeaf, sizeof(fileLeaf), "%s%s", data->namingBuffer, kSequenceFileExtension);

    if (data->namingTarget == NamingTarget::RenameSequence) {
      char parent[kSequencePathLength] = "";
      extractSequenceParentPath(data->renameSourcePath, parent, sizeof(parent));
      joinSequencePath(parent, fileLeaf, targetPath, sizeof(targetPath));
      if (strcmp(targetPath, data->renameSourcePath) == 0) {
        finishNamingToBrowser();
        return true;
      }
      if (LittleFS.exists(targetPath)) {
        setNamingError("Name Exists", "Pick another");
        return true;
      }
      bool renamed = runFlashSafeFileMenuWrite([&]() {
        return LittleFS.rename(data->renameSourcePath, targetPath);
      });
      if (renamed) {
        if (hasCurrentSequencePath() && strcmp(currentSequencePath(), data->renameSourcePath) == 0) {
          setCurrentSequencePath(targetPath);
        }
        finishNamingToBrowser();
        return true;
      }
      setNamingError("Error Rename", "File failed");
      return true;
    }

    joinSequencePath(data->browserPath, fileLeaf, targetPath, sizeof(targetPath));
    if (LittleFS.exists(targetPath)) {
      setNamingError("Name Exists", "Pick another");
      return true;
    }
    if (saveSequenceToPath(targetPath)) {
      data->namingTarget = NamingTarget::None;
      invalidateBrowserCache();
      returnToSequencerMenu();
      statusForPath("Saved New", targetPath);
      return true;
    }
    setNamingError("Error Saving", "Save New failed");
    return true;
  }

  if (data->namingTarget == NamingTarget::RenameFolder) {
    char parent[kSequencePathLength] = "";
    extractSequenceParentPath(data->renameSourcePath, parent, sizeof(parent));
    joinSequencePath(parent, data->namingBuffer, targetPath, sizeof(targetPath));
    if (strcmp(targetPath, data->renameSourcePath) == 0) {
      finishNamingToBrowser();
      return true;
    }
    if (LittleFS.exists(targetPath)) {
      setNamingError("Name Exists", "Pick another");
      return true;
    }
    bool renamed = runFlashSafeFileMenuWrite([&]() {
      return LittleFS.rename(data->renameSourcePath, targetPath);
    });
    if (!renamed) {
      setNamingError("Error Rename", "Folder failed");
      return true;
    }
    if (hasCurrentSequencePath() && sequencePathIsWithinFolder(currentSequencePath(), data->renameSourcePath)) {
      char repaired[kSequencePathLength] = "";
      copyBoundedString(repaired, sizeof(repaired), targetPath);
      if (appendBoundedString(repaired, sizeof(repaired), currentSequencePath() + strlen(data->renameSourcePath))) {
        setCurrentSequencePath(repaired);
      }
    }
    setBrowserPath(targetPath);
    finishNamingToBrowser();
    return true;
  }

  joinSequencePath(data->browserPath, data->namingBuffer, targetPath, sizeof(targetPath));
  if (LittleFS.exists(targetPath)) {
    setNamingError("Name Exists", "Pick another");
    return true;
  }
  bool created = runFlashSafeFileMenuWrite([&]() {
    return LittleFS.mkdir(targetPath);
  });
  if (!created) {
    setNamingError("Error Folder", "Create failed");
    return true;
  }
  setBrowserPath(targetPath);
  finishNamingToBrowser();
  return true;
}

const NamingKey* namingKeyForButton(byte buttonIndex) {
  for (byte i = 0; i < sizeof(kNamingKeys) / sizeof(kNamingKeys[0]); ++i) {
    if (kNamingKeys[i].buttonIndex == buttonIndex) {
      return &kNamingKeys[i];
    }
  }
  return nullptr;
}

LedColor namingBlueColor() {
  LedHsv color = {
    kNamingBlueHue,
    SAT_VIVID,
    scaleLedLevel(kNamingBlueValue, ledRestBrightness)
  };
  return getLEDcode(color);
}

}  // namespace

bool allocateFileMenu(GEMPage& sequencerMenuPage) { return allocate(data, sequencerMenuPage); }
void freeFileMenu() { release(data); }

void setupSequenceFileMenu() {
  GEMPage& page = data->fileMenuPage;
  page.addMenuItem(data->newItem);
  page.addMenuItem(data->saveItem);
  page.addMenuItem(data->saveNewItem);
  page.addMenuItem(data->loadItem);
  page.addMenuItem(data->revertItem);
  page.addMenuItem(data->createFolderItem);
  page.addMenuItem(data->manageItem);
  page.addMenuItem(data->usbBackupLinkItem);

  data->usbBackupPage.addMenuItem(data->usbBackupStatusOneItem);
  data->usbBackupPage.addMenuItem(data->usbBackupStatusTwoItem);
  data->usbBackupPage.addMenuItem(data->usbBackupStartItem);
  data->usbBackupPage.addMenuItem(data->usbBackupStopItem);
  data->usbBackupExitPage.addMenuItem(data->usbBackupExitPromptOneItem);
  data->usbBackupExitPage.addMenuItem(data->usbBackupExitPromptTwoItem);
  data->usbBackupExitPage.addMenuItem(data->usbBackupExitPromptThreeItem);
  data->usbBackupExitPage.addMenuItem(data->usbBackupExitPromptFourItem);
  data->usbBackupExitPage.addMenuItem(data->usbBackupExitYesItem);
  data->usbBackupExitPage.addMenuItem(data->usbBackupExitNoItem);
  data->usbBackupStopPage.addMenuItem(data->usbBackupStopPromptOneItem);
  data->usbBackupStopPage.addMenuItem(data->usbBackupStopPromptTwoItem);
  data->usbBackupStopPage.addMenuItem(data->usbBackupStopPromptThreeItem);
  data->usbBackupStopPage.addMenuItem(data->usbBackupStopPromptFourItem);
  data->usbBackupStopPage.addMenuItem(data->usbBackupStopYesItem);
  data->usbBackupStopPage.addMenuItem(data->usbBackupStopNoItem);

  data->actionPage.addMenuItem(data->actionPromptOneItem);
  data->actionPage.addMenuItem(data->actionPromptTwoItem);
  data->actionPage.addMenuItem(data->actionPromptThreeItem);
  data->actionPage.addMenuItem(data->actionPromptFourItem);
  data->actionPage.addMenuItem(data->actionRenameItem);
  data->actionPage.addMenuItem(data->actionDeleteItem);
  data->actionPage.addMenuItem(data->actionCancelItem);

  data->deletePage.addMenuItem(data->deletePromptOneItem);
  data->deletePage.addMenuItem(data->deletePromptTwoItem);
  data->deletePage.addMenuItem(data->deletePromptThreeItem);
  data->deletePage.addMenuItem(data->deletePromptFourItem);
  data->deletePage.addMenuItem(data->deleteYesItem);
  data->deletePage.addMenuItem(data->deleteCancelItem);

  data->sequencerPage.addMenuItem(data->fileMenuLink);
  refreshUsbBackupMenu(false);
}

bool fileWorkflowActive() {
  if (data->fileUiActive || data->namingTarget != NamingTarget::None || isUsbBackupActive()) {
    return true;
  }
  GEMPage* currentPage = menu.getCurrentMenuPage();
  return currentPage == &data->fileMenuPage ||
         currentPage == &data->usbBackupPage ||
         currentPage == &data->usbBackupExitPage ||
         currentPage == &data->usbBackupStopPage;
}

bool fileNamingActive() {
  return data->namingTarget != NamingTarget::None;
}

void serviceSequenceFileMenu() {
  guardUsbBackupMenuExit();
  if (consumeUsbBackupUiRefreshRequested()) {
    refreshUsbBackupMenu(menu.getCurrentMenuPage() == &data->usbBackupPage);
  }
}

bool handleFileMenuButtonEvent(byte buttonIndex, bool pressed) {
  if (isUsbBackupActive()) {
    return true;
  }
  if (data->namingTarget == NamingTarget::None) {
    return data->fileUiActive;
  }
  if (!pressed) {
    return true;
  }

  const NamingKey* key = namingKeyForButton(buttonIndex);
  if (key == nullptr) {
    return true;
  }

  data->namingErrorOne[0] = '\0';
  data->namingErrorTwo[0] = '\0';
  if (key->action == NamingAction::InsertChar) {
    if (data->namingLength < kSequenceNameLength) {
      data->namingBuffer[data->namingLength++] = key->character;
      data->namingBuffer[data->namingLength] = '\0';
    }
  } else if (key->action == NamingAction::Backspace) {
    if (data->namingLength > 0) {
      data->namingBuffer[--data->namingLength] = '\0';
    }
  } else if (key->action == NamingAction::Cancel) {
    finishNamingToBrowser();
  }
  return true;
}

bool handleFileMenuRotaryTurn(int8_t direction) {
  (void)direction;
  return data->namingTarget != NamingTarget::None;
}

bool handleFileMenuEncoderClick() {
  return commitNaming();
}

void drawFileMenuOverlay() {
  if (data->namingTarget == NamingTarget::None) {
    return;
  }

  dismissCommandWheelOverlay();
  screenTime = 0;
  wakeDisplayFromScreensaver();

  char nameLine[kSequenceNameLength + 2] = "";
  copyBoundedString(nameLine, sizeof(nameLine), data->namingBuffer);
  const bool showCursor = ((runTime / 400000ULL) % 2ULL) == 0ULL;
  if (showCursor && data->namingLength < kSequenceNameLength) {
    nameLine[data->namingLength] = '_';
    nameLine[data->namingLength + 1] = '\0';
  }

  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_6x13_tf);
  u8g2.drawStr(4, 16, nameLine);

  u8g2.setFont(u8g2_font_5x8_tf);
  if (data->namingErrorOne[0] != '\0') {
    u8g2.drawStr(4, 32, data->namingErrorOne);
    u8g2.drawStr(4, 44, data->namingErrorTwo);
  } else {
    u8g2.drawStr(4, 36, "A B C D E F G H");
    u8g2.drawStr(4, 50, "I J K L M N O P");
    u8g2.drawStr(4, 64, "Q R S T U V W X");
    u8g2.drawStr(4, 78, "Y Z SPC - 1 2 3 4 5");
    u8g2.drawStr(4, 96, "<- 6 7 8 9 0 CANCEL");
  }
  u8g2.sendBuffer();
}

void renderFileMenuLedOverrides(FileMenuSetLedPixelFn setLedPixel) {
  if (setLedPixel == nullptr || data->namingTarget == NamingTarget::None) {
    return;
  }

  for (byte buttonIndex = 0; buttonIndex < LED_COUNT; ++buttonIndex) {
    setLedPixel(buttonIndex, 0);
  }
  const LedColor blue = namingBlueColor();
  for (byte i = 0; i < sizeof(kNamingKeys) / sizeof(kNamingKeys[0]); ++i) {
    setLedPixel(kNamingKeys[i].buttonIndex, blue);
  }
}

}  // namespace sequencer
