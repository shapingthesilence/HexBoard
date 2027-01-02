#pragma once

#include "../FirmwareModule.h"
#include "PersistentDataModels.h"

// The synth preset catalog: preset files under /presets/<bucket>/ plus the
// per-folder index in /preset_index (SynthPresetIndexCodec.h). Only the folder
// table lives in RAM; listings stream from the folder index files.
//
// Handles are slot x SYNTH_PRESET_HANDLE_STRIDE + position. Saving keeps
// existing handles; deleting or moving a preset shifts later handles in its
// folder only.
//
// Without a valid index (missing, invalid, or a change was interrupted), the
// catalog runs in directory-scan mode: handles are positions among preset
// files and every lookup opens preset files. Boot never writes; the index is
// rebuilt on first use after boot and before every catalog write. A rebuild
// also moves preset files from the old flat /presets layout into buckets.

constexpr char SYNTH_PRESET_STORAGE_ROOT[] = "/presets";
constexpr char SYNTH_PRESET_FILE_EXTENSION[] = ".hsp";
constexpr size_t SYNTH_PRESET_STORAGE_PATH_LENGTH = 64;
constexpr char SYNTH_PRESET_INDEX_ROOT[] = "/preset_index";
constexpr char SYNTH_PRESET_INDEX_TABLE_PATH[] = "/preset_index/folders.hpf";
constexpr char SYNTH_PRESET_INDEX_PENDING_PATH[] = "/preset_index/pending";
constexpr uint16_t SYNTH_PRESET_HANDLE_STRIDE = 256;
constexpr uint16_t SYNTH_PRESET_CATALOG_NEW_HANDLE = 0xFFFFu;

// A sampler sound's preset file is the header and record followed by its whole
// HBC1 instrument; the record CRC covers only the record.
constexpr uint8_t SYNTH_PRESET_MAX_SAMPLER_COUNT = 128;

constexpr uint8_t SYNTH_PRESET_CATALOG_FLAG_FAVORITE = 0x01;
constexpr uint8_t SYNTH_PRESET_CATALOG_ENGINE_MASK = 0x0E;
constexpr uint8_t SYNTH_PRESET_CATALOG_ENGINE_SAMPLER = 0x02;

struct SynthPresetCatalogEntry {
  uint16_t handle = 0;
  uint8_t flags = 0;
  uint8_t objectId[SYNTH_PRESET_OBJECT_ID_LENGTH] = {};
  char name[SYNTH_PRESET_NAME_LENGTH] = {};
  char folderPath[SYNTH_PRESET_FOLDER_LENGTH] = {};
};

inline bool synthPresetCatalogEntryIsSampler(const SynthPresetCatalogEntry& entry) {
  return (entry.flags & SYNTH_PRESET_CATALOG_ENGINE_MASK) == SYNTH_PRESET_CATALOG_ENGINE_SAMPLER;
}

// Return false to stop visiting.
using SynthPresetCatalogVisitor = bool (*)(void* context, const SynthPresetCatalogEntry& entry);
using SynthPresetFolderPathVisitor = void (*)(void* context, const char* folderPath);

enum class SynthPresetStoreResult : uint8_t {
  Stored,
  LibraryFull,
  FolderFull,
  TooManyFolders,
  HandleMismatch,
  SamplerLimit,
  MissingInstrument,
  StorageError
};

// Where a stored sampler sound's instrument bytes come from: an uploaded file,
// or another sound's file. Validate uploads before storing them.
struct SynthPresetInstrumentSource {
  const char* path = nullptr;
  uint32_t offset = 0;
  uint32_t length = 0;
};

void loadSynthPresetCatalog();
void clearSynthPresetCatalog();
// Handles are below this limit; not every handle below it is used.
uint16_t synthPresetCatalogHandleLimit();
uint16_t synthPresetCatalogCount();
// Changes whenever any handle, name or folder may have changed.
uint32_t synthPresetCatalogGeneration();

bool readSynthPresetCatalogEntry(uint16_t handle, SynthPresetCatalogEntry& entry);
bool findSynthPresetCatalogHandle(const uint8_t* objectId, uint16_t& handle);
bool visitSynthPresetCatalog(SynthPresetCatalogVisitor visitor, void* context);
// Presets directly in one folder, in handle order.
bool visitSynthPresetCatalogFolder(const char* folderPath, SynthPresetCatalogVisitor visitor, void* context);
// Starts after `skip` matching presets; folderPath nullptr matches every preset.
// With an index, whole folders before the start are skipped without reading.
bool visitSynthPresetCatalogFrom(const char* folderPath, uint16_t skip,
                                 SynthPresetCatalogVisitor visitor, void* context);
uint16_t synthPresetCatalogMatchCount(const char* folderPath);
// Every folder path that holds presets. In scan mode a path may repeat.
void visitSynthPresetCatalogFolderPaths(SynthPresetFolderPathVisitor visitor, void* context);

// Rebuilds a missing or interrupted index. Automatic attempts (userInitiated
// false) stop after one failure until the next boot; writes always retry.
bool ensureSynthPresetCatalogIndexed(bool userInitiated);

// Writes the preset file and updates the index. With
// SYNTH_PRESET_CATALOG_NEW_HANDLE, an existing preset with the same object id
// is replaced; otherwise the preset is appended to its folder. A sampler sound
// takes its instrument from `instrument`, or else keeps the one already stored
// under its object id.
SynthPresetStoreResult storeSynthPresetInCatalog(uint16_t handle,
                                                 const SynthPresetSlot& preset,
                                                 uint16_t& storedHandle,
                                                 const SynthPresetInstrumentSource* instrument = nullptr);
bool removeSynthPresetFromCatalog(uint16_t handle);

bool synthPresetStoragePath(const uint8_t* objectId, char* output, size_t outputLength);
// The instrument bytes inside a stored sampler sound's file.
bool synthPresetInstrumentRange(const uint8_t* objectId, char* path, size_t pathLength,
                                uint32_t& offset, uint32_t& length);
uint16_t synthPresetCatalogSamplerCount();
// What a sound's file begins with, and how many bytes of the record follow.
SynthPresetFileHeaderBase synthPresetFileHeader(const SynthPresetSlot& preset, size_t& width);
bool readSynthPresetPayload(File& file, SynthPresetSlot& preset);
bool readSynthPresetFileByObjectId(const uint8_t* objectId, SynthPresetSlot& preset);
const char* synthPresetStoreResultMessage(SynthPresetStoreResult result);

template <typename Visit>
bool visitSynthPresetCatalogWith(Visit& visit) {
  return visitSynthPresetCatalog(
    [](void* context, const SynthPresetCatalogEntry& entry) {
      return (*static_cast<Visit*>(context))(entry);
    },
    &visit);
}

template <typename Visit>
bool visitSynthPresetCatalogFolderWith(const char* folderPath, Visit& visit) {
  return visitSynthPresetCatalogFolder(
    folderPath,
    [](void* context, const SynthPresetCatalogEntry& entry) {
      return (*static_cast<Visit*>(context))(entry);
    },
    &visit);
}

template <typename Visit>
void visitSynthPresetCatalogFolderPathsWith(Visit& visit) {
  visitSynthPresetCatalogFolderPaths(
    [](void* context, const char* folderPath) { (*static_cast<Visit*>(context))(folderPath); },
    &visit);
}
