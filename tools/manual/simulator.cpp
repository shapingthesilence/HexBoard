// The manual's simulator: the HexBoard firmware itself, running against a
// simulated board. Everything the firmware does above its hardware drivers is
// the real code: the menu, the lists, settings, the factory library, tuning,
// layouts, scales and the LED renderer. It builds natively for the lesson
// check (tools/manual/build_manual.py) and as WebAssembly for Sync's Manual
// tab, from the same sources, so the screens, lights and knob behaviour the
// manual shows are the firmware's own.
//
// Simulated here: time, the OLED panel, the LED strip, the key matrix, the
// encoder, storage (the factory library, in memory) and the audio core, which
// stays silent. tools/manual/host holds the Arduino and Pico headers the
// firmware compiles against. A function the firmware starts to need without a
// stand-in fails the build, which is the point: the manual moves with the
// firmware.
#include <cstdio>
#include <cstdlib>
#include <cstring>

// The firmware's main loop and startup, with its private state in reach of
// the simulated audio core below.
#include "../../src/firmware/app/Runtime.cpp"
#include "../../src/firmware/hardware/LedFrameEncoding.h"
#include "../../src/firmware/hardware/LedTransport.h"
#include "../../src/firmware/menu/MenuWhere.h"
#include "../../src/firmware/menu/VirtualListMenu.h"
#include "../../src/firmware/synth/CompactSamplerCodec.h"
#include <USB.h>
#include <hardware/irq.h>
#include <tusb.h>
#include "factory_files.h"

// ---- Time --------------------------------------------------------------------
// Microseconds since power-on. sim_step() moves it; each reading moves it one
// more, so firmware that waits for the audio core with a timeout still ends.
uint64_t simulatedMicros = 0;
namespace {
bool otherCoreBusy = false;
}
uint64_t simulatedClock() {
  simulatedOtherCore();
  return ++simulatedMicros;
}

// ---- The audio core ------------------------------------------------------------
// Core 1 on the board: synth output, the LED splash, then audio rendering. Here it gets a turn whenever core 0 reads the clock or
// waits, does hexboardSetup1's steps in order without the splash, and then
// only answers core 0's requests to pause. It renders no sound.
void simulatedOtherCore() {
  static unsigned stage = 0;
  if (otherCoreBusy) return;
  otherCoreBusy = true;
  if (stage == 0) {
    setupSynthOutputs();
    stage = 1;
  }
  if (stage == 1 && bootLedAnimationReady.load()) stage = 2;
  if (stage == 2 && normalLedFrameReady.load()) {
    bootLedAnimationComplete.store(true);
    stage = 3;
  }
  if (stage == 3 && synthRuntimeReady.load()) {
    setupAudioDma();
    stage = 4;
  }
  if (stage == 4) serviceAudioDmaBuffers();
  otherCoreBusy = false;
}

// ---- Arduino and Pico objects ---------------------------------------------------
SimulatedSerial Serial, Serial1, Serial2;
SimulatedRP2040 rp2040;
SimulatedMidiUsb MidiUSB;
SimulatedUsb USB;
TwoWire Wire;
SimulatedSio simulatedSio;
SimulatedTimer simulatedTimer;
SimulatedDma simulatedDma;
SimulatedPwm simulatedPwm;
char __StackLimit = 0, __bss_end__ = 0;

char* dtostrf(double value, signed char width, unsigned char precision, char* out) {
  std::sprintf(out, "%*.*f", width, precision, value);
  return out;
}
namespace {
char* number(unsigned long long value, bool negative, char* out, int base) {
  char text[70], *at = text + sizeof(text) - 1;
  *at = 0;
  do {
    const int digit = static_cast<int>(value % base);
    *--at = static_cast<char>(digit < 10 ? '0' + digit : 'a' + digit - 10);
    value /= base;
  } while (value);
  if (negative) *--at = '-';
  return std::strcpy(out, at);
}
}  // namespace
char* itoa(int value, char* out, int base) { return ltoa(value, out, base); }
char* utoa(unsigned value, char* out, int base) { return number(value, false, out, base); }
char* ltoa(long value, char* out, int base) {
  const bool negative = base == 10 && value < 0;
  return number(negative ? 0ull - static_cast<unsigned long long>(value) : static_cast<unsigned long>(value), negative, out, base);
}
char* ultoa(unsigned long value, char* out, int base) { return number(value, false, out, base); }

