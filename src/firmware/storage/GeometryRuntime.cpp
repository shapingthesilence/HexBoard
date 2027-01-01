// Turns a saved tuning, layout, scale, color map or button map into what the keys
// play and show.
#include "../FirmwareModule.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/RuntimeDefaults.h"
#include "../hardware/ColorModes.h"
#include "../hardware/GridState.h"
#include "../hardware/LedRender.h"
#include "../model/PitchAssignment.h"
#include "../model/ScalePalettePreset.h"
#include "../midi/NoteDispatch.h"
#include "../menu/MenuAndDisplay.h"
#include "BuiltinGeometry.h"
#include "PresetSync.h"
#include "Settings.h"
#include "StorageHealth.h"
#include "SynthPresetStorage.h"

bool applyGeometryBundleDefaultColorMode = true;

namespace {
char userGeometryRuntimeTuningNameStorage[GEOMETRY_OBJECT_NAME_LENGTH] = "User Tuning";
char userGeometryRuntimeLayoutNameStorage[GEOMETRY_OBJECT_NAME_LENGTH] = "User Layout";
char userGeometryRuntimeScaleNameStorage[GEOMETRY_OBJECT_NAME_LENGTH] = "User Scale";

void copyRuntimeGeometryName(char* storage, size_t storageLength, const char* name) {
  snprintf(storage, storageLength, "%s", name && name[0] ? name : "Geometry");
}
}  // namespace

bool readRuntimeCentsTable(const GeometryObjectSlot& object,
                           uint16_t cycleLength,
                           float& periodCents,
                           float* destination) {
  if (cycleLength == 0 || cycleLength > MAX_SCALE_DIVISIONS) {
    return false;
  }

  const uint8_t* centsTable = nullptr;
  uint16_t centsTableLength = 0;
  if (!presetSyncFindTlv(object.body,
                         PRESET_SYNC_TLV_TUNING_CENTS_TABLE_FLOAT32,
                         centsTable,
                         centsTableLength)) {
    return false;
  }
  if (centsTableLength != static_cast<uint16_t>(cycleLength * sizeof(float))) {
    return false;
  }

  float previousCents = 0.0f;
  for (uint16_t degree = 0; degree < cycleLength; ++degree) {
    float cents = presetSyncReadFloat32LE(centsTable + (degree * sizeof(float)));
    if (!std::isfinite(cents) || cents <= previousCents) {
      return false;
    }
    if (destination) {
      destination[degree] = cents;
    }
    previousCents = cents;
  }

  periodCents = previousCents;
  return periodCents > 0.0f;
}

uint16_t legacyUserGeometryReferenceDegree(uint16_t cycleLength, uint8_t referenceMidiNote) {
  int32_t scaled = static_cast<int32_t>(cycleLength) * (static_cast<int32_t>(referenceMidiNote) - 60);
  int32_t rounded = scaled >= 0 ? (scaled + 6) / 12 : -((-scaled + 6) / 12);
  return static_cast<uint16_t>(positiveMod(rounded, cycleLength));
}

bool geometryObjectRuntimeTuningSupported(const GeometryObjectSlot& object) {
  uint8_t tuningKind = 0;
  uint16_t cycleLength = 0;
  uint16_t referenceDegree = 0;
  uint16_t defaultKeyDegree = 0;
  uint8_t referenceMidiNote = 0;
  float referenceHz = 0.0f;
  if (!object.valid
      || object.objectType != PRESET_SYNC_OBJECT_TYPE_USER_TUNING
      || !presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_TUNING_KIND, tuningKind)
      || !presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_TUNING_EDO_DIVISIONS, cycleLength)
      || !presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_TUNING_REFERENCE_MIDI_NOTE, referenceMidiNote)
      || !presetSyncFindTlvFloat32LE(object.body, PRESET_SYNC_TLV_TUNING_REFERENCE_HZ_FLOAT32, referenceHz)) {
    return false;
  }
  if (cycleLength == 0 || cycleLength > MAX_SCALE_DIVISIONS
      || referenceMidiNote > 127 || referenceHz <= 0.0f) {
    return false;
  }
  if (!presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_TUNING_REFERENCE_DEGREE, referenceDegree)) {
    referenceDegree = legacyUserGeometryReferenceDegree(cycleLength, referenceMidiNote);
  }
  if (referenceDegree >= cycleLength) {
    return false;
  }
  presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_TUNING_DEFAULT_KEY_DEGREE, defaultKeyDegree);
  if (defaultKeyDegree >= cycleLength) {
    return false;
  }
  float scalarCents = 0.0f;
  if (tuningKind == PRESET_SYNC_USER_TUNING_KIND_EDO) {
    return presetSyncFindTlvFloat32LE(object.body,
                                      PRESET_SYNC_TLV_TUNING_PERIOD_CENTS_FLOAT32,
                                      scalarCents)
           && scalarCents > 0.0f;
  }
  if (tuningKind == PRESET_SYNC_USER_TUNING_KIND_EQUAL_STEP) {
    return presetSyncFindTlvFloat32LE(object.body,
                                      PRESET_SYNC_TLV_TUNING_STEP_CENTS_FLOAT32,
                                      scalarCents)
           && scalarCents > 0.0f;
  }
  if (tuningKind == PRESET_SYNC_USER_TUNING_KIND_CENTS_LIST) {
    float periodCents = 0.0f;
    return readRuntimeCentsTable(object, cycleLength, periodCents, nullptr);
  }
  return false;
}

