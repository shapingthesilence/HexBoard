#include "../FirmwareModule.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/PlatformCommon.h"
#include "../app/PlayActivity.h"
#include "../app/RuntimeDefaults.h"
#include "../app/SettingsApply.h"
#include "../hardware/GridState.h"
#include "../hardware/LedRender.h"
#include "../hardware/LedTiming.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/PlayedNotesOverlay.h"
#include "../model/ScalePalettePreset.h"
#include "../sequencer/SequencerLightSettings.h"
#include "../sequencer/SequencerPlaybackSettings.h"
#include "../synth/SynthDefaults.h"
#include "../synth/SynthAudio.h"
#include "Settings.h"
#include "SettingsMigration.h"
#include "PresetSync.h"
#include "StorageHealth.h"
#include "SynthPresetStorage.h"
#include "SynthWavetableStorage.h"

extern const uint8_t factoryDefaults[NUM_SETTINGS] = {
#define HEXBOARD_SETTING(name, defaultValue) static_cast<uint8_t>(defaultValue),
#include "SettingKeys.inc.h"
#undef HEXBOARD_SETTING
};

// ==================================================
// File System Handling: LittleFS Setup
// ==================================================
bool fileSystemExists = false;
bool lastSettingsSaveSucceeded = false;
constexpr char SETTINGS_FILE_PATH[] = "/settings.dat";

namespace {
bool isSynthProfileSetting(SettingKey key) {
  for (SettingKey synthKey : synthPresetKeys) {
    if (synthKey == key) {
      return true;
    }
  }
  return false;
}

void packPersistedProfileSettings(uint8_t* output) {
  size_t cursor = 0;
  for (uint8_t profile = 0; profile < PROFILE_COUNT; ++profile) {
    for (uint8_t keyIndex = 0; keyIndex < NUM_SETTINGS; ++keyIndex) {
      SettingKey key = static_cast<SettingKey>(keyIndex);
      if (!isSynthProfileSetting(key)) {
        output[cursor++] = settingsProfiles[profile][keyIndex];
      }
    }
  }
}

void unpackPersistedProfileSettings(const uint8_t* input) {
  size_t cursor = 0;
  for (uint8_t profile = 0; profile < PROFILE_COUNT; ++profile) {
    for (uint8_t keyIndex = 0; keyIndex < NUM_SETTINGS; ++keyIndex) {
      SettingKey key = static_cast<SettingKey>(keyIndex);
      if (!isSynthProfileSetting(key)) {
        settingsProfiles[profile][keyIndex] = input[cursor++];
      }
    }
  }
}
}  // namespace

int loadCurrentKeyStepsFromSettings() {
  uint16_t encoded = static_cast<uint16_t>(settingValue(SettingKey::CurrentKeyStepsFromA))
                     | (static_cast<uint16_t>(settingValue(SettingKey::CurrentKeyStepsFromAHigh)) << 8);
  return static_cast<int16_t>(encoded);
}

void storeCurrentKeyStepsInSettings(int stepsFromA) {
  uint16_t encoded = static_cast<uint16_t>(static_cast<int16_t>(stepsFromA));
  settings[static_cast<uint8_t>(SettingKey::CurrentKeyStepsFromA)] = encoded & 0xFF;
  settings[static_cast<uint8_t>(SettingKey::CurrentKeyStepsFromAHigh)] = encoded >> 8;
}

void setupFileSystem() {
  LittleFSConfig cfg;
  cfg.setAutoFormat(false);
  LittleFS.setConfig(cfg);
  fileSystemExists = LittleFS.begin();
  if (!fileSystemExists) {
    reportStorageHealthIssue("LittleFS", "mount failed");
    sendToLog("Error: LittleFS mount failed. Using safe defaults with saving disabled.");
  } else {
    sendToLog("LittleFS mounted successfully.");
  }
}

// --------------------------------------------------------
// Persistent Settings Functions: Save, Load, Restore
// --------------------------------------------------------
void syncLedSettingsToRuntime() {
  colorDithering = settingValue(SettingKey::ColorDithering) == 1;
  ledFramePeriodMicros = decodeLedFramePeriod(settingValue(SettingKey::LedFramePeriodLow),
                                             settingValue(SettingKey::LedFramePeriodHigh));
}

void storeLedFramePeriodInSettings(int periodMicros) {
  uint16_t normalized = normalizeLedFramePeriod(periodMicros);
  settings[static_cast<uint8_t>(SettingKey::LedFramePeriodLow)] = normalized & 0xff;
  settings[static_cast<uint8_t>(SettingKey::LedFramePeriodHigh)] = normalized >> 8;
}

