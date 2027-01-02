#include "AppHost.h"

#include "hardware/structs/nvic.h"
#include "hardware/sync.h"
#include "hardware/watchdog.h"
#include "../FirmwareModule.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/FaultGuard.h"
#include "../hardware/GridScanRotary.h"
#include "../hardware/GridState.h"
#include "../hardware/LedRender.h"
#include "../menu/CommandWheelOverlay.h"
#include "../menu/MenuAndDisplay.h"
#include "../midi/MidiInput.h"
#include "../midi/MidiTransport.h"
#include "../sequencer/SequencerMode.h"
#include "../sequencer/SequencerUsbBackup.h"
#include "../storage/PresetSync.h"
#include "../storage/Settings.h"
#include "../storage/SynthPresetStorage.h"
#include "../synth/CompactSamplerCodec.h"
#include "../synth/SynthAppEngine.h"
#include "../synth/SynthAudio.h"
#include "AppImage.h"
#include "AppStore.h"
#include "EngineRegion.h"

std::atomic<bool> appRunningFlag{false};

static_assert(HB_APP_BASE == ENGINE_REGION_ADDRESS, "Apps are linked for the engine region's address");
static_assert(HB_KEY_COUNT == LED_COUNT, "Apps see every key with a light");

namespace {
// Longer than any pause in normal running; the hardware limit is about 8 s.
constexpr uint32_t WATCHDOG_MILLIS = 4000;
constexpr uint32_t LIGHT_INTERVAL_MICROS = 4300;

const HbAppHeader* const app = reinterpret_cast<const HbAppHeader*>(ENGINE_REGION_ADDRESS);
HbHost host = {};
std::atomic<uint32_t> stopRequested{0};
// Core 0 hands this to Core 1, which clears it after the app has returned.
std::atomic<void (*)()> core1Entry{nullptr};
uint8_t requestedApp[AppImage::kObjectIdBytes];
bool appRequested = false;
bool requestedOnBoard = false;
bool exitRequested = false;
bool audioPaused = false;
uint16_t midiChannels = 0;
uint32_t enabledInterrupts = 0;
uint32_t lastLightMicros = 0;

uint32_t RAM_FUNC(hostTimeMicros)() { return timer_hw->timerawl; }
uint32_t RAM_FUNC(hostStopRequested)() { return stopRequested.load(std::memory_order_acquire); }

void hostLog(const char* text) {
  Serial.print("HBAPP log=");
  Serial.println(text ? text : "");
}

void hostSetLight(uint32_t key, uint32_t hue, uint32_t saturation, uint32_t brightness) {
  if (key >= LED_COUNT) return;
  setDirectLight(static_cast<byte>(key), LedHsv(static_cast<float>(hue % 360), std::min<uint32_t>(saturation, 255),
                                                std::min<uint32_t>(brightness, 255)));
}

uint32_t hostKeyPosition(uint32_t key, int32_t* column, int32_t* row) {
  if (key >= LED_COUNT) return 0;
  if (column) *column = h[key].coordCol;
  if (row) *row = h[key].coordRow;
  return !h[key].isCmd;
}

uint32_t hostKeyPitch(uint32_t key) {
  if (key >= LED_COUNT || h[key].isCmd) return 0;
  return static_cast<uint32_t>(std::clamp(h[key].frequency * 1000.0f, 0.0f, 4.0e9f) + 0.5f);
}

void hostScreenClear() { u8g2.clearBuffer(); }
void hostScreenText(int32_t x, int32_t y, const char* text, uint32_t large) {
  if (!text) return;
  u8g2.setFont(large ? u8g2_font_10x20_tf : u8g2_font_6x13_tf);
  u8g2.setFontPosBaseline();
  u8g2.drawStr(static_cast<u8g2_uint_t>(x), static_cast<u8g2_uint_t>(y), text);
  u8g2.setFontPosTop();  // What the menus and notices expect.
}
void hostScreenBox(int32_t x, int32_t y, int32_t width, int32_t height, uint32_t lit) {
  const int32_t left = std::clamp<int32_t>(x, 0, u8g2.getDisplayWidth());
  const int32_t top = std::clamp<int32_t>(y, 0, u8g2.getDisplayHeight());
  const int32_t right = std::clamp<int32_t>(x + width, left, u8g2.getDisplayWidth());
  const int32_t bottom = std::clamp<int32_t>(y + height, top, u8g2.getDisplayHeight());
  if (right == left || bottom == top) return;
  u8g2.setDrawColor(lit ? 1 : 0);
  u8g2.drawBox(left, top, right - left, bottom - top);
  u8g2.setDrawColor(1);
}
void hostScreenShow() { u8g2.sendBuffer(); }

void hostMidiSend(const uint8_t* message, uint32_t length) {
  if (!message || length < 2 || length > 3) return;
  const byte channel = (message[0] & 0x0F) + 1;
  const bool three = length == 3;
  switch (message[0] & 0xF0) {
    case 0x80: if (three) withMIDI([&](auto& M) { M.sendNoteOff(message[1], message[2], channel); }); break;
    case 0x90:
      if (!three) break;
      withMIDI([&](auto& M) { M.sendNoteOn(message[1], message[2], channel); });
      midiChannels |= 1u << (channel - 1);
      break;
    case 0xB0: if (three) withMIDI([&](auto& M) { M.sendControlChange(message[1], message[2], channel); }); break;
    case 0xC0: withMIDI([&](auto& M) { M.sendProgramChange(message[1], channel); }); break;
    case 0xD0: withMIDI([&](auto& M) { M.sendAfterTouch(message[1], channel); }); break;
    case 0xE0: if (three) withMIDI([&](auto& M) { M.sendPitchBend(((message[2] << 7) | message[1]) - 8192, channel); }); break;
    default: break;
  }
}

void notice(const char* first, const char* second) {
  const DisplayNoticeLine lines[] = { { first, 52 }, { second, 70 } };
  showDisplayNotice(lines, 2);
}

// Apps may not take hardware. Anything one left running would go on writing to
// memory that the sound engine is about to own.
void stopLeftoverHardware() {
  nvic_hw->icer = nvic_hw->iser & ~enabledInterrupts;
  for (uint channel = 0; channel < NUM_DMA_CHANNELS; ++channel) {
    if (!dma_channel_is_claimed(channel) && dma_channel_is_busy(channel)) dma_channel_abort(channel);
  }
}

// The sound engine and the user's sound, after an app or one that did not load.
void restoreSynth() {
  appRunningFlag.store(false, std::memory_order_release);
  FaultGuard::appRunning = false;
  reloadSynthEngine();
  if (endAudioPause()) setAudioOutputMuteTarget(false);
}

void finish() {
  stopRequested.store(1, std::memory_order_release);
  // Code that never returns stops here until the watchdog restarts the board.
  while (core1Entry.load(std::memory_order_acquire)) tight_loop_contents();
  if (!audioPaused && !beginAudioPause()) while (true) tight_loop_contents();
  setAppAudioSource(nullptr);
  if (app->stop) app->stop();
  stopLeftoverHardware();
  watchdog_disable();

  restoreSynth();
  for (byte channel = 1; channel <= 16; ++channel) {
    if (midiChannels & (1u << (channel - 1))) withMIDI([&](auto& M) { M.sendControlChange(123, 0, channel); });
  }
  ignoreHeldRotaryButton();
  clearDirectLights();
  screenTime = 0;
  wakeDisplayFromScreensaver();
  applyDeviceDisplayRotation();
  restoreInteractiveMenuDisplay();
  Serial.println("HBAPP stopped");
}

const char* launchProblem() {
  if (delegatedControlState.active || presetSyncTransferActive || presetSyncWriteTransfer.active
      || presetSyncReadTransfer.active || sequencerModeActive() || sequencer::isUsbBackupActive()
      || synthPerformanceTestActive() || !synthRuntimeReady.load(std::memory_order_acquire)) return "busy";
  return nullptr;
}

// Copies an app into the region, inside an audio pause, and zeroes the rest. The app
// is checked where it will run, so nothing can change between check and use.
bool readIntoRegion(AppSource& source, AppImage::Info& info) {
  auto* region = reinterpret_cast<uint8_t*>(ENGINE_REGION_ADDRESS);
  if (source.image) memcpy(region, source.image, source.bytes);
  const bool loaded = source.image || source.file.read(region, source.bytes) == source.bytes;
  source.file = File();  // An app gets the same free heap however it was stored.
  if (!loaded || AppImage::check(region, source.bytes, APP_MAX_BYTES, info) != AppImage::Error::None) return false;
  memset(region + info.imageBytes, 0, engineRegionBytes() - info.imageBytes);
  __dsb();
  __isb();
  return true;
}

// What both types of app have.
void setHostBasics(const AppImage::Info& info) {
  const size_t used = (info.imageBytes + info.zeroBytes + 7) & ~size_t{7};
  host = {};
  host.size = sizeof(host);
  host.abi_major = HB_APP_ABI_MAJOR;
  host.abi_minor = HB_APP_ABI_MINOR;
  host.hardware_version = Hardware_Version == HARDWARE_V1_2 ? 12 : 11;
  host.key_count = LED_COUNT;
  host.sample_rate = SYNTH_WAVETABLE_MIP_SAMPLE_RATE_HZ;
  host.seed = timer_hw->timerawl * 2654435761u;
  host.memory = reinterpret_cast<uint8_t*>(ENGINE_REGION_ADDRESS) + used;
  host.memory_bytes = used < engineRegionBytes() ? engineRegionBytes() - used : 0;
  host.time_us = hostTimeMicros;
  host.log = hostLog;
}

// Puts the requested app in the region in place of the sound engine, or says why
// not and leaves the engine as it was. A synth app becomes the current sound instead,
// and that is false too. Not inlined, so the file and its record
// leave Core 0's small stack before the app runs.
__attribute__((noinline)) bool loadRequestedApp(AppImage::Info& info) {
  AppSource source;
  const bool found = openApp(requestedApp, source);
  if (found && source.app.state == AppState::New) {
    // Any page with MIDI access can install or replace an app, so somebody at the
    // board agrees to each new image once before it can run.
    source.file.close();
    Serial.println("HBAPP error=new");
    if (requestedOnBoard) {
      acceptInstalledApp(source.app);
      notice("New or changed app", "Press again to start");
    }
    return false;
  }
  if (!found || source.app.state != AppState::Ready) {
    Serial.print("HBAPP error=image_"); Serial.println(found ? static_cast<int>(source.app.state) : 0);
    if (!found) notice("App was removed", "");
    else if (source.app.state == AppState::NeedsNewerFirmware) notice("Update HexBoard", "to use this app");
    else if (source.app.state == AppState::NeedsUpdate) notice("Update this app", "with HexBoard Sync");
    else notice("App is damaged", "Install it again");
    return false;
  }
  panicStopOutput();
  dismissCommandWheelOverlay();
  if (source.app.synth) {
    source.file.close();
    loadSynthAppSound(source.app.objectId(), source.app.name());
    return false;
  }
  if (!beginAudioPause()) {
    if (endAudioPause()) setAudioOutputMuteTarget(false);
    Serial.println("HBAPP error=audio");
    notice("Synth is busy", "Try again");
    return false;
  }
  unloadSynthEngine();
  appRunningFlag.store(true, std::memory_order_release);
  if (!readIntoRegion(source, info)) {
    restoreSynth();
    Serial.println("HBAPP error=load");
    notice("App is damaged", "Install it again");
    return false;
  }
  return true;
}

// A synth app's start(), in the region. Code that never returns restarts the board,
// which then starts without the app.
bool startSynthApp(const AppImage::Info& info) {
  const HbSynth& synthApp = *reinterpret_cast<const HbSynth*>(ENGINE_REGION_ADDRESS + info.synth);
  setHostBasics(info);
  host.parameters = prepareSynthAppValues(synthApp);
  FaultGuard::synthAppLoaded = true;
  FaultGuard::expectSynthAppRestart(true);
  watchdog_enable(WATCHDOG_MILLIS, true);
  const int32_t result = app->start(&host);
  watchdog_disable();
  FaultGuard::expectSynthAppRestart(false);
  if (result != 0) {
    FaultGuard::synthAppLoaded = false;
    Serial.print("HBAPP error=start_"); Serial.println(static_cast<int>(result));
    return false;
  }
  startSynthAppEngine(synthApp);
  Serial.print("HBAPP playing="); Serial.println(app->name);
  return true;
}

void launch() {
  if (const char* problem = launchProblem()) {
    Serial.print("HBAPP error="); Serial.println(problem);
    return;
  }
  // Nothing is saved while an app runs, and a hung app restarts the board.
  if (autoSave && settingsDirty) saveCurrentSettingsForStartup();
  AppImage::Info info;
  if (!loadRequestedApp(info)) return;
  setHostBasics(info);
  host.screen_width = u8g2.getDisplayWidth();
  host.screen_height = u8g2.getDisplayHeight();
  host.stop_requested = hostStopRequested;
  host.exit = requestAppExit;
  host.set_light = hostSetLight;
  host.key_position = hostKeyPosition;
  host.screen_clear = hostScreenClear;
  host.screen_text = hostScreenText;
  host.screen_box = hostScreenBox;
  host.screen_show = hostScreenShow;
  host.midi_send = hostMidiSend;
  host.key_pitch = hostKeyPitch;

  exitRequested = false;
  audioPaused = true;
  midiChannels = 0;
  stopRequested.store(0, std::memory_order_release);
  enabledInterrupts = nvic_hw->iser;
  clearDirectLights();
  u8g2.clearBuffer();
  screenTime = 0;
  wakeDisplayFromScreensaver();

  FaultGuard::appRunning = true;
  watchdog_enable(WATCHDOG_MILLIS, true);
  const int32_t result = app->start(&host);
  Serial.print("HBAPP started="); Serial.println(app->name);
  if (result != 0) {
    Serial.print("HBAPP error=start_"); Serial.println(static_cast<int>(result));
    finish();
    notice("App could not", "start");
    return;
  }
  if (app->audio_block) {
    setAppAudioSource(app->audio_block);
    audioPaused = false;
    if (endAudioPause()) setAudioOutputMuteTarget(false);
  } else if (app->core1_run) {
    core1Entry.store(app->core1_run, std::memory_order_release);
  }
}

void sendEvent(uint8_t type, uint8_t key, int32_t value) {
  if (type != HB_EVENT_MIDI) screenTime = 0;  // A MIDI clock must not keep the screen on.
  if (!app->event || exitRequested) return;
  const HbEvent event = { sizeof(HbEvent), type, key, value, timer_hw->timerawl };
  app->event(&event);
}
}  // namespace