void clearUserGeometryButtonRuntimeOverrides() {
  releaseAllMappedButtonActions();
  for (byte i = 0; i < LED_COUNT; ++i) {
    userGeometryRuntime.buttonDisabled[i] = false;
    userGeometryRuntime.buttonRole[i] = PRESET_SYNC_BUTTON_MAP_ROLE_NOTE;
    userGeometryRuntime.buttonRoleOverride[i] = false;
    userGeometryRuntime.buttonNoteOverride[i] = false;
    userGeometryRuntime.buttonColorActive[i] = false;
    userGeometryRuntime.buttonStepsFromC[i] = 0;
    userGeometryRuntime.buttonColor[i] = { HUE_NONE, SAT_BW, VALUE_BLACK };
    userGeometryRuntime.buttonOutputMode[i] = PRESET_SYNC_BUTTON_OUTPUT_TUNED;
    userGeometryRuntime.buttonMidiNote[i] = UNUSED_NOTE;
    userGeometryRuntime.buttonMidiChannel[i] = 0;
    userGeometryRuntime.buttonChordActionId[i] = 0;
    userGeometryRuntime.buttonChordRootMidiNote[i] = UNUSED_NOTE;
  }
  memset(userGeometryRuntime.chordActions, 0, sizeof(userGeometryRuntime.chordActions));
}

void clearUserGeometryRuntimeSelection() {
  userGeometryRuntime.active = false;
  userGeometryRuntime.scaleActive = false;
  userGeometryRuntime.paletteActive = false;
  userGeometryRuntime.tuningObjectSelected = false;
  userGeometryRuntime.layoutObjectSelected = false;
  userGeometryRuntime.scaleObjectSelected = false;
  memset(userGeometryRuntime.tuningObjectId, 0, sizeof(userGeometryRuntime.tuningObjectId));
  memset(userGeometryRuntime.layoutObjectId, 0, sizeof(userGeometryRuntime.layoutObjectId));
  memset(userGeometryRuntime.scaleObjectId, 0, sizeof(userGeometryRuntime.scaleObjectId));
  userGeometryRuntime.centsTableActive = false;
  userGeometryRuntime.exactEdoActive = false;
  userGeometryRuntime.tuningKind = 0;
  userGeometryRuntime.cycleLength = 0;
  userGeometryRuntime.centsTableLength = 0;
  std::vector<float>().swap(userGeometryRuntime.centsTable);
  std::vector<uint8_t>().swap(userGeometryRuntime.keyLabels);
  std::vector<uint8_t>().swap(userGeometryRuntime.degreeColors);
  memset(userGeometryRuntime.scaleIncluded, 0, sizeof(userGeometryRuntime.scaleIncluded));
  userGeometryRuntime.periodCents = 1200.0f;
  userGeometryRuntime.referenceDegree = 0;
  userGeometryRuntime.defaultKeyDegree = 0;
  userGeometryRuntime.referenceMidiNote = 69;
  userGeometryRuntime.referenceHz = 440.0f;
  userGeometryRuntime.deviceRotation = DEVICE_ROTATION_0;
  userGeometryRuntime.layoutCenterStepsFromC = 0;
  clearUserGeometryButtonRuntimeOverrides();
}

bool runtimeKeyLabelsValid(const uint8_t* value, uint16_t length, uint16_t cycleLength) {
  size_t cursor = 0;
  uint16_t degree = 0;
  while (cursor < length && degree < cycleLength) {
    uint8_t labelLength = value[cursor++];
    if (cursor + labelLength > length) {
      return false;
    }
    cursor += labelLength;
    ++degree;
  }
  return cursor == length;
}

