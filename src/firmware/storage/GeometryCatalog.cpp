// The tunings, layouts and scales saved on the board: each tuning is one .hgb file
// that also holds its layouts, scales, colors and button maps.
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

namespace {

bool readGeometryObjectBody(const GeometryObjectIndexEntry& entry, std::vector<uint8_t>& body) {
  body.clear();
  if (!fileSystemExists || !entry.valid || entry.bodyLength == 0 || entry.bodyLength > GEOMETRY_OBJECT_MAX_RAW_BYTES) {
    return false;
  }
  File f = LittleFS.open(entry.storagePath, "r");
  if (!f || !f.seek(entry.storageOffset)) {
    if (f) {
      f.close();
    }
    return false;
  }
  body.assign(entry.bodyLength, 0);
  size_t bytesRead = f.read(body.data(), body.size());
  f.close();
  if (bytesRead != body.size()) {
    body.clear();
    return false;
  }
  return true;
}

bool readGeometryText(File& file,
                      uint8_t storedLength,
                      char* destination,
                      size_t destinationLength) {
  if (destinationLength == 0) {
    return false;
  }
  destination[0] = '\0';
  size_t copyLength = std::min<size_t>(storedLength, destinationLength - 1);
  if (copyLength > 0
      && file.read(reinterpret_cast<uint8_t*>(destination), copyLength) != copyLength) {
    return false;
  }
  destination[copyLength] = '\0';
  size_t skippedLength = storedLength - copyLength;
  return skippedLength == 0 || file.seek(file.position() + skippedLength);
}

void clearGeometryCatalogState() {
  geometryBundles.clear();
  geometryCatalogObjectCount = 0;
}

bool pathHasGeometryBundleExtension(const char* path) {
  if (!path) return false;
  size_t length = strlen(path);
  size_t extensionLength = strlen(GEOMETRY_BUNDLE_FILE_EXTENSION);
  return length >= extensionLength
         && strcmp(path + length - extensionLength, GEOMETRY_BUNDLE_FILE_EXTENSION) == 0;
}

bool geometryObjectIdIsEmpty(const uint8_t* objectId) {
  for (size_t i = 0; i < GEOMETRY_OBJECT_ID_LENGTH; ++i) {
    if (objectId[i] != 0) return false;
  }
  return true;
}

bool geometryBundleStoragePath(const uint8_t* tuningObjectId, char* output, size_t outputLength) {
  if (!tuningObjectId || !output || outputLength < 48) return false;
  size_t cursor = snprintf(output, outputLength, "%s/", GEOMETRY_STORAGE_ROOT);
  constexpr char HEX_DIGITS[] = "0123456789ABCDEF";
  for (size_t i = 0; i < GEOMETRY_OBJECT_ID_LENGTH; ++i) {
    output[cursor++] = HEX_DIGITS[tuningObjectId[i] >> 4];
    output[cursor++] = HEX_DIGITS[tuningObjectId[i] & 0x0F];
  }
  snprintf(output + cursor, outputLength - cursor, "%s", GEOMETRY_BUNDLE_FILE_EXTENSION);
  return true;
}

// Reading past a record keeps the file streaming; a seek makes LittleFS
// refill its cache for every record, which dominated the startup scan.
bool skipGeometryBytes(File& file, uint32_t length) {
  uint8_t discard[256];
  while (length > 0) {
    const size_t chunk = std::min<size_t>(sizeof(discard), length);
    if (file.read(discard, chunk) != chunk) return false;
    length -= chunk;
  }
  return true;
}

bool readGeometryRecordMetadata(File& file,
                                const char* storagePath,
                                GeometryObjectIndexEntry& object) {
  object = {};
  object.valid = 1;
  object.recordOffset = file.position();
  snprintf(object.storagePath, sizeof(object.storagePath), "%s", storagePath);
  uint8_t fixedHeader[20] = {};
  if (file.read(fixedHeader, sizeof(fixedHeader)) != sizeof(fixedHeader)) return false;
  object.objectType = fixedHeader[0];
  object.schemaMajor = fixedHeader[1];
  object.schemaMinor = fixedHeader[2];
  memcpy(object.objectId, fixedHeader + 4, sizeof(object.objectId));
  if (!isPresetSyncGeometryObjectType(object.objectType)) return false;
  uint8_t nameLength = 0;
  uint8_t folderLength = 0;
  if (file.read(&nameLength, 1) != 1
      || !readGeometryText(file, nameLength, object.name, sizeof(object.name))
      || file.read(&folderLength, 1) != 1
      || !readGeometryText(file, folderLength, object.folderPath, sizeof(object.folderPath))) return false;
  uint8_t lengthBytes[4] = {};
  if (file.read(lengthBytes, sizeof(lengthBytes)) != sizeof(lengthBytes)) return false;
  object.bodyLength = static_cast<uint32_t>(lengthBytes[0])
                      | (static_cast<uint32_t>(lengthBytes[1]) << 8)
                      | (static_cast<uint32_t>(lengthBytes[2]) << 16)
                      | (static_cast<uint32_t>(lengthBytes[3]) << 24);
  object.storageOffset = file.position();
  if (object.bodyLength == 0 || object.bodyLength > GEOMETRY_OBJECT_MAX_RAW_BYTES
      || object.storageOffset + object.bodyLength > file.size()
      || !skipGeometryBytes(file, object.bodyLength)) return false;
  object.recordLength = file.position() - object.recordOffset;
  return true;
}

bool geometryBundleHeaderValid(const GeometryObjectFileHeader& header) {
  return strncmp(header.magic, "HGB", 3) == 0
         && header.version == GEOMETRY_OBJECT_FILE_VERSION
         && header.count > 0
         && header.count <= GEOMETRY_BUNDLE_RECORD_MAX_COUNT;
}

bool validateGeometryBundleFile(const char* path,
                                GeometryBundleIndexEntry& bundle,
                                bool logFailure,
                                bool validateObjectBodies) {
  bundle = {};
  File file = LittleFS.open(path, "r");
  if (!file || file.size() < sizeof(GeometryObjectFileHeader)
      || file.size() > GEOMETRY_BUNDLE_MAX_RAW_BYTES) {
    if (file) file.close();
    if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": size.");
    return false;
  }
  GeometryObjectFileHeader header = {};
  if (file.read(reinterpret_cast<uint8_t*>(&header), sizeof(header)) != sizeof(header)
      || !geometryBundleHeaderValid(header)) {
    file.close();
    if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": header.");
    return false;
  }
  bundle.catalogOrder = header.catalogOrder;
  uint32_t crc = crc32Begin();
  // Core 0 only. Reads of this size go straight to flash instead of through
  // the LittleFS cache, which shortens the startup library scan.
  static uint8_t buffer[1024];
  while (file.available() > 0) {
    size_t chunk = std::min<size_t>(sizeof(buffer), file.available());
    if (file.read(buffer, chunk) != chunk) {
      file.close();
      return false;
    }
    crc = crc32Update(crc, buffer, chunk);
  }
  if (crc32Finish(crc) != header.crc32 || !file.seek(sizeof(header))) {
    file.close();
    if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": CRC.");
    return false;
  }
  uint8_t tuningCount = 0;
  uint8_t colorMapCount = 0;
  uint16_t layoutCount = 0;
  uint16_t scaleCount = 0;
  uint8_t rootTuningObjectId[GEOMETRY_OBJECT_ID_LENGTH] = {};
  std::vector<std::array<uint8_t, GEOMETRY_OBJECT_ID_LENGTH>> objectIds;
  objectIds.reserve(header.count);
  for (uint16_t index = 0; index < header.count; ++index) {
    GeometryObjectIndexEntry metadata;
    if (!readGeometryRecordMetadata(file, path, metadata)
        || geometryObjectIdIsEmpty(metadata.objectId)
        || (index == 0 && metadata.objectType != PRESET_SYNC_OBJECT_TYPE_USER_TUNING)) {
      file.close();
      if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": record envelope.");
      return false;
    }
    if (metadata.objectType == PRESET_SYNC_OBJECT_TYPE_USER_TUNING) {
      ++tuningCount;
      memcpy(rootTuningObjectId, metadata.objectId, GEOMETRY_OBJECT_ID_LENGTH);
      memcpy(bundle.tuningObjectId, metadata.objectId, GEOMETRY_OBJECT_ID_LENGTH);
      snprintf(bundle.tuningName, sizeof(bundle.tuningName), "%s", metadata.name);
      snprintf(bundle.folderPath, sizeof(bundle.folderPath), "%s", metadata.folderPath);
    }
    for (const auto& objectId : objectIds) {
      if (memcmp(objectId.data(), metadata.objectId, GEOMETRY_OBJECT_ID_LENGTH) == 0) {
        file.close();
        if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": duplicate object id.");
        return false;
      }
    }
    std::array<uint8_t, GEOMETRY_OBJECT_ID_LENGTH> objectId = {};
    memcpy(objectId.data(), metadata.objectId, GEOMETRY_OBJECT_ID_LENGTH);
    objectIds.push_back(objectId);
    uint8_t tuningReferenceTag = 0;
    switch (metadata.objectType) {
      case PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT:
        tuningReferenceTag = PRESET_SYNC_TLV_LAYOUT_TUNING_REF;
        ++layoutCount;
        break;
      case PRESET_SYNC_OBJECT_TYPE_USER_SCALE:
        tuningReferenceTag = PRESET_SYNC_TLV_USER_SCALE_TUNING_REF;
        ++scaleCount;
        break;
      case PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP:
        tuningReferenceTag = PRESET_SYNC_TLV_SCALE_COLOR_TUNING_REF;
        ++colorMapCount;
        break;
      case PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP:
        tuningReferenceTag = PRESET_SYNC_TLV_BUTTON_MAP_TUNING_REF;
        break;
      default:
        break;
    }
    if (validateObjectBodies) {
      GeometryObjectSlot parsed;
      if (!geometryObjectForMetadata(metadata, parsed)) {
        file.close();
        if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": object body.");
        return false;
      }
      if (metadata.objectType == PRESET_SYNC_OBJECT_TYPE_USER_TUNING
          && !geometryObjectRuntimeTuningSupported(parsed)) {
        file.close();
        if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": unsupported tuning.");
        return false;
      }
      if (tuningReferenceTag != 0
          && !geometryObjectReferencesObjectId(parsed,
                                               tuningReferenceTag,
                                               PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
                                               rootTuningObjectId)) {
        file.close();
        if (logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": foreign tuning reference.");
        return false;
      }
    }
  }
  bool valid = tuningCount == 1
               && colorMapCount <= 1
               && layoutCount >= 1
               && layoutCount <= GEOMETRY_LAYOUT_SCALE_MAX_COUNT
               && scaleCount >= 1
               && scaleCount <= GEOMETRY_LAYOUT_SCALE_MAX_COUNT
               && file.position() == file.size();
  file.close();
  if (!valid && logFailure) sendToLog("Invalid geometry bundle file " + std::string(path) + ": bundle structure.");
  if (valid) bundle.recordCount = header.count;
  return valid;
}

