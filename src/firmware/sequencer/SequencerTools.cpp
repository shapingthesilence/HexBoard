#include "SequencerTools.h"

#include "SequencerManagedNotes.h"
#include "SequencerMemory.h"
#include "SequencerOverlay.h"
#include "SequencerPlaybackSettings.h"
#include "SequencerStorage.h"
#include "SequencerTransport.h"
#include "../app/DiagnosticsTiming.h"
#include "../model/ScalePalettePreset.h"
#include "../tuning/Tuning.h"

namespace sequencer {
namespace {

constexpr byte kGateChoiceCount = 17;
constexpr byte kVelocityChoiceCount = 27;
constexpr byte kProbabilityChoiceCount = 21;

const uint16_t kGateChoices[kGateChoiceCount] = {
  0, 25, 50, 75, 100, 150, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000
};

const SequencerTextKey kExactLengthKeys[] = {
  { 50, SequencerKeyAction::InsertChar, '0' },
  { 51, SequencerKeyAction::InsertChar, '1' },
  { 52, SequencerKeyAction::InsertChar, '2' },
  { 53, SequencerKeyAction::InsertChar, '3' },
  { 54, SequencerKeyAction::InsertChar, '4' },
  { 61, SequencerKeyAction::InsertChar, '5' },
  { 62, SequencerKeyAction::InsertChar, '6' },
  { 63, SequencerKeyAction::InsertChar, '7' },
  { 64, SequencerKeyAction::InsertChar, '8' },
  { 65, SequencerKeyAction::InsertChar, '9' },
  { 70, SequencerKeyAction::Backspace, '\0' },
  { kToolsCancelButtonIndex, SequencerKeyAction::Cancel, '\0' }
};

const SequencerToolKey kToolKeys[] = {
  { 50, SequencerToolAction::Length },
  { 51, SequencerToolAction::Velocity },
  { 52, SequencerToolAction::OctaveUp },
  { 53, SequencerToolAction::OctaveDown },
  { 61, SequencerToolAction::Probability },
  { 62, SequencerToolAction::Tie },
  { 63, SequencerToolAction::Copy },
  { kToolsCancelButtonIndex, SequencerToolAction::Cancel }
};

constexpr uint64_t kSequencerStatusToastMicros = 3000000ULL;

struct Data {
  SequencerToolMode currentMode = SequencerToolMode::Normal;
  SequencerToolMode returnMode = SequencerToolMode::Normal;
  uint64_t modeUntil = 0;
  char statusOne[24] = "";
  char statusTwo[24] = "";
  SequencerStepSnapshot undoSnapshot;
  bool undoSnapshotValid = false;
  uint16_t quickGateDisplay = kDefaultGatePercent;
  uint16_t lengthOriginal = kDefaultGatePercent;
  char lengthBuffer[5] = "";
  byte lengthBufferLength = 0;
  byte velocityEditDisplay = kDefaultVelocity;
  byte probabilityEditDisplay = kDefaultProbability;
  int8_t copySourceStep = kNoSelectedStep;
};
Data* data = nullptr;

byte gateChoiceIndex(uint16_t gatePercent) {
  for (byte i = 0; i < kGateChoiceCount; ++i) {
    if (kGateChoices[i] == gatePercent) {
      return i;
    }
  }

  byte nearestIndex = 0;
  uint16_t nearestDistance = 65535;
  for (byte i = 0; i < kGateChoiceCount; ++i) {
    uint16_t distance = static_cast<uint16_t>(abs(static_cast<int>(kGateChoices[i]) - static_cast<int>(gatePercent)));
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = i;
    }
  }
  return nearestIndex;
}

byte velocityChoiceValue(byte choiceIndex) {
  if (choiceIndex >= kVelocityChoiceCount - 1) {
    return 127;
  }
  return static_cast<byte>(choiceIndex * 5);
}

byte velocityChoiceIndex(byte velocity) {
  byte nearestIndex = 0;
  uint16_t nearestDistance = 65535;
  for (byte i = 0; i < kVelocityChoiceCount; ++i) {
    byte choiceValue = velocityChoiceValue(i);
    uint16_t distance = static_cast<uint16_t>(abs(static_cast<int>(choiceValue) - static_cast<int>(velocity)));
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = i;
    }
  }
  return nearestIndex;
}