bool applyUserGeometryRuntimeTuning(const GeometryObjectSlot& object) {
  uint8_t tuningKind = 0;
  uint16_t cycleLength = 0;
  uint16_t referenceDegree = 0;
  uint16_t defaultKeyDegree = 0;
  float periodCents = 0.0f;
  float stepCents = 0.0f;
  uint8_t referenceMidiNote = 0;
  float referenceHz = 0.0f;
  if (!presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_TUNING_KIND, tuningKind)
      || !presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_TUNING_EDO_DIVISIONS, cycleLength)
      || !presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_TUNING_REFERENCE_MIDI_NOTE, referenceMidiNote)
      || !presetSyncFindTlvFloat32LE(object.body,
                                     PRESET_SYNC_TLV_TUNING_REFERENCE_HZ_FLOAT32,
                                     referenceHz)) {
    sendToLog("Geometry runtime tuning apply rejected: missing required tuning fields.");
    return false;
  }
  if (tuningKind != PRESET_SYNC_USER_TUNING_KIND_EDO
      && tuningKind != PRESET_SYNC_USER_TUNING_KIND_CENTS_LIST
      && tuningKind != PRESET_SYNC_USER_TUNING_KIND_EQUAL_STEP) {
    sendToLog("Geometry runtime tuning apply rejected: tuning kind needs full firmware tuning support.");
    return false;
  }
  if (cycleLength == 0 || cycleLength > MAX_SCALE_DIVISIONS) {
    sendToLog("Geometry runtime tuning apply rejected: cycle length is out of range.");
    return false;
  }
  if (!presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_TUNING_REFERENCE_DEGREE, referenceDegree)) {
    referenceDegree = legacyUserGeometryReferenceDegree(cycleLength, referenceMidiNote);
  }
  if (referenceDegree >= cycleLength) {
    sendToLog("Geometry runtime tuning apply rejected: reference degree is out of range.");
    return false;
  }
  presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_TUNING_DEFAULT_KEY_DEGREE, defaultKeyDegree);
  if (defaultKeyDegree >= cycleLength) {
    sendToLog("Geometry runtime tuning apply rejected: default key degree is out of range.");
    return false;
  }
  if (referenceMidiNote > 127) {
    sendToLog("Geometry runtime tuning apply rejected: reference MIDI note is invalid.");
    return false;
  }
  if (!std::isfinite(referenceHz) || referenceHz <= 0.0f) {
    sendToLog("Geometry runtime tuning apply rejected: reference Hz is invalid.");
    return false;
  }

  bool centsTableActive = false;
  float centsTablePeriod = periodCents;
  std::vector<float> parsedCentsTable;
  if (tuningKind == PRESET_SYNC_USER_TUNING_KIND_CENTS_LIST) {
    parsedCentsTable.assign(cycleLength, 0.0f);
    if (!readRuntimeCentsTable(object, cycleLength, centsTablePeriod, parsedCentsTable.data())) {
      sendToLog("Geometry runtime tuning apply rejected: cents table is invalid.");
      return false;
    }
    periodCents = centsTablePeriod;
    stepCents = periodCents / static_cast<float>(cycleLength);
    centsTableActive = true;
  } else if (tuningKind == PRESET_SYNC_USER_TUNING_KIND_EDO) {
    if (!presetSyncFindTlvFloat32LE(object.body,
                                    PRESET_SYNC_TLV_TUNING_PERIOD_CENTS_FLOAT32,
                                    periodCents)) {
      sendToLog("Geometry runtime tuning apply rejected: period is missing.");
      return false;
    }
    stepCents = periodCents / static_cast<float>(cycleLength);
  } else {
    if (!presetSyncFindTlvFloat32LE(object.body,
                                    PRESET_SYNC_TLV_TUNING_STEP_CENTS_FLOAT32,
                                    stepCents)) {
      sendToLog("Geometry runtime tuning apply rejected: step size is missing.");
      return false;
    }
    periodCents = stepCents * static_cast<float>(cycleLength);
  }
  if (!std::isfinite(periodCents) || periodCents <= 0.0f
      || !std::isfinite(stepCents) || stepCents <= 0.0f) {
    sendToLog("Geometry runtime tuning apply rejected: period or step size is invalid.");
    return false;
  }
  const uint8_t* keyLabels = nullptr;
  uint16_t keyLabelsLength = 0;
  if (presetSyncFindTlv(object.body, PRESET_SYNC_TLV_TUNING_KEY_LABELS, keyLabels, keyLabelsLength)
      && !runtimeKeyLabelsValid(keyLabels, keyLabelsLength, cycleLength)) {
    sendToLog("Geometry runtime tuning apply rejected: key labels are truncated.");
    return false;
  }

  // Everything is checked: from here on the playing tuning changes.
  copyRuntimeGeometryName(userGeometryRuntimeTuningNameStorage, sizeof(userGeometryRuntimeTuningNameStorage), object.name);
  userGeometryRuntime.tuning.name = userGeometryRuntimeTuningNameStorage;
  userGeometryRuntime.tuning.cycleLength = cycleLength;
  userGeometryRuntime.tuning.stepSize = stepCents;
  userGeometryRuntime.tuning.spanCtoAValue = 0;
  memcpy(userGeometryRuntime.tuningObjectId, object.objectId, sizeof(userGeometryRuntime.tuningObjectId));
  userGeometryRuntime.tuningObjectSelected = true;
  userGeometryRuntime.layoutObjectSelected = false;
  userGeometryRuntime.scaleObjectSelected = false;
  userGeometryRuntime.centsTableActive = centsTableActive;
  userGeometryRuntime.exactEdoActive = tuningKind == PRESET_SYNC_USER_TUNING_KIND_EDO;
  userGeometryRuntime.tuningKind = tuningKind;
  userGeometryRuntime.cycleLength = cycleLength;
  userGeometryRuntime.centsTableLength = centsTableActive ? cycleLength : 0;
  if (centsTableActive) {
    userGeometryRuntime.centsTable = std::move(parsedCentsTable);
  } else {
    std::vector<float>().swap(userGeometryRuntime.centsTable);
  }
  userGeometryRuntime.periodCents = periodCents;
  userGeometryRuntime.referenceDegree = referenceDegree;
  userGeometryRuntime.defaultKeyDegree = defaultKeyDegree;
  userGeometryRuntime.referenceMidiNote = referenceMidiNote;
  userGeometryRuntime.referenceHz = referenceHz;
  if (keyLabels && keyLabelsLength > 0) {
    userGeometryRuntime.keyLabels.assign(keyLabels, keyLabels + keyLabelsLength);
  } else {
    std::vector<uint8_t>().swap(userGeometryRuntime.keyLabels);
  }
  std::vector<uint8_t>().swap(userGeometryRuntime.degreeColors);
  memset(userGeometryRuntime.scaleIncluded, 0, sizeof(userGeometryRuntime.scaleIncluded));

  userGeometryRuntime.active = true;
  userGeometryRuntime.scaleActive = false;
  userGeometryRuntime.paletteActive = false;
  userGeometryRuntime.layoutCenterStepsFromC = 0;
  clearUserGeometryButtonRuntimeOverrides();
  current.keyStepsFromA = static_cast<int>(defaultKeyDegree);
  applyLayout();
  return true;
}