bool geometryBundleIndexLess(const GeometryBundleIndexEntry& left,
                             const GeometryBundleIndexEntry& right) {
  const bool leftOrdered = left.catalogOrder != GEOMETRY_CATALOG_ORDER_UNSORTED;
  const bool rightOrdered = right.catalogOrder != GEOMETRY_CATALOG_ORDER_UNSORTED;
  if (leftOrdered != rightOrdered) return leftOrdered;
  if (leftOrdered && left.catalogOrder != right.catalogOrder) {
    return left.catalogOrder < right.catalogOrder;
  }
  int folderComparison = strcasecmp(left.folderPath, right.folderPath);
  if (folderComparison != 0) return folderComparison < 0;
  int nameComparison = strcasecmp(left.tuningName, right.tuningName);
  if (nameComparison != 0) return nameComparison < 0;
  return memcmp(left.tuningObjectId,
                right.tuningObjectId,
                GEOMETRY_OBJECT_ID_LENGTH) < 0;
}

void sortGeometryBundlesAndAssignHandles() {
  std::sort(geometryBundles.begin(), geometryBundles.end(), geometryBundleIndexLess);
  uint16_t firstHandle = 0;
  for (GeometryBundleIndexEntry& bundle : geometryBundles) {
    bundle.firstHandle = firstHandle;
    firstHandle += bundle.recordCount;
  }
}