void applyFactoryDefaultsToSettings() {
  defaultProfileIndex = DEFAULT_PROFILE_INDEX;  // profile 1 is the canonical boot target
  for (uint8_t profile = 0; profile < PROFILE_COUNT; ++profile) {
    memcpy(settingsProfiles[profile], factoryDefaults, NUM_SETTINGS);
  }
  memset(geometryProfileReferences, 0, sizeof(geometryProfileReferences));
  for (SynthProfileReference& reference : synthProfileReferences) {
    reference = SynthProfileReference{};
  }
  activeProfileIndex = defaultProfileIndex;
  settings = settingsProfiles[activeProfileIndex];
  selectFallbackSynthWavetable();
  settingsDirty = false;
}

bool load_settings() {
  settingsFileMissingOnBoot = false;
  if (!fileSystemExists) {
    reportStorageHealthIssue("/settings.dat", "filesystem unavailable");
    sendToLog("LittleFS: unavailable while loading /settings.dat; using factory defaults.");
    applyFactoryDefaultsToSettings();
    return false;
  }
  File f = LittleFS.open(SETTINGS_FILE_PATH, "r");
  if (!f) {
    settingsFileMissingOnBoot = true;
    reportStorageHealthIssue("/settings.dat", "missing");
    sendToLog("/settings.dat: missing or cannot open; using factory defaults.");
    applyFactoryDefaultsToSettings();
    return false;
  }
  SettingsHeader header = {};
  if (f.readBytes((char*)&header, sizeof(SettingsHeader)) != sizeof(SettingsHeader)) {
    reportStorageHealthIssue("/settings.dat", "short header");
    sendToLog("/settings.dat: short header read; using factory defaults.");
    f.close();
    applyFactoryDefaultsToSettings();
    return false;
  }
  if (strncmp(header.magic, "STG", 3) != 0) {
    reportStorageHealthIssue("/settings.dat", "magic mismatch");
    sendToLog("/settings.dat: magic mismatch; using factory defaults.");
    f.close();
    applyFactoryDefaultsToSettings();
    return false;
  }
  const size_t sourceWidth = persistedSettingsWidth(header.version);
  if (sourceWidth == 0 || header.version > CURRENT_SETTINGS_VERSION) {
    reportStorageHealthIssue("/settings.dat", "version mismatch");
    sendToLog("/settings.dat: version " + std::to_string(header.version)
              + " does not match " + std::to_string(CURRENT_SETTINGS_VERSION)
              + "; using factory defaults.");
    f.close();
    applyFactoryDefaultsToSettings();
    return false;
  }
  const size_t sourceSettingsSize = sourceWidth * PROFILE_COUNT;
  if (f.size() != sizeof(SettingsHeader) + sourceSettingsSize
                  + SETTINGS_GEOMETRY_DATA_SIZE + SETTINGS_SYNTH_REFERENCE_DATA_SIZE) {
    reportStorageHealthIssue("/settings.dat", "wrong size");
    sendToLog("/settings.dat: wrong file size; using factory defaults.");
    f.close();
    applyFactoryDefaultsToSettings();
    return false;
  }
  // Profile 1 is the canonical boot target.
  defaultProfileIndex = DEFAULT_PROFILE_INDEX;
  uint8_t persistedProfileSettings[MAX_PERSISTED_SETTINGS_WIDTH * PROFILE_COUNT] = {};
  size_t settingsBytesRead =
    f.read(persistedProfileSettings, sourceSettingsSize);
  size_t geometryBytesRead =
    f.read(reinterpret_cast<uint8_t*>(geometryProfileReferences),
           SETTINGS_GEOMETRY_DATA_SIZE);
  size_t synthReferenceBytesRead =
    f.read(reinterpret_cast<uint8_t*>(synthProfileReferences),
           SETTINGS_SYNTH_REFERENCE_DATA_SIZE);
  f.close();
  if (settingsBytesRead != sourceSettingsSize
      || geometryBytesRead != SETTINGS_GEOMETRY_DATA_SIZE
      || synthReferenceBytesRead != SETTINGS_SYNTH_REFERENCE_DATA_SIZE) {
    reportStorageHealthIssue("/settings.dat", "short payload");
    sendToLog("/settings.dat: short payload read; using factory defaults.");
    applyFactoryDefaultsToSettings();
    return false;
  }
  uint32_t computed = crc32Begin();
  computed = crc32Update(computed,
                         persistedProfileSettings,
                         sourceSettingsSize);
  computed = crc32Update(computed,
                         reinterpret_cast<uint8_t*>(geometryProfileReferences),
                         SETTINGS_GEOMETRY_DATA_SIZE);
  computed = crc32Update(computed,
                         reinterpret_cast<uint8_t*>(synthProfileReferences),
                         SETTINGS_SYNTH_REFERENCE_DATA_SIZE);
  computed = crc32Finish(computed);
  if (computed != header.crc32) {
    reportStorageHealthIssue("/settings.dat", "CRC mismatch");
    sendToLog("/settings.dat: CRC mismatch; using factory defaults.");
    applyFactoryDefaultsToSettings();
    return false;
  }
  for (uint8_t profile = 0; profile < PROFILE_COUNT; ++profile) {
    memcpy(settingsProfiles[profile], factoryDefaults, NUM_SETTINGS);
  }
  // Expand only after the original payload passes its CRC check.
  uint8_t expandedSettings[SETTINGS_PROFILE_VALUES_DATA_SIZE];
  packPersistedProfileSettings(expandedSettings);
  expandPersistedSettings(expandedSettings, PROFILE_PERSISTED_SETTING_COUNT,
                          persistedProfileSettings, header.version, PROFILE_COUNT);
  unpackPersistedProfileSettings(expandedSettings);
  activeProfileIndex = defaultProfileIndex;
  settings = settingsProfiles[activeProfileIndex];
  settingsDirty = false;
  if (header.version != CURRENT_SETTINGS_VERSION) {
    markSettingsDirty(); // Persist through the normal save path, never during boot.
    sendToLog("/settings.dat: migrated version " + std::to_string(header.version)
              + " to " + std::to_string(CURRENT_SETTINGS_VERSION) + " in memory.");
  }
  sendToLog("Settings loaded successfully.");
  return true;
}

