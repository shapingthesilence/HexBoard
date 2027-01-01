#pragma once

#include "../FirmwareModule.h"
#include "PersistentDataModels.h"
#include "PresetSyncPacking.h"
#include "SynthPresetCatalog.h"
#include "../synth/SynthDefaults.h"

constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER = 0x0E;
constexpr uint32_t PRESET_SYNC_CAP_COMPACT_SAMPLER = 1u << 24;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_APP = 0x0F;

constexpr uint8_t PRESET_SYNC_FAMILY = 0x10;
constexpr uint8_t PRESET_SYNC_MAJOR = 1;
constexpr uint8_t PRESET_SYNC_MINOR = 0;
constexpr uint16_t PRESET_SYNC_NEW_OBJECT_HANDLE = 0x3FFF;
constexpr uint16_t PRESET_SYNC_CURRENT_SYNTH_PRESET_HANDLE = PRESET_SYNC_NEW_OBJECT_HANDLE;
constexpr uint16_t PRESET_SYNC_RAW_CHUNK_SIZE = 64;
constexpr size_t PRESET_SYNC_MAX_SYNTH_PRESET_BYTES = 2048;
constexpr size_t PRESET_SYNC_MAX_SYNTH_WAVETABLE_BYTES = SYNTH_WAVETABLE_MIP_SAMPLE_BYTES + 1024;
constexpr size_t PRESET_SYNC_MAX_RAW_OBJECT_BYTES = GEOMETRY_BUNDLE_MAX_RAW_BYTES;
constexpr size_t PRESET_SYNC_MAX_GEOMETRY_ORDER_BYTES =
  sizeof(GeometryOrderFileHeader) + GEOMETRY_BUNDLE_MAX_COUNT * GEOMETRY_OBJECT_ID_LENGTH;
constexpr size_t PRESET_SYNC_WAVETABLE_SAMPLE_TLV_CHUNK_BYTES = 32768;
constexpr char PRESET_SYNC_WRITE_RAW_TEMP_FILE_PATH[] = "/ps_raw.tmp";
constexpr char PRESET_SYNC_WAVETABLE_SAMPLE_TEMP_FILE_PATH[] = "/ps_wt.tmp";
constexpr size_t PRESET_SYNC_TEMP_FILE_PATH_LENGTH = 24;

constexpr uint8_t PRESET_SYNC_MSG_HELLO_REQ = 0x01;
constexpr uint8_t PRESET_SYNC_MSG_HELLO_RESP = 0x02;
constexpr uint8_t PRESET_SYNC_MSG_ACK = 0x06;
constexpr uint8_t PRESET_SYNC_MSG_NACK = 0x07;
constexpr uint8_t PRESET_SYNC_MSG_OBJECT_LIST_REQ = 0x20;
constexpr uint8_t PRESET_SYNC_MSG_OBJECT_LIST_RESP = 0x21;
constexpr uint8_t PRESET_SYNC_MSG_READ_REQ = 0x22;
constexpr uint8_t PRESET_SYNC_MSG_READ_BEGIN = 0x23;
constexpr uint8_t PRESET_SYNC_MSG_WRITE_BEGIN = 0x24;
constexpr uint8_t PRESET_SYNC_MSG_DATA_CHUNK = 0x25;
constexpr uint8_t PRESET_SYNC_MSG_TRANSFER_END = 0x26;
constexpr uint8_t PRESET_SYNC_MSG_WRITE_COMMIT = 0x27;
constexpr uint8_t PRESET_SYNC_MSG_TRANSFER_ABORT = 0x28;
constexpr uint8_t PRESET_SYNC_MSG_DELETE_REQ = 0x29;
constexpr uint8_t PRESET_SYNC_MSG_SYNTH_PARAM_SET = 0x2A;
constexpr uint8_t PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT = 0x2B;
// Where the on-device menu is, for HexBoard Sync's Manual (menu/MenuWhere.h).
constexpr uint8_t PRESET_SYNC_MSG_MENU_WHERE_REQ = 0x5A;
constexpr uint8_t PRESET_SYNC_MSG_MENU_WHERE_RESP = 0x5B;
// The same request as HexBoard Advanced: the firmware version, as text.
constexpr uint8_t PRESET_SYNC_MSG_FIRMWARE_VERSION_REQ = 0x60;
constexpr uint8_t PRESET_SYNC_MSG_FIRMWARE_VERSION_RESP = 0x61;