bool applyGeometryOrderBytes(const uint8_t* data,
                             size_t length,
                             bool requireCompleteCatalog,
                             bool applyOrder = true) {
  if (!data || length < sizeof(GeometryOrderFileHeader)) return false;
  GeometryOrderFileHeader header = {};
  memcpy(&header, data, sizeof(header));
  size_t bodyLength = static_cast<size_t>(header.count) * GEOMETRY_OBJECT_ID_LENGTH;
  if (strncmp(header.magic, "HGO", 3) != 0
      || header.version != GEOMETRY_ORDER_FILE_VERSION
      || header.count > GEOMETRY_BUNDLE_MAX_COUNT
      || length != sizeof(header) + bodyLength
      || header.crc32 != crc32(data + sizeof(header), bodyLength)
      || (requireCompleteCatalog && header.count != geometryBundles.size())) {
    return false;
  }

  for (uint8_t left = 0; left < header.count; ++left) {
    const uint8_t* leftId = data + sizeof(header) + left * GEOMETRY_OBJECT_ID_LENGTH;
    for (uint8_t right = left + 1; right < header.count; ++right) {
      const uint8_t* rightId = data + sizeof(header) + right * GEOMETRY_OBJECT_ID_LENGTH;
      if (memcmp(leftId, rightId, GEOMETRY_OBJECT_ID_LENGTH) == 0) return false;
    }
    const GeometryBundleIndexEntry* bundle = nullptr;
    if (requireCompleteCatalog && !geometryBundleForTuningObjectId(leftId, bundle)) return false;
  }

  if (!applyOrder) return true;

  for (GeometryBundleIndexEntry& bundle : geometryBundles) {
    bundle.catalogOrder = GEOMETRY_CATALOG_ORDER_UNSORTED;
  }
  for (uint8_t order = 0; order < header.count; ++order) {
    const uint8_t* objectId = data + sizeof(header) + order * GEOMETRY_OBJECT_ID_LENGTH;
    for (GeometryBundleIndexEntry& bundle : geometryBundles) {
      if (memcmp(bundle.tuningObjectId, objectId, GEOMETRY_OBJECT_ID_LENGTH) == 0) {
        bundle.catalogOrder = order;
        break;
      }
    }
  }
  sortGeometryBundlesAndAssignHandles();
  return true;
}