byte probabilityChoiceValue(byte choiceIndex) {
  if (choiceIndex >= kProbabilityChoiceCount - 1) {
    return 100;
  }
  return static_cast<byte>(choiceIndex * 5);
}

byte probabilityChoiceIndex(byte probability) {
  byte nearestIndex = 0;
  uint16_t nearestDistance = 65535;
  for (byte i = 0; i < kProbabilityChoiceCount; ++i) {
    byte choiceValue = probabilityChoiceValue(i);
    uint16_t distance = static_cast<uint16_t>(abs(static_cast<int>(choiceValue) - static_cast<int>(probability)));
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = i;
    }
  }
  return nearestIndex;
}

void markToolsDirty() {
  markOverlayDirty();
}

void loadEditDisplaysFromSelectedStep() {
  if (!hasSelectedStep()) {
    data->quickGateDisplay = kDefaultGatePercent;
    data->lengthOriginal = kDefaultGatePercent;
    data->velocityEditDisplay = kDefaultVelocity;
    data->probabilityEditDisplay = kDefaultProbability;
    data->lengthBuffer[0] = '\0';
    data->lengthBufferLength = 0;
    return;
  }

  const SequencerStep& target = step(static_cast<byte>(selectedStepIndex()));
  data->quickGateDisplay = target.gatePercent;
  data->lengthOriginal = target.gatePercent;
  data->velocityEditDisplay = target.velocity;
  data->probabilityEditDisplay = target.probability;
  data->lengthBuffer[0] = '\0';
  data->lengthBufferLength = 0;
}

void setMode(SequencerToolMode nextMode) {
  data->currentMode = nextMode;
  markToolsDirty();
}

void showStatusMessage(const char* lineOne, const char* lineTwo, SequencerToolMode nextReturnMode, uint64_t until) {
  snprintf(data->statusOne, sizeof(data->statusOne), "%s", (lineOne != nullptr) ? lineOne : "");
  snprintf(data->statusTwo, sizeof(data->statusTwo), "%s", (lineTwo != nullptr) ? lineTwo : "");
  data->returnMode = nextReturnMode;
  data->modeUntil = until;
  setMode(SequencerToolMode::StatusMessage);
}

void enterExactLength() {
  loadEditDisplaysFromSelectedStep();
  setMode(SequencerToolMode::ExactLength);
}

void exitExactLength(bool saveChanges) {
  if (hasSelectedStep()) {
    byte selected = static_cast<byte>(selectedStepIndex());
    uint16_t finalValue = data->lengthOriginal;
    if (saveChanges && data->lengthBufferLength > 0) {
      finalValue = static_cast<uint16_t>(atoi(data->lengthBuffer));
      if (finalValue > 1000) {
        finalValue = 1000;
      }
    }
    if (setStepGatePercent(selected, finalValue)) {
      releasePlaybackForStep(selected);
      markSequenceDirty();
    }
    data->quickGateDisplay = step(selected).gatePercent;
    data->lengthOriginal = data->quickGateDisplay;
  }
  data->lengthBuffer[0] = '\0';
  data->lengthBufferLength = 0;
  setMode(SequencerToolMode::ToolsPicker);
}

void enterExactVelocity() {
  loadEditDisplaysFromSelectedStep();
  setMode(SequencerToolMode::ExactVelocity);
}

void exitExactVelocity(bool saveChanges) {
  if (hasSelectedStep()) {
    byte selected = static_cast<byte>(selectedStepIndex());
    if (saveChanges && setStepVelocity(selected, data->velocityEditDisplay)) {
      releasePlaybackForStep(selected);
      markSequenceDirty();
    }
    data->velocityEditDisplay = step(selected).velocity;
  }
  setMode(SequencerToolMode::ToolsPicker);
}

void enterExactProbability() {
  loadEditDisplaysFromSelectedStep();
  setMode(SequencerToolMode::ExactProbability);
}

