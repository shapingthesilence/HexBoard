#include "AppStore.h"

#include <functional>
#include <map>

// ---- Flash -------------------------------------------------------------------
namespace {
constexpr uint32_t BLOCK = 4096, PAGE = 256;
std::vector<uint8_t> flash;
uint64_t bytesRead = 0;
int writes = 0;        // erases and programs so far
int failAt = -1;       // power fails during this one
bool powered = true;
bool partly = false;   // the failing one does part of its work
lfs_t fs;

struct PowerCut {};
bool lastWrite() {
  if (writes++ == failAt) powered = false;
  return !powered;
}
int flashRead(const lfs_config*, lfs_block_t block, lfs_off_t at, void* out, lfs_size_t size) {
  memcpy(out, &flash[block * BLOCK + at], size);
  bytesRead += size;
  return 0;
}
int flashProgram(const lfs_config*, lfs_block_t block, lfs_off_t at, const void* in, lfs_size_t size) {
  const bool last = lastWrite();  // Leaves part of the page.
  for (uint32_t i = 0; i < (last ? size / 3 * partly : size); ++i) flash[block * BLOCK + at + i] &= static_cast<const uint8_t*>(in)[i];
  if (last) throw PowerCut();
  return 0;
}
int flashErase(const lfs_config*, lfs_block_t block) {
  const bool last = lastWrite();
  std::fill_n(flash.begin() + block * BLOCK, last ? BLOCK / 2 * partly : BLOCK, 0xFF);
  if (last) throw PowerCut();
  return 0;
}
int flashSync(const lfs_config*) { return 0; }

// As in the board's LittleFS library.
lfs_config config() {
  lfs_config c = {};
  c.read = flashRead; c.prog = flashProgram; c.erase = flashErase; c.sync = flashSync;
  c.read_size = c.prog_size = c.cache_size = c.lookahead_size = PAGE;
  c.block_size = BLOCK; c.block_count = flash.size() / BLOCK; c.block_cycles = 16;
  return c;
}
lfs_config active;
void boot() {
  powered = true;
  failAt = -1;
  fs = {};
  active = config();
  const int before = writes;
  assert(lfs_mount(&fs, &active) == 0);
  assert(writes == before);  // Starting up never writes.
}
void shutDown() { lfs_unmount(&fs); }
void format(uint32_t blocks) {
  flash.assign(blocks * BLOCK, 0xFF);
  active = config();
  assert(lfs_format(&fs, &active) == 0);
  boot();
}
}  // namespace

FileSystem LittleFS;
File::File(const char* path, int flags) {
  auto* opened = new lfs_file_t{};
  if (lfs_file_open(&fs, opened, path, flags)) { delete opened; return; }
  file = std::shared_ptr<lfs_file_t>(opened, [](lfs_file_t* f) { if (powered && f->cache.buffer) lfs_file_close(&fs, f); delete f; });
}
void File::close() {  // Separately from the destructor, where the power may not fail.
  if (file && file.use_count() == 1) { lfs_file_close(&fs, file.get()); file->cache.buffer = nullptr; }
  file.reset();
}
size_t File::read(uint8_t* bytes, size_t count) { const auto n = lfs_file_read(&fs, file.get(), bytes, count); return n < 0 ? 0 : n; }
size_t File::write(const uint8_t* bytes, size_t count) { const auto n = lfs_file_write(&fs, file.get(), bytes, count); return n < 0 ? 0 : n; }
bool File::seek(uint32_t at) { return lfs_file_seek(&fs, file.get(), at, LFS_SEEK_SET) >= 0; }
bool File::truncate(uint32_t size) { return lfs_file_truncate(&fs, file.get(), size) == 0; }
size_t File::size() const { return lfs_file_size(&fs, file.get()); }
Dir::Dir(const char* path) : folder(path) {
  auto* opened = new lfs_dir_t{};
  if (lfs_dir_open(&fs, opened, path)) { delete opened; return; }
  directory = std::shared_ptr<lfs_dir_t>(opened, [](lfs_dir_t* d) { if (powered) lfs_dir_close(&fs, d); delete d; });
  lfs_dir_read(&fs, opened, &info);
  lfs_dir_read(&fs, opened, &info);
}
bool Dir::next() { return directory && lfs_dir_read(&fs, directory.get(), &info) == 1; }
File FileSystem::open(const char* path, const char* mode) { return File(path, mode[1] ? LFS_O_RDWR : *mode == 'r' ? LFS_O_RDONLY : LFS_O_WRONLY | LFS_O_CREAT | (*mode == 'a' ? LFS_O_APPEND : LFS_O_TRUNC)); }
bool FileSystem::exists(const char* path) { lfs_info info; return lfs_stat(&fs, path, &info) == 0; }
bool FileSystem::mkdir(const char* path) { return lfs_mkdir(&fs, path) == 0; }
bool FileSystem::rename(const char* from, const char* to) { return lfs_rename(&fs, from, to) == 0; }
bool FileSystem::remove(const char* path) {  // Also removes folders this empties, as the library does.
  if (lfs_remove(&fs, path)) return false;
  for (std::string folder = path; folder.rfind('/') != std::string::npos; ) {
    folder.resize(folder.rfind('/'));
    lfs_remove(&fs, folder.c_str());
  }
  return true;
}