namespace {
struct SettingsImage {
  SettingsHeader header = {};
  uint8_t profileValues[SETTINGS_PROFILE_VALUES_DATA_SIZE] = {};
};

// Packs the non-synth profile bytes and seals them with the geometry and synth
// references as they stand, exactly as a save writes them.
void buildSettingsImage(SettingsImage& image) {
  beginSavingCommittedGeometrySettings();
  packPersistedProfileSettings(image.profileValues);
  endSavingCommittedGeometrySettings();
  image.header.magic[0] = 'S'; image.header.magic[1] = 'T'; image.header.magic[2] = 'G';
  image.header.version = CURRENT_SETTINGS_VERSION;
  image.header.defaultProfileIndex = defaultProfileIndex;
  uint32_t settingsCrc = crc32Begin();
  settingsCrc = crc32Update(settingsCrc, image.profileValues, sizeof(image.profileValues));
  settingsCrc = crc32Update(settingsCrc,
                            reinterpret_cast<uint8_t*>(geometryProfileReferences),
                            SETTINGS_GEOMETRY_DATA_SIZE);
  settingsCrc = crc32Update(settingsCrc,
                            reinterpret_cast<uint8_t*>(synthProfileReferences),
                            SETTINGS_SYNTH_REFERENCE_DATA_SIZE);
  image.header.crc32 = crc32Finish(settingsCrc);
}

// True when /settings.dat already carries this header, and so this payload.
bool storedSettingsMatch(const SettingsHeader& header) {
  File existing = LittleFS.open(SETTINGS_FILE_PATH, "r");
  if (!existing) {
    return false;
  }
  SettingsHeader existingHeader = {};
  bool unchanged =
    existing.size() == sizeof(SettingsHeader) + SETTINGS_DATA_SIZE
    && existing.read(reinterpret_cast<uint8_t*>(&existingHeader), sizeof(existingHeader))
      == sizeof(existingHeader)
    && memcmp(&existingHeader, &header, sizeof(header)) == 0;
  existing.close();
  return unchanged;
}
}  // namespace

bool settingsSaveNeedsFlashWrite() {
  if (!fileSystemExists) {
    return true;
  }
  rememberCurrentGeometryReferenceForProfile(activeProfileIndex);
  if (!commitPendingSynthProfileStateWithoutWrite()) {
    return true;
  }
  SettingsImage image;
  buildSettingsImage(image);
  return !storedSettingsMatch(image.header);
}

void save_settings() {
  lastSettingsSaveSucceeded = false;
  if (!fileSystemExists) {
    sendToLog("LittleFS: unavailable while saving /settings.dat.");
    return;
  }
  rememberCurrentGeometryReferenceForProfile(activeProfileIndex);
  if (!persistPendingSynthProfileDrafts()) {
    sendToLog("Error: Unable to save pending synth profile draft.");
    return;
  }
  SettingsImage image;
  buildSettingsImage(image);
  if (storedSettingsMatch(image.header)) {
    lastSettingsSaveSucceeded = true;
    sendToLog("Settings unchanged; flash write skipped.");
    return;
  }

  File f = LittleFS.open(SETTINGS_FILE_PATH, "w");
  if (!f) {
    sendToLog("Error: Unable to open /settings.dat for writing.");
    return;
  }
  bool written =
    f.write(reinterpret_cast<uint8_t*>(&image.header), sizeof(SettingsHeader))
      == sizeof(SettingsHeader)
    && f.write(image.profileValues, sizeof(image.profileValues))
      == sizeof(image.profileValues)
    && f.write(reinterpret_cast<uint8_t*>(geometryProfileReferences),
               SETTINGS_GEOMETRY_DATA_SIZE) == SETTINGS_GEOMETRY_DATA_SIZE
    && f.write(reinterpret_cast<uint8_t*>(synthProfileReferences),
               SETTINGS_SYNTH_REFERENCE_DATA_SIZE) == SETTINGS_SYNTH_REFERENCE_DATA_SIZE;
  f.close();
  if (!written) {
    sendToLog("Error: Incomplete /settings.dat write.");
    return;
  }
  lastSettingsSaveSucceeded = true;
  sendToLog("Settings saved.");
}