void exitExactProbability(bool saveChanges) {
  if (hasSelectedStep()) {
    byte selected = static_cast<byte>(selectedStepIndex());
    if (saveChanges && setStepProbability(selected, data->probabilityEditDisplay)) {
      releasePlaybackForStep(selected);
      markSequenceDirty();
    }
    data->probabilityEditDisplay = step(selected).probability;
  }
  setMode(SequencerToolMode::ToolsPicker);
}

void enterCopyTarget() {
  if (!hasSelectedStep()) {
    return;
  }
  data->copySourceStep = selectedStepIndex();
  setMode(SequencerToolMode::CopyTarget);
}

void exitCopyTarget() {
  data->copySourceStep = kNoSelectedStep;
  setMode(SequencerToolMode::ToolsPicker);
}

void insertExactLengthChar(char character) {
  if (data->lengthBufferLength >= 4 || character < '0' || character > '9') {
    return;
  }
  data->lengthBuffer[data->lengthBufferLength++] = character;
  data->lengthBuffer[data->lengthBufferLength] = '\0';

  uint16_t value = static_cast<uint16_t>(atoi(data->lengthBuffer));
  if (value > 1000) {
    snprintf(data->lengthBuffer, sizeof(data->lengthBuffer), "1000");
    data->lengthBufferLength = 4;
    value = 1000;
  }
  data->quickGateDisplay = value;
  markToolsDirty();
}

void backspaceExactLengthChar() {
  if (data->lengthBufferLength == 0) {
    return;
  }
  --data->lengthBufferLength;
  data->lengthBuffer[data->lengthBufferLength] = '\0';
  data->quickGateDisplay = (data->lengthBufferLength > 0) ? static_cast<uint16_t>(atoi(data->lengthBuffer)) : data->lengthOriginal;
  markToolsDirty();
}

void applyTranspose(int16_t pitchStepDelta, const char* toolName) {
  if (!hasSelectedStep()) {
    showStatusMessageAndReturnToTools(toolName, "Select step");
    return;
  }

  byte selected = static_cast<byte>(selectedStepIndex());
  SequencerTransposeResult result = transposeStep(selected, pitchStepDelta, current.transpose, current.tuning().cycleLength);
  switch (result) {
    case SequencerTransposeResult::Changed:
      releasePlaybackForStep(selected);
      markSequenceDirty();
      setMode(SequencerToolMode::ToolsPicker);
      return;
    case SequencerTransposeResult::Empty:
      showStatusMessageAndReturnToTools("Step empty", "Add notes first");
      return;
    case SequencerTransposeResult::OutOfRange:
      showStatusMessageAndReturnToTools(toolName, "Range 0-9");
      return;
    case SequencerTransposeResult::Unchanged:
    default:
      showStatusMessageAndReturnToTools(toolName, "Step unchanged");
      return;
  }
}

}  // namespace

bool allocateTools() { return allocate(data); }
void freeTools() { release(data); }

SequencerToolMode toolMode() {
  return data->currentMode;
}

bool toolModeIsModal() {
  return data->currentMode == SequencerToolMode::ToolsPicker ||
         data->currentMode == SequencerToolMode::ExactLength ||
         data->currentMode == SequencerToolMode::ExactVelocity ||
         data->currentMode == SequencerToolMode::ExactProbability ||
         data->currentMode == SequencerToolMode::CopyTarget ||
         (data->currentMode == SequencerToolMode::StatusMessage && data->returnMode == SequencerToolMode::ToolsPicker);
}

bool toolModeSuppressesNoteEntry() {
  return toolModeIsModal();
}

bool statusMessageIsToolsPrompt() {
  return data->currentMode == SequencerToolMode::StatusMessage &&
         strcmp(data->statusOne, "Select step") == 0 &&
         strcmp(data->statusTwo, "Then open tools") == 0;
}

const char* statusLineOne() {
  return data->statusOne;
}

const char* statusLineTwo() {
  return data->statusTwo;
}

int8_t overlaySourceStepIndex() {
  if (data->currentMode == SequencerToolMode::CopyTarget && data->copySourceStep >= 0) {
    return data->copySourceStep;
  }
  return selectedStepIndex();
}

