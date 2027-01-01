#pragma once

#include "../FirmwareModule.h"
#include "PersistentDataModels.h"

// The tunings, layouts and scales people save and choose. "Geometry" is the word for
// all of these together.

// GeometryCatalog.cpp: the files on the board.
void load_geometry_objects();
bool beginGeometryCatalogRead(GeometryCatalogReader& reader);
bool beginGeometryBundleRead(const GeometryBundleIndexEntry& bundle, GeometryCatalogReader& reader);
bool readNextGeometryObjectMetadata(GeometryCatalogReader& reader,
                                    uint16_t& handle,
                                    GeometryObjectIndexEntry& object);
void endGeometryCatalogRead(GeometryCatalogReader& reader);
bool geometryObjectMetadataForHandle(uint16_t handle, GeometryObjectIndexEntry& object);
bool geometryBundleForTuningHandle(uint16_t tuningHandle, const GeometryBundleIndexEntry*& bundle);
bool geometryBundleForTuningObjectId(const uint8_t* tuningObjectId,
                                     const GeometryBundleIndexEntry*& bundle);
bool geometryBundleFileInfoForTuningHandle(uint16_t tuningHandle,
                                           char* path,
                                           size_t pathLength,
                                           uint32_t& fileLength,
                                           uint32_t& fileCrc32);
bool geometryObjectForMetadata(const GeometryObjectIndexEntry& metadata, GeometryObjectSlot& object);
bool deleteGeometryObjectFromCatalog(uint16_t handle);
size_t geometryBundleCount();
bool isPresetSyncGeometryObjectType(uint8_t objectType);
bool isPresetSyncSupportedObjectType(uint8_t objectType);
// Takes ownership of the body; callers with disposable staging buffers move them.
bool parseGeometryObjectBody(std::vector<uint8_t> body, GeometryObjectSlot& object, std::string& error);
bool geometryObjectForHandle(uint16_t handle, GeometryObjectSlot& object);
bool geometryObjectReferencesObjectId(const GeometryObjectSlot& object, uint8_t tag, uint8_t objectType, const uint8_t* objectId);
bool installGeometryBundleFile(const char* stagedPath);
bool saveGeometryCatalogOrder(const std::vector<uint8_t>& raw);
bool geometryFallbackRequired();
int findGeometryObjectByTypeAndObjectId(uint8_t objectType, const uint8_t* objectId);
int findFirstGeometryObjectReferencing(uint8_t objectType,
                                       uint8_t referenceTag,
                                       uint8_t referenceObjectType,
                                       const uint8_t* referenceObjectId);

// GeometryRuntime.cpp: what the keys play and show.
void clearUserGeometryRuntimeSelection();
bool applyGeometryObjectToRuntime(const GeometryObjectSlot& object);
bool geometryObjectRuntimeTuningSupported(const GeometryObjectSlot& object);
bool loadUserGeometryBundleFromTuningSlot(uint16_t tuningIndex);
bool applyUserGeometryRuntimeLayout(const GeometryObjectSlot& object);
bool applyUserGeometryRuntimeScale(const GeometryObjectSlot& object);
bool applyUserGeometryRuntimeExplicitButtonMap(const GeometryObjectSlot& object);
// False while a profile loads, so that its own color mode stays.
extern bool applyGeometryBundleDefaultColorMode;

// GeometrySelection.cpp: what is chosen.
bool loadDefaultGeometryRuntime();
bool loadGeometryRuntimeForProfile(uint8_t profileIndex);
void rememberCurrentGeometryReferenceForProfile(uint8_t profileIndex);
// Geometry auditions play a tuning, layout or scale without choosing it.
// Begin before loading, mark after; while unchanged, saves record the
// selection from before the audition.
void beginGeometryAudition();
void markGeometryAuditionPlayed();
// Choosing an item makes the playing selection the chosen one.
void commitGeometryAudition();
bool geometryAuditionUnchanged();
// The chosen selection while an audition plays, else null.
const GeometryProfileReference* geometryAuditionCommittedReference();
// Re-applies the chosen selection's objects, settings and orientation, or
// commits a changed audition (false). The caller refreshes layout and display.
bool restoreGeometryAuditionCommitted();
// Around packing settings for a save, and for copies into other profiles.
void beginSavingCommittedGeometrySettings();
void endSavingCommittedGeometrySettings();
void applyCommittedGeometryAuditionSettings(uint8_t* profileSettings);