bool loadGeometryCatalogOrder() {
  File file = LittleFS.open(GEOMETRY_ORDER_FILE_PATH, "r");
  if (!file || file.size() < sizeof(GeometryOrderFileHeader)
      || file.size() > PRESET_SYNC_MAX_GEOMETRY_ORDER_BYTES) {
    if (file) file.close();
    return false;
  }
  std::vector<uint8_t> raw(file.size(), 0);
  bool read = file.read(raw.data(), raw.size()) == raw.size();
  file.close();
  return read && applyGeometryOrderBytes(raw.data(), raw.size(), false);
}

} // namespace

bool isPresetSyncGeometryObjectType(uint8_t objectType) {
  switch (objectType) {
    case PRESET_SYNC_OBJECT_TYPE_USER_TUNING:
    case PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT:
    case PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP:
    case PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP:
    case PRESET_SYNC_OBJECT_TYPE_USER_SCALE:
      return true;
    default:
      return false;
  }
}

bool isPresetSyncSupportedObjectType(uint8_t objectType) {
  return objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET
         || objectType == PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE
         || isPresetSyncGeometryObjectType(objectType);
}

bool beginGeometryCatalogRead(GeometryCatalogReader& reader) {
  endGeometryCatalogRead(reader);
  if (!fileSystemExists || geometryCatalogObjectCount == 0) {
    return false;
  }
  reader.count = geometryCatalogObjectCount;
  reader.nextHandle = 0;
  reader.nextBundleIndex = 0;
  return true;
}

bool beginGeometryBundleRead(const GeometryBundleIndexEntry& bundle,
                             GeometryCatalogReader& reader) {
  endGeometryCatalogRead(reader);
  if (!fileSystemExists || bundle.recordCount == 0
      || !geometryBundleStoragePath(bundle.tuningObjectId,
                                    reader.storagePath,
                                    sizeof(reader.storagePath))) {
    return false;
  }
  reader.file = LittleFS.open(reader.storagePath, "r");
  GeometryObjectFileHeader header = {};
  if (!reader.file
      || reader.file.read(reinterpret_cast<uint8_t*>(&header), sizeof(header)) != sizeof(header)
      || !geometryBundleHeaderValid(header)
      || header.count != bundle.recordCount) {
    endGeometryCatalogRead(reader);
    return false;
  }
  reader.nextHandle = bundle.firstHandle;
  reader.count = bundle.firstHandle + bundle.recordCount;
  reader.bundleRecordsRemaining = bundle.recordCount;
  reader.nextBundleIndex = geometryBundles.size();
  return true;
}