int8_t copySourceStepIndex() {
  return data->copySourceStep;
}

uint16_t quickLengthDisplay() {
  return data->quickGateDisplay;
}

uint16_t exactLengthOriginal() {
  return data->lengthOriginal;
}

const char* exactLengthBuffer() {
  return data->lengthBuffer;
}

byte exactLengthBufferLength() {
  return data->lengthBufferLength;
}

byte velocityDisplay() {
  return data->velocityEditDisplay;
}

byte probabilityDisplay() {
  return data->probabilityEditDisplay;
}

const SequencerToolKey* toolKeyForButton(byte buttonIndex) {
  for (byte i = 0; i < toolKeyCount(); ++i) {
    if (kToolKeys[i].buttonIndex == buttonIndex) {
      return &kToolKeys[i];
    }
  }
  return nullptr;
}

const SequencerTextKey* exactLengthKeyForButton(byte buttonIndex) {
  for (byte i = 0; i < exactLengthKeyCount(); ++i) {
    if (kExactLengthKeys[i].buttonIndex == buttonIndex) {
      return &kExactLengthKeys[i];
    }
  }
  return nullptr;
}

const SequencerToolKey* toolKeys() {
  return kToolKeys;
}

byte toolKeyCount() {
  return sizeof(kToolKeys) / sizeof(kToolKeys[0]);
}

const SequencerTextKey* exactLengthKeys() {
  return kExactLengthKeys;
}

byte exactLengthKeyCount() {
  return sizeof(kExactLengthKeys) / sizeof(kExactLengthKeys[0]);
}

void resetToolsState() {
  data->currentMode = SequencerToolMode::Normal;
  data->returnMode = SequencerToolMode::Normal;
  data->modeUntil = 0;
  data->statusOne[0] = '\0';
  data->statusTwo[0] = '\0';
  data->undoSnapshot = SequencerStepSnapshot{};
  data->undoSnapshotValid = false;
  data->quickGateDisplay = kDefaultGatePercent;
  data->lengthOriginal = kDefaultGatePercent;
  data->lengthBuffer[0] = '\0';
  data->lengthBufferLength = 0;
  data->velocityEditDisplay = kDefaultVelocity;
  data->probabilityEditDisplay = kDefaultProbability;
  data->copySourceStep = kNoSelectedStep;
}

void serviceTools() {
  if (data->currentMode == SequencerToolMode::QuickLength && data->modeUntil != 0 && runTime >= data->modeUntil) {
    data->modeUntil = 0;
    setMode(SequencerToolMode::Normal);
    return;
  }
  if (data->currentMode == SequencerToolMode::StatusMessage &&
      data->modeUntil != static_cast<uint64_t>(-1) &&
      data->modeUntil != 0 &&
      runTime >= data->modeUntil) {
    data->modeUntil = 0;
    setMode(data->returnMode);
  }
}

void selectStepForEditing(byte stepIndex, SequencerToolMode nextMode) {
  if (stepIndex >= kStepCount) {
    return;
  }
  selectStep(stepIndex);
  snapshotStep(stepIndex, data->undoSnapshot);
  data->undoSnapshotValid = true;
  loadEditDisplaysFromSelectedStep();
  data->copySourceStep = (nextMode == SequencerToolMode::CopyTarget) ? data->copySourceStep : kNoSelectedStep;
  data->currentMode = nextMode;
  data->returnMode = SequencerToolMode::Normal;
  data->modeUntil = 0;
  markToolsDirty();
}

void deselectSelectedStep() {
  stopPreviewNotes();
  deselectStep();
  data->currentMode = SequencerToolMode::Normal;
  data->copySourceStep = kNoSelectedStep;
  data->undoSnapshotValid = false;
  hideSelectedStepOverlay();
}

void returnToNormalEditing() {
  data->currentMode = SequencerToolMode::Normal;
  data->copySourceStep = kNoSelectedStep;
  data->modeUntil = 0;
  markToolsDirty();
}

void openToolsForSelectedStep() {
  if (!hasSelectedStep()) {
    showStatusToast("Select step", "Then open tools");
    return;
  }
  setMode(SequencerToolMode::ToolsPicker);
}

