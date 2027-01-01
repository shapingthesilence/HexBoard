#include "../FirmwareModule.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/PlatformCommon.h"
#include "../app/RuntimeDefaults.h"
#include "../app/Version.h"
#include "../menu/GeometryMenu.h"
#include "../menu/MenuAndDisplay.h"
#include "../model/PitchAssignment.h"
#include "../menu/MenuWhere.h"
#include "../menu/SynthPresetMenu.h"
#include "../menu/SynthWavetableMenu.h"
#include "../midi/DelegatedControl.h"
#include "../synth/SynthAudio.h"
#include "../engine/AppHost.h"
#include "../engine/AppStore.h"
#include "BuiltinGeometry.h"
#include "PresetSync.h"
#include "Settings.h"
#include "SynthPresetStorage.h"
#include "SynthWavetableStorage.h"
#include "../synth/CompactSamplerCodec.h"

static File presetSyncWriteRawTempFile;
static File presetSyncReadRawFile;

void presetSyncCloseReadFile() {
  if (presetSyncReadRawFile) {
    presetSyncReadRawFile.close();
    presetSyncReadRawFile = File();
  }
}

void presetSyncHandleHello(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 6) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_HELLO_REQ, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  std::vector<uint8_t> response;
  response.push_back(PRESET_SYNC_MAJOR);
  response.push_back(PRESET_SYNC_MINOR);
  presetSyncAppendU14(response, 128);
  presetSyncAppendU28(response,
                      PRESET_SYNC_CAP_SYNTH_PRESET
                      | PRESET_SYNC_CAP_USER_TUNING
                      | PRESET_SYNC_CAP_USER_LAYOUT
                      | PRESET_SYNC_CAP_USER_SCALE
                      | PRESET_SYNC_CAP_SCALE_COLOR_MAP
                      | PRESET_SYNC_CAP_EXPLICIT_BUTTON_MAP
                      | PRESET_SYNC_CAP_DRY_RUN
                      | PRESET_SYNC_CAP_DELETE_USER_OBJECT
                      | PRESET_SYNC_CAP_FACTORY_GEOMETRY
                      | PRESET_SYNC_CAP_SYNTH_WAVETABLE
                      | PRESET_SYNC_CAP_LIVE_SYNTH_PARAM
                      | PRESET_SYNC_CAP_CENTS_TABLE_RUNTIME_TUNING
                      | PRESET_SYNC_CAP_SCOPED_GEOMETRY_LIST
                      | PRESET_SYNC_CAP_GEOMETRY_BUNDLE_FILES
                      | PRESET_SYNC_CAP_LIVE_SYNTH_WAVETABLE_SELECT
#if HEXBOARD_ENABLE_SAMPLER
                      | PRESET_SYNC_CAP_COMPACT_SAMPLER
#endif
                      );
  presetSyncAppendU28(response, PRESET_SYNC_MAX_RAW_OBJECT_BYTES);
  response.push_back(CURRENT_SETTINGS_VERSION);
  response.push_back(SYNTH_PRESET_SCHEMA_VERSION);
  response.push_back(PROFILE_COUNT);
  presetSyncAppendU14(response, SYNTH_PRESET_MAX_COUNT);
  response.push_back(GEOMETRY_BUNDLE_MAX_COUNT);
  response.push_back(GEOMETRY_BUNDLE_MAX_COUNT);
  response.push_back(GEOMETRY_BUNDLE_MAX_COUNT);
  response.push_back(GEOMETRY_BUNDLE_MAX_COUNT);
  response.push_back(Hardware_Version & 0x7F);
  presetSyncSendFrame(PRESET_SYNC_MSG_HELLO_RESP, transactionId, response);
}

void presetSyncAppendAscii(std::vector<uint8_t>& output, const char* text, size_t maxLength) {
  size_t length = boundedCStringLength(text, maxLength);
  output.push_back(std::min<size_t>(length, 127));
  for (size_t i = 0; i < length && i < 127; ++i) {
    uint8_t value = static_cast<uint8_t>(text[i]);
    output.push_back(value <= 0x7F ? value : '?');
  }
}