bool readNextGeometryObjectMetadata(GeometryCatalogReader& reader,
                                    uint16_t& handle,
                                    GeometryObjectIndexEntry& object) {
  if (reader.nextHandle >= reader.count) {
    return false;
  }
  while (!reader.file || reader.bundleRecordsRemaining == 0) {
    if (reader.file) reader.file.close();
    if (reader.nextBundleIndex >= geometryBundles.size()) {
      return false;
    }
    const GeometryBundleIndexEntry& bundle = geometryBundles[reader.nextBundleIndex++];
    if (!geometryBundleStoragePath(bundle.tuningObjectId,
                                   reader.storagePath,
                                   sizeof(reader.storagePath))) {
      return false;
    }
    reader.file = LittleFS.open(reader.storagePath, "r");
    GeometryObjectFileHeader header = {};
    if (!reader.file
        || reader.file.read(reinterpret_cast<uint8_t*>(&header), sizeof(header)) != sizeof(header)
        || !geometryBundleHeaderValid(header)
        || header.count != bundle.recordCount) {
      if (reader.file) reader.file.close();
      return false;
    }
    reader.bundleRecordsRemaining = bundle.recordCount;
  }
  if (!readGeometryRecordMetadata(reader.file, reader.storagePath, object)) return false;
  --reader.bundleRecordsRemaining;
  handle = reader.nextHandle++;
  return true;
}

void endGeometryCatalogRead(GeometryCatalogReader& reader) {
  if (reader.file) {
    reader.file.close();
  }
  reader.nextHandle = 0;
  reader.count = 0;
  reader.bundleRecordsRemaining = 0;
  reader.nextBundleIndex = 0;
  reader.storagePath[0] = '\0';
}

bool geometryObjectMetadataForHandle(uint16_t wantedHandle, GeometryObjectIndexEntry& object) {
  if (wantedHandle >= geometryCatalogObjectCount) {
    return false;
  }
  for (const GeometryBundleIndexEntry& bundle : geometryBundles) {
    uint32_t bundleEnd = static_cast<uint32_t>(bundle.firstHandle) + bundle.recordCount;
    if (wantedHandle < bundle.firstHandle || wantedHandle >= bundleEnd) {
      continue;
    }
    char path[GEOMETRY_STORAGE_PATH_LENGTH] = {};
    if (!geometryBundleStoragePath(bundle.tuningObjectId, path, sizeof(path))) return false;
    File file = LittleFS.open(path, "r");
    GeometryObjectFileHeader header = {};
    if (!file
        || file.read(reinterpret_cast<uint8_t*>(&header), sizeof(header)) != sizeof(header)
        || !geometryBundleHeaderValid(header)
        || header.count != bundle.recordCount) {
      if (file) file.close();
      return false;
    }
    uint16_t localHandle = wantedHandle - bundle.firstHandle;
    for (uint16_t index = 0; index <= localHandle; ++index) {
      if (!readGeometryRecordMetadata(file, path, object)) {
        file.close();
        return false;
      }
    }
    file.close();
    return true;
  }
  return false;
}

bool geometryBundleForTuningHandle(uint16_t tuningHandle,
                                   const GeometryBundleIndexEntry*& bundle) {
  for (const GeometryBundleIndexEntry& candidate : geometryBundles) {
    if (candidate.firstHandle == tuningHandle) {
      bundle = &candidate;
      return true;
    }
  }
  bundle = nullptr;
  return false;
}

bool geometryBundleForTuningObjectId(const uint8_t* tuningObjectId,
                                     const GeometryBundleIndexEntry*& bundle) {
  if (tuningObjectId) {
    for (const GeometryBundleIndexEntry& candidate : geometryBundles) {
      if (memcmp(candidate.tuningObjectId,
                 tuningObjectId,
                 GEOMETRY_OBJECT_ID_LENGTH) == 0) {
        bundle = &candidate;
        return true;
      }
    }
  }
  bundle = nullptr;
  return false;
}

bool geometryBundleFileInfoForTuningHandle(uint16_t tuningHandle,
                                           char* path,
                                           size_t pathLength,
                                           uint32_t& fileLength,
                                           uint32_t& fileCrc32) {
  const GeometryBundleIndexEntry* bundle = nullptr;
  if (!path || pathLength == 0
      || !geometryBundleForTuningHandle(tuningHandle, bundle)
      || !geometryBundleStoragePath(bundle->tuningObjectId, path, pathLength)) {
    return false;
  }

  File file = LittleFS.open(path, "r");
  if (!file || file.size() < sizeof(GeometryObjectFileHeader)
      || file.size() > GEOMETRY_BUNDLE_MAX_RAW_BYTES) {
    if (file) file.close();
    return false;
  }
  fileLength = file.size();
  uint32_t crc = crc32Begin();
  uint8_t buffer[128] = {};
  while (file.available() > 0) {
    size_t length = std::min<size_t>(sizeof(buffer), file.available());
    if (file.read(buffer, length) != length) {
      file.close();
      return false;
    }
    crc = crc32Update(crc, buffer, length);
  }
  file.close();
  fileCrc32 = crc32Finish(crc);
  return true;
}

