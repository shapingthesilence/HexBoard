#pragma once

#include "../FirmwareModule.h"
#include "PersistentDataModels.h"

void setupFileSystem();
void applyFactoryDefaultsToSettings();
bool load_settings();
void save_settings();
// True when save_settings() would program flash. Reads only, and records the
// current geometry and sound references in RAM as a save does.
bool settingsSaveNeedsFlashWrite();
bool saveCurrentSettingsForStartup();
void restore_default_settings();
void markSettingsDirty();
void checkAndAutoSave();
void copyCurrentSettingsToProfile(uint8_t profileIndex);
void saveProfileToSlot(uint8_t profileIndex);
void setActiveProfile(uint8_t profileIndex);
int loadCurrentKeyStepsFromSettings();
void storeCurrentKeyStepsInSettings(int stepsFromA);

extern bool settingsDirty;
extern bool fileSystemExists;
extern bool autoSave;
extern const uint8_t factoryDefaults[NUM_SETTINGS];

void syncLedSettingsToRuntime();
void storeLedFramePeriodInSettings(int periodMicros);