void presetSyncHandleObjectList(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength < 5) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_OBJECT_LIST_REQ, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  uint8_t objectType = payload[0];
  if (objectType != PRESET_SYNC_OBJECT_TYPE_ALL && !isPresetSyncSupportedObjectType(objectType)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_OBJECT_LIST_REQ, PRESET_SYNC_ERROR_BAD_OBJECT_TYPE);
    return;
  }
  uint16_t pageIndex = presetSyncDecodeU14(payload + 1);
  uint8_t requestedPageSize = payload[3];
  uint8_t folderLength = payload[4];
  const size_t baseLength = 5 + folderLength;
  const bool scoped = payloadLength == baseLength + 2 || payloadLength == baseLength + 4;
  const bool layoutScoped = payloadLength == baseLength + 4;
  if (payloadLength != baseLength && !scoped) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_OBJECT_LIST_REQ, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }

  const GeometryBundleIndexEntry* scopedBundle = nullptr;
  GeometryObjectSlot scopeTuning, scopeLayout;
  if (scoped) {
    const uint16_t tuningHandle = presetSyncDecodeU14(payload + baseLength);
    if (!isPresetSyncGeometryObjectType(objectType)
        || !geometryObjectForHandle(tuningHandle, scopeTuning)
        || scopeTuning.objectType != PRESET_SYNC_OBJECT_TYPE_USER_TUNING
        || (!isBuiltinGeometryHandle(tuningHandle) && !geometryBundleForTuningHandle(tuningHandle, scopedBundle))) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_OBJECT_LIST_REQ, PRESET_SYNC_ERROR_BAD_OBJECT_TYPE);
      return;
    }
    if (layoutScoped && (objectType != PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP
        || !geometryObjectForHandle(presetSyncDecodeU14(payload + baseLength + 2), scopeLayout)
        || scopeLayout.objectType != PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT
        || !geometryObjectReferencesObjectId(scopeLayout, PRESET_SYNC_TLV_LAYOUT_TUNING_REF,
             PRESET_SYNC_OBJECT_TYPE_USER_TUNING, scopeTuning.objectId))) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_OBJECT_LIST_REQ, PRESET_SYNC_ERROR_BAD_OBJECT_TYPE);
      return;
    }
  }
  auto matchesLayout = [&](uint16_t handle) {
    if (!layoutScoped) return true;
    GeometryObjectSlot map;
    return geometryObjectForHandle(handle, map)
      && geometryObjectReferencesObjectId(map, PRESET_SYNC_TLV_BUTTON_MAP_LAYOUT_REF,
           PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT, scopeLayout.objectId);
  };

  char folderFilter[SYNTH_PRESET_FOLDER_LENGTH] = {};
  if (folderLength > 0) {
    copyPresetSyncText(folderFilter, sizeof(folderFilter), payload + 5, folderLength);
  }

  struct PresetSyncListHandle {
    uint8_t objectType;
    uint16_t handle;
  };

  uint8_t pageSize = requestedPageSize == 0 ? 4 : std::min<uint8_t>(requestedPageSize, 4);
  size_t start = static_cast<size_t>(pageIndex) * pageSize;
  PresetSyncListHandle pageHandles[4] = {};
  SynthPresetCatalogEntry pageSynthPresets[4];
  uint8_t pageHandleCount = 0;
  size_t matchedCount = 0;
  auto includeHandle = [&](uint8_t matchedObjectType, uint16_t handle) {
    if (matchedCount >= start && pageHandleCount < pageSize) {
      pageHandles[pageHandleCount++] = { matchedObjectType, handle };
    }
    ++matchedCount;
  };
  auto includeSynthPreset = [&]() {
    char normalizedFolderFilter[SYNTH_PRESET_FOLDER_LENGTH] = {};
    if (folderFilter[0]) {
      snprintf(normalizedFolderFilter, sizeof(normalizedFolderFilter), "%s", folderFilter);
      normalizeSynthPresetFolderPath(normalizedFolderFilter, sizeof(normalizedFolderFilter));
    }
    ensureSynthPresetCatalogIndexed(false);
    const char* filter = normalizedFolderFilter[0] ? normalizedFolderFilter : nullptr;
    // Counts come from the folder table, so a page reads only its own records.
    const uint16_t total = synthPresetCatalogMatchCount(filter);
    if (start < matchedCount + total && pageHandleCount < pageSize) {
      const uint16_t skip = static_cast<uint16_t>(start > matchedCount ? start - matchedCount : 0);
      auto visit = [&](const SynthPresetCatalogEntry& entry) {
        pageSynthPresets[pageHandleCount] = entry;
        pageHandles[pageHandleCount++] = { PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET, entry.handle };
        return pageHandleCount < pageSize;
      };
      visitSynthPresetCatalogFrom(filter, skip,
        [](void* context, const SynthPresetCatalogEntry& entry) {
          return (*static_cast<decltype(visit)*>(context))(entry);
        }, &visit);
    }
    matchedCount += total;
  };
  auto includeSynthWavetable = [&]() {
    char normalizedFolderFilter[SYNTH_WAVETABLE_FOLDER_LENGTH] = {};
    if (folderFilter[0]) {
      snprintf(normalizedFolderFilter, sizeof(normalizedFolderFilter), "%s", folderFilter);
      normalizeSynthWavetableFolderPath(normalizedFolderFilter, sizeof(normalizedFolderFilter));
    }
    for (size_t i = 0; i < synthWavetables.size(); ++i) {
      if (!synthWavetables[i].valid) {
        continue;
      }
      if (normalizedFolderFilter[0]
          && strncmp(synthWavetables[i].folderPath, normalizedFolderFilter, sizeof(synthWavetables[i].folderPath)) != 0) {
        continue;
      }
      includeHandle(PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE, static_cast<uint16_t>(i));
    }
  };
  auto includeGeometryObjects = [&](uint8_t geometryType) {
    if (geometryFallbackRequired() && (!scoped || !scopedBundle)) {
      for (size_t i = 0; i < builtinGeometryObjectCount(); ++i) {
        BuiltinGeometryMetadata metadata;
        if (!builtinGeometryMetadataByOrdinal(i, metadata) || metadata.objectType != geometryType) {
          continue;
        }
        if (folderFilter[0]
            && strncmp(metadata.folderPath, folderFilter, GEOMETRY_OBJECT_FOLDER_LENGTH) != 0) {
          continue;
        }
        if (matchesLayout(metadata.handle)) includeHandle(geometryType, metadata.handle);
      }
    }
    GeometryCatalogReader reader;
    if (scoped ? (scopedBundle && beginGeometryBundleRead(*scopedBundle, reader)) : beginGeometryCatalogRead(reader)) {
      uint16_t handle = 0;
      GeometryObjectIndexEntry object;
      while (readNextGeometryObjectMetadata(reader, handle, object)) {
        if (object.objectType != geometryType) {
          continue;
        }
        if (folderFilter[0]
            && strncmp(object.folderPath, folderFilter, sizeof(object.folderPath)) != 0) {
          continue;
        }
        if (matchesLayout(handle)) includeHandle(geometryType, handle);
      }
      endGeometryCatalogRead(reader);
    }
  };

  if (objectType == PRESET_SYNC_OBJECT_TYPE_ALL || objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET) {
    includeSynthPreset();
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_ALL || objectType == PRESET_SYNC_OBJECT_TYPE_USER_TUNING) {
    includeGeometryObjects(PRESET_SYNC_OBJECT_TYPE_USER_TUNING);
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_ALL || objectType == PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT) {
    includeGeometryObjects(PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT);
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_ALL || objectType == PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP) {
    includeGeometryObjects(PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP);
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_ALL || objectType == PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP) {
    includeGeometryObjects(PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP);
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_ALL || objectType == PRESET_SYNC_OBJECT_TYPE_USER_SCALE) {
    includeGeometryObjects(PRESET_SYNC_OBJECT_TYPE_USER_SCALE);
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_ALL || objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE) {
    includeSynthWavetable();
  }

  uint16_t pageCount = std::max<uint16_t>(1, (matchedCount + pageSize - 1) / pageSize);

  std::vector<uint8_t> response;
  response.push_back(objectType);
  presetSyncAppendU14(response, pageIndex);
  presetSyncAppendU14(response, pageCount);
  response.push_back(pageHandleCount);
  auto appendRecord = [&](uint8_t recordObjectType,
                          uint16_t handle,
                          uint8_t flags,
                          uint8_t schemaVersion,
                          uint8_t schemaMinor,
                          const uint8_t* objectId,
                          size_t objectIdLength,
                          const char* folderPath,
                          size_t folderPathLength,
                          const char* name,
                          size_t nameLength) {
    response.push_back(recordObjectType);
    presetSyncAppendU14(response, handle);
    response.push_back(flags);
    response.push_back(schemaVersion);
    response.push_back(schemaMinor);
    std::vector<uint8_t> packedObjectId;
    presetSyncPack8To7(objectId, objectIdLength, packedObjectId);
    response.push_back(packedObjectId.size());
    response.insert(response.end(), packedObjectId.begin(), packedObjectId.end());
    presetSyncAppendAscii(response, folderPath, folderPathLength);
    presetSyncAppendAscii(response, name, nameLength);
  };
  if (pageHandleCount > 0) {
    for (uint8_t listIndex = 0; listIndex < pageHandleCount; ++listIndex) {
      PresetSyncListHandle listHandle = pageHandles[listIndex];
      uint16_t handle = listHandle.handle;
      if (listHandle.objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET) {
        const SynthPresetCatalogEntry& preset = pageSynthPresets[listIndex];
        appendRecord(PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET,
                     handle,
                     PRESET_SYNC_RECORD_VALID,
                     1,
                     0,
                     preset.objectId,
                     sizeof(preset.objectId),
                     preset.folderPath,
                     sizeof(preset.folderPath),
                     preset.name,
                     sizeof(preset.name));
      } else if (listHandle.objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE) {
        SynthWavetableSlot& wavetable = synthWavetables[handle];
        normalizeSynthWavetableMetadata(wavetable);
        appendRecord(PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE,
                     handle,
                     PRESET_SYNC_RECORD_VALID,
                     1,
                     0,
                     wavetable.objectId,
                     sizeof(wavetable.objectId),
                     wavetable.folderPath,
                     sizeof(wavetable.folderPath),
                     wavetable.name,
                     sizeof(wavetable.name));
      } else if (isBuiltinGeometryHandle(handle)) {
        BuiltinGeometryMetadata metadata;
        if (builtinGeometryMetadataByHandle(handle, metadata)) {
          appendRecord(metadata.objectType,
                       handle,
                       PRESET_SYNC_RECORD_VALID | PRESET_SYNC_RECORD_READ_ONLY,
                       1,
                       0,
                       metadata.objectId,
                       sizeof(metadata.objectId),
                       metadata.folderPath,
                       GEOMETRY_OBJECT_FOLDER_LENGTH,
                       metadata.name,
                       GEOMETRY_OBJECT_NAME_LENGTH);
        }
      } else {
        GeometryObjectIndexEntry object;
        if (!geometryObjectMetadataForHandle(handle, object)) {
          continue;
        }
        appendRecord(object.objectType,
                     handle,
                     PRESET_SYNC_RECORD_VALID,
                     object.schemaMajor,
                     object.schemaMinor,
                     object.objectId,
                     sizeof(object.objectId),
                     object.folderPath,
                     sizeof(object.folderPath),
                     object.name,
                     sizeof(object.name));
      }
    }
  }
  presetSyncSendFrame(PRESET_SYNC_MSG_OBJECT_LIST_RESP, transactionId, response);
}