// ---- Apps --------------------------------------------------------------------
namespace {
constexpr uint8_t BUILTIN_ID = 0xEE;
std::vector<uint8_t> makeApp(uint8_t id, uint32_t version, size_t bytes, const char* name = "Test",
                             uint32_t interface = HB_APP_ABI_MAJOR | HB_APP_ABI_MINOR << 16) {
  std::vector<uint8_t> image(bytes);
  for (size_t i = AppImage::kHeaderBytes; i < bytes; ++i) image[i] = static_cast<uint8_t>(i * 31 + version);
  auto put = [&](size_t at, uint32_t value) { memcpy(&image[at], &value, 4); };
  put(0, HB_APP_MAGIC); put(4, interface); put(8, AppImage::kHeaderBytes); put(12, bytes); put(20, HB_APP_BASE);
  memset(&image[AppImage::kObjectIdOffset], id, 16);
  snprintf(reinterpret_cast<char*>(&image[AppImage::kNameOffset]), 32, "%s", name);
  put(AppImage::kIdentityBytes - 4, version);
  put(84, HB_APP_BASE + 201); put(88, HB_APP_BASE + 221);
  put(24, AppImage::crc(&image[AppImage::kHeaderBytes], bytes - AppImage::kHeaderBytes));
  put(28, AppImage::crc(image.data(), AppImage::kHeaderBytes));
  return image;
}
const std::vector<uint8_t> builtinImage = makeApp(BUILTIN_ID, 1, 400, "Built in");

uint32_t versionOf(const AppRecord& app) { return CompactSampler::u32(app.identity + AppImage::kIdentityBytes - 4); }

struct Listed { uint16_t handle; AppRecord app; };
std::vector<Listed> listApps() {
  std::vector<Listed> all;
  visitApps([](void* out, uint16_t handle, const AppRecord& app) {
    static_cast<std::vector<Listed>*>(out)->push_back({handle, app});
    return true;
  }, &all);
  return all;
}

// As PresetSync does: 64-byte chunks to the temporary file, then the commit.
int upload(const std::vector<uint8_t>& image) {
  LittleFS.remove("/ps_raw.tmp");
  File file = LittleFS.open("/ps_raw.tmp", "w");
  if (!file) return -1;
  for (size_t at = 0; at < image.size(); at += 64) {
    const size_t count = std::min<size_t>(64, image.size() - at);
    if (file.write(&image[at], count) != count) { file.close(); LittleFS.remove("/ps_raw.tmp"); return -1; }
  }
  file.close();
  const int error = installApp("/ps_raw.tmp");
  LittleFS.remove("/ps_raw.tmp");
  return error;
}

// What launching finds: 0 when there is no such app, else ten times its checked
// version, plus 1 when it starts without asking.
constexpr uint32_t NEW_1 = 10, READY_1 = 11, NEW_2 = 20;
uint32_t runnable(uint8_t id) {
  uint8_t objectId[16];
  memset(objectId, id, sizeof(objectId));
  AppSource source;
  if (!openApp(objectId, source)) return 0;
  const bool ready = source.app.state == AppState::Ready;
  assert(ready || source.app.state == AppState::New);
  std::vector<uint8_t> region(source.bytes - !ready);
  AppImage::Info info;
  assert(source.file.read(region.data(), region.size()) == region.size());
  assert(AppImage::check(region.data(), region.size(), REGION_BYTES, info) == AppImage::Error::None);
  return versionOf(source.app) * 10 + ready;
}

void accept(uint8_t id) {
  uint8_t objectId[16];
  memset(objectId, id, sizeof(objectId));
  AppSource source;
  assert(openApp(objectId, source));
  source.file.close();
  acceptInstalledApp(source.app);
}

// Cuts the power at every erase and program of `change`. Afterwards the app is
// as it was or as it will be, and the same change still works.
int cutPowerEverywhere(const std::function<void()>& change, uint8_t id, uint32_t before, uint32_t after) {
  shutDown();
  const std::vector<uint8_t> start = flash;
  std::map<uint32_t, int> seen;
  for (int step = 0;; ++step) {
    const int cut = step / 2;
    partly = step & 1;
    flash = start;
    boot();
    failAt = writes + cut;
    bool finished = true;
    try { change(); shutDown(); } catch (const PowerCut&) { finished = false; }
    boot();
    const uint32_t version = runnable(id);
    assert(version == before || version == after);
    for (const Listed& row : listApps()) assert(row.app.state == AppState::Ready || row.app.state == AppState::New);
    ++seen[version];
    change();
    assert(runnable(id) == after);
    shutDown();
    if (finished) {
      assert(version == after && seen.size() == 2);
      boot();
      return cut;
    }
  }
}
}  // namespace
const BuiltinApp builtinApps[] = { { builtinImage.data(), static_cast<uint32_t>(builtinImage.size()) }, { nullptr, 0 } };