bool parseGeometryObjectBody(std::vector<uint8_t> body, GeometryObjectSlot& object, std::string& error) {
  if (body.size() < 8 || body[0] != 'H' || body[1] != 'B' || body[2] != 'S' || body[3] != '1') {
    error = "bad object magic";
    return false;
  }
  if (!isPresetSyncGeometryObjectType(body[4])) {
    error = "not geometry object";
    return false;
  }
  if (body[5] != GEOMETRY_OBJECT_SCHEMA_VERSION) {
    error = "unsupported geometry object schema";
    return false;
  }

  GeometryObjectSlot parsed = {};
  parsed.valid = 1;
  parsed.objectType = body[4];
  parsed.schemaMajor = body[5];
  parsed.schemaMinor = body[6];

  bool sawName = false;
  bool sawObjectId = false;
  size_t cursor = 8;
  while (cursor < body.size()) {
    if (cursor + 3 > body.size()) {
      error = "truncated TLV header";
      return false;
    }
    uint8_t tag = body[cursor++];
    uint16_t length = static_cast<uint16_t>(body[cursor]) | (static_cast<uint16_t>(body[cursor + 1]) << 8);
    cursor += 2;
    if (cursor + length > body.size()) {
      error = "truncated TLV value";
      return false;
    }
    const uint8_t* value = body.data() + cursor;
    switch (tag) {
      case PRESET_SYNC_TLV_NAME:
        copyPresetSyncText(parsed.name, sizeof(parsed.name), value, length);
        sawName = parsed.name[0] != '\0';
        break;
      case PRESET_SYNC_TLV_OBJECT_ID:
        if (length != sizeof(parsed.objectId)) {
          error = "bad object id length";
          return false;
        }
        memcpy(parsed.objectId, value, sizeof(parsed.objectId));
        sawObjectId = true;
        break;
      case PRESET_SYNC_TLV_FOLDER_PATH:
        copyPresetSyncText(parsed.folderPath, sizeof(parsed.folderPath), value, length);
        break;
      default:
        break;
    }
    cursor += length;
  }

  if (!sawName || !sawObjectId) {
    error = "missing required geometry TLV";
    return false;
  }
  parsed.body = std::move(body);
  object = std::move(parsed);
  return true;
}

void load_geometry_objects() {
  clearGeometryCatalogState();
  if (!fileSystemExists) {
    reportStorageHealthIssue(GEOMETRY_STORAGE_ROOT, "filesystem unavailable");
    sendToLog("File system not available. Using empty geometry catalog.");
    return;
  }
  if (!LittleFS.exists(GEOMETRY_STORAGE_ROOT)) {
    reportStorageHealthIssue(GEOMETRY_STORAGE_ROOT, "missing");
    sendToLog("Geometry bundle directory not found. Starting with an empty geometry library.");
    return;
  }
  // List names without opening each entry; validation opens the file once.
  Dir directory = LittleFS.openDir(GEOMETRY_STORAGE_ROOT);
  while (directory.next()) {
    char path[GEOMETRY_STORAGE_PATH_LENGTH] = {};
    snprintf(path, sizeof(path), "%s/%s", GEOMETRY_STORAGE_ROOT, directory.fileName().c_str());
    if (!directory.isFile() || !pathHasGeometryBundleExtension(path)) continue;
    GeometryBundleIndexEntry bundle = {};
    if (!validateGeometryBundleFile(path, bundle, true, false)) {
      reportStorageHealthIssue(path, "invalid bundle");
      continue;
    }
    char canonicalPath[GEOMETRY_STORAGE_PATH_LENGTH] = {};
    if (!geometryBundleStoragePath(bundle.tuningObjectId, canonicalPath, sizeof(canonicalPath))
        || strcmp(path, canonicalPath) != 0) {
      reportStorageHealthIssue(path, "filename mismatch");
      sendToLog("Warning: Geometry bundle filename does not match its tuning object id: " + std::string(path));
      continue;
    }
    if (geometryBundles.size() >= GEOMETRY_BUNDLE_MAX_COUNT
        || geometryCatalogObjectCount + bundle.recordCount > GEOMETRY_OBJECT_MAX_COUNT) {
      reportStorageHealthIssue(GEOMETRY_STORAGE_ROOT, "capacity exceeded");
      sendToLog("Warning: Geometry library exceeds its bundle or record limit.");
      break;
    }
    geometryBundles.push_back(bundle);
    geometryCatalogObjectCount += bundle.recordCount;
  }
  if (!loadGeometryCatalogOrder()) sortGeometryBundlesAndAssignHandles();
  sendToLog("Geometry bundles loaded successfully (" + std::to_string(geometryBundles.size()) + " bundles, "
            + std::to_string(geometryCatalogObjectCount) + " objects).");
}