void showStatusToast(const char* lineOne, const char* lineTwo) {
  showStatusMessage(lineOne, lineTwo, SequencerToolMode::Normal, runTime + kSequencerStatusToastMicros);
}

void showStatusMessageAndReturnToTools(const char* lineOne, const char* lineTwo) {
  showStatusMessage(lineOne, lineTwo, SequencerToolMode::ToolsPicker, runTime + kSequencerMessageMicros);
}

void extendToolsStatusMessage() {
  if (data->currentMode == SequencerToolMode::StatusMessage && data->returnMode == SequencerToolMode::ToolsPicker) {
    data->modeUntil = runTime + kSequencerMessageMicros;
    markToolsDirty();
  }
}

void restoreSelectedStepFromUndo() {
  if (!hasSelectedStep() || !data->undoSnapshotValid) {
    return;
  }
  byte selected = static_cast<byte>(selectedStepIndex());
  restoreStep(selected, data->undoSnapshot);
  releasePlaybackForStep(selected);
  loadEditDisplaysFromSelectedStep();
  markSequenceDirty();
  setMode(SequencerToolMode::Normal);
}

void clearSelectedStepForHold() {
  if (!hasSelectedStep()) {
    return;
  }
  byte selected = static_cast<byte>(selectedStepIndex());
  clearStepNotesAndTie(selected);
  stopPreviewNotes();
  releasePlaybackForStep(selected);
  loadEditDisplaysFromSelectedStep();
  markSequenceDirty();
  setMode(SequencerToolMode::StepCleared);
}

bool handleToolAction(SequencerToolAction action) {
  if (!hasSelectedStep()) {
    showStatusMessageAndReturnToTools("Select step", "Then open tools");
    return true;
  }

  switch (action) {
    case SequencerToolAction::Length:
      enterExactLength();
      return true;
    case SequencerToolAction::Velocity:
      enterExactVelocity();
      return true;
    case SequencerToolAction::OctaveUp:
      {
        int cycleLength = current.tuning().cycleLength;
        applyTranspose(static_cast<int16_t>((cycleLength > 0) ? cycleLength : 12), "Oct+");
      }
      return true;
    case SequencerToolAction::OctaveDown:
      {
        int cycleLength = current.tuning().cycleLength;
        applyTranspose(-static_cast<int16_t>((cycleLength > 0) ? cycleLength : 12), "Oct-");
      }
      return true;
    case SequencerToolAction::Probability:
      enterExactProbability();
      return true;
    case SequencerToolAction::Tie:
      {
        byte selected = static_cast<byte>(selectedStepIndex());
        if (setStepTie(selected, !step(selected).tie)) {
          releasePlaybackForStep(selected);
          markSequenceDirty();
        }
        setMode(SequencerToolMode::ToolsPicker);
      }
      return true;
    case SequencerToolAction::Copy:
      enterCopyTarget();
      return true;
    case SequencerToolAction::Cancel:
      setMode(SequencerToolMode::Normal);
      return true;
  }
  return true;
}

bool cancelCurrentToolEdit() {
  switch (data->currentMode) {
    case SequencerToolMode::CopyTarget:
      exitCopyTarget();
      return true;
    case SequencerToolMode::ExactLength:
      exitExactLength(false);
      return true;
    case SequencerToolMode::ExactVelocity:
      exitExactVelocity(false);
      return true;
    case SequencerToolMode::ExactProbability:
      exitExactProbability(false);
      return true;
    case SequencerToolMode::ToolsPicker:
      returnToNormalEditing();
      return true;
    default:
      return false;
  }
}

bool handleExactLengthButton(byte buttonIndex) {
  if (data->currentMode != SequencerToolMode::ExactLength) {
    return false;
  }

  const SequencerTextKey* key = exactLengthKeyForButton(buttonIndex);
  if (key == nullptr) {
    return true;
  }

  switch (key->action) {
    case SequencerKeyAction::InsertChar:
      insertExactLengthChar(key->character);
      break;
    case SequencerKeyAction::Backspace:
      backspaceExactLengthChar();
      break;
    case SequencerKeyAction::Cancel:
      exitExactLength(false);
      break;
  }
  return true;
}