uint16_t presetSyncAllocateTransferId() {
  uint16_t current = presetSyncNextTransferId;
  ++presetSyncNextTransferId;
  if (presetSyncNextTransferId == 0 || presetSyncNextTransferId > PRESET_SYNC_NEW_OBJECT_HANDLE) {
    presetSyncNextTransferId = 1;
  }
  return current;
}

size_t presetSyncWavetableSampleTlvChunkLength(size_t sampleLength, size_t sampleOffset) {
  return std::min(PRESET_SYNC_WAVETABLE_SAMPLE_TLV_CHUNK_BYTES, sampleLength - sampleOffset);
}

size_t presetSyncWavetableSampleTlvStreamLength(size_t sampleLength) {
  size_t length = 0;
  for (size_t sampleOffset = 0; sampleOffset < sampleLength;) {
    size_t chunkLength = presetSyncWavetableSampleTlvChunkLength(sampleLength, sampleOffset);
    length += 3 + chunkLength;
    sampleOffset += chunkLength;
  }
  return length;
}

bool presetSyncComputeStreamedWavetableCrc(const std::vector<uint8_t>& objectPrefix,
                                           const char* samplePath,
                                           size_t sampleLength,
                                           uint32_t& objectCrc32) {
  uint32_t crc = crc32Update(crc32Begin(), objectPrefix.data(), objectPrefix.size());
  File f = LittleFS.open(samplePath, "r");
  if (!f) {
    return false;
  }

  uint8_t buffer[128];
  for (size_t sampleOffset = 0; sampleOffset < sampleLength;) {
    size_t chunkLength = presetSyncWavetableSampleTlvChunkLength(sampleLength, sampleOffset);
    uint8_t header[3] = {
      PRESET_SYNC_TLV_WAVETABLE_SAMPLES,
      static_cast<uint8_t>(chunkLength & 0xFF),
      static_cast<uint8_t>((chunkLength >> 8) & 0xFF)
    };
    crc = crc32Update(crc, header, sizeof(header));

    size_t remaining = chunkLength;
    while (remaining > 0) {
      size_t readLength = std::min<size_t>(sizeof(buffer), remaining);
      size_t bytesRead = f.read(buffer, readLength);
      if (bytesRead != readLength) {
        f.close();
        return false;
      }
      crc = crc32Update(crc, buffer, readLength);
      remaining -= readLength;
    }
    sampleOffset += chunkLength;
  }
  f.close();
  objectCrc32 = crc32Finish(crc);
  return true;
}

bool presetSyncReadStreamedWavetableSampleTlvBytes(size_t streamOffset, uint8_t* output, size_t length) {
  size_t copied = 0;
  while (copied < length) {
    size_t localOffset = streamOffset + copied;
    size_t sampleOffset = 0;
    size_t chunkLength = 0;
    while (sampleOffset < presetSyncReadTransfer.streamSampleLength) {
      chunkLength = presetSyncWavetableSampleTlvChunkLength(presetSyncReadTransfer.streamSampleLength, sampleOffset);
      size_t segmentLength = 3 + chunkLength;
      if (localOffset < segmentLength) {
        break;
      }
      localOffset -= segmentLength;
      sampleOffset += chunkLength;
    }
    if (sampleOffset >= presetSyncReadTransfer.streamSampleLength) {
      return false;
    }

    if (localOffset < 3) {
      uint8_t header[3] = {
        PRESET_SYNC_TLV_WAVETABLE_SAMPLES,
        static_cast<uint8_t>(chunkLength & 0xFF),
        static_cast<uint8_t>((chunkLength >> 8) & 0xFF)
      };
      size_t copyLength = std::min<size_t>(length - copied, 3 - localOffset);
      memcpy(output + copied, header + localOffset, copyLength);
      copied += copyLength;
      continue;
    }

    size_t chunkDataOffset = localOffset - 3;
    size_t copyLength = std::min(length - copied, chunkLength - chunkDataOffset);
    if (!readSynthWavetableSampleFileRange(presetSyncReadTransfer.streamSamplePath,
                                           static_cast<uint32_t>(sampleOffset + chunkDataOffset),
                                           output + copied,
                                           copyLength)) {
      return false;
    }
    copied += copyLength;
  }
  return true;
}

bool presetSyncReadTransferBytes(uint32_t offset, uint8_t* output, size_t length) {
  if (length == 0) {
    return true;
  }
  if (output == nullptr || offset + length > presetSyncReadTransfer.rawByteLength) {
    return false;
  }
  if (presetSyncReadTransfer.streamRawFile) {
    // An optional prefix from rawData, then the file from rawFileOffset.
    const size_t prefixLength = presetSyncReadTransfer.rawData.size();
    size_t copied = 0;
    if (offset < prefixLength) {
      copied = std::min<size_t>(length, prefixLength - offset);
      memcpy(output, presetSyncReadTransfer.rawData.data() + offset, copied);
    }
    if (copied == length) {
      return true;
    }
    const uint32_t fileOffset = presetSyncReadTransfer.rawFileOffset + offset + copied - prefixLength;
    if (!presetSyncReadRawFile
        || (presetSyncReadRawFile.position() != fileOffset && !presetSyncReadRawFile.seek(fileOffset))) {
      return false;
    }
    return presetSyncReadRawFile.read(output + copied, length - copied) == length - copied;
  }
  if (!presetSyncReadTransfer.streamSynthWavetableSamples) {
    if (offset + length > presetSyncReadTransfer.rawData.size()) {
      return false;
    }
    memcpy(output, presetSyncReadTransfer.rawData.data() + offset, length);
    return true;
  }

  const size_t prefixLength = presetSyncReadTransfer.rawData.size();
  size_t copied = 0;
  if (offset < prefixLength) {
    size_t prefixCopyLength = std::min<size_t>(length, prefixLength - offset);
    memcpy(output, presetSyncReadTransfer.rawData.data() + offset, prefixCopyLength);
    copied += prefixCopyLength;
  }
  if (copied >= length) {
    return true;
  }

  size_t sampleStreamOffset = offset + copied - prefixLength;
  return presetSyncReadStreamedWavetableSampleTlvBytes(sampleStreamOffset,
                                                       output + copied,
                                                       length - copied);
}

bool presetSyncCreateWriteTempFile(PresetSyncWriteTransfer& transfer) {
  if (!fileSystemExists) {
    return false;
  }
  presetSyncCloseWriteTempFile();
  LittleFS.remove(PRESET_SYNC_WRITE_RAW_TEMP_FILE_PATH);
  presetSyncWriteRawTempFile = LittleFS.open(PRESET_SYNC_WRITE_RAW_TEMP_FILE_PATH, "w");
  if (!presetSyncWriteRawTempFile) {
    return false;
  }
  transfer.streamRawToFile = true;
  snprintf(transfer.streamRawPath,
           sizeof(transfer.streamRawPath),
           "%s",
           PRESET_SYNC_WRITE_RAW_TEMP_FILE_PATH);
  return true;
}

bool presetSyncAppendWriteTempFile(const PresetSyncWriteTransfer& transfer, const uint8_t* data, size_t length) {
  if (!transfer.streamRawPath[0] || !presetSyncWriteRawTempFile) {
    return false;
  }
  size_t written = presetSyncWriteRawTempFile.write(data, length);
  return written == length;
}

void presetSyncCloseWriteTempFile() {
  if (presetSyncWriteRawTempFile) {
    presetSyncWriteRawTempFile.close();
    presetSyncWriteRawTempFile = File();
  }
}

void presetSyncSendReadBegin() {
  std::vector<uint8_t> begin;
  begin.push_back(presetSyncReadTransfer.objectType);
  presetSyncAppendU14(begin, presetSyncReadTransfer.handle);
  presetSyncAppendU14(begin, presetSyncReadTransfer.transferId);
  begin.push_back(presetSyncReadTransfer.schemaMajor);
  begin.push_back(presetSyncReadTransfer.schemaMinor);
  presetSyncAppendU28(begin, presetSyncReadTransfer.rawByteLength);
  presetSyncAppendU35FromU32(begin, presetSyncReadTransfer.objectCrc32);
  presetSyncAppendU14(begin, PRESET_SYNC_RAW_CHUNK_SIZE);
  begin.push_back(0);
  presetSyncSendFrame(PRESET_SYNC_MSG_READ_BEGIN, presetSyncReadTransfer.transactionId, begin);
}

