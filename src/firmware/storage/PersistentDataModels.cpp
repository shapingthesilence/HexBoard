#include "../FirmwareModule.h"
#include "PersistentDataModels.h"

// ==================================================
// Global Settings Array and Factory Defaults
// ==================================================

uint8_t settingsProfiles[PROFILE_COUNT][NUM_SETTINGS] = { { 0 } };
GeometryProfileReference geometryProfileReferences[PROFILE_COUNT] = {};
SynthProfileReference synthProfileReferences[PROFILE_COUNT] = {};
uint8_t* settings = settingsProfiles[DEFAULT_PROFILE_INDEX];
uint8_t activeProfileIndex = DEFAULT_PROFILE_INDEX;
uint8_t defaultProfileIndex = DEFAULT_PROFILE_INDEX;

SynthWavetableCatalog synthWavetables;
GeometryBundleCatalog geometryBundles;
uint16_t geometryCatalogObjectCount = 0;