constexpr uint8_t PRESET_SYNC_SYNTH_WAVETABLE_SELECTOR_CATALOG = 0x00;
constexpr uint8_t PRESET_SYNC_SYNTH_WAVETABLE_SELECTOR_BUILTIN = 0x01;

constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_ALL = 0x00;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_USER_TUNING = 0x03;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT = 0x04;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP = 0x05;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP = 0x06;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET = 0x07;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_USER_SCALE = 0x0A;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE = 0x0B;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE = 0x0C;
constexpr uint8_t PRESET_SYNC_OBJECT_TYPE_GEOMETRY_ORDER = 0x0D;

constexpr uint8_t PRESET_SYNC_TLV_NAME = 0x01;
constexpr uint8_t PRESET_SYNC_TLV_OBJECT_ID = 0x02;
constexpr uint8_t PRESET_SYNC_TLV_SOURCE = 0x03;
constexpr uint8_t PRESET_SYNC_TLV_FOLDER_PATH = 0x06;
constexpr uint8_t PRESET_SYNC_TLV_SYNTH_SCHEMA_VERSION = 0x20;
constexpr uint8_t PRESET_SYNC_TLV_SYNTH_VALUES = 0x21;
constexpr uint8_t PRESET_SYNC_TLV_FAVORITE = 0x23;
constexpr uint8_t PRESET_SYNC_TLV_SYNTH_WAVETABLE_NAME = 0x26;
constexpr uint8_t PRESET_SYNC_TLV_SYNTH_WAVETABLE_FOLDER_PATH = 0x27;
// Present only on sampler presets: the Classic sampler instrument name, and
// which amp envelope stages replace the instrument's own (SAMPLER_ENVELOPE_*).
constexpr uint8_t PRESET_SYNC_TLV_SYNTH_SAMPLER_NAME = 0x28;
constexpr uint8_t PRESET_SYNC_TLV_SYNTH_SAMPLER_ENVELOPE_OVERRIDE = 0x29;
constexpr uint8_t PRESET_SYNC_TLV_WAVETABLE_FRAME_COUNT = 0x30;
constexpr uint8_t PRESET_SYNC_TLV_WAVETABLE_SAMPLE_COUNT = 0x31;
constexpr uint8_t PRESET_SYNC_TLV_WAVETABLE_SAMPLES = 0x32;
constexpr uint8_t PRESET_SYNC_TLV_WAVETABLE_MIP_LEVELS = 0x33;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_KIND = 0x20;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_EDO_DIVISIONS = 0x21;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_REFERENCE_DEGREE = 0x22;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_DEFAULT_KEY_DEGREE = 0x23;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_REFERENCE_MIDI_NOTE = 0x24;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_RATIO_TABLE = 0x27;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_KEY_LABELS = 0x28;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_PERIOD_CENTS_FLOAT32 = 0x29;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_STEP_CENTS_FLOAT32 = 0x2A;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_REFERENCE_HZ_FLOAT32 = 0x2B;
constexpr uint8_t PRESET_SYNC_TLV_TUNING_CENTS_TABLE_FLOAT32 = 0x2C;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_KIND = 0x20;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_TUNING_REF = 0x21;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_CENTER_BUTTON = 0x22;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_ACROSS_STEPS = 0x23;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_DOWN_LEFT_STEPS = 0x24;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_DEVICE_ROTATION = 0x27;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_ROTATION = 0x28;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_MIRROR_FLAGS = 0x29;
constexpr uint8_t PRESET_SYNC_TLV_LAYOUT_CENTER_STEPS_FROM_C = 0x2A;
constexpr uint8_t PRESET_SYNC_TLV_SCALE_COLOR_TUNING_REF = 0x20;
constexpr uint8_t PRESET_SYNC_TLV_SCALE_COLOR_CYCLE_LENGTH = 0x21;
constexpr uint8_t PRESET_SYNC_TLV_SCALE_COLOR_DEFAULT_COLOR_MODE = 0x22;
constexpr uint8_t PRESET_SYNC_TLV_SCALE_COLOR_DEGREE_COLORS = 0x23;
constexpr uint8_t PRESET_SYNC_TLV_USER_SCALE_TUNING_REF = 0x20;
constexpr uint8_t PRESET_SYNC_TLV_USER_SCALE_CYCLE_LENGTH = 0x21;
constexpr uint8_t PRESET_SYNC_TLV_USER_SCALE_ROOT_DEGREE = 0x22;
constexpr uint8_t PRESET_SYNC_TLV_USER_SCALE_PATTERN_STEPS = 0x23;
constexpr uint8_t PRESET_SYNC_TLV_USER_SCALE_INCLUDED_DEGREES = 0x24;
constexpr uint8_t PRESET_SYNC_TLV_BUTTON_MAP_TUNING_REF = 0x20;
constexpr uint8_t PRESET_SYNC_TLV_BUTTON_MAP_LAYOUT_REF = 0x21;
constexpr uint8_t PRESET_SYNC_TLV_BUTTON_MAP_RECORD_FORMAT = 0x22;
constexpr uint8_t PRESET_SYNC_TLV_BUTTON_MAP_RECORDS = 0x23;
constexpr uint8_t PRESET_SYNC_TLV_BUTTON_MAP_ACTIONS = 0x24;