void presetSyncSendReadEnd() {
  std::vector<uint8_t> endPayload;
  presetSyncAppendU14(endPayload, presetSyncReadTransfer.transferId);
  presetSyncAppendU21(endPayload, presetSyncReadTransfer.nextChunkIndex);
  presetSyncReadTransfer.endSent = true;
  presetSyncSendFrame(PRESET_SYNC_MSG_TRANSFER_END, presetSyncReadTransfer.transactionId, endPayload);
}

void presetSyncSendNextReadChunk() {
  if (!presetSyncReadTransfer.active) {
    return;
  }
  if (presetSyncReadTransfer.sentBytes >= presetSyncReadTransfer.rawByteLength) {
    presetSyncSendReadEnd();
    return;
  }

  size_t offset = presetSyncReadTransfer.sentBytes;
  size_t chunkLength = std::min<size_t>(PRESET_SYNC_RAW_CHUNK_SIZE, presetSyncReadTransfer.rawByteLength - offset);
  uint8_t rawChunk[PRESET_SYNC_RAW_CHUNK_SIZE] = {};
  if (!presetSyncReadTransferBytes(offset, rawChunk, chunkLength)) {
    uint16_t transactionId = presetSyncReadTransfer.transactionId;
    sendToLog("Preset-sync read failed while streaming object data.");
    presetSyncCancelReadTransfer();
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, PRESET_SYNC_ERROR_OBJECT_MISSING);
    return;
  }

  std::vector<uint8_t> chunk;
  chunk.reserve(12 + ((chunkLength + 6) / 7) * 8);
  presetSyncAppendU14(chunk, presetSyncReadTransfer.transferId);
  presetSyncAppendU21(chunk, presetSyncReadTransfer.nextChunkIndex);
  presetSyncAppendU28(chunk, offset);
  presetSyncAppendU14(chunk, chunkLength);
  chunk.push_back(presetSyncChunkChecksum(rawChunk, chunkLength));
  presetSyncPack8To7(rawChunk, chunkLength, chunk);
  presetSyncSendFrame(PRESET_SYNC_MSG_DATA_CHUNK, presetSyncReadTransfer.transactionId, chunk);
  presetSyncReadTransfer.sentBytes += chunkLength;
  ++presetSyncReadTransfer.nextChunkIndex;
}

void presetSyncSendRawObject(uint16_t transactionId, uint8_t objectType, uint16_t handle, uint8_t schemaMajor, uint8_t schemaMinor, std::vector<uint8_t> raw) {
  presetSyncCloseReadFile();
  presetSyncReadTransfer = PresetSyncReadTransfer{};
  presetSyncReadTransfer.active = true;
  presetSyncReadTransfer.objectType = objectType;
  presetSyncReadTransfer.handle = handle;
  presetSyncReadTransfer.transactionId = transactionId;
  presetSyncReadTransfer.transferId = presetSyncAllocateTransferId();
  presetSyncReadTransfer.schemaMajor = schemaMajor;
  presetSyncReadTransfer.schemaMinor = schemaMinor;
  presetSyncReadTransfer.rawByteLength = raw.size();
  presetSyncReadTransfer.objectCrc32 = crc32(raw.data(), raw.size());
  presetSyncReadTransfer.rawData = std::move(raw);
  presetSyncSendReadBegin();
}

bool presetSyncSendGeometryBundleFile(uint16_t transactionId, uint16_t tuningHandle) {
  char path[GEOMETRY_STORAGE_PATH_LENGTH] = {};
  uint32_t fileLength = 0;
  uint32_t fileCrc32 = 0;
  if (!geometryBundleFileInfoForTuningHandle(tuningHandle,
                                             path,
                                             sizeof(path),
                                             fileLength,
                                             fileCrc32)) {
    return false;
  }
  presetSyncCloseReadFile();
  presetSyncReadRawFile = LittleFS.open(path, "r");
  if (!presetSyncReadRawFile) {
    return false;
  }
  presetSyncReadTransfer = PresetSyncReadTransfer{};
  presetSyncReadTransfer.active = true;
  presetSyncReadTransfer.streamRawFile = true;
  presetSyncReadTransfer.objectType = PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE;
  presetSyncReadTransfer.handle = tuningHandle;
  presetSyncReadTransfer.transactionId = transactionId;
  presetSyncReadTransfer.transferId = presetSyncAllocateTransferId();
  presetSyncReadTransfer.schemaMajor = 1;
  presetSyncReadTransfer.schemaMinor = 0;
  presetSyncReadTransfer.rawByteLength = fileLength;
  presetSyncReadTransfer.objectCrc32 = fileCrc32;
  presetSyncSendReadBegin();
  return true;
}

void presetSyncSendStreamedSynthWavetableObject(uint16_t transactionId,
                                                uint16_t handle,
                                                const SynthWavetableSlot& wavetable) {
  char samplePath[SYNTH_WAVETABLE_SAMPLE_PATH_LENGTH] = {};
  if (!resolveSynthWavetableSampleFilePath(wavetable, samplePath, sizeof(samplePath))) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
    return;
  }

  size_t sampleLength = synthWavetableSampleFileLength(samplePath);
  if (!isSupportedSynthWavetableSampleLength(sampleLength)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }

  std::vector<uint8_t> objectPrefix = buildSynthWavetableObjectPrefix(wavetable, sampleLength);
  uint32_t rawByteLength =
    static_cast<uint32_t>(objectPrefix.size() + presetSyncWavetableSampleTlvStreamLength(sampleLength));
  if (rawByteLength > PRESET_SYNC_MAX_SYNTH_WAVETABLE_BYTES) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }

  uint32_t objectCrc32 = 0;
  if (!presetSyncComputeStreamedWavetableCrc(objectPrefix, samplePath, sampleLength, objectCrc32)) {
    sendToLog("Incomplete wavetable sample file for " + std::string(wavetable.name));
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
    return;
  }

  presetSyncCloseReadFile();
  presetSyncReadTransfer = PresetSyncReadTransfer{};
  presetSyncReadTransfer.active = true;
  presetSyncReadTransfer.streamSynthWavetableSamples = true;
  presetSyncReadTransfer.objectType = PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE;
  presetSyncReadTransfer.handle = handle;
  presetSyncReadTransfer.transactionId = transactionId;
  presetSyncReadTransfer.transferId = presetSyncAllocateTransferId();
  presetSyncReadTransfer.schemaMajor = 1;
  presetSyncReadTransfer.schemaMinor = sampleLength == SYNTH_WAVETABLE_MIP_SAMPLE_BYTES ? 2 : 0;
  presetSyncReadTransfer.rawByteLength = rawByteLength;
  presetSyncReadTransfer.objectCrc32 = objectCrc32;
  snprintf(presetSyncReadTransfer.streamSamplePath,
           sizeof(presetSyncReadTransfer.streamSamplePath),
           "%s",
           samplePath);
  presetSyncReadTransfer.streamSampleLength = sampleLength;
  presetSyncReadTransfer.rawData = std::move(objectPrefix);
  presetSyncSendReadBegin();
}