int main() {
  format(128);
  assert(listApps().size() == 1 && listApps()[0].handle == BUILTIN_APP_HANDLE);

  // Refusals leave nothing behind.
  const uint32_t board = HB_APP_ABI_MAJOR | HB_APP_ABI_MINOR << 16;
  assert(upload(makeApp(1, 1, 400, "Test", board + (1 << 16))) == PRESET_SYNC_ERROR_SCHEMA_MISMATCH);
  assert(upload(makeApp(1, 1, 400, "Test", 0)) == PRESET_SYNC_ERROR_SCHEMA_MISMATCH);
  assert(upload(makeApp(BUILTIN_ID, 9, 400)) == PRESET_SYNC_ERROR_WRITE_PROTECTED);
  auto bad = makeApp(1, 1, 5000);
  bad[4000] ^= 1;
  assert(upload(bad) == PRESET_SYNC_ERROR_BAD_CRC);
  bad = makeApp(1, 1, 5000);
  bad.resize(4996);
  assert(upload(bad) == PRESET_SYNC_ERROR_VALIDATION_FAILED);
  bad.resize(5004);  // Longer than the header says.
  assert(upload(bad) == PRESET_SYNC_ERROR_VALIDATION_FAILED);
  bad = makeApp(1, 1, 5000);
  bad.push_back(0);  // The mark is the board's to add.
  assert(upload(bad) == PRESET_SYNC_ERROR_VALIDATION_FAILED);
  bad.resize(100);
  assert(upload(bad) == PRESET_SYNC_ERROR_VALIDATION_FAILED);
  assert(listApps().size() == 1 && !LittleFS.exists("/ps_raw.tmp"));

  // Install, replace and remove, with the power failing at every step.
  const auto first = makeApp(7, 1, 21000), second = makeApp(7, 2, 30000);
  assert(upload(makeApp(3, 5, 9000)) == 0);
  const int installCuts = cutPowerEverywhere([&] { upload(first); }, 7, 0, NEW_1);
  flash.clear(); format(128);
  const int firstCuts = cutPowerEverywhere([&] { upload(first); }, 7, 0, NEW_1);  // Also makes /apps.
  assert(upload(makeApp(3, 5, 9000)) == 0 && upload(first) == 0);
  accept(7);
  const int replaceCuts = cutPowerEverywhere([&] { upload(second); }, 7, READY_1, NEW_2);
  flash.clear(); format(128);
  // Accepting: within one block, across a block edge, and the largest app.
  int acceptCuts = 0;
  for (size_t bytes : {size_t{228}, size_t{4096}, size_t{30000}, REGION_BYTES}) {
    flash.clear(); format(128);
    assert(upload(makeApp(7, 1, bytes)) == 0);
    acceptCuts += cutPowerEverywhere([&] { accept(7); }, 7, NEW_1, READY_1);
  }
  flash.clear(); format(128);
  assert(upload(makeApp(3, 5, 9000)) == 0 && upload(first) == 0);
  uint8_t id[16];
  memset(id, 7, sizeof(id));
  const int removeCuts = cutPowerEverywhere([&] { removeInstalledApp(id); }, 7, NEW_1, 0);
  assert(installCuts > 20 && firstCuts > 20 && replaceCuts > 20 && removeCuts > 0);

  // At every amount of free space, an upload is refused or complete and marked.
  for (int filler = 0; filler < 30; ++filler) {
    flash.clear(); format(32);
    assert(upload(first) == 0);
    accept(7);
    { File f = LittleFS.open("/filler", "w"); const std::vector<uint8_t> block(4096, 1); for (int i = 0; i < filler; ++i) f.write(block.data(), block.size()); }
    const int result = upload(second);
    assert(runnable(7) == (result == 0 ? NEW_2 : READY_1));
  }

  // No room for both versions: the old one stays.
  flash.clear(); format(16);
  assert(upload(first) == 0);
  assert(upload(makeApp(7, 2, 50000)) == -1);
  assert(runnable(7) == NEW_1);

  // Another interface version, or damage in the file, is listed and removable.
  flash.clear(); format(128);
  auto writeFile = [](uint8_t appId, const std::vector<uint8_t>& image) {
    char path[64];
    int at = snprintf(path, sizeof(path), "/apps/");
    for (int i = 0; i < 16; ++i) at += snprintf(path + at, sizeof(path) - at, "%02x", appId);
    snprintf(path + at, sizeof(path) - at, ".hbapp");
    LittleFS.mkdir("/apps");
    File file = LittleFS.open(path, "w");
    file.write(image.data(), image.size());
  };
  writeFile(1, makeApp(1, 3, 400, "Newer", board + (1 << 16)));
  writeFile(2, makeApp(2, 3, 400, "Older", 0));
  writeFile(3, makeApp(4, 3, 400, "Wrong id"));
  writeFile(4, {});
  writeFile(5, makeApp(5, 3, 400, "Bad\x01name"));
  writeFile(6, makeApp(6, 3, 400, "Good"));
  writeFile(BUILTIN_ID, makeApp(BUILTIN_ID, 3, 400, "Installed copy"));
  { File other = LittleFS.open("/apps/readme.txt", "w"); }
  const auto rows = listApps();
  assert(rows.size() == 8);
  const AppState states[] = { AppState::NeedsNewerFirmware, AppState::NeedsUpdate, AppState::Damaged,
                              AppState::Damaged, AppState::Damaged, AppState::Ready, AppState::Ready };
  for (int i = 0; i < 7; ++i) assert(rows[i + 1].handle == i && rows[i + 1].app.state == states[i]);
  for (int i : {0, 1, 2, 3, 4, 5}) assert(rows[i + 1].app.objectId()[0] == i + 1);  // Even when the header is wrong.
  assert(!strcmp(rows[1].app.name(), "Newer") && !strcmp(rows[4].app.name(), "Unknown app") && !strcmp(rows[5].app.name(), "Unknown app"));
  {
    AppSource builtin;
    memset(id, BUILTIN_ID, sizeof(id));
    assert(openApp(id, builtin) && builtin.image && versionOf(builtin.app) == 1);
  }
  for (int i = 0; i < 7; ++i) assert(removeInstalledApp(rows[i + 1].app.objectId()));
  assert(listApps().size() == 1);

  // The limit counts installed apps and does not stop an update.
  flash.clear(); format(512);
  for (int i = 0; i < INSTALLED_APP_MAX_COUNT; ++i) assert(upload(makeApp(i, 1, 400)) == 0);
  assert(upload(makeApp(99, 1, 400)) == PRESET_SYNC_ERROR_STORAGE_FULL);
  assert(upload(makeApp(5, 2, 400)) == 0 && runnable(5) == NEW_2);

  // Costs on a board-sized file system.
  flash.clear(); format(2048);
  for (int i = 0; i < 400; ++i) { char path[32]; snprintf(path, sizeof(path), "/preset%03d", i); File f = LittleFS.open(path, "w"); f.write(builtinImage.data(), 300); }
  for (int i = 0; i < INSTALLED_APP_MAX_COUNT; ++i) {
    assert(upload(makeApp(i * 7 + 1, 1, REGION_BYTES)) == 0);
    bytesRead = 0;
    listApps();
    if (!(i + 1 & i)) printf("%d apps: a list reads %llu bytes\n", i + 1, static_cast<unsigned long long>(bytesRead));
  }
  bytesRead = 0; runnable(8);
  const auto launchRead = bytesRead;
  const int writesBefore = writes;
  assert(upload(makeApp(8, 2, REGION_BYTES)) == 0);
  printf("power cuts: first %d, install %d, replace %d, accept %d, remove %d\n", firstCuts, installCuts, replaceCuts, acceptCuts, removeCuts);
  printf("launch reads %llu bytes, the largest install makes %d flash writes\n",
         static_cast<unsigned long long>(launchRead), writes - writesBefore);
}