constexpr uint8_t PRESET_SYNC_USER_TUNING_KIND_EDO = 1;
constexpr uint8_t PRESET_SYNC_USER_TUNING_KIND_CENTS_LIST = 2;
constexpr uint8_t PRESET_SYNC_USER_TUNING_KIND_RATIO_LIST = 3;
constexpr uint8_t PRESET_SYNC_USER_TUNING_KIND_EQUAL_STEP = 4;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_ROLE_UNUSED = 0;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_ROLE_NOTE = 1;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_ROLE_COMMAND = 2;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_COLOR_NONE = 0;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_RECORD_SIZE = 13;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_RECORD_FORMAT_FIXED = 1;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_RECORD_FORMAT_FIELD_MASKED = 2;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_FIELD_ROLE = 1u << 0;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_FIELD_PITCH = 1u << 1;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_FIELD_COLOR = 1u << 2;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_FIELD_ACTION = 1u << 3;
constexpr uint8_t PRESET_SYNC_BUTTON_OUTPUT_TUNED = 0;
constexpr uint8_t PRESET_SYNC_BUTTON_OUTPUT_DIRECT_MIDI = 1;
constexpr uint8_t PRESET_SYNC_BUTTON_OUTPUT_CHORD = 2;
constexpr uint8_t PRESET_SYNC_BUTTON_ACTION_CHORD = 1;
constexpr uint8_t PRESET_SYNC_CHORD_PITCH_TUNING_STEPS = 0;
constexpr uint8_t PRESET_SYNC_CHORD_PITCH_MIDI_SEMITONES = 1;
constexpr uint8_t PRESET_SYNC_BUTTON_MAP_FIELD_MASKED_RECORD_SIZE = 17;
constexpr uint8_t PRESET_SYNC_MAX_CHORD_ACTIONS = 16;
constexpr uint8_t PRESET_SYNC_MAX_CHORD_TONES = 4;

constexpr uint8_t PRESET_SYNC_WRITE_APPLY_TO_RUNTIME = 0x01;
constexpr uint8_t PRESET_SYNC_WRITE_SAVE_TO_FLASH = 0x02;
constexpr uint8_t PRESET_SYNC_WRITE_DRY_RUN = 0x08;