// ---- Storage ---------------------------------------------------------------------
namespace fs {
SimulatedFiles& simulatedFiles() { static SimulatedFiles files; return files; }
std::map<std::string, bool>& simulatedFolders() { static std::map<std::string, bool> folders; return folders; }
namespace {
std::string clean(const char* path) {
  std::string out = path && *path == '/' ? path : std::string("/") + (path ? path : "");
  while (out.size() > 1 && out.back() == '/') out.pop_back();
  return out;
}
bool isFolder(const std::string& path) {
  if (path == "/" || simulatedFolders().count(path)) return true;
  const std::string prefix = path + "/";
  const auto at = simulatedFiles().lower_bound(prefix);
  return at != simulatedFiles().end() && at->first.compare(0, prefix.size(), prefix) == 0;
}
}  // namespace
bool FS::info(FSInfo& info) {
  info = FSInfo();
  for (const auto& file : simulatedFiles()) info.usedBytes += (file.second->size() + 4095) / 4096 * 4096;
  return true;
}
File FS::open(const char* rawPath, const char* mode) {
  const std::string path = clean(rawPath);
  const bool write = std::strchr(mode, 'w') != nullptr, append = std::strchr(mode, 'a') != nullptr;
  const bool update = std::strchr(mode, '+') != nullptr;
  auto& files = simulatedFiles();
  auto found = files.find(path);
  if (write || (append && found == files.end())) {
    found = files.insert_or_assign(path, std::make_shared<std::vector<uint8_t>>()).first;
  } else if (found == files.end()) {
    return isFolder(path) ? File(path, nullptr, false, true) : File();
  }
  File file(path, found->second, write || append || update);
  if (append) file.seek(0, SeekEnd);
  return file;
}
bool FS::exists(const char* rawPath) {
  const std::string path = clean(rawPath);
  return simulatedFiles().count(path) || isFolder(path);
}
bool FS::remove(const char* rawPath) { return simulatedFiles().erase(clean(rawPath)) > 0; }
bool FS::rename(const char* rawFrom, const char* rawTo) {
  const std::string from = clean(rawFrom), to = clean(rawTo);
  auto& files = simulatedFiles();
  const auto found = files.find(from);
  if (found != files.end()) {
    auto data = found->second;
    files.erase(found);
    files[to] = data;
    return true;
  }
  if (!isFolder(from)) return false;
  // A folder: move everything under it.
  std::vector<std::pair<std::string, std::shared_ptr<std::vector<uint8_t>>>> moved;
  const std::string prefix = from + "/";
  for (auto at = files.lower_bound(prefix); at != files.end() && at->first.compare(0, prefix.size(), prefix) == 0;) {
    moved.emplace_back(to + "/" + at->first.substr(prefix.size()), at->second);
    at = files.erase(at);
  }
  for (auto& entry : moved) files[entry.first] = entry.second;
  simulatedFolders().erase(from);
  simulatedFolders()[to] = true;
  return true;
}
bool FS::mkdir(const char* rawPath) { simulatedFolders()[clean(rawPath)] = true; return true; }
bool FS::rmdir(const char* rawPath) {
  const std::string path = clean(rawPath), prefix = path + "/";
  const auto at = simulatedFiles().lower_bound(prefix);
  if (at != simulatedFiles().end() && at->first.compare(0, prefix.size(), prefix) == 0) return false;
  return simulatedFolders().erase(path) > 0;
}
Dir FS::openDir(const char* rawPath) {
  const std::string path = clean(rawPath), prefix = path == "/" ? "/" : path + "/";
  std::map<std::string, bool> names;
  for (const auto& file : simulatedFiles()) {
    if (file.first.compare(0, prefix.size(), prefix) != 0) continue;
    const std::string rest = file.first.substr(prefix.size());
    const auto slash = rest.find('/');
    if (slash == std::string::npos) names.emplace(rest, false);
    else names[rest.substr(0, slash)] = true;
  }
  for (const auto& folder : simulatedFolders()) {
    if (folder.first.size() <= prefix.size() || folder.first.compare(0, prefix.size(), prefix) != 0) continue;
    const std::string rest = folder.first.substr(prefix.size());
    if (rest.find('/') == std::string::npos) names[rest] = true;
  }
  return Dir(std::vector<std::pair<std::string, bool>>(names.begin(), names.end()), prefix);
}
size_t Dir::fileSize() const {
  if (!valid() || entries_[at_].second) return 0;
  const auto found = simulatedFiles().find(base_ + entries_[at_].first);
  return found == simulatedFiles().end() ? 0 : found->second->size();
}
File Dir::openFile(const char* mode) { return valid() ? LittleFS.open((base_ + entries_[at_].first).c_str(), mode) : File(); }
}  // namespace fs
fs::FS LittleFS;