// Sampler sound object: "HXS1", the synth preset object body's length (16-bit
// little endian), the body, then the instrument streamed from the sound file.
uint8_t presetSyncSendSamplerSound(uint16_t transactionId, uint16_t handle) {
  SynthPresetCatalogEntry entry;
  SynthPresetSlot preset = {};
  char path[SYNTH_PRESET_STORAGE_PATH_LENGTH] = {};
  uint32_t offset = 0;
  uint32_t length = 0;
  if (!readSynthPresetCatalogEntry(handle, entry) || !readSynthPresetFileByObjectId(entry.objectId, preset)
      || !preset.samplerName[0] || !synthPresetInstrumentRange(entry.objectId, path, sizeof(path), offset, length)) {
    return PRESET_SYNC_ERROR_OBJECT_MISSING;
  }
  const std::vector<uint8_t> body = buildSynthPresetObjectBody(preset);
  std::vector<uint8_t> prefix{'H', 'X', 'S', '1', static_cast<uint8_t>(body.size()), static_cast<uint8_t>(body.size() >> 8)};
  prefix.insert(prefix.end(), body.begin(), body.end());
  File f = LittleFS.open(path, "r");
  if (!f || !f.seek(offset)) {
    return PRESET_SYNC_ERROR_OBJECT_MISSING;
  }
  uint32_t crc = crc32Update(crc32Begin(), prefix.data(), prefix.size());
  uint8_t buffer[128];
  for (uint32_t remaining = length; remaining;) {
    const size_t n = f.read(buffer, std::min<uint32_t>(sizeof(buffer), remaining));
    if (!n) {
      return PRESET_SYNC_ERROR_VALIDATION_FAILED;
    }
    crc = crc32Update(crc, buffer, n);
    remaining -= n;
  }
  presetSyncCloseReadFile();
  presetSyncReadRawFile = f;
  presetSyncReadTransfer = PresetSyncReadTransfer{};
  presetSyncReadTransfer.active = presetSyncReadTransfer.streamRawFile = true;
  presetSyncReadTransfer.objectType = PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER;
  presetSyncReadTransfer.handle = handle;
  presetSyncReadTransfer.transactionId = transactionId;
  presetSyncReadTransfer.transferId = presetSyncAllocateTransferId();
  presetSyncReadTransfer.schemaMajor = 1;
  presetSyncReadTransfer.rawByteLength = static_cast<uint32_t>(prefix.size()) + length;
  presetSyncReadTransfer.rawFileOffset = offset;
  presetSyncReadTransfer.objectCrc32 = crc32Finish(crc);
  presetSyncReadTransfer.rawData = std::move(prefix);
  presetSyncSendReadBegin();
  return 0;
}

// The app catalog: the app interface, memory and app limit of this board, then a
// handle, flags and the identity of each app. Apps themselves cannot be read.
static uint8_t presetSyncSendAppCatalog(uint16_t transactionId, uint16_t handle) {
  if (handle != PRESET_SYNC_NEW_OBJECT_HANDLE) return PRESET_SYNC_ERROR_OBJECT_MISSING;
  // A limit of 0 says that the storage is not available.
  std::vector<uint8_t> body = { HB_APP_ABI_MAJOR & 0xFF, HB_APP_ABI_MAJOR >> 8, HB_APP_ABI_MINOR & 0xFF, HB_APP_ABI_MINOR >> 8,
                                APP_MAX_BYTES & 0xFF, APP_MAX_BYTES >> 8 & 0xFF, APP_MAX_BYTES >> 16 & 0xFF, 0,
                                fileSystemExists ? INSTALLED_APP_MAX_COUNT : uint8_t{0}, 0, 0, 0 };
  visitApps([](void* context, uint16_t handle, const AppRecord& app) {
    auto& body = *static_cast<std::vector<uint8_t>*>(context);
    const bool canRun = app.state == AppState::Ready || app.state == AppState::New;
    const uint8_t start[] = { static_cast<uint8_t>(handle), static_cast<uint8_t>(handle >> 8),
                              static_cast<uint8_t>((handle >= BUILTIN_APP_HANDLE ? 1 : 0) | (canRun ? 2 : 0)), 0 };
    body.insert(body.end(), start, start + sizeof(start));
    body.insert(body.end(), app.identity, app.identity + sizeof(app.identity));
    return true;
  }, &body);
  presetSyncSendRawObject(transactionId, PRESET_SYNC_OBJECT_TYPE_APP, handle, 1, 0, std::move(body));
  return 0;
}

void presetSyncHandleReadRequest(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 4) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  if (presetSyncReadTransfer.active || presetSyncWriteTransfer.active) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_BUSY);
    return;
  }
  uint8_t objectType = payload[0];
  if (!isPresetSyncSupportedObjectType(objectType)
      && objectType != PRESET_SYNC_OBJECT_TYPE_APP
      && !(HEXBOARD_ENABLE_SAMPLER && objectType == PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER)
      && objectType != PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_BAD_OBJECT_TYPE);
    return;
  }
  uint16_t handle = presetSyncDecodeU14(payload + 1);
  if (objectType == PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER || objectType == PRESET_SYNC_OBJECT_TYPE_APP) {
    const uint8_t error = objectType == PRESET_SYNC_OBJECT_TYPE_APP
      ? presetSyncSendAppCatalog(transactionId, handle) : presetSyncSendSamplerSound(transactionId, handle);
    if (error) presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, error);
    return;
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE) {
    if (!presetSyncSendGeometryBundleFile(transactionId, handle)) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
    }
    return;
  }
  if (isPresetSyncGeometryObjectType(objectType)) {
    GeometryObjectSlot object;
    if (!geometryObjectForHandle(handle, object) || object.objectType != objectType) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
      return;
    }
    presetSyncSendRawObject(transactionId,
                            objectType,
                            handle,
                            object.schemaMajor,
                            object.schemaMinor,
                            std::move(object.body));
    return;
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE) {
    if (handle >= synthWavetables.size() || !synthWavetables[handle].valid) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
      return;
    }
    normalizeSynthWavetableMetadata(synthWavetables[handle]);
    presetSyncSendStreamedSynthWavetableObject(transactionId, handle, synthWavetables[handle]);
    return;
  }

  if (handle == PRESET_SYNC_CURRENT_SYNTH_PRESET_HANDLE) {
    SynthPresetSlot currentPreset = buildCurrentSynthPresetObject();
    presetSyncSendRawObject(transactionId, PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET, handle, 1, 0, buildSynthPresetObjectBody(currentPreset));
    return;
  }
  ensureSynthPresetCatalogIndexed(false);
  SynthPresetSlot preset = {};
  if (!readSynthPresetFromCatalog(handle, preset)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_READ_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
    return;
  }
  presetSyncSendRawObject(transactionId, PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET, handle, 1, 0, buildSynthPresetObjectBody(preset));
}

void presetSyncHandleAck(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 6 || !presetSyncReadTransfer.active || transactionId != presetSyncReadTransfer.transactionId) {
    return;
  }

  uint8_t ackedMessage = payload[0];
  uint32_t nextChunkIndex = presetSyncDecodeU21(payload + 2);
  switch (ackedMessage) {
    case PRESET_SYNC_MSG_READ_BEGIN:
      if (presetSyncReadTransfer.nextChunkIndex == 0 && presetSyncReadTransfer.sentBytes == 0) {
        presetSyncSendNextReadChunk();
      }
      break;
    case PRESET_SYNC_MSG_DATA_CHUNK:
      if (!presetSyncReadTransfer.endSent && nextChunkIndex == presetSyncReadTransfer.nextChunkIndex) {
        presetSyncSendNextReadChunk();
      }
      break;
    case PRESET_SYNC_MSG_TRANSFER_END:
      presetSyncCancelReadTransfer();
      break;
    default:
      break;
  }
}

void presetSyncHandleNack(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 6 || !presetSyncReadTransfer.active || transactionId != presetSyncReadTransfer.transactionId) {
    return;
  }
  uint8_t failedMessage = payload[0];
  if (failedMessage == PRESET_SYNC_MSG_READ_BEGIN
      || failedMessage == PRESET_SYNC_MSG_DATA_CHUNK
      || failedMessage == PRESET_SYNC_MSG_TRANSFER_END) {
    sendToLog("Preset-sync read transfer aborted by host NACK.");
    presetSyncCancelReadTransfer();
  }
}

static uint8_t presetSyncExpectedWriteSchemaMajor(uint8_t objectType) {
  if (isPresetSyncGeometryObjectType(objectType)) {
    return GEOMETRY_OBJECT_SCHEMA_VERSION;
  }
  return 1;
}