bool applyUserGeometryRuntimeLayout(const GeometryObjectSlot& object) {
  uint8_t layoutKind = 0;
  uint16_t centerButton = 0;
  int16_t acrossSteps = 0;
  int16_t downLeftSteps = 0;
  uint8_t storedDeviceRotation = 0;
  uint8_t storedLayoutRotation = 0;
  uint8_t mirrorFlags = 0;
  int32_t centerStepsFromC = 0;
  if (!presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_LAYOUT_KIND, layoutKind)
      || !presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_LAYOUT_CENTER_BUTTON, centerButton)
      || !presetSyncFindTlvI16LE(object.body, PRESET_SYNC_TLV_LAYOUT_ACROSS_STEPS, acrossSteps)
      || !presetSyncFindTlvI16LE(object.body, PRESET_SYNC_TLV_LAYOUT_DOWN_LEFT_STEPS, downLeftSteps)
      || !presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_LAYOUT_DEVICE_ROTATION, storedDeviceRotation)) {
    sendToLog("Geometry runtime layout apply rejected: missing vector layout fields.");
    return false;
  }
  if (layoutKind != 1 || centerButton >= LED_COUNT
      || acrossSteps < -128 || acrossSteps > 127
      || downLeftSteps < -128 || downLeftSteps > 127) {
    sendToLog("Geometry runtime layout apply rejected: vector layout field is out of range.");
    return false;
  }
  presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_LAYOUT_ROTATION, storedLayoutRotation);
  presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_LAYOUT_MIRROR_FLAGS, mirrorFlags);
  presetSyncFindTlvI32LE(object.body, PRESET_SYNC_TLV_LAYOUT_CENTER_STEPS_FROM_C, centerStepsFromC);
  if (storedDeviceRotation > 3 || storedLayoutRotation > 5 || (mirrorFlags & ~0x03u) != 0) {
    sendToLog("Geometry runtime layout apply rejected: rotation or mirror field is out of range.");
    return false;
  }
  if (centerStepsFromC < std::numeric_limits<int16_t>::min()
      || centerStepsFromC > std::numeric_limits<int16_t>::max()) {
    sendToLog("Geometry runtime layout apply rejected: center step offset is out of range.");
    return false;
  }

  copyRuntimeGeometryName(userGeometryRuntimeLayoutNameStorage, sizeof(userGeometryRuntimeLayoutNameStorage), object.name);
  userGeometryRuntime.layout.name = userGeometryRuntimeLayoutNameStorage;
  userGeometryRuntime.layout.deviceRotation = storedDeviceRotation;
  userGeometryRuntime.layout.hexMiddleC = static_cast<byte>(centerButton);
  userGeometryRuntime.layout.acrossSteps = static_cast<int8_t>(acrossSteps);
  userGeometryRuntime.layout.dnLeftSteps = static_cast<int8_t>(downLeftSteps);
  userGeometryRuntime.layout.tuning = current.tuningIndex;
  memcpy(userGeometryRuntime.layoutObjectId, object.objectId, sizeof(userGeometryRuntime.layoutObjectId));
  userGeometryRuntime.layoutObjectSelected = true;
  userGeometryRuntime.active = true;
  userGeometryRuntime.deviceRotation = storedDeviceRotation;
  userGeometryRuntime.layoutCenterStepsFromC = static_cast<int16_t>(centerStepsFromC);
  // A layout loads as authored: its rotations and mirrors replace any
  // adjustment made to the previous layout.
  deviceRotation = storedDeviceRotation;
  layoutRotation = storedLayoutRotation;
  mirrorLeftRight = (mirrorFlags & 0x01u) != 0;
  mirrorUpDown = (mirrorFlags & 0x02u) != 0;
  settings[static_cast<uint8_t>(SettingKey::DeviceRotation)] = deviceRotation;
  settings[static_cast<uint8_t>(SettingKey::LayoutRotation)] = layoutRotation;
  settings[static_cast<uint8_t>(SettingKey::MirrorLeftRight)] = mirrorLeftRight;
  settings[static_cast<uint8_t>(SettingKey::MirrorUpDown)] = mirrorUpDown;
  clearUserGeometryButtonRuntimeOverrides();
  applyLayout();
  applyDeviceDisplayRotation();
  return true;
}