// ---- Recording faults and stacks: nothing to record here --------------------------
namespace FaultGuard {
volatile uint8_t service = 0;
volatile bool synthAppLoaded = false;
void restartForSynthApp() { abort(); }
namespace { Record none; }
void arm() {}
void markHealthy() {}
const Record& previous() { return none; }
void paintStack() {}
bool stackFree(unsigned, uint32_t&, uint32_t&) { return false; }
}  // namespace FaultGuard

// ---- Apps: listed from the firmware's own store, but their code is for the board's processor ----
std::atomic<bool> appRunningFlag{false};
void requestApp(const uint8_t*, bool) {}
EngineLoad loadRequestedSynthApp() { return EngineLoad::Unavailable; }
void requestAppExit() {}
bool serviceAppHost() { return false; }
void reportAppRestart() {}
void appKeyEvent(uint8_t, bool) {}
void appEncoderTurn(int8_t) {}
void appEncoderButton(bool) {}
void appMidiMessage(uint8_t, uint8_t, uint8_t) {}
void serviceAppCore1() {}
extern "C" uint8_t __hb_wave_begin[1] = {};
// The sampler's recordings, which the board keeps in the same region.
extern "C" int16_t samplerRecordings[CompactSampler::kPcmBytes / 2] = {};

// ---- The OLED panel -----------------------------------------------------------------
// The firmware draws into U8g2's frame buffer and sends it; sending marks the
// simulated panel stale, and sim_step() copies the buffer once the loop pass
// that drew it has ended.
namespace {
bool panelStale = true, panelAsleep = false;
uint8_t panel[128 * 128];  // One byte per pixel, as the player sees it: 1 lit.
uint32_t frameSerial = 0;
uint8_t panelByte(u8x8_t*, uint8_t message, uint8_t, void*) {
  if (message == U8X8_MSG_BYTE_SEND) panelStale = true;
  return 1;
}
uint8_t panelDelay(u8x8_t*, uint8_t, uint8_t, void*) { return 1; }
// The panel is mounted upside down (the firmware draws with U8G2_R2), so what
// the player sees is the controller's memory turned half way round. Its
// buffer holds eight rows a byte, least significant bit uppermost.
void landPanel() {
  const uint8_t* buffer = u8g2.getBufferPtr();
  for (unsigned y = 0; y < 128; ++y) {
    for (unsigned x = 0; x < 128; ++x) {
      const unsigned sx = 127 - x, sy = 127 - y;
      panel[y * 128 + x] = panelAsleep ? 0 : (buffer[(sy >> 3) * 128 + sx] >> (sy & 7)) & 1;
    }
  }
  panelStale = false;
  ++frameSerial;
}
}  // namespace
HexBoardDisplay::HexBoardDisplay(const u8g2_cb_t* rotation, uint8_t, uint8_t, uint8_t) : U8G2() {
  u8g2_Setup_sh1107_i2c_seeed_128x128_f(&u8g2, rotation, panelByte, panelDelay);
}
void HexBoardDisplay::enableAsyncTransfers() {}
void HexBoardDisplay::sendBuffer() { panelStale = true; }
void HexBoardDisplay::sendBufferAndWait() { panelStale = true; }
void HexBoardDisplay::serviceTransfer() {}
bool HexBoardDisplay::readyForNavigationInput() { return true; }
void HexBoardDisplay::setPowerSave(uint8_t isEnable) { panelAsleep = isEnable != 0; panelStale = true; }
void HexBoardDisplay::setContrast(uint8_t) {}
uint8_t HexBoardDisplay::handleByteMessage(u8x8_t*, uint8_t, uint8_t, void*) { return 1; }