bool installGeometryBundleFile(const char* stagedPath) {
  if (!fileSystemExists || !stagedPath || !stagedPath[0]) return false;
  GeometryBundleIndexEntry bundle = {};
  if (!validateGeometryBundleFile(stagedPath, bundle, true, true)) return false;
  char destination[GEOMETRY_STORAGE_PATH_LENGTH] = {};
  if (!geometryBundleStoragePath(bundle.tuningObjectId, destination, sizeof(destination))) return false;
  bool replacing = LittleFS.exists(destination);
  if (!replacing && geometryBundleCount() >= GEOMETRY_BUNDLE_MAX_COUNT) {
    sendToLog("Geometry bundle library is full.");
    return false;
  }
  if (!LittleFS.exists(GEOMETRY_STORAGE_ROOT) && !LittleFS.mkdir(GEOMETRY_STORAGE_ROOT)) {
    sendToLog("Error: Unable to create /geometry.");
    return false;
  }
  if (!LittleFS.rename(stagedPath, destination)) {
    sendToLog("Error: Unable to atomically install geometry bundle " + std::string(destination) + ".");
    return false;
  }
  load_geometry_objects();
  return findGeometryObjectByTypeAndObjectId(PRESET_SYNC_OBJECT_TYPE_USER_TUNING,
                                             bundle.tuningObjectId) >= 0;
}

bool saveGeometryCatalogOrder(const std::vector<uint8_t>& raw) {
  if (!fileSystemExists
      || !applyGeometryOrderBytes(raw.data(), raw.size(), true, false)) {
    return false;
  }

  File existing = LittleFS.open(GEOMETRY_ORDER_FILE_PATH, "r");
  if (existing && existing.size() == raw.size()) {
    std::vector<uint8_t> existingRaw(raw.size(), 0);
    bool unchanged = existing.read(existingRaw.data(), existingRaw.size()) == existingRaw.size()
                     && existingRaw == raw;
    existing.close();
    if (unchanged) return applyGeometryOrderBytes(raw.data(), raw.size(), true);
  } else if (existing) {
    existing.close();
  }

  LittleFS.remove(GEOMETRY_ORDER_TEMP_FILE_PATH);
  File output = LittleFS.open(GEOMETRY_ORDER_TEMP_FILE_PATH, "w");
  bool written = output && output.write(raw.data(), raw.size()) == raw.size();
  if (output) output.close();
  if (!written || !LittleFS.rename(GEOMETRY_ORDER_TEMP_FILE_PATH, GEOMETRY_ORDER_FILE_PATH)) {
    LittleFS.remove(GEOMETRY_ORDER_TEMP_FILE_PATH);
    return false;
  }
  return applyGeometryOrderBytes(raw.data(), raw.size(), true);
}

int findGeometryObjectByTypeAndObjectId(uint8_t objectType, const uint8_t* objectId) {
  GeometryCatalogReader reader;
  if (!beginGeometryCatalogRead(reader)) {
    return -1;
  }
  uint16_t handle = 0;
  GeometryObjectIndexEntry object;
  while (readNextGeometryObjectMetadata(reader, handle, object)) {
    if (object.objectType == objectType
        && memcmp(object.objectId, objectId, GEOMETRY_OBJECT_ID_LENGTH) == 0) {
      endGeometryCatalogRead(reader);
      return static_cast<int>(handle);
    }
  }
  endGeometryCatalogRead(reader);
  return -1;
}

size_t geometryBundleCount() {
  return geometryBundles.size();
}

bool deleteGeometryObjectFromCatalog(uint16_t handle) {
  GeometryObjectIndexEntry object;
  if (!geometryObjectMetadataForHandle(handle, object)
      || object.objectType != PRESET_SYNC_OBJECT_TYPE_USER_TUNING) {
    sendToLog("Geometry delete rejected: delete the bundle tuning root.");
    return false;
  }
  beginFlashSafeWrite();
  bool removed = LittleFS.remove(object.storagePath);
  endFlashSafeWrite();
  if (removed) load_geometry_objects();
  return removed;
}

