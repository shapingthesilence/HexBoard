#include "AppStore.h"

#if !__has_include(<BuiltinApps.h>)
#error "Build HexBoard with make, not the Arduino IDE. See Building The Firmware in README.md."
#endif
#include <BuiltinApps.h>
#include "../FirmwareModule.h"
#include "../menu/AppsMenu.h"
#include "../storage/PresetSync.h"
#include "../storage/Settings.h"
#include "../storage/SynthPresetStorage.h"

// The linker makes the region at least kPcmBytes.
static_assert(LARGEST_BUILTIN_APP_BYTES <= APP_MAX_BYTES, "A built-in app does not fit the engine region");

namespace {
constexpr char APP_FOLDER[] = "/apps";
constexpr char APP_SUFFIX[] = ".hbapp";
constexpr size_t APP_ID_BYTES = AppImage::kObjectIdBytes;
constexpr size_t APP_FILE_NAME_LENGTH = APP_ID_BYTES * 2 + sizeof(APP_SUFFIX) - 1;
constexpr size_t APP_PATH_BYTES = sizeof(APP_FOLDER) + APP_FILE_NAME_LENGTH + 1;

void appPath(const uint8_t* objectId, char (&path)[APP_PATH_BYTES]) {
  size_t at = snprintf(path, sizeof(path), "%s/", APP_FOLDER);
  for (size_t i = 0; i < APP_ID_BYTES; ++i) at += snprintf(path + at, sizeof(path) - at, "%02x", objectId[i]);
  snprintf(path + at, sizeof(path) - at, "%s", APP_SUFFIX);
}

bool parseAppFileName(const char* name, uint8_t* objectId) {
  if (!name || strlen(name) != APP_FILE_NAME_LENGTH || strcmp(name + APP_ID_BYTES * 2, APP_SUFFIX) != 0) return false;
  for (size_t i = 0; i < APP_ID_BYTES * 2; ++i) {
    const char c = name[i];
    const int digit = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
    if (digit < 0) return false;
    objectId[i / 2] = static_cast<uint8_t>(objectId[i / 2] << 4 | digit);
  }
  return true;
}

// Only for an app whose state says its header is right.
uint32_t imageBytes(const AppRecord& app) { return CompactSampler::u32(app.identity + AppImage::kImageBytesOffset); }

void describe(const uint8_t* header, uint32_t bytes, const uint8_t* objectId, AppRecord& app) {
  AppImage::Info info;
  const AppImage::Error error = AppImage::checkHeader(header, bytes, APP_MAX_BYTES, info);
  const bool sameId = memcmp(objectId, header + AppImage::kObjectIdOffset, APP_ID_BYTES) == 0;
  const uint32_t made = CompactSampler::u16(header + 4) << 16 | CompactSampler::u16(header + 6);
  constexpr uint32_t ours = HB_APP_ABI_MAJOR << 16 | HB_APP_ABI_MINOR;
  app.state = error == AppImage::Error::None && info.imageBytes == bytes && sameId ? AppState::Ready
    : error != AppImage::Error::Version || made == ours ? AppState::Damaged
    : made > ours ? AppState::NeedsNewerFirmware : AppState::NeedsUpdate;
  app.synth = info.synth != 0 && app.state == AppState::Ready;

  memcpy(app.identity, header, sizeof(app.identity));
  memcpy(app.identity + AppImage::kObjectIdOffset, objectId, APP_ID_BYTES);
  char* name = reinterpret_cast<char*>(app.identity + AppImage::kNameOffset);
  name[AppImage::kNameBytes - 1] = 0;
  const char* c = name;
  while (*c >= ' ' && *c <= '~') ++c;
  if (*c || c == name) snprintf(name, AppImage::kNameBytes, "Unknown app");
}

void describeFile(File& file, const uint8_t* objectId, AppRecord& app) {
  uint8_t header[AppImage::kHeaderBytes] = {};
  file.read(header, sizeof(header));
  const uint32_t bytes = file.size();
  const bool isNew = bytes == CompactSampler::u32(header + AppImage::kImageBytesOffset) + 1;
  describe(header, bytes - isNew, objectId, app);
  if (isNew && app.state == AppState::Ready) app.state = AppState::New;
}

const BuiltinApp* builtinApp(const uint8_t* objectId) {
  for (uint8_t i = 0; i < BUILTIN_APP_COUNT; ++i) {
    if (memcmp(builtinApps[i].image + AppImage::kObjectIdOffset, objectId, APP_ID_BYTES) == 0) return &builtinApps[i];
  }
  return nullptr;
}

void describeBuiltin(const BuiltinApp& builtin, AppRecord& app) {
  describe(builtin.image, builtin.bytes, builtin.image + AppImage::kObjectIdOffset, app);
}
}  // namespace