// Restore all settings to the factory defaults.
void restore_default_settings() {
  applyFactoryDefaultsToSettings();
  sendToLog("Default settings restored.");
  flashSafeSave();
}

// --------------------------------------------------------
// Auto-Save
// --------------------------------------------------------
// A change marks the settings dirty. Auto-save writes them once they have been
// stable for debounceDelay and the instrument has been quiet for quietDelay: a
// flash write mutes audio and pauses scanning, so it never interrupts playing.
// Changes stay pending until then; menu and Sync saves are immediate.

bool settingsDirty = false;
unsigned long lastSettingsChangeTime = 0;
constexpr unsigned long debounceDelay = 10000;  // 10 second delay
constexpr unsigned long quietDelay = 1000;

namespace {
unsigned long lastInstrumentBusyTime = 0;
}  // namespace

void markSettingsDirty() {
  settingsDirty = true;
  lastSettingsChangeTime = millis();
}

bool autoSave = settingEnabled(SettingKey::AutoSave);
bool saveCurrentSettingsForStartup() {
  copyCurrentSettingsToProfile(DEFAULT_PROFILE_INDEX);
  // Settings returned to their saved values need no mute or save screen.
  if (fileSystemExists && !settingsSaveNeedsFlashWrite()) {
    lastSettingsSaveSucceeded = true;
    settingsDirty = false;
    sendToLog("Settings unchanged; flash write skipped.");
    return true;
  }
  flashSafeSave();
  if (lastSettingsSaveSucceeded) settingsDirty = false;
  return lastSettingsSaveSucceeded;
}
// Call this in your main loop to autosave if changes have stabilized.
void checkAndAutoSave() {
  // A failed mount disables saving; retrying would only mute audio.
  if (!autoSave || !settingsDirty || !fileSystemExists) {
    return;
  }
  const unsigned long now = millis();
  if (instrumentBusy()) {
    lastInstrumentBusyTime = now;
    return;
  }
  if (now - lastSettingsChangeTime <= debounceDelay || now - lastInstrumentBusyTime < quietDelay) {
    return;
  }
  // Auto-save always snapshots the current settings into profile 1 before writing to disk.
  if (!saveCurrentSettingsForStartup()) lastSettingsChangeTime = millis();
}

void copyCurrentSettingsToProfile(uint8_t profileIndex) {
  if (profileIndex >= PROFILE_COUNT) {
    return;
  }
  // When profileIndex matches the active profile we are already editing its backing array.
  if (profileIndex != activeProfileIndex) {
    memcpy(settingsProfiles[profileIndex], settings, NUM_SETTINGS);
    applyCommittedGeometryAuditionSettings(settingsProfiles[profileIndex]);
  }
  rememberCurrentGeometryReferenceForProfile(profileIndex);
  queueCurrentSynthStateForProfile(profileIndex);
}

void saveProfileToSlot(uint8_t profileIndex) {
  if (profileIndex >= PROFILE_COUNT) {
    return;
  }
  copyCurrentSettingsToProfile(profileIndex);
  flashSafeSave();
  if (lastSettingsSaveSucceeded && profileIndex == activeProfileIndex) {
    settingsDirty = false;
  }
  sendToLog(std::string(lastSettingsSaveSucceeded ? "Saved profile " : "Failed to save profile ")
            + std::to_string(profileIndex + 1));
}

void setActiveProfile(uint8_t profileIndex) {
  if (profileIndex >= PROFILE_COUNT) {
    return;
  }
  if (profileIndex == activeProfileIndex) {
    settingsDirty = false;
    return;
  }
  // Switching profiles swaps the backing array that the runtime reads from.
  activeProfileIndex = profileIndex;
  settings = settingsProfiles[activeProfileIndex];
  settingsDirty = false;
  restoreSynthStateForProfile(activeProfileIndex);
  syncSettingsToRuntime();
  sendToLog("Loaded profile " + std::to_string(profileIndex + 1));
}