// Any sound can ask for an app, and Sync can send sounds, so this never approves one.
__attribute__((noinline)) EngineLoad loadRequestedSynthApp() {
  const uint8_t* wanted = requestedSynthApp().objectId;
  if (appRunning()) return EngineLoad::Busy;
  if (synthAppHeld()) return EngineLoad::Unavailable;
  AppSource source;
  const bool ready = openApp(wanted, source) && source.app.state == AppState::Ready && source.app.synth;
  if (synthAppActive() && memcmp(wanted, app->object_id, sizeof(app->object_id)) == 0) {
    // It goes on playing when its file is gone or not approved yet, but not in place
    // of a new version that is.
    if (!ready || CompactSampler::u32(source.app.identity + AppImage::kHeaderCrcOffset) == app->header_crc) {
      prepareSynthAppValues(*playingSynthApp.load(std::memory_order_relaxed));
      return EngineLoad::Loaded;
    }
  }
  if (!ready) return EngineLoad::Unavailable;
  const bool stopped = beginAudioPause();
  bool loaded = false;
  if (stopped) {
    unloadSynthEngine();
    AppImage::Info info;
    loaded = readIntoRegion(source, info) && info.synth && startSynthApp(info);
    if (!loaded) loadWavetableEngine();
  }
  if (endAudioPause()) setAudioOutputMuteTarget(false);
  return loaded ? EngineLoad::Loaded : stopped ? EngineLoad::Unavailable : EngineLoad::Busy;
}