void visitApps(AppVisitor visit, void* context) {
  AppRecord app;
  for (uint8_t i = 0; i < BUILTIN_APP_COUNT; ++i) {
    describeBuiltin(builtinApps[i], app);
    if (!visit(context, BUILTIN_APP_HANDLE + i, app)) return;
  }
  if (!fileSystemExists) return;
  Dir directory = LittleFS.openDir(APP_FOLDER);
  uint8_t objectId[APP_ID_BYTES];
  for (uint16_t handle = 0; directory.next();) {
    if (!parseAppFileName(directory.fileName().c_str(), objectId)) continue;
    File file = directory.openFile("r");
    describeFile(file, objectId, app);
    file.close();
    if (!visit(context, handle++, app)) return;
  }
}

bool findApp(uint16_t handle, AppRecord& app) {
  struct Search { uint16_t handle; AppRecord& app; bool found; } search = { handle, app, false };
  visitApps([](void* context, uint16_t at, const AppRecord& candidate) {
    Search& wanted = *static_cast<Search*>(context);
    if (at != wanted.handle) return true;
    wanted.app = candidate;
    wanted.found = true;
    return false;
  }, &search);
  return search.found;
}

bool isBuiltinApp(const uint8_t* objectId) { return builtinApp(objectId); }

bool openApp(const uint8_t* objectId, AppSource& source) {
  if (const BuiltinApp* builtin = builtinApp(objectId)) {
    source.image = builtin->image;
    source.bytes = builtin->bytes;
    describeBuiltin(*builtin, source.app);
    return true;
  }
  char path[APP_PATH_BYTES];
  appPath(objectId, path);
  if (fileSystemExists) source.file = LittleFS.open(path, "r");
  if (!source.file) return false;
  source.bytes = source.file.size();
  describeFile(source.file, objectId, source.app);
  return source.file.seek(0);
}

uint8_t installApp(const char* stagedPath) {
  File file = LittleFS.open(stagedPath, "r");
  uint8_t objectId[APP_ID_BYTES];
  if (!file || !file.seek(AppImage::kObjectIdOffset) || file.read(objectId, APP_ID_BYTES) != APP_ID_BYTES || !file.seek(0)) {
    return PRESET_SYNC_ERROR_VALIDATION_FAILED;
  }
  AppRecord app;
  describeFile(file, objectId, app);
  file.close();
  if (app.state == AppState::NeedsNewerFirmware || app.state == AppState::NeedsUpdate) return PRESET_SYNC_ERROR_SCHEMA_MISMATCH;
  if (app.state != AppState::Ready) return PRESET_SYNC_ERROR_VALIDATION_FAILED;
  if (isBuiltinApp(objectId)) return PRESET_SYNC_ERROR_WRITE_PROTECTED;

  // Mark it New before it becomes an app, so it never appears without the mark.
  uint8_t buffer[128] = {};
  file = LittleFS.open(stagedPath, "a");
  if (file) file.write(buffer, 1);
  file.close();
  file = LittleFS.open(stagedPath, "r");
  uint32_t remaining = imageBytes(app);
  if (!file || file.size() != remaining + 1) return PRESET_SYNC_ERROR_STORAGE_FULL;

  // What was stored, not what was received: the checksum of the file's code.
  uint32_t crc = crc32Begin();
  file.seek(AppImage::kHeaderBytes);
  for (remaining -= AppImage::kHeaderBytes; remaining;) {
    const size_t count = file.read(buffer, std::min<uint32_t>(sizeof(buffer), remaining));
    if (!count) break;
    crc = crc32Update(crc, buffer, count);
    remaining -= count;
  }
  file.close();
  if (crc32Finish(crc) != CompactSampler::u32(app.identity + AppImage::kImageCrcOffset)) return PRESET_SYNC_ERROR_BAD_CRC;

  char path[APP_PATH_BYTES];
  appPath(objectId, path);
  if (!LittleFS.exists(path) && findApp(INSTALLED_APP_MAX_COUNT - 1, app)) return PRESET_SYNC_ERROR_STORAGE_FULL;
  if (!LittleFS.exists(APP_FOLDER) && !LittleFS.mkdir(APP_FOLDER)) return PRESET_SYNC_ERROR_STORAGE_FULL;
  if (!LittleFS.rename(stagedPath, path)) return PRESET_SYNC_ERROR_STORAGE_FULL;
  requestAppsMenuRebuild();
  return 0;
}

bool removeInstalledApp(const uint8_t* objectId) {
  char path[APP_PATH_BYTES];
  appPath(objectId, path);
  beginFlashSafeWrite();
  const bool removed = LittleFS.remove(path);
  endFlashSafeWrite();
  requestAppsMenuRebuild();
  return removed;
}

void acceptInstalledApp(const AppRecord& app) {
  char path[APP_PATH_BYTES];
  appPath(app.objectId(), path);
  beginFlashSafeWrite();
  File file = LittleFS.open(path, "r+");
  if (file) file.truncate(imageBytes(app));
  file.close();
  endFlashSafeWrite();
  requestAppsMenuRebuild();
}
