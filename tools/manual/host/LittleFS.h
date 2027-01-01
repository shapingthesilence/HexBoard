#pragma once
#include <map>
#include <memory>
#include <string>
#include <vector>
#include "Arduino.h"

// The board's storage, held in memory: the simulator starts with the factory
// library (simulator.cpp fills it in) and forgets every change when it ends.
namespace fs {
enum SeekMode { SeekSet = 0, SeekCur = 1, SeekEnd = 2 };
using SimulatedFiles = std::map<std::string, std::shared_ptr<std::vector<uint8_t>>>;
SimulatedFiles& simulatedFiles();
std::map<std::string, bool>& simulatedFolders();

class File : public Stream {
public:
  using Print::write;
  File() = default;
  File(std::string path, std::shared_ptr<std::vector<uint8_t>> data, bool writable, bool folder = false)
    : path_(std::move(path)), data_(std::move(data)), writable_(writable), folder_(folder) {}
  explicit operator bool() const { return folder_ || data_ != nullptr; }
  size_t write(uint8_t value) override { return write(&value, 1); }
  size_t write(const uint8_t* data, size_t size) override {
    if (!data_ || !writable_) return 0;
    if (at_ + size > data_->size()) data_->resize(at_ + size);
    std::memcpy(data_->data() + at_, data, size);
    at_ += size;
    return size;
  }
  int available() override { return data_ && at_ < data_->size() ? static_cast<int>(data_->size() - at_) : 0; }
  int read() override { return available() ? (*data_)[at_++] : -1; }
  int peek() override { return available() ? (*data_)[at_] : -1; }
  size_t read(uint8_t* out, size_t size) {
    const size_t count = std::min(size, static_cast<size_t>(available()));
    if (count) std::memcpy(out, data_->data() + at_, count);
    at_ += count;
    return count;
  }
  size_t readBytes(char* out, size_t size) { return read(reinterpret_cast<uint8_t*>(out), size); }
  size_t readBytes(uint8_t* out, size_t size) { return read(out, size); }
  bool seek(uint32_t position, SeekMode mode = SeekSet) {
    if (!data_) return false;
    const size_t target = mode == SeekSet ? position : mode == SeekCur ? at_ + position : data_->size() + position;
    if (target > data_->size()) return false;
    at_ = target;
    return true;
  }
  size_t position() const { return at_; }
  size_t size() const { return data_ ? data_->size() : 0; }
  bool truncate(uint32_t size) { if (!data_ || !writable_) return false; data_->resize(size); at_ = std::min(at_, data_->size()); return true; }
  void close() { data_.reset(); folder_ = false; }
  void flush() override {}
  const char* name() const { const auto slash = path_.rfind('/'); return path_.c_str() + (slash == std::string::npos ? 0 : slash + 1); }
  const char* fullName() const { return path_.c_str(); }
  bool isDirectory() const { return folder_; }
  bool isFile() const { return !folder_ && data_ != nullptr; }
private:
  std::string path_;
  std::shared_ptr<std::vector<uint8_t>> data_;
  size_t at_ = 0;
  bool writable_ = false, folder_ = false;
};

class Dir {
public:
  Dir() = default;
  explicit Dir(std::vector<std::pair<std::string, bool>> entries, std::string base) : entries_(std::move(entries)), base_(std::move(base)) {}
  bool next() { return ++at_ < static_cast<int>(entries_.size()); }
  bool rewind() { at_ = -1; return true; }
  String fileName() const { return valid() ? String(entries_[at_].first) : String(); }
  size_t fileSize() const;
  bool isDirectory() const { return valid() && entries_[at_].second; }
  bool isFile() const { return valid() && !entries_[at_].second; }
  File openFile(const char* mode);
private:
  bool valid() const { return at_ >= 0 && at_ < static_cast<int>(entries_.size()); }
  std::vector<std::pair<std::string, bool>> entries_;
  std::string base_;
  int at_ = -1;
};

struct FSInfo { size_t totalBytes = 8 * 1024 * 1024, usedBytes = 0, blockSize = 4096, pageSize = 256, maxOpenFiles = 16, maxPathLength = 255; };
struct LittleFSConfig { explicit LittleFSConfig(bool = true) {} void setAutoFormat(bool) {} };

class FS {
public:
  bool begin() { return true; }
  void end() {}
  bool setConfig(const LittleFSConfig&) { return true; }
  bool format() { return false; }
  bool info(FSInfo& info);
  File open(const char* path, const char* mode = "r");
  File open(const String& path, const char* mode = "r") { return open(path.c_str(), mode); }
  bool exists(const char* path);
  bool exists(const String& path) { return exists(path.c_str()); }
  bool remove(const char* path);
  bool remove(const String& path) { return remove(path.c_str()); }
  bool rename(const char* from, const char* to);
  bool mkdir(const char* path);
  bool rmdir(const char* path);
  Dir openDir(const char* path);
  Dir openDir(const String& path) { return openDir(path.c_str()); }
};
}  // namespace fs

using fs::Dir;
using fs::File;
using fs::FSInfo;
using fs::LittleFSConfig;
using fs::SeekCur;
using fs::SeekEnd;
using fs::SeekSet;
extern fs::FS LittleFS;
