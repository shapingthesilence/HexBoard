#pragma once

// Runs engine/AppStore.cpp on a computer, on the real LittleFS source over a
// simulated flash chip whose power can fail at any erase or program.
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#include <vector>
#include "lfs.h"

using String = std::string;

class File {
 public:
  File() = default;
  explicit File(const char* path, int flags);
  explicit operator bool() const { return static_cast<bool>(file); }
  size_t read(uint8_t* bytes, size_t count);
  size_t write(const uint8_t* bytes, size_t count);
  bool seek(uint32_t at);
  size_t size() const;
  bool truncate(uint32_t size);
  void close();

 private:
  std::shared_ptr<lfs_file_t> file;
};

class Dir {
 public:
  explicit Dir(const char* path);
  bool next();
  String fileName() const { return info.name; }
  File openFile(const char*) const { return File((folder + "/" + info.name).c_str(), LFS_O_RDONLY); }

 private:
  std::string folder;
  std::shared_ptr<lfs_dir_t> directory;
  lfs_info info = {};
};

struct FileSystem {
  File open(const char* path, const char* mode);
  Dir openDir(const char* path) { return Dir(path); }
  bool exists(const char* path);
  bool mkdir(const char* path);
  bool rename(const char* from, const char* to);
  bool remove(const char* path);
};
extern FileSystem LittleFS;

struct BuiltinApp { const uint8_t* image; uint32_t bytes; };
constexpr uint32_t LARGEST_BUILTIN_APP_BYTES = 400;
constexpr uint8_t BUILTIN_APP_COUNT = 1;
extern const BuiltinApp builtinApps[BUILTIN_APP_COUNT + 1];

constexpr uint8_t PRESET_SYNC_ERROR_BAD_CRC = 0x06;
constexpr uint8_t PRESET_SYNC_ERROR_STORAGE_FULL = 0x09;
constexpr uint8_t PRESET_SYNC_ERROR_WRITE_PROTECTED = 0x0A;
constexpr uint8_t PRESET_SYNC_ERROR_SCHEMA_MISMATCH = 0x0C;
constexpr uint8_t PRESET_SYNC_ERROR_VALIDATION_FAILED = 0x0D;
constexpr bool fileSystemExists = true;
constexpr size_t REGION_BYTES = 81920;
inline void beginFlashSafeWrite() {}
inline void endFlashSafeWrite() {}
inline void requestAppsMenuRebuild() {}
