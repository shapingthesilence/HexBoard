// Which tuning, layout and scale are chosen: at startup, for each profile, and while
// one is only being tried from a list.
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

bool loadDefaultGeometryRuntime() {
  if (fileSystemExists) {
    File referenceFile = LittleFS.open(DEFAULT_GEOMETRY_REFERENCE_FILE_PATH, "r");
    DefaultGeometryReferenceFile reference = {};
    bool validReference = referenceFile
                          && referenceFile.size() == sizeof(reference)
                          && referenceFile.read(reinterpret_cast<uint8_t*>(&reference), sizeof(reference)) == sizeof(reference);
    if (referenceFile) referenceFile.close();
    validReference = validReference
                     && strncmp(reference.magic, "DGE", 3) == 0
                     && reference.version == DEFAULT_GEOMETRY_REFERENCE_VERSION
                     && reference.crc32 == crc32(reference.tuningObjectId, sizeof(reference.tuningObjectId));
    if (validReference) {
      int handle = findGeometryObjectByTypeAndObjectId(PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
                                                       reference.tuningObjectId);
      if (handle >= 0 && loadUserGeometryBundleFromTuningSlot(static_cast<uint16_t>(handle))) {
        return true;
      }
      reportStorageHealthIssue(DEFAULT_GEOMETRY_REFERENCE_FILE_PATH, "target unavailable");
    } else {
      reportStorageHealthIssue(DEFAULT_GEOMETRY_REFERENCE_FILE_PATH, "invalid reference");
    }
  }
  GeometryCatalogReader reader;
  if (beginGeometryCatalogRead(reader)) {
    uint16_t handle = 0;
    GeometryObjectIndexEntry object;
    while (readNextGeometryObjectMetadata(reader, handle, object)) {
      if (object.objectType != PRESET_SYNC_OBJECT_TYPE_USER_TUNING) {
        continue;
      }
      if (loadUserGeometryBundleFromTuningSlot(handle)) {
        endGeometryCatalogRead(reader);
        return true;
      }
    }
    endGeometryCatalogRead(reader);
  }

  uint16_t rescueHandle = 0;
  return builtinGeometryHandleForTuning(TUNING_12EDO, rescueHandle)
         && loadUserGeometryBundleFromTuningSlot(rescueHandle);
}

void writeCurrentGeometryReference(GeometryProfileReference& reference) {
  memset(&reference, 0, sizeof(reference));
  if (!userGeometryRuntime.tuningObjectSelected) {
    return;
  }
  reference.flags |= GEOMETRY_PROFILE_HAS_TUNING;
  memcpy(reference.tuningObjectId,
         userGeometryRuntime.tuningObjectId,
         sizeof(reference.tuningObjectId));
  if (userGeometryRuntime.layoutObjectSelected) {
    reference.flags |= GEOMETRY_PROFILE_HAS_LAYOUT;
    memcpy(reference.layoutObjectId,
           userGeometryRuntime.layoutObjectId,
           sizeof(reference.layoutObjectId));
  }
  if (userGeometryRuntime.scaleObjectSelected) {
    reference.flags |= GEOMETRY_PROFILE_HAS_SCALE;
    memcpy(reference.scaleObjectId,
           userGeometryRuntime.scaleObjectId,
           sizeof(reference.scaleObjectId));
  }
}

namespace {
// A geometry audition plays a tuning, layout or scale without choosing it.
// These settings are written by geometry loads; while the audition is
// unchanged, saves record their values from before it.
constexpr SettingKey geometryAuditionKeys[] = {
  SettingKey::CurrentTuning, SettingKey::CurrentLayout, SettingKey::CurrentScale,
  SettingKey::CurrentKeyStepsFromA, SettingKey::CurrentKeyStepsFromAHigh, SettingKey::ColorMode,
  SettingKey::DeviceRotation, SettingKey::LayoutRotation, SettingKey::MirrorLeftRight, SettingKey::MirrorUpDown
};
constexpr size_t GEOMETRY_AUDITION_KEY_COUNT = sizeof(geometryAuditionKeys) / sizeof(geometryAuditionKeys[0]);

struct GeometryAuditionSnapshot {
  GeometryProfileReference reference = {};
  uint8_t values[GEOMETRY_AUDITION_KEY_COUNT] = {};
  int tuningIndex = 0;
  int layoutIndex = 0;
  int scaleIndex = 0;
  int keyStepsFromA = 0;
};

bool geometryAuditionActive = false;
GeometryAuditionSnapshot geometryAuditionCommitted;
GeometryAuditionSnapshot geometryAuditionPlayed;
uint8_t geometryAuditionHeldValues[GEOMETRY_AUDITION_KEY_COUNT] = {};
bool geometryAuditionValuesSwapped = false;

void captureGeometryAuditionSnapshot(GeometryAuditionSnapshot& snapshot) {
  writeCurrentGeometryReference(snapshot.reference);
  for (size_t i = 0; i < GEOMETRY_AUDITION_KEY_COUNT; ++i) {
    snapshot.values[i] = settings[static_cast<uint8_t>(geometryAuditionKeys[i])];
  }
  snapshot.tuningIndex = current.tuningIndex;
  snapshot.layoutIndex = current.layoutIndex;
  snapshot.scaleIndex = current.scaleIndex;
  snapshot.keyStepsFromA = current.keyStepsFromA;
}

bool sameGeometryAuditionSnapshot(const GeometryAuditionSnapshot& a, const GeometryAuditionSnapshot& b) {
  return memcmp(&a.reference, &b.reference, sizeof(a.reference)) == 0
         && memcmp(a.values, b.values, sizeof(a.values)) == 0
         && a.tuningIndex == b.tuningIndex && a.layoutIndex == b.layoutIndex
         && a.scaleIndex == b.scaleIndex && a.keyStepsFromA == b.keyStepsFromA;
}

bool restoreGeometryReference(const GeometryProfileReference& reference);
}  // namespace