void requestApp(const uint8_t* objectId, bool onBoard) {
  if (appRunning()) return;
  requestedOnBoard = onBoard;
  memcpy(requestedApp, objectId, sizeof(requestedApp));
  appRequested = true;
}
void requestAppExit() { exitRequested = true; }

void appKeyEvent(uint8_t key, bool down) { sendEvent(down ? HB_EVENT_KEY_DOWN : HB_EVENT_KEY_UP, key, 0); }
void appEncoderTurn(int8_t steps) { sendEvent(HB_EVENT_TURN, 0, steps); }
void appEncoderButton(bool down) { sendEvent(down ? HB_EVENT_BUTTON_DOWN : HB_EVENT_BUTTON_UP, 0, 0); }
void appMidiMessage(uint8_t status, uint8_t data1, uint8_t data2) {
  sendEvent(HB_EVENT_MIDI, 0, status | data1 << 8 | data2 << 16);
}

bool serviceAppHost() {
  if (appRequested) {
    appRequested = false;
    launch();
  }
  if (!appRunning()) {
    if (synthAppActive() && synthAppHangs(timer_hw->timerawl)) FaultGuard::restartForSynthApp();
    return false;
  }
  watchdog_update();
  screenSaver();
  readHexes();
  processIncomingMIDI();
  dealWithRotary();
  if (!exitRequested) app->tick(timer_hw->timerawl);
  const uint32_t now = timer_hw->timerawl;
  if (now - lastLightMicros >= LIGHT_INTERVAL_MICROS) {
    lastLightMicros = now;
    showDirectLights();
  }
  u8g2.serviceTransfer();
  if (exitRequested) finish();
  return true;
}

void reportAppRestart() {
  const FaultGuard::Record& last = FaultGuard::previous();
  if (last.app || last.synthApp) notice("App crashed", "Board restarted");
  else if (last.hung) notice("App stopped", "responding");
}

void RAM_FUNC(serviceAppCore1)() {
  void (*run)() = core1Entry.load(std::memory_order_acquire);
  if (!run) return;
  const uint32_t enabled = nvic_hw->iser;
  run();
  nvic_hw->icer = nvic_hw->iser & ~enabled;
  core1Entry.store(nullptr, std::memory_order_release);
}