void presetSyncHandleWriteBegin(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 19) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  if (presetSyncWriteTransfer.active || presetSyncReadTransfer.active) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_BUSY);
    return;
  }
  uint8_t objectType = payload[0];
  size_t maxRawObjectBytes = presetSyncMaxRawObjectBytesForType(objectType);
  if (maxRawObjectBytes == 0) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_BAD_OBJECT_TYPE);
    return;
  }

  uint32_t rawByteLength = presetSyncDecodeU28(payload + 7);
  if (rawByteLength == 0 || rawByteLength > maxRawObjectBytes) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  if (payload[5] != presetSyncExpectedWriteSchemaMajor(objectType)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_SCHEMA_MISMATCH);
    return;
  }

  uint16_t handle = presetSyncDecodeU14(payload + 1);
  uint8_t writeFlags = payload[18];
  if (objectType == PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER
      && (!(writeFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH) || (writeFlags & PRESET_SYNC_WRITE_DRY_RUN) || !fileSystemExists)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_VALIDATION_FAILED); return;
  }
  if ((objectType == PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE
       || objectType == PRESET_SYNC_OBJECT_TYPE_GEOMETRY_ORDER
       || objectType == PRESET_SYNC_OBJECT_TYPE_APP)
      && (handle != PRESET_SYNC_NEW_OBJECT_HANDLE
          || !(writeFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH)
          || (writeFlags & (PRESET_SYNC_WRITE_APPLY_TO_RUNTIME | PRESET_SYNC_WRITE_DRY_RUN)))) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_VALIDATION_FAILED);
    return;
  }
  if (isPresetSyncGeometryObjectType(objectType)
      && (writeFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_WRITE_PROTECTED);
    return;
  }
  if (isPresetSyncGeometryObjectType(objectType)
      && !(writeFlags & (PRESET_SYNC_WRITE_APPLY_TO_RUNTIME | PRESET_SYNC_WRITE_DRY_RUN))) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_VALIDATION_FAILED);
    return;
  }
  presetSyncWriteTransfer = PresetSyncWriteTransfer{};
  presetSyncWriteTransfer.active = true;
  presetSyncWriteTransfer.objectType = objectType;
  presetSyncWriteTransfer.handle = handle;
  presetSyncWriteTransfer.transferId = presetSyncDecodeU14(payload + 3);
  presetSyncWriteTransfer.schemaMajor = payload[5];
  presetSyncWriteTransfer.schemaMinor = payload[6];
  presetSyncWriteTransfer.rawByteLength = rawByteLength;
  presetSyncWriteTransfer.objectCrc32 = presetSyncDecodeU35ToU32(payload + 11);
  presetSyncWriteTransfer.rawChunkSize = presetSyncDecodeU14(payload + 16);
  presetSyncWriteTransfer.writeFlags = writeFlags;
  presetSyncWriteTransfer.receivedCrc32 = 0xFFFFFFFFu;
  if (writeFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH) {
    beginFlashSafeWrite();
    presetSyncWriteTransfer.flashSafeMuteActive = true;
  }
  if (objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE
      || objectType == PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER
      || objectType == PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE
      || objectType == PRESET_SYNC_OBJECT_TYPE_APP) {
    if (!presetSyncCreateWriteTempFile(presetSyncWriteTransfer)) {
      presetSyncCancelWriteTransfer();
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN, PRESET_SYNC_ERROR_STORAGE_FULL);
      return;
    }
  } else {
    presetSyncWriteTransfer.rawData.assign(rawByteLength, 0);
  }
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_WRITE_BEGIN);
}

void presetSyncHandleDataChunk(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength < 12) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  if (!presetSyncWriteTransfer.active) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, PRESET_SYNC_ERROR_UNEXPECTED_CHUNK);
    return;
  }
  uint16_t transferId = presetSyncDecodeU14(payload);
  uint32_t chunkIndex = presetSyncDecodeU21(payload + 2);
  uint32_t rawOffset = presetSyncDecodeU28(payload + 5);
  uint16_t rawLength = presetSyncDecodeU14(payload + 9);
  uint8_t checksum = payload[11];
  if (transferId != presetSyncWriteTransfer.transferId
      || chunkIndex != presetSyncWriteTransfer.expectedChunkIndex
      || rawOffset != presetSyncWriteTransfer.receivedBytes
      || rawOffset + rawLength > presetSyncWriteTransfer.rawByteLength) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, PRESET_SYNC_ERROR_UNEXPECTED_CHUNK, presetSyncWriteTransfer.expectedChunkIndex);
    return;
  }

  std::vector<uint8_t> raw;
  if (!presetSyncUnpack8To7(payload + 12, payloadLength - 12, rawLength, raw)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, PRESET_SYNC_ERROR_BAD_LENGTH, presetSyncWriteTransfer.expectedChunkIndex);
    return;
  }
  if (presetSyncChunkChecksum(raw.data(), raw.size()) != checksum) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, PRESET_SYNC_ERROR_BAD_CHECKSUM, presetSyncWriteTransfer.expectedChunkIndex);
    return;
  }

  if (presetSyncWriteTransfer.streamRawToFile) {
    if (!presetSyncAppendWriteTempFile(presetSyncWriteTransfer, raw.data(), raw.size())) {
      presetSyncCancelWriteTransfer();
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, PRESET_SYNC_ERROR_STORAGE_FULL);
      return;
    }
  } else {
    memcpy(presetSyncWriteTransfer.rawData.data() + rawOffset, raw.data(), raw.size());
  }
  presetSyncWriteTransfer.receivedCrc32 =
    crc32Update(presetSyncWriteTransfer.receivedCrc32, raw.data(), raw.size());
  presetSyncWriteTransfer.receivedBytes += raw.size();
  ++presetSyncWriteTransfer.expectedChunkIndex;
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_DATA_CHUNK, presetSyncWriteTransfer.expectedChunkIndex);
}

void presetSyncHandleTransferEnd(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 5) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_TRANSFER_END, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  if (!presetSyncWriteTransfer.active) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_TRANSFER_END, PRESET_SYNC_ERROR_UNEXPECTED_CHUNK);
    return;
  }
  uint16_t transferId = presetSyncDecodeU14(payload);
  uint32_t finalChunkCount = presetSyncDecodeU21(payload + 2);
  if (transferId != presetSyncWriteTransfer.transferId
      || finalChunkCount != presetSyncWriteTransfer.expectedChunkIndex
      || presetSyncWriteTransfer.receivedBytes != presetSyncWriteTransfer.rawByteLength) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_TRANSFER_END, PRESET_SYNC_ERROR_UNEXPECTED_CHUNK, presetSyncWriteTransfer.expectedChunkIndex);
    return;
  }
  if (presetSyncWriteTransfer.streamRawToFile) {
    presetSyncCloseWriteTempFile();
  }
  presetSyncWriteTransfer.ended = true;
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_TRANSFER_END);
}