bool geometryAuditionUnchanged() {
  if (!geometryAuditionActive) return false;
  GeometryAuditionSnapshot now;
  captureGeometryAuditionSnapshot(now);
  return sameGeometryAuditionSnapshot(now, geometryAuditionPlayed);
}

void beginGeometryAudition() {
  // A changed audition was committed by whatever changed it.
  if (geometryAuditionActive && !geometryAuditionUnchanged()) geometryAuditionActive = false;
  if (!geometryAuditionActive) captureGeometryAuditionSnapshot(geometryAuditionCommitted);
}

void markGeometryAuditionPlayed() {
  captureGeometryAuditionSnapshot(geometryAuditionPlayed);
  geometryAuditionActive = true;
}

void commitGeometryAudition() {
  geometryAuditionActive = false;
}

const GeometryProfileReference* geometryAuditionCommittedReference() {
  return geometryAuditionActive ? &geometryAuditionCommitted.reference : nullptr;
}

bool restoreGeometryAuditionCommitted() {
  if (!geometryAuditionActive) return false;
  if (!geometryAuditionUnchanged()) { geometryAuditionActive = false; return false; }
  geometryAuditionActive = false;
  const GeometryAuditionSnapshot& committed = geometryAuditionCommitted;
  current.tuningIndex = committed.tuningIndex;
  current.layoutIndex = committed.layoutIndex;
  current.scaleIndex = committed.scaleIndex;
  if (committed.reference.flags & GEOMETRY_PROFILE_HAS_TUNING) {
    const bool previousApplyDefaultColorMode = applyGeometryBundleDefaultColorMode;
    applyGeometryBundleDefaultColorMode = false;
    restoreGeometryReference(committed.reference);
    applyGeometryBundleDefaultColorMode = previousApplyDefaultColorMode;
  }
  for (size_t i = 0; i < GEOMETRY_AUDITION_KEY_COUNT; ++i) {
    settings[static_cast<uint8_t>(geometryAuditionKeys[i])] = committed.values[i];
  }
  current.keyStepsFromA = committed.keyStepsFromA;
  colorMode = settingValue(SettingKey::ColorMode);
  layoutRotation = settingValue(SettingKey::LayoutRotation) % 6;
  deviceRotation = settingValue(SettingKey::DeviceRotation) % 4;
  mirrorLeftRight = settingEnabled(SettingKey::MirrorLeftRight);
  mirrorUpDown = settingEnabled(SettingKey::MirrorUpDown);
  return true;
}

void beginSavingCommittedGeometrySettings() {
  geometryAuditionValuesSwapped = false;
  if (!geometryAuditionUnchanged()) {
    geometryAuditionActive = false;
    return;
  }
  for (size_t i = 0; i < GEOMETRY_AUDITION_KEY_COUNT; ++i) {
    const uint8_t key = static_cast<uint8_t>(geometryAuditionKeys[i]);
    geometryAuditionHeldValues[i] = settings[key];
    settings[key] = geometryAuditionCommitted.values[i];
  }
  geometryAuditionValuesSwapped = true;
}

void endSavingCommittedGeometrySettings() {
  if (!geometryAuditionValuesSwapped) return;
  for (size_t i = 0; i < GEOMETRY_AUDITION_KEY_COUNT; ++i) {
    settings[static_cast<uint8_t>(geometryAuditionKeys[i])] = geometryAuditionHeldValues[i];
  }
  geometryAuditionValuesSwapped = false;
}

void applyCommittedGeometryAuditionSettings(uint8_t* profileSettings) {
  if (!profileSettings || !geometryAuditionUnchanged()) return;
  for (size_t i = 0; i < GEOMETRY_AUDITION_KEY_COUNT; ++i) {
    profileSettings[static_cast<uint8_t>(geometryAuditionKeys[i])] = geometryAuditionCommitted.values[i];
  }
}

void rememberCurrentGeometryReferenceForProfile(uint8_t profileIndex) {
  if (profileIndex >= PROFILE_COUNT) {
    return;
  }
  // An unchanged audition is never saved; the selection before it is.
  if (geometryAuditionUnchanged()) {
    if (geometryAuditionCommitted.reference.flags & GEOMETRY_PROFILE_HAS_TUNING) {
      geometryProfileReferences[profileIndex] = geometryAuditionCommitted.reference;
    }
    return;
  }
  geometryAuditionActive = false;
  if (!userGeometryRuntime.tuningObjectSelected) {
    return;
  }
  writeCurrentGeometryReference(geometryProfileReferences[profileIndex]);
}