bool applyUserGeometryRuntimeScale(const GeometryObjectSlot& object) {
  uint16_t cycleLength = 0;
  const uint8_t* includedDegrees = nullptr;
  uint16_t includedLength = 0;
  if (!presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_USER_SCALE_CYCLE_LENGTH, cycleLength)
      || !presetSyncFindTlv(object.body, PRESET_SYNC_TLV_USER_SCALE_INCLUDED_DEGREES, includedDegrees, includedLength)
      || (includedLength % 2) != 0) {
    sendToLog("Geometry runtime scale apply rejected: included degrees are invalid.");
    return false;
  }
  if (cycleLength == 0 || cycleLength > MAX_SCALE_DIVISIONS) {
    sendToLog("Geometry runtime scale apply rejected: cycle length is out of range.");
    return false;
  }

  memset(userGeometryRuntime.scaleIncluded, 0, sizeof(userGeometryRuntime.scaleIncluded));
  userGeometryRuntime.scaleIncluded[0] = 1;
  for (uint16_t offset = 0; offset < includedLength; offset += 2) {
    uint16_t degree = presetSyncReadU16LE(includedDegrees + offset);
    degree %= cycleLength;
    userGeometryRuntime.scaleIncluded[degree >> 3] |= static_cast<uint8_t>(1u << (degree & 7));
  }

  copyRuntimeGeometryName(userGeometryRuntimeScaleNameStorage, sizeof(userGeometryRuntimeScaleNameStorage), object.name);
  userGeometryRuntime.scale.name = userGeometryRuntimeScaleNameStorage;
  userGeometryRuntime.scale.tuning = current.tuningIndex;
  memcpy(userGeometryRuntime.scaleObjectId, object.objectId, sizeof(userGeometryRuntime.scaleObjectId));
  userGeometryRuntime.scaleObjectSelected = true;
  userGeometryRuntime.scaleActive = true;
  userGeometryRuntime.active = true;
  applyScale();
  return true;
}

bool applyUserGeometryRuntimeColorMap(const GeometryObjectSlot& object) {
  uint16_t cycleLength = 0;
  uint8_t defaultColorMode = ColorMode::Custom;
  const uint8_t* degreeColors = nullptr;
  uint16_t degreeColorLength = 0;
  if (!presetSyncFindTlvU16LE(object.body, PRESET_SYNC_TLV_SCALE_COLOR_CYCLE_LENGTH, cycleLength)
      || !presetSyncFindTlv(object.body, PRESET_SYNC_TLV_SCALE_COLOR_DEGREE_COLORS, degreeColors, degreeColorLength)
      || (degreeColorLength % 6) != 0) {
    sendToLog("Geometry runtime color map apply rejected: degree colors are invalid.");
    return false;
  }
  if (cycleLength == 0 || cycleLength > MAX_SCALE_DIVISIONS) {
    sendToLog("Geometry runtime color map apply rejected: cycle length is out of range.");
    return false;
  }
  presetSyncFindTlvU8(object.body,
                      PRESET_SYNC_TLV_SCALE_COLOR_DEFAULT_COLOR_MODE,
                      defaultColorMode);
  if (defaultColorMode >= ColorMode::Count) {
    defaultColorMode = ColorMode::Custom;
  }
  if (degreeColorLength > 0) {
    userGeometryRuntime.degreeColors.assign(degreeColors, degreeColors + degreeColorLength);
  } else {
    std::vector<uint8_t>().swap(userGeometryRuntime.degreeColors);
  }

  userGeometryRuntime.paletteActive = true;
  userGeometryRuntime.active = true;
  if (applyGeometryBundleDefaultColorMode) {
    colorMode = defaultColorMode;
    settings[static_cast<uint8_t>(SettingKey::ColorMode)] = colorMode;
    setLEDcolorCodes();
  }
  return true;
}