// ---- The LED strip ---------------------------------------------------------------------
// The frame the renderer submits, held to the saved current limit as the
// board's transport holds it: one common scale for the whole frame.
namespace {
uint16_t ledFrame[LED_COUNT * 3];
}
bool setupLedTransport() { return true; }
bool submitLedFrame(const LedColor* frame, uint8_t, uint16_t currentLimitMilliamps, int) {
  uint64_t sum = 0;
  for (unsigned i = 0; i < LED_COUNT; ++i) sum += (frame[i].r + frame[i].g + frame[i].b) / 257u;
  const uint32_t allowed = ledAllowedChannelSum(LED_COUNT, currentLimitMilliamps);
  const uint16_t scale = sum > allowed ? static_cast<uint16_t>(static_cast<uint64_t>(allowed) * 65535u / sum) : 65535;
  for (unsigned i = 0; i < LED_COUNT; ++i) {
    const LedColor color = scaleLedColor16(frame[i], scale);
    ledFrame[i * 3] = color.r;
    ledFrame[i * 3 + 1] = color.g;
    ledFrame[i * 3 + 2] = color.b;
  }
  return true;
}

// ---- Keys and the encoder ------------------------------------------------------------------
irq_handler_t simulatedKnobInterrupt = nullptr;
namespace {
bool keyHeld[BTN_COUNT];
uint32_t selectedRows = 0;
bool knobPressed = false;
uint8_t knobPhase = 3;  // Pins B and A: both high at rest.
int32_t knobTurns = 0;  // Detents turned since power-on, clockwise positive: for drawing the knob.
// One detent: the four phase changes of a clockwise or counterclockwise step,
// each sampled by the firmware's own timer interrupt.
void turnKnob(bool clockwise) {
  static const uint8_t cw[4] = {0b10, 0b00, 0b01, 0b11}, ccw[4] = {0b01, 0b00, 0b10, 0b11};
  for (unsigned i = 0; i < 4; ++i) {
    knobPhase = (clockwise ? cw : ccw)[i];
    simulatedKnobInterrupt();
  }
  knobTurns += clockwise ? 1 : -1;
}
}  // namespace
uint8_t simulatedPin(uint8_t pin) {
  if (pin == ROT_PIN_A) return knobPhase & 1;
  if (pin == ROT_PIN_B) return (knobPhase >> 1) & 1;
  if (pin == ROT_PIN_C) return knobPressed ? LOW : HIGH;
  return HIGH;
}
void simulatedMatrixSelect(uint32_t mask, bool set) {
  if (set) selectedRows |= mask;
  else selectedRows &= ~mask;
}
// A pressed key pulls its column low while its row is selected. The key
// above the keybed in the matrix (FIRST_FLAG_BUTTON_INDEX) is the strap that
// marks hardware 1.2, which is the board simulated.
uint32_t simulatedMatrixRead() {
  uint32_t value = ~0u;
  for (unsigned row = 0; row < ROWCOUNT; ++row) {
    if ((selectedRows & multiplexerMask) != rowSelectMask[row]) continue;
    for (unsigned column = 0; column < COLCOUNT; ++column) {
      const unsigned key = row * COLCOUNT + column;
      if (keyHeld[key] || key == FIRST_FLAG_BUTTON_INDEX) value &= ~columnMasks[column];
    }
  }
  return value;
}