constexpr uint8_t PRESET_SYNC_RECORD_VALID = 0x01;
constexpr uint8_t PRESET_SYNC_RECORD_READ_ONLY = 0x02;

constexpr uint32_t PRESET_SYNC_CAP_SYNTH_PRESET = 1u << 1;
constexpr uint32_t PRESET_SYNC_CAP_USER_TUNING = 1u << 2;
constexpr uint32_t PRESET_SYNC_CAP_USER_LAYOUT = 1u << 3;
constexpr uint32_t PRESET_SYNC_CAP_USER_SCALE = 1u << 4;
constexpr uint32_t PRESET_SYNC_CAP_SCALE_COLOR_MAP = 1u << 5;
constexpr uint32_t PRESET_SYNC_CAP_EXPLICIT_BUTTON_MAP = 1u << 6;
constexpr uint32_t PRESET_SYNC_CAP_DRY_RUN = 1u << 8;
constexpr uint32_t PRESET_SYNC_CAP_DELETE_USER_OBJECT = 1u << 9;
constexpr uint32_t PRESET_SYNC_CAP_FACTORY_GEOMETRY = 1u << 10;
constexpr uint32_t PRESET_SYNC_CAP_SYNTH_WAVETABLE = 1u << 11;
constexpr uint32_t PRESET_SYNC_CAP_LIVE_SYNTH_PARAM = 1u << 12;
constexpr uint32_t PRESET_SYNC_CAP_CENTS_TABLE_RUNTIME_TUNING = 1u << 13;
constexpr uint32_t PRESET_SYNC_CAP_GEOMETRY_BUNDLE_FILES = 1u << 14;
constexpr uint32_t PRESET_SYNC_CAP_SCOPED_GEOMETRY_LIST = 1u << 16;
constexpr uint32_t PRESET_SYNC_CAP_LIVE_SYNTH_WAVETABLE_SELECT = 1u << 15;

constexpr uint8_t PRESET_SYNC_ERROR_UNSUPPORTED_PROTOCOL = 0x01;
constexpr uint8_t PRESET_SYNC_ERROR_UNKNOWN_MESSAGE = 0x02;
constexpr uint8_t PRESET_SYNC_ERROR_BAD_LENGTH = 0x03;
constexpr uint8_t PRESET_SYNC_ERROR_BAD_OBJECT_TYPE = 0x04;
constexpr uint8_t PRESET_SYNC_ERROR_BAD_CHECKSUM = 0x05;
constexpr uint8_t PRESET_SYNC_ERROR_BAD_CRC = 0x06;
constexpr uint8_t PRESET_SYNC_ERROR_UNEXPECTED_CHUNK = 0x07;
constexpr uint8_t PRESET_SYNC_ERROR_BUSY = 0x08;
constexpr uint8_t PRESET_SYNC_ERROR_STORAGE_FULL = 0x09;
constexpr uint8_t PRESET_SYNC_ERROR_WRITE_PROTECTED = 0x0A;
constexpr uint8_t PRESET_SYNC_ERROR_OBJECT_MISSING = 0x0B;
constexpr uint8_t PRESET_SYNC_ERROR_SCHEMA_MISMATCH = 0x0C;
constexpr uint8_t PRESET_SYNC_ERROR_VALIDATION_FAILED = 0x0D;

struct PresetSyncWriteTransfer {
  bool active = false;
  bool ended = false;
  uint8_t objectType = 0;
  uint16_t handle = PRESET_SYNC_NEW_OBJECT_HANDLE;
  uint16_t transferId = 0;
  uint8_t schemaMajor = 0;
  uint8_t schemaMinor = 0;
  uint32_t rawByteLength = 0;
  uint32_t objectCrc32 = 0;
  uint16_t rawChunkSize = 0;
  uint8_t writeFlags = 0;
  uint32_t receivedBytes = 0;
  uint32_t expectedChunkIndex = 0;
  uint32_t receivedCrc32 = 0xFFFFFFFFu;
  bool streamRawToFile = false;
  bool flashSafeMuteActive = false;
  char streamRawPath[PRESET_SYNC_TEMP_FILE_PATH_LENGTH] = {};
  std::vector<uint8_t> rawData;
};