bool applyUserGeometryRuntimeExplicitButtonMap(const GeometryObjectSlot& object) {
  uint8_t recordFormat = 0;
  const uint8_t* records = nullptr;
  uint16_t recordsLength = 0;
  if (!presetSyncFindTlvU8(object.body, PRESET_SYNC_TLV_BUTTON_MAP_RECORD_FORMAT, recordFormat)
      || !presetSyncFindTlv(object.body, PRESET_SYNC_TLV_BUTTON_MAP_RECORDS, records, recordsLength)
      || (recordFormat != PRESET_SYNC_BUTTON_MAP_RECORD_FORMAT_FIXED
          && recordFormat != PRESET_SYNC_BUTTON_MAP_RECORD_FORMAT_FIELD_MASKED)
      || (recordFormat == PRESET_SYNC_BUTTON_MAP_RECORD_FORMAT_FIXED
          && (recordsLength % PRESET_SYNC_BUTTON_MAP_RECORD_SIZE) != 0)) {
    sendToLog("Geometry runtime button map apply rejected: button records are invalid.");
    return false;
  }

  clearUserGeometryButtonRuntimeOverrides();
  const uint8_t* actionRecords = nullptr;
  uint16_t actionRecordsLength = 0;
  if (recordFormat == PRESET_SYNC_BUTTON_MAP_RECORD_FORMAT_FIELD_MASKED
      && presetSyncFindTlv(object.body, PRESET_SYNC_TLV_BUTTON_MAP_ACTIONS, actionRecords, actionRecordsLength)) {
    size_t cursor = 0;
    uint8_t actionCount = 0;
    while (cursor < actionRecordsLength) {
      if (cursor + 2 > actionRecordsLength) {
        sendToLog("Geometry runtime button map apply rejected: chord action length is truncated.");
        clearUserGeometryButtonRuntimeOverrides();
        return false;
      }
      uint16_t actionLength = presetSyncReadU16LE(actionRecords + cursor);
      cursor += 2;
      if (actionLength < 6 || cursor + actionLength > actionRecordsLength
          || actionCount >= PRESET_SYNC_MAX_CHORD_ACTIONS) {
        sendToLog("Geometry runtime button map apply rejected: chord action is invalid.");
        clearUserGeometryButtonRuntimeOverrides();
        return false;
      }
      const uint8_t* action = actionRecords + cursor;
      uint8_t toneCount = action[4];
      uint8_t nameLength = action[5];
      if (action[0] == 0
          || action[1] != PRESET_SYNC_BUTTON_ACTION_CHORD
          || action[2] > PRESET_SYNC_CHORD_PITCH_MIDI_SEMITONES
          || action[3] > MIDI_CHANNEL_MAX
          || (action[2] == PRESET_SYNC_CHORD_PITCH_MIDI_SEMITONES && action[3] < MIDI_CHANNEL_MIN)
          || toneCount == 0
          || toneCount > PRESET_SYNC_MAX_CHORD_TONES
          || actionLength != static_cast<uint16_t>(6 + (2 * toneCount) + nameLength)) {
        sendToLog("Geometry runtime button map apply rejected: chord action fields are invalid.");
        clearUserGeometryButtonRuntimeOverrides();
        return false;
      }
      for (uint8_t existing = 0; existing < actionCount; ++existing) {
        if (userGeometryRuntime.chordActions[existing].id == action[0]) {
          sendToLog("Geometry runtime button map apply rejected: duplicate chord action id.");
          clearUserGeometryButtonRuntimeOverrides();
          return false;
        }
      }
      UserGeometryChordAction& runtimeAction = userGeometryRuntime.chordActions[actionCount++];
      runtimeAction.active = true;
      runtimeAction.id = action[0];
      runtimeAction.pitchMode = action[2];
      runtimeAction.midiChannel = action[3];
      runtimeAction.toneCount = toneCount;
      for (uint8_t tone = 0; tone < toneCount; ++tone) {
        runtimeAction.intervals[tone] = presetSyncReadI16LE(action + 6 + (tone * 2));
      }
      cursor += actionLength;
    }
  }

  if (recordFormat == PRESET_SYNC_BUTTON_MAP_RECORD_FORMAT_FIXED) {
    for (uint16_t offset = 0; offset < recordsLength; offset += PRESET_SYNC_BUTTON_MAP_RECORD_SIZE) {
      uint16_t buttonIndex = presetSyncReadU16LE(records + offset);
      if (buttonIndex >= LED_COUNT) {
        continue;
      }
      uint8_t role = records[offset + 2];
      if (role > PRESET_SYNC_BUTTON_MAP_ROLE_COMMAND) {
        role = PRESET_SYNC_BUTTON_MAP_ROLE_UNUSED;
      }
      userGeometryRuntime.buttonRoleOverride[buttonIndex] = true;
      userGeometryRuntime.buttonRole[buttonIndex] = role;
      userGeometryRuntime.buttonDisabled[buttonIndex] = role != PRESET_SYNC_BUTTON_MAP_ROLE_NOTE;
      if (role == PRESET_SYNC_BUTTON_MAP_ROLE_NOTE) {
        userGeometryRuntime.buttonNoteOverride[buttonIndex] = true;
        userGeometryRuntime.buttonStepsFromC[buttonIndex] = static_cast<int16_t>(presetSyncReadI32LE(records + offset + 3));
      }
      uint8_t colorMode = records[offset + 8];
      if (colorMode != PRESET_SYNC_BUTTON_MAP_COLOR_NONE) {
        uint16_t hueTenthDegrees = presetSyncReadU16LE(records + offset + 9);
        userGeometryRuntime.buttonColorActive[buttonIndex] = true;
        userGeometryRuntime.buttonColor[buttonIndex] = {
          static_cast<float>(hueTenthDegrees) / 10.0f,
          records[offset + 11],
          records[offset + 12]
        };
      }
    }
  } else {
    size_t cursor = 0;
    while (cursor < recordsLength) {
      if (cursor + 2 > recordsLength) {
        sendToLog("Geometry runtime button map apply rejected: field-masked record length is truncated.");
        clearUserGeometryButtonRuntimeOverrides();
        return false;
      }
      uint16_t recordLength = presetSyncReadU16LE(records + cursor);
      cursor += 2;
      if (recordLength < PRESET_SYNC_BUTTON_MAP_FIELD_MASKED_RECORD_SIZE || cursor + recordLength > recordsLength) {
        sendToLog("Geometry runtime button map apply rejected: field-masked record is invalid.");
        clearUserGeometryButtonRuntimeOverrides();
        return false;
      }
      const uint8_t* record = records + cursor;
      uint16_t buttonIndex = presetSyncReadU16LE(record);
      uint16_t fieldMask = presetSyncReadU16LE(record + 2);
      if ((fieldMask & ~(PRESET_SYNC_BUTTON_MAP_FIELD_ROLE
                         | PRESET_SYNC_BUTTON_MAP_FIELD_PITCH
                         | PRESET_SYNC_BUTTON_MAP_FIELD_COLOR
                         | PRESET_SYNC_BUTTON_MAP_FIELD_ACTION)) != 0) {
        sendToLog("Geometry runtime button map apply rejected: unknown button field flag.");
        clearUserGeometryButtonRuntimeOverrides();
        return false;
      }
      if (buttonIndex < LED_COUNT) {
        if ((fieldMask & PRESET_SYNC_BUTTON_MAP_FIELD_ROLE) != 0) {
          uint8_t role = record[4];
          if (role > PRESET_SYNC_BUTTON_MAP_ROLE_COMMAND) {
            role = PRESET_SYNC_BUTTON_MAP_ROLE_UNUSED;
          }
          userGeometryRuntime.buttonRoleOverride[buttonIndex] = true;
          userGeometryRuntime.buttonRole[buttonIndex] = role;
          userGeometryRuntime.buttonDisabled[buttonIndex] = role != PRESET_SYNC_BUTTON_MAP_ROLE_NOTE;
        }
        if ((fieldMask & PRESET_SYNC_BUTTON_MAP_FIELD_PITCH) != 0) {
          int32_t stepsFromC = presetSyncReadI32LE(record + 5);
          userGeometryRuntime.buttonNoteOverride[buttonIndex] = true;
          userGeometryRuntime.buttonStepsFromC[buttonIndex] = static_cast<int16_t>(
            std::clamp<int32_t>(stepsFromC, std::numeric_limits<int16_t>::min(), std::numeric_limits<int16_t>::max())
          );
        }
        if ((fieldMask & PRESET_SYNC_BUTTON_MAP_FIELD_COLOR) != 0) {
          uint16_t hueTenthDegrees = presetSyncReadU16LE(record + 13);
          userGeometryRuntime.buttonColorActive[buttonIndex] = true;
          userGeometryRuntime.buttonColor[buttonIndex] = {
            static_cast<float>(hueTenthDegrees) / 10.0f,
            record[15],
            record[16]
          };
        }
        if ((fieldMask & PRESET_SYNC_BUTTON_MAP_FIELD_ACTION) != 0) {
          uint8_t outputMode = record[9];
          if (outputMode == PRESET_SYNC_BUTTON_OUTPUT_DIRECT_MIDI) {
            if (record[10] > 127 || record[11] < MIDI_CHANNEL_MIN || record[11] > MIDI_CHANNEL_MAX) {
              sendToLog("Geometry runtime button map apply rejected: direct MIDI action is invalid.");
              clearUserGeometryButtonRuntimeOverrides();
              return false;
            }
            userGeometryRuntime.buttonOutputMode[buttonIndex] = outputMode;
            userGeometryRuntime.buttonMidiNote[buttonIndex] = record[10];
            userGeometryRuntime.buttonMidiChannel[buttonIndex] = record[11];
          } else if (outputMode == PRESET_SYNC_BUTTON_OUTPUT_CHORD) {
            bool actionFound = false;
            for (const UserGeometryChordAction& action : userGeometryRuntime.chordActions) {
              if (action.active && action.id == record[12]) {
                actionFound = true;
                break;
              }
            }
            if (!actionFound || record[10] > 127) {
              sendToLog("Geometry runtime button map apply rejected: chord action reference is invalid.");
              clearUserGeometryButtonRuntimeOverrides();
              return false;
            }
            userGeometryRuntime.buttonOutputMode[buttonIndex] = outputMode;
            userGeometryRuntime.buttonChordActionId[buttonIndex] = record[12];
            userGeometryRuntime.buttonChordRootMidiNote[buttonIndex] = record[10];
          } else {
            sendToLog("Geometry runtime button map apply rejected: button output mode is invalid.");
            clearUserGeometryButtonRuntimeOverrides();
            return false;
          }
        }
      }
      cursor += recordLength;
    }
  }

  userGeometryRuntime.active = true;
  applyLayout();
  return true;
}