bool geometryObjectForHandle(uint16_t handle, GeometryObjectSlot& object) {
  if (isBuiltinGeometryHandle(handle)) {
    return buildBuiltinGeometryObject(handle, object);
  }
  GeometryObjectIndexEntry entry;
  if (!geometryObjectMetadataForHandle(handle, entry)) {
    return false;
  }
  return geometryObjectForMetadata(entry, object);
}

bool geometryObjectForMetadata(const GeometryObjectIndexEntry& entry, GeometryObjectSlot& object) {
  std::vector<uint8_t> body;
  if (!readGeometryObjectBody(entry, body)) {
    return false;
  }
  GeometryObjectSlot parsed;
  std::string parseError;
  if (!parseGeometryObjectBody(std::move(body), parsed, parseError)
      || parsed.objectType != entry.objectType
      || parsed.schemaMajor != entry.schemaMajor
      || parsed.schemaMinor != entry.schemaMinor
      || memcmp(parsed.objectId, entry.objectId, sizeof(entry.objectId)) != 0) {
    reportStorageHealthIssue(entry.storagePath, "invalid object body");
    sendToLog("Geometry object read rejected: " + parseError);
    return false;
  }
  object = std::move(parsed);
  return true;
}

bool geometryFallbackRequired() {
  return geometryBundleCount() == 0;
}

bool geometryObjectReferencesObjectId(const GeometryObjectSlot& object, uint8_t tag, uint8_t objectType, const uint8_t* objectId) {
  const uint8_t* value = nullptr;
  uint16_t length = 0;
  if (!object.valid || !objectId || !presetSyncFindTlv(object.body, tag, value, length) || length < 19) {
    return false;
  }
  return value[0] == objectType && memcmp(value + 3, objectId, GEOMETRY_OBJECT_ID_LENGTH) == 0;
}

int findFirstGeometryObjectReferencing(uint8_t objectType, uint8_t referenceTag, uint8_t referenceObjectType, const uint8_t* referenceObjectId) {
  if (geometryFallbackRequired()) {
    for (size_t i = 0; i < builtinGeometryObjectCount(); ++i) {
      BuiltinGeometryMetadata metadata;
      GeometryObjectSlot object;
      if (builtinGeometryMetadataByOrdinal(i, metadata)
          && metadata.objectType == objectType
          && buildBuiltinGeometryObject(metadata.handle, object)
          && geometryObjectReferencesObjectId(object, referenceTag, referenceObjectType, referenceObjectId)) {
        return metadata.handle;
      }
    }
  }

  const GeometryBundleIndexEntry* bundle = nullptr;
  if (referenceObjectType == PRESET_SYNC_OBJECT_TYPE_USER_TUNING) {
    geometryBundleForTuningObjectId(referenceObjectId, bundle);
  } else if (userGeometryRuntime.tuningObjectSelected) {
    geometryBundleForTuningObjectId(userGeometryRuntime.tuningObjectId, bundle);
  }
  if (bundle) {
    GeometryCatalogReader reader;
    if (!beginGeometryBundleRead(*bundle, reader)) return -1;
    uint16_t handle = 0;
    GeometryObjectIndexEntry object;
    while (readNextGeometryObjectMetadata(reader, handle, object)) {
      GeometryObjectSlot fullObject;
      if (object.objectType == objectType
          && geometryObjectForMetadata(object, fullObject)
          && geometryObjectReferencesObjectId(fullObject,
                                              referenceTag,
                                              referenceObjectType,
                                              referenceObjectId)) {
        endGeometryCatalogRead(reader);
        return static_cast<int>(handle);
      }
    }
    endGeometryCatalogRead(reader);
    return -1;
  }

  GeometryCatalogReader reader;
  if (beginGeometryCatalogRead(reader)) {
    uint16_t handle = 0;
    GeometryObjectIndexEntry object;
    while (readNextGeometryObjectMetadata(reader, handle, object)) {
      GeometryObjectSlot fullObject;
      if (object.objectType == objectType
          && geometryObjectForMetadata(object, fullObject)
          && geometryObjectReferencesObjectId(fullObject, referenceTag, referenceObjectType, referenceObjectId)) {
        endGeometryCatalogRead(reader);
        return static_cast<int>(handle);
      }
    }
    endGeometryCatalogRead(reader);
  }
  return -1;
}