struct PresetSyncReadTransfer {
  bool active = false;
  bool endSent = false;
  bool streamSynthWavetableSamples = false;
  bool streamRawFile = false;
  uint8_t objectType = 0;
  uint16_t handle = PRESET_SYNC_NEW_OBJECT_HANDLE;
  uint16_t transactionId = 0;
  uint16_t transferId = 0;
  uint8_t schemaMajor = 0;
  uint8_t schemaMinor = 0;
  uint32_t rawByteLength = 0;
  uint32_t objectCrc32 = 0;
  uint32_t sentBytes = 0;
  uint32_t nextChunkIndex = 0;
  char streamSamplePath[SYNTH_WAVETABLE_SAMPLE_PATH_LENGTH] = {};
  size_t streamSampleLength = 0;
  // With streamRawFile: rawData is sent first, then the file from rawFileOffset.
  uint32_t rawFileOffset = 0;
  std::vector<uint8_t> rawData;
};

struct ParsedSynthWavetableObject {
  uint8_t objectId[SYNTH_WAVETABLE_OBJECT_ID_LENGTH] = {};
  char name[SYNTH_WAVETABLE_NAME_LENGTH] = {};
  char folderPath[SYNTH_WAVETABLE_FOLDER_LENGTH] = {};
  const uint8_t* samples = nullptr;
  size_t sampleLength = 0;
  std::vector<uint8_t> sampleBytes;
  uint8_t mipLevelCount = 1;
  bool sawObjectId = false;
  bool sawSamples = false;
};

extern PresetSyncWriteTransfer presetSyncWriteTransfer;
extern PresetSyncReadTransfer presetSyncReadTransfer;
extern uint16_t presetSyncNextTransferId;

size_t boundedCStringLength(const char* text, size_t maxLength);
uint16_t presetSyncDecodeU14(const uint8_t* bytes);
uint32_t presetSyncDecodeU21(const uint8_t* bytes);
uint32_t presetSyncDecodeU28(const uint8_t* bytes);
uint32_t presetSyncDecodeU35ToU32(const uint8_t* bytes);
uint16_t presetSyncReadU16LE(const uint8_t* bytes);
int16_t presetSyncReadI16LE(const uint8_t* bytes);
uint32_t presetSyncReadU32LE(const uint8_t* bytes);
int32_t presetSyncReadI32LE(const uint8_t* bytes);
float presetSyncReadFloat32LE(const uint8_t* bytes);
void presetSyncAppendU14(std::vector<uint8_t>& output, uint16_t value);
void presetSyncAppendU21(std::vector<uint8_t>& output, uint32_t value);
void presetSyncAppendU28(std::vector<uint8_t>& output, uint32_t value);
void presetSyncAppendU35FromU32(std::vector<uint8_t>& output, uint32_t value);
bool presetSyncPayloadIsSevenBit(const uint8_t* payload, size_t length);
void presetSyncSendFrame(uint8_t message, uint16_t transactionId, const std::vector<uint8_t>& payload);
void presetSyncSendAck(uint16_t transactionId, uint8_t ackedMessage, uint32_t nextChunkIndex = 0, uint8_t detail = 0);
void presetSyncSendNack(uint16_t transactionId, uint8_t failedMessage, uint8_t errorCode, uint32_t expectedChunkIndex = 0, uint8_t detail = 0);
void presetSyncCancelReadTransfer();
void presetSyncCancelWriteTransfer();
void presetSyncCloseReadFile();
void presetSyncCloseWriteTempFile();
uint8_t presetSyncChunkChecksum(const uint8_t* data, size_t length);
void presetSyncAppendTlv(std::vector<uint8_t>& body, uint8_t tag, const uint8_t* value, uint16_t length);
void presetSyncAppendTextTlv(std::vector<uint8_t>& body, uint8_t tag, const char* text, size_t maxLength);
void copyPresetSyncText(char* destination, size_t destinationLength, const uint8_t* source, size_t sourceLength);
bool presetSyncFindTlv(const std::vector<uint8_t>& body,
                       uint8_t wantedTag,
                       const uint8_t*& value,
                       uint16_t& length);