bool applyGeometryObjectToRuntime(const GeometryObjectSlot& object) {
  switch (object.objectType) {
    case PRESET_SYNC_OBJECT_TYPE_USER_TUNING:
      return applyUserGeometryRuntimeTuning(object);
    case PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT:
      return applyUserGeometryRuntimeLayout(object);
    case PRESET_SYNC_OBJECT_TYPE_USER_SCALE:
      return applyUserGeometryRuntimeScale(object);
    case PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP:
      return applyUserGeometryRuntimeColorMap(object);
    case PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP:
      return applyUserGeometryRuntimeExplicitButtonMap(object);
    default:
      return false;
  }
}

bool loadUserGeometryBundleFromTuningSlot(uint16_t tuningIndex) {
  GeometryObjectSlot tuningObject;
  if (!geometryObjectForHandle(tuningIndex, tuningObject)) {
    sendToLog("User geometry menu load rejected: tuning handle is out of range.");
    return false;
  }
  if (!geometryObjectRuntimeTuningSupported(tuningObject)) {
    sendToLog("User geometry menu load rejected: tuning is not runtime-compatible.");
    return false;
  }

  clearUserGeometryRuntimeSelection();
  userGeometryRuntime.layout = { "User Layout", false, 65, 1, -2, TUNING_12EDO };
  userGeometryRuntime.scale = { "User Scale", TUNING_12EDO, { 0 } };
  if (!applyUserGeometryRuntimeTuning(tuningObject)) {
    return false;
  }
  uint8_t tuningObjectId[GEOMETRY_OBJECT_ID_LENGTH] = {};
  memcpy(tuningObjectId, tuningObject.objectId, sizeof(tuningObjectId));
  char tuningName[GEOMETRY_OBJECT_NAME_LENGTH] = {};
  snprintf(tuningName, sizeof(tuningName), "%s", tuningObject.name);
  std::vector<uint8_t>().swap(tuningObject.body);

  int layoutIndex = findFirstGeometryObjectReferencing(
    PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT,
    PRESET_SYNC_TLV_LAYOUT_TUNING_REF,
    PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
    tuningObjectId
  );
  bool sawLayoutObject = false;
  uint8_t layoutObjectId[GEOMETRY_OBJECT_ID_LENGTH] = {};
  if (layoutIndex >= 0) {
    GeometryObjectSlot layoutObject;
    sawLayoutObject = geometryObjectForHandle(static_cast<uint16_t>(layoutIndex), layoutObject);
    if (!sawLayoutObject || !applyUserGeometryRuntimeLayout(layoutObject)) {
      return false;
    }
    memcpy(layoutObjectId, layoutObject.objectId, sizeof(layoutObjectId));
  }

  int scaleIndex = findFirstGeometryObjectReferencing(
    PRESET_SYNC_OBJECT_TYPE_USER_SCALE,
    PRESET_SYNC_TLV_USER_SCALE_TUNING_REF,
    PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
    tuningObjectId
  );
  if (scaleIndex >= 0) {
    GeometryObjectSlot scaleObject;
    if (!geometryObjectForHandle(static_cast<uint16_t>(scaleIndex), scaleObject)
        || !applyUserGeometryRuntimeScale(scaleObject)) {
      return false;
    }
  }

  int colorMapIndex = findFirstGeometryObjectReferencing(
    PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP,
    PRESET_SYNC_TLV_SCALE_COLOR_TUNING_REF,
    PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
    tuningObjectId
  );
  if (colorMapIndex >= 0) {
    GeometryObjectSlot colorMapObject;
    if (!geometryObjectForHandle(static_cast<uint16_t>(colorMapIndex), colorMapObject)
        || !applyUserGeometryRuntimeColorMap(colorMapObject)) {
      return false;
    }
  }

  int buttonMapIndex = -1;
  if (sawLayoutObject) {
    buttonMapIndex = findFirstGeometryObjectReferencing(
      PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP,
      PRESET_SYNC_TLV_BUTTON_MAP_LAYOUT_REF,
      PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT,
      layoutObjectId
    );
  }
  if (buttonMapIndex < 0 && !sawLayoutObject) {
    buttonMapIndex = findFirstGeometryObjectReferencing(
      PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP,
      PRESET_SYNC_TLV_BUTTON_MAP_TUNING_REF,
      PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
      tuningObjectId
    );
  }
  if (buttonMapIndex >= 0) {
    GeometryObjectSlot buttonMapObject;
    if (!geometryObjectForHandle(static_cast<uint16_t>(buttonMapIndex), buttonMapObject)
        || !applyUserGeometryRuntimeExplicitButtonMap(buttonMapObject)) {
      return false;
    }
  }

  sendToLog("Loaded user geometry " + std::string(tuningName) + " from menu.");
  return true;
}