// ---- Gesture scripts -----------------------------------------------------------------------
namespace {
// A script plays as segments: what the hand does, then how long before the next.
struct Segment { int8_t turn; int8_t press; int16_t key; int8_t keyDown; uint32_t ms; };
constexpr unsigned kQueue = 512;
Segment queue[kQueue];
unsigned queueHead = 0, queueTail = 0;
uint32_t segmentLeft = 0;
int16_t shownKey = -1;
void push(int turn, int press, uint32_t ms, int key = -1, int keyDown = -1) {
  if (queueTail - queueHead < kQueue) queue[queueTail++ % kQueue] = {int8_t(turn), int8_t(press), int16_t(key), int8_t(keyDown), ms};
}
// Words: cw [N] | ccw [N] | click | hold | press | release | wait MS | key N MS.
// Steps are separated by ';'. False: a word it does not know.
bool play(const char* script) {
  char text[1024];
  std::strncpy(text, script, sizeof(text) - 1);
  text[sizeof(text) - 1] = 0;
  for (char* step = std::strtok(text, ";"); step; step = std::strtok(nullptr, ";")) {
    char word[16] = {};
    int a = 1, b = 0;
    const int n = std::sscanf(step, " %15s %d %d", word, &a, &b);
    if (n < 1) continue;
    if ((!std::strcmp(word, "cw") || !std::strcmp(word, "ccw")) && a >= 1 && a <= 200) {
      for (int i = 0; i < a; ++i) push(word[1] == 'w' ? 1 : -1, -1, 90);
      push(0, -1, 160);
    } else if (!std::strcmp(word, "click") && n == 1) { push(0, 1, 70); push(0, 0, 230); }
    else if (!std::strcmp(word, "hold") && n == 1) { push(0, 1, 2200); push(0, 0, 300); }
    else if (!std::strcmp(word, "press") && n == 1) push(0, 1, 60);
    else if (!std::strcmp(word, "release") && n == 1) push(0, 0, 200);
    else if (!std::strcmp(word, "wait") && n == 2) push(0, -1, uint32_t(a));
    else if (!std::strcmp(word, "key") && n == 3 && a >= 0 && a < LED_COUNT) { push(0, -1, uint32_t(b), a, 1); push(0, -1, 120, a, 0); }
    else return false;
  }
  return true;
}
void setKey(int key, bool down) {
  if (key < 0 || key >= LED_COUNT) return;
  keyHeld[key] = down;
  if (down) shownKey = int16_t(key);
  else if (shownKey == key) shownKey = -1;
}
}  // namespace