bool presetSyncFindTlvU8(const std::vector<uint8_t>& body,
                         uint8_t tag,
                         uint8_t& result);
bool presetSyncFindTlvU16LE(const std::vector<uint8_t>& body,
                            uint8_t tag,
                            uint16_t& result);
bool presetSyncFindTlvI16LE(const std::vector<uint8_t>& body,
                            uint8_t tag,
                            int16_t& result);
bool presetSyncFindTlvI32LE(const std::vector<uint8_t>& body,
                            uint8_t tag,
                            int32_t& result);
bool presetSyncFindTlvFloat32LE(const std::vector<uint8_t>& body,
                                uint8_t tag,
                                float& result);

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
void clearUserGeometryRuntimeSelection();
bool applyGeometryObjectToRuntime(const GeometryObjectSlot& object);
bool geometryObjectReferencesObjectId(const GeometryObjectSlot& object, uint8_t tag, uint8_t objectType, const uint8_t* objectId);
bool geometryObjectRuntimeTuningSupported(const GeometryObjectSlot& object);
bool installGeometryBundleFile(const char* stagedPath);
bool saveGeometryCatalogOrder(const std::vector<uint8_t>& raw);
bool geometryFallbackRequired();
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
bool loadUserGeometryBundleFromTuningSlot(uint16_t tuningIndex);
std::vector<uint8_t> buildSynthPresetObjectBody(const SynthPresetSlot& preset);
bool parseSynthPresetObjectBody(const std::vector<uint8_t>& body, SynthPresetSlot& preset, std::string& error);
bool parseSynthWavetableObjectBody(const std::vector<uint8_t>& body, ParsedSynthWavetableObject& wavetable, std::string& error);
bool parseSynthWavetableObjectFile(const char* bodyPath,
                                   ParsedSynthWavetableObject& wavetable,
                                   const char* sampleOutputPath,
                                   std::string& error);
std::vector<uint8_t> buildSynthWavetableObjectPrefix(const SynthWavetableSlot& wavetable, size_t sampleLength);
void applyParsedSynthWavetableToRuntime(const SynthWavetableSlot& wavetable, const uint8_t* samples, size_t sampleLength);
bool applyParsedSynthWavetableFileToRuntime(const SynthWavetableSlot& wavetable, const char* samplePath, size_t sampleLength);
bool saveParsedSynthWavetable(const ParsedSynthWavetableObject& wavetable);
bool saveParsedSynthWavetableSampleFile(const ParsedSynthWavetableObject& wavetable, const char* samplePath);
bool updateSynthWavetableMetadata(uint16_t handle, const ParsedSynthWavetableObject& parsed);
size_t presetSyncMaxRawObjectBytesForType(uint8_t objectType);
int chooseSynthPresetWriteSlot(uint16_t handle, const SynthPresetSlot& preset);
void applySynthPresetRuntimeOnly(const SynthPresetSlot& preset);
// Stores an uploaded sampler sound object; returns 0 or a PRESET_SYNC_ERROR.
uint8_t storeSamplerSoundObjectFile(const char* path, uint16_t handle, uint8_t writeFlags);
uint8_t presetSyncStoreError(SynthPresetStoreResult result);
void presetSyncHandleSynthParamSet(uint16_t transactionId, const uint8_t* payload, size_t payloadLength);
void presetSyncHandleSynthWavetableSelect(uint16_t transactionId, const uint8_t* payload, size_t payloadLength);
bool processPresetSyncSysEx(const uint8_t* data, const unsigned int len);

void presetSyncAppendAscii(std::vector<uint8_t>& output, const char* text, size_t maxLength);