void presetSyncHandleWriteCommit(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 12) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  if (!presetSyncWriteTransfer.active || !presetSyncWriteTransfer.ended) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_UNEXPECTED_CHUNK);
    return;
  }
  uint16_t transferId = presetSyncDecodeU14(payload);
  uint32_t rawByteLength = presetSyncDecodeU28(payload + 2);
  uint32_t objectCrc32 = presetSyncDecodeU35ToU32(payload + 6);
  uint8_t commitFlags = payload[11];
  if (transferId != presetSyncWriteTransfer.transferId
      || rawByteLength != presetSyncWriteTransfer.rawByteLength
      || objectCrc32 != presetSyncWriteTransfer.objectCrc32
      || commitFlags != presetSyncWriteTransfer.writeFlags) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_UNEXPECTED_CHUNK);
    return;
  }
  uint32_t computedCrc = presetSyncWriteTransfer.streamRawToFile
    ? crc32Finish(presetSyncWriteTransfer.receivedCrc32)
    : crc32(presetSyncWriteTransfer.rawData.data(), presetSyncWriteTransfer.rawData.size());
  if (computedCrc != objectCrc32) {
    presetSyncCancelWriteTransfer();
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_BAD_CRC);
    return;
  }

  if (presetSyncWriteTransfer.objectType == PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER
      || presetSyncWriteTransfer.objectType == PRESET_SYNC_OBJECT_TYPE_APP) {
    const uint8_t error = presetSyncWriteTransfer.objectType == PRESET_SYNC_OBJECT_TYPE_APP
      ? installApp(presetSyncWriteTransfer.streamRawPath)
      : presetSyncWriteTransfer.streamRawToFile
      ? storeSamplerSoundObjectFile(presetSyncWriteTransfer.streamRawPath, presetSyncWriteTransfer.handle, commitFlags)
      : PRESET_SYNC_ERROR_VALIDATION_FAILED;
    presetSyncCancelWriteTransfer();
    if (!error) presetSyncSendAck(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT);
    else presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, error);
    return;
  }
  std::string parseError;
  if (presetSyncWriteTransfer.objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET) {
    SynthPresetSlot parsedPreset;
    if (!parseSynthPresetObjectBody(presetSyncWriteTransfer.rawData, parsedPreset, parseError)) {
      sendToLog("Preset sync rejected synth preset: " + parseError);
      presetSyncCancelWriteTransfer();
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
      return;
    }

    if (!(commitFlags & PRESET_SYNC_WRITE_DRY_RUN)) {
      if (commitFlags & PRESET_SYNC_WRITE_APPLY_TO_RUNTIME) {
        applySynthPresetRuntimeOnly(parsedPreset);
      }
      if (commitFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH) {
        int slotIndex = chooseSynthPresetWriteSlot(presetSyncWriteTransfer.handle, parsedPreset);
        if (slotIndex < 0) {
          presetSyncCancelWriteTransfer();
          presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_STORAGE_FULL);
          return;
        }
        const SynthPresetStoreResult stored =
          writeSynthPresetToCatalogSlot(static_cast<uint16_t>(slotIndex), parsedPreset);
        if (stored != SynthPresetStoreResult::Stored) {
          presetSyncCancelWriteTransfer();
          presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, presetSyncStoreError(stored));
          return;
        }
        requestSynthPresetMenuRebuild();
      }
    }
  } else if (presetSyncWriteTransfer.objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE) {
    ParsedSynthWavetableObject parsedWavetable;
    bool parsed = presetSyncWriteTransfer.streamRawToFile
      ? parseSynthWavetableObjectFile(presetSyncWriteTransfer.streamRawPath,
                                      parsedWavetable,
                                      PRESET_SYNC_WAVETABLE_SAMPLE_TEMP_FILE_PATH,
                                      parseError)
      : parseSynthWavetableObjectBody(presetSyncWriteTransfer.rawData, parsedWavetable, parseError);
    if (!parsed) {
      sendToLog("Preset sync rejected synth wavetable: " + parseError);
      presetSyncCancelWriteTransfer();
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
      return;
    }

    if (!(commitFlags & PRESET_SYNC_WRITE_DRY_RUN)) {
      if (commitFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH) {
        beginFlashSafeWrite();
        bool saved = false;
        if (parsedWavetable.sawSamples) {
          saved = presetSyncWriteTransfer.streamRawToFile
            ? saveParsedSynthWavetableSampleFile(parsedWavetable, PRESET_SYNC_WAVETABLE_SAMPLE_TEMP_FILE_PATH)
            : saveParsedSynthWavetable(parsedWavetable);
        } else {
          saved = updateSynthWavetableMetadata(presetSyncWriteTransfer.handle, parsedWavetable);
        }
        endFlashSafeWrite();
        if (!saved) {
          presetSyncCancelWriteTransfer();
          presetSyncSendNack(transactionId,
                             PRESET_SYNC_MSG_WRITE_COMMIT,
                             parsedWavetable.sawSamples ? PRESET_SYNC_ERROR_STORAGE_FULL : PRESET_SYNC_ERROR_VALIDATION_FAILED);
          return;
        }
      }
      if ((commitFlags & PRESET_SYNC_WRITE_APPLY_TO_RUNTIME) && parsedWavetable.sawSamples) {
        SynthWavetableSlot runtimeWavetable = {};
        runtimeWavetable.valid = 1;
        if (parsedWavetable.sawObjectId) {
          memcpy(runtimeWavetable.objectId, parsedWavetable.objectId, sizeof(runtimeWavetable.objectId));
        }
        snprintf(runtimeWavetable.name, sizeof(runtimeWavetable.name), "%s", parsedWavetable.name);
        snprintf(runtimeWavetable.folderPath, sizeof(runtimeWavetable.folderPath), "%s", parsedWavetable.folderPath);
        normalizeSynthWavetableMetadata(runtimeWavetable, parsedWavetable.samples, parsedWavetable.sampleLength);
        bool applied = presetSyncWriteTransfer.streamRawToFile
          ? applyParsedSynthWavetableFileToRuntime(runtimeWavetable,
                                                   PRESET_SYNC_WAVETABLE_SAMPLE_TEMP_FILE_PATH,
                                                   parsedWavetable.sampleLength)
          : (applyParsedSynthWavetableToRuntime(runtimeWavetable,
                                                parsedWavetable.samples,
                                                parsedWavetable.sampleLength),
             true);
        if (!applied) {
          presetSyncCancelWriteTransfer();
          presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
          return;
        }
        markSettingsDirty();
      }
    }
  } else if (presetSyncWriteTransfer.objectType == PRESET_SYNC_OBJECT_TYPE_GEOMETRY_ORDER) {
    if ((commitFlags & PRESET_SYNC_WRITE_APPLY_TO_RUNTIME)
        || !(commitFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH)
        || !saveGeometryCatalogOrder(presetSyncWriteTransfer.rawData)) {
      presetSyncCancelWriteTransfer();
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
      return;
    }
    requestUserGeometryMenuRebuild();
  } else if (presetSyncWriteTransfer.objectType == PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE) {
    if ((commitFlags & PRESET_SYNC_WRITE_APPLY_TO_RUNTIME)
        || !(commitFlags & PRESET_SYNC_WRITE_SAVE_TO_FLASH)
        || !presetSyncWriteTransfer.streamRawToFile
        || !installGeometryBundleFile(presetSyncWriteTransfer.streamRawPath)) {
      presetSyncCancelWriteTransfer();
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
      return;
    }
    requestUserGeometryMenuRebuild();
  } else if (isPresetSyncGeometryObjectType(presetSyncWriteTransfer.objectType)) {
    GeometryObjectSlot parsedObject;
    if (!parseGeometryObjectBody(std::move(presetSyncWriteTransfer.rawData), parsedObject, parseError)
        || parsedObject.objectType != presetSyncWriteTransfer.objectType) {
      sendToLog("Preset sync rejected geometry object: " + parseError);
      presetSyncCancelWriteTransfer();
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
      return;
    }

    if (!(commitFlags & PRESET_SYNC_WRITE_DRY_RUN)
        && (commitFlags & PRESET_SYNC_WRITE_APPLY_TO_RUNTIME)) {
      if (!applyGeometryObjectToRuntime(parsedObject)) {
        presetSyncCancelWriteTransfer();
        presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
        return;
      }
      keepKeyInsideTuning();
    }

  } else {
    presetSyncCancelWriteTransfer();
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT, PRESET_SYNC_ERROR_BAD_OBJECT_TYPE);
    return;
  }

  presetSyncCancelWriteTransfer();
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_WRITE_COMMIT);
}