extern "C" {
// Starts the board: the factory library in storage, hardware 1.2, then the
// firmware's own startup. It ends on the main menu.
void sim_begin() {
  for (unsigned i = 0; i < kFactoryFolderCount; ++i) fs::simulatedFolders()[kFactoryFolders[i]] = true;
  for (unsigned i = 0; i < kFactoryFileCount; ++i) {
    const FactoryFile& file = kFactoryFiles[i];
    fs::simulatedFiles()[file.path] = std::make_shared<std::vector<uint8_t>>(file.data, file.data + file.size);
  }
  hexboardSetup();
}
// Advances time a millisecond at a time, one pass of the firmware's loop each.
void sim_step(uint32_t ms) {
  for (uint32_t t = 0; t < ms; ++t) {
    if (!segmentLeft && queueHead != queueTail) {
      const Segment& s = queue[queueHead++ % kQueue];
      if (s.turn) turnKnob(s.turn > 0);
      if (s.press >= 0) knobPressed = s.press != 0;
      if (s.key >= 0) setKey(s.key, s.keyDown != 0);
      segmentLeft = s.ms;
    }
    if (segmentLeft) --segmentLeft;
    simulatedMicros += 1000;
    hexboardLoop();
    if (panelStale) landPanel();
  }
}
// The hand on the knob, cancelling a demonstration: detents (clockwise positive), and the switch.
void sim_turn(int detents) {
  queueHead = queueTail = 0;
  segmentLeft = 0;
  for (int i = 0; i < detents; ++i) push(1, -1, 12);
  for (int i = 0; i > detents; --i) push(-1, -1, 12);
}
void sim_press(int pressed) {
  queueHead = queueTail = 0;
  segmentLeft = 0;
  knobPressed = pressed != 0;
}
void sim_key(int key, int down) { setKey(key, down != 0); }
int sim_play(const char* script) { return play(script) ? 1 : 0; }
int sim_busy() { return queueHead != queueTail || segmentLeft; }
// The knob as it stands, demonstrations included, for drawing it.
int sim_knob_turns() { return knobTurns; }
int sim_knob_pressed() { return knobPressed; }
int sim_key_down() { return shownKey; }
// The 128x128 panel, a byte per pixel, and a count that changes when it does.
const uint8_t* sim_frame() { return panel; }
uint32_t sim_frame_serial() { return frameSerial; }
uint32_t sim_now() { return static_cast<uint32_t>(simulatedMicros / 1000); }
// Quarter turns the board is held at (Device Rot), for turning the drawing.
int sim_rotation() { return deviceRotation & 3; }
// The 140 LEDs as the board drives them: red, green and blue per key in linear 16-bit light.
const uint16_t* sim_leds() { return ledFrame; }
// Where the menu is: the bytes of MenuWhere::encode.
static uint8_t whereBytes[MenuWhere::kBytes];
const uint8_t* sim_where() {
  MenuWhere::Report report;
  MenuWhere::read(report);
  std::memset(whereBytes, 0, sizeof(whereBytes));
  MenuWhere::encode(report, whereBytes);
  return whereBytes;
}
unsigned sim_where_bytes() { return MenuWhere::kBytes; }
}

#ifndef __EMSCRIPTEN__
// Line commands on stdin, for the lesson check: play SCRIPT | run | step MS |
// where | frame PATH | key N 0/1 | picture (the menu report, the LEDs and the
// screen in hex, as sync_pictures.mjs prints them). Each reply is one line.
int main() {
  sim_begin();
  sim_step(1500);
  char line[1100];
  const auto hex = [](const void* from, unsigned n) {
    const auto* b = static_cast<const uint8_t*>(from);
    while (n--) std::printf("%02x", *b++);
  };
  while (std::fgets(line, sizeof(line), stdin)) {
    line[std::strcspn(line, "\r\n")] = 0;
    if (!std::strncmp(line, "play ", 5)) std::printf("%s\n", sim_play(line + 5) ? "ok" : "unknown");
    else if (!std::strcmp(line, "run")) {
      unsigned guard = 0;
      while (sim_busy() && guard++ < 60000) sim_step(10);
      sim_step(350);
      std::printf("ok\n");
    } else if (!std::strncmp(line, "step ", 5)) { sim_step(uint32_t(std::atoi(line + 5))); std::printf("ok\n"); }
    else if (!std::strcmp(line, "where")) {
      MenuWhere::Report r;
      MenuWhere::read(r);
      std::printf("%u|%u|%u|%s|%s|%s\n", r.flags, r.row, r.rows, r.title, r.label, r.value);
    } else if (!std::strncmp(line, "frame ", 6)) {
      if (FILE* f = std::fopen(line + 6, "wb")) { std::fwrite(panel, 1, sizeof(panel), f); std::fclose(f); }
      std::printf("ok\n");
    } else if (!std::strcmp(line, "picture")) {
      hex(sim_where(), MenuWhere::kBytes);
      hex(ledFrame, sizeof(ledFrame));
      hex(panel, sizeof(panel));
      std::printf("\n");
    } else if (!std::strncmp(line, "key ", 4)) {
      int k = 0, d = 0;
      std::sscanf(line + 4, "%d %d", &k, &d);
      sim_key(k, d);
      std::printf("ok\n");
    } else std::printf("unknown\n");
    std::fflush(stdout);
  }
}
#endif