bool handleEncoderStepSwitch(byte stepIndex) {
  if (data->currentMode == SequencerToolMode::ToolsPicker) {
    selectStepForEditing(stepIndex, SequencerToolMode::ToolsPicker);
    return true;
  }
  if (data->currentMode == SequencerToolMode::ExactVelocity) {
    selectStepForEditing(stepIndex, SequencerToolMode::ExactVelocity);
    return true;
  }
  if (data->currentMode == SequencerToolMode::ExactProbability) {
    selectStepForEditing(stepIndex, SequencerToolMode::ExactProbability);
    return true;
  }
  return false;
}

bool handleRotaryTurn(int8_t direction) {
  if (direction == 0) {
    return false;
  }

  if (data->currentMode == SequencerToolMode::ExactVelocity) {
    byte currentIndex = velocityChoiceIndex(data->velocityEditDisplay);
    int nextIndex = static_cast<int>(currentIndex) + direction;
    if (nextIndex < 0) {
      nextIndex = 0;
    } else if (nextIndex >= kVelocityChoiceCount) {
      nextIndex = kVelocityChoiceCount - 1;
    }
    data->velocityEditDisplay = velocityChoiceValue(static_cast<byte>(nextIndex));
    markToolsDirty();
    return true;
  }

  if (data->currentMode == SequencerToolMode::ExactProbability) {
    byte currentIndex = probabilityChoiceIndex(data->probabilityEditDisplay);
    int nextIndex = static_cast<int>(currentIndex) + direction;
    if (nextIndex < 0) {
      nextIndex = 0;
    } else if (nextIndex >= kProbabilityChoiceCount) {
      nextIndex = kProbabilityChoiceCount - 1;
    }
    data->probabilityEditDisplay = probabilityChoiceValue(static_cast<byte>(nextIndex));
    markToolsDirty();
    return true;
  }

  if (data->currentMode == SequencerToolMode::ExactLength ||
      data->currentMode == SequencerToolMode::ToolsPicker ||
      data->currentMode == SequencerToolMode::CopyTarget ||
      (data->currentMode == SequencerToolMode::StatusMessage && data->returnMode == SequencerToolMode::ToolsPicker)) {
    return true;
  }

  if (!hasSelectedStep() ||
      (data->currentMode != SequencerToolMode::Normal && data->currentMode != SequencerToolMode::QuickLength)) {
    return false;
  }

  byte selected = static_cast<byte>(selectedStepIndex());
  uint16_t currentGate = step(selected).gatePercent;
  byte currentIndex = gateChoiceIndex(currentGate);
  int nextIndex = static_cast<int>(currentIndex) + direction;
  if (nextIndex < 0) {
    nextIndex = 0;
  } else if (nextIndex >= kGateChoiceCount) {
    nextIndex = kGateChoiceCount - 1;
  }

  uint16_t newGate = kGateChoices[nextIndex];
  if (newGate != currentGate && setStepGatePercent(selected, newGate)) {
    releasePlaybackForStep(selected);
    markSequenceDirty();
  }
  data->quickGateDisplay = step(selected).gatePercent;
  data->modeUntil = runTime + kSequencerMessageMicros;
  setMode(SequencerToolMode::QuickLength);
  return true;
}

bool handleEncoderClick() {
  if (data->currentMode == SequencerToolMode::CopyTarget) {
    exitCopyTarget();
    return true;
  }
  if (data->currentMode == SequencerToolMode::ExactLength) {
    exitExactLength(true);
    return true;
  }
  if (data->currentMode == SequencerToolMode::ExactVelocity) {
    exitExactVelocity(true);
    return true;
  }
  if (data->currentMode == SequencerToolMode::ExactProbability) {
    exitExactProbability(true);
    return true;
  }
  if (data->currentMode == SequencerToolMode::ToolsPicker) {
    return true;
  }
  if (data->currentMode == SequencerToolMode::StatusMessage) {
    setMode(data->returnMode);
    return true;
  }
  if (hasSelectedStep()) {
    deselectSelectedStep();
    return true;
  }
  return false;
}

}  // namespace sequencer