void presetSyncHandleTransferAbort(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 3) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_TRANSFER_ABORT, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  uint16_t transferId = presetSyncDecodeU14(payload);
  bool matched = false;
  if (presetSyncWriteTransfer.active && presetSyncWriteTransfer.transferId == transferId) {
    presetSyncCancelWriteTransfer();
    matched = true;
  }
  if (presetSyncReadTransfer.active && presetSyncReadTransfer.transferId == transferId) {
    presetSyncCancelReadTransfer();
    matched = true;
  }
  if (!matched) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_TRANSFER_ABORT, PRESET_SYNC_ERROR_UNEXPECTED_CHUNK);
    return;
  }
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_TRANSFER_ABORT);
}

void presetSyncHandleDelete(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 4) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  uint8_t objectType = payload[0];
  if (!isPresetSyncSupportedObjectType(objectType) && objectType != PRESET_SYNC_OBJECT_TYPE_APP) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_BAD_OBJECT_TYPE);
    return;
  }
  uint16_t handle = presetSyncDecodeU14(payload + 1);
  uint8_t deleteFlags = payload[3];
  if (objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET) {
    ensureSynthPresetCatalogIndexed(false);
    SynthPresetCatalogEntry existing;
    if (!readSynthPresetCatalogEntry(handle, existing)) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
      return;
    }
    if (!(deleteFlags & 0x01)) {
      if (!deleteSynthPresetFromCatalog(handle)) {
        presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_STORAGE_FULL);
        return;
      }
      requestSynthPresetMenuRebuild();
    }
  } else if (isPresetSyncGeometryObjectType(objectType)) {
    if (isBuiltinGeometryHandle(handle)) {
      BuiltinGeometryMetadata metadata;
      if (builtinGeometryMetadataByHandle(handle, metadata) && metadata.objectType == objectType) {
        presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_WRITE_PROTECTED);
      } else {
        presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
      }
      return;
    }
    GeometryObjectIndexEntry object;
    if (!geometryObjectMetadataForHandle(handle, object) || object.objectType != objectType) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
      return;
    }
    if (!(deleteFlags & 0x01)) {
      if (!deleteGeometryObjectFromCatalog(handle)) {
        presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_STORAGE_FULL);
        return;
      }
      requestUserGeometryMenuRebuild();
    }
  } else if (objectType == PRESET_SYNC_OBJECT_TYPE_APP) {
    AppRecord app;
    const uint8_t error = !findApp(handle, app) ? PRESET_SYNC_ERROR_OBJECT_MISSING
      : handle >= BUILTIN_APP_HANDLE ? PRESET_SYNC_ERROR_WRITE_PROTECTED
      : !(deleteFlags & 0x01) && !removeInstalledApp(app.objectId()) ? PRESET_SYNC_ERROR_STORAGE_FULL : 0;
    if (error) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, error);
      return;
    }
  } else {
    if (handle >= synthWavetables.size() || !synthWavetables[handle].valid) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_DELETE_REQ, PRESET_SYNC_ERROR_OBJECT_MISSING);
      return;
    }
    if (!(deleteFlags & 0x01)) {
      bool deletedCurrent =
        strncmp(currentSynthWavetableName, synthWavetables[handle].name, sizeof(currentSynthWavetableName)) == 0
        && strncmp(currentSynthWavetableFolderPath,
                   synthWavetables[handle].folderPath,
                   sizeof(currentSynthWavetableFolderPath)) == 0;
      beginFlashSafeWrite();
      removeSynthWavetableSampleFiles(synthWavetables[handle]);
      synthWavetables.erase(synthWavetables.begin() + handle);
      save_synth_wavetables();
      endFlashSafeWrite();
      requestSynthWavetableMenuRebuild();
      if (deletedCurrent) {
        selectFallbackSynthWavetable();
        loadSelectedSynthWavetable();
        markSettingsDirty();
      }
    }
  }
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_DELETE_REQ);
}

bool processPresetSyncSysEx(const uint8_t* data, const unsigned int len) {
  if (len < 9 || data[0] != 0xF0 || data[len - 1] != 0xF7 || data[1] != 0x7D || data[2] != PRESET_SYNC_FAMILY) {
    return false;
  }
  uint8_t major = data[3];
  uint8_t message = data[5];
  uint16_t transactionId = presetSyncDecodeU14(data + 6);
  const uint8_t* payload = data + 8;
  size_t payloadLength = len - 9;

  if (!presetSyncPayloadIsSevenBit(payload, payloadLength)) {
    presetSyncSendNack(transactionId, message, PRESET_SYNC_ERROR_BAD_LENGTH);
    return true;
  }
  if (major != PRESET_SYNC_MAJOR) {
    presetSyncSendNack(transactionId, message, PRESET_SYNC_ERROR_UNSUPPORTED_PROTOCOL);
    return true;
  }
  // An app has the sound engine's memory and saving is stopped.
  if (appRunning() && message != PRESET_SYNC_MSG_HELLO_REQ) {
    if (message != PRESET_SYNC_MSG_ACK && message != PRESET_SYNC_MSG_NACK) {
      presetSyncSendNack(transactionId, message, PRESET_SYNC_ERROR_BUSY);
    }
    return true;
  }

  switch (message) {
#if HEXBOARD_ENABLE_SAMPLER
    case 0x36:
      handleCompactSamplerRequest(transactionId, payload, payloadLength);
      break;
#endif
    case PRESET_SYNC_MSG_HELLO_REQ:
      presetSyncHandleHello(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_MENU_WHERE_REQ: {
      // Answers only: it changes nothing and shows no transfer screen.
      MenuWhere::Report report;
      MenuWhere::read(report);
      std::vector<uint8_t> response(MenuWhere::kBytes);
      response.resize(MenuWhere::encode(report, response.data()));
      presetSyncSendFrame(PRESET_SYNC_MSG_MENU_WHERE_RESP, transactionId, response);
      break;
    }
    case PRESET_SYNC_MSG_FIRMWARE_VERSION_REQ: {
      // Also answers only. Firmware 2.0.0 and earlier sends "unknown message".
      if (payloadLength != 0) {
        presetSyncSendNack(transactionId, message, PRESET_SYNC_ERROR_BAD_LENGTH);
        break;
      }
      const std::vector<uint8_t> response(HEXBOARD_FIRMWARE_VERSION,
                                          HEXBOARD_FIRMWARE_VERSION + sizeof(HEXBOARD_FIRMWARE_VERSION) - 1);
      presetSyncSendFrame(PRESET_SYNC_MSG_FIRMWARE_VERSION_RESP, transactionId, response);
      break;
    }
    case PRESET_SYNC_MSG_OBJECT_LIST_REQ:
      presetSyncHandleObjectList(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_READ_REQ:
      notePresetSyncTransferActivity(message);
      presetSyncHandleReadRequest(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_WRITE_BEGIN:
      notePresetSyncTransferActivity(message);
      presetSyncHandleWriteBegin(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_DATA_CHUNK:
      notePresetSyncTransferActivity(message);
      presetSyncHandleDataChunk(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_TRANSFER_END:
      notePresetSyncTransferActivity(message);
      presetSyncHandleTransferEnd(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_WRITE_COMMIT:
      notePresetSyncTransferActivity(message);
      presetSyncHandleWriteCommit(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_TRANSFER_ABORT:
      notePresetSyncTransferActivity(message);
      presetSyncHandleTransferAbort(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_DELETE_REQ:
      presetSyncHandleDelete(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_SYNTH_PARAM_SET:
      presetSyncHandleSynthParamSet(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT:
      presetSyncHandleSynthWavetableSelect(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_ACK:
      if (presetSyncReadTransfer.active || presetSyncWriteTransfer.active) {
        notePresetSyncTransferActivity(message);
      }
      presetSyncHandleAck(transactionId, payload, payloadLength);
      break;
    case PRESET_SYNC_MSG_NACK:
      if (presetSyncReadTransfer.active || presetSyncWriteTransfer.active) {
        notePresetSyncTransferActivity(message);
      }
      presetSyncHandleNack(transactionId, payload, payloadLength);
      break;
    default:
      presetSyncSendNack(transactionId, message, PRESET_SYNC_ERROR_UNKNOWN_MESSAGE);
      break;
  }
  return true;
}