bool restoreGeometryReferenceForProfile(uint8_t profileIndex) {
  if (profileIndex >= PROFILE_COUNT) {
    return false;
  }
  geometryAuditionActive = false;
  return restoreGeometryReference(geometryProfileReferences[profileIndex]);
}

namespace {
bool restoreGeometryReference(const GeometryProfileReference& reference) {
  if ((reference.flags & GEOMETRY_PROFILE_HAS_TUNING) == 0) {
    return false;
  }
  int tuningHandle = findGeometryObjectByTypeAndObjectId(
    PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
    reference.tuningObjectId
  );
  bool tuningLoaded =
    tuningHandle >= 0
    && loadUserGeometryBundleFromTuningSlot(static_cast<uint16_t>(tuningHandle));
  if (!tuningLoaded) {
    sendToLog("Profile geometry tuning is unavailable. Using the factory geometry selection.");
    return false;
  }

  if ((reference.flags & GEOMETRY_PROFILE_HAS_LAYOUT) != 0) {
    int layoutHandle = findGeometryObjectByTypeAndObjectId(
      PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT,
      reference.layoutObjectId
    );
    GeometryObjectSlot layoutObject;
    if (layoutHandle < 0
        || !geometryObjectForHandle(static_cast<uint16_t>(layoutHandle), layoutObject)
        || !geometryObjectReferencesObjectId(layoutObject,
                                             PRESET_SYNC_TLV_LAYOUT_TUNING_REF,
                                             PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
                                             reference.tuningObjectId)
        || !applyUserGeometryRuntimeLayout(layoutObject)) {
      sendToLog("Profile geometry layout is unavailable. Using the bundle default.");
    } else {
      int buttonMapHandle = findFirstGeometryObjectReferencing(
        PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP,
        PRESET_SYNC_TLV_BUTTON_MAP_LAYOUT_REF,
        PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT,
        reference.layoutObjectId
      );
      if (buttonMapHandle >= 0) {
        GeometryObjectSlot buttonMapObject;
        if (geometryObjectForHandle(static_cast<uint16_t>(buttonMapHandle), buttonMapObject)) {
          applyUserGeometryRuntimeExplicitButtonMap(buttonMapObject);
        }
      }
    }
  }

  if ((reference.flags & GEOMETRY_PROFILE_HAS_SCALE) != 0) {
    int scaleHandle = findGeometryObjectByTypeAndObjectId(
      PRESET_SYNC_OBJECT_TYPE_USER_SCALE,
      reference.scaleObjectId
    );
    GeometryObjectSlot scaleObject;
    if (scaleHandle < 0
        || !geometryObjectForHandle(static_cast<uint16_t>(scaleHandle), scaleObject)
        || !geometryObjectReferencesObjectId(scaleObject,
                                             PRESET_SYNC_TLV_USER_SCALE_TUNING_REF,
                                             PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
                                             reference.tuningObjectId)
        || !applyUserGeometryRuntimeScale(scaleObject)) {
      sendToLog("Profile geometry scale is unavailable. Using the bundle default.");
    }
  }
  return true;
}

}  // namespace

bool loadGeometryRuntimeForProfile(uint8_t profileIndex) {
  bool previousApplyDefaultColorMode = applyGeometryBundleDefaultColorMode;
  applyGeometryBundleDefaultColorMode = false;
  // Restoring a profile's own layout keeps the orientation saved with the
  // profile, which may adjust that layout. A fallback layout loads as authored.
  const uint8_t savedOrientation[] = {
    settings[static_cast<uint8_t>(SettingKey::DeviceRotation)],
    settings[static_cast<uint8_t>(SettingKey::LayoutRotation)],
    settings[static_cast<uint8_t>(SettingKey::MirrorLeftRight)],
    settings[static_cast<uint8_t>(SettingKey::MirrorUpDown)]
  };
  const bool restored = restoreGeometryReferenceForProfile(profileIndex);
  if (restored) {
    settings[static_cast<uint8_t>(SettingKey::DeviceRotation)] = savedOrientation[0];
    settings[static_cast<uint8_t>(SettingKey::LayoutRotation)] = savedOrientation[1];
    settings[static_cast<uint8_t>(SettingKey::MirrorLeftRight)] = savedOrientation[2];
    settings[static_cast<uint8_t>(SettingKey::MirrorUpDown)] = savedOrientation[3];
    deviceRotation = savedOrientation[0] % 4;
    layoutRotation = savedOrientation[1] % 6;
    mirrorLeftRight = savedOrientation[2] != 0;
    mirrorUpDown = savedOrientation[3] != 0;
    applyLayout();
    applyDeviceDisplayRotation();
  }
  bool loaded = restored || loadDefaultGeometryRuntime();
  applyGeometryBundleDefaultColorMode = previousApplyDefaultColorMode;
  return loaded;
}
