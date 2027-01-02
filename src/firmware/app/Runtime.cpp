#include "../FirmwareModule.h"
#include "DiagnosticsTiming.h"
#include "FaultGuard.h"
#include "LoopStats.h"
#include "PlatformCommon.h"
#include "RuntimeDefaults.h"
#include "../engine/AppHost.h"
#include "SettingsApply.h"
#include "../hardware/GridScanRotary.h"
#include "../hardware/GridState.h"
#include "../hardware/LedRender.h"
#include "../menu/CommandWheelOverlay.h"
#include "../menu/GeometryMenu.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/PlayedNotesOverlay.h"
#include "../menu/SynthPresetMenu.h"
#include "../menu/SynthWavetableMenu.h"
#include "../menu/AppsMenu.h"
#include "../midi/DelegatedControl.h"
#include "../midi/ExternalMidiLedState.h"
#include "../midi/MidiInput.h"
#include "../midi/MidiTransport.h"
#include "../midi/MidiRouting.h"
#include "../sequencer/SequencerMode.h"
#include "../storage/PresetSync.h"
#include "../storage/Settings.h"
#include "../storage/StorageHealth.h"
#include "../storage/SynthPresetStorage.h"
#include "../storage/SynthWavetableStorage.h"
#include "../synth/SynthAppEngine.h"
#include "../synth/SynthAudio.h"

// @mainLoop
/*
    An Arduino program runs
    the setup() function once, then
    runs the loop() function on repeat
    until the machine is powered off.

    The RP2040 has two identical cores.
    Anything called from setup() and loop()
    runs on the first core.
    Anything called from setup1() and loop1()
    runs on the second core.

    On the HexBoard, the second core is dedicated to
    the timing-critical synth renderer, or to an app.
  */
namespace {
std::atomic<bool> bootLedAnimationReady = false;
std::atomic<bool> normalLedFrameReady = false;
std::atomic<bool> bootLedAnimationComplete = false;
constexpr uint64_t AUDIO_STARTUP_TIMEOUT_MICROS = 3000000ULL;

bool waitForAudioTransport() {
  const uint64_t deadline = readClock() + AUDIO_STARTUP_TIMEOUT_MICROS;
  while (!audioTransportReady.load(std::memory_order_acquire)) {
    if (readClock() >= deadline) {
      return false;
    }
    tight_loop_contents();
  }
  return true;
}

void waitForBootLedAnimation() {
  while (!bootLedAnimationComplete.load(std::memory_order_acquire)) {
    tight_loop_contents();
  }
}

}  // namespace

void hexboardSetup() {
  FaultGuard::arm();
  FaultGuard::paintStack();
  setupUSBDescriptors();
  Serial.begin(115200);
  setupMIDI();
  resetStorageHealth();
  setupFileSystem();
  Wire.setSDA(SDAPIN);
  Wire.setSCL(SCLPIN);
  setupPins();
  setupGrid();
  detectHardwareVersion();
  load_settings();
  // The splash only needs the saved LED limits and initialized strip. Core 1
  // can render it while core 0 loads the remaining libraries and subsystems.
  bootAnimationEnabled = settingEnabled(SettingKey::BootAnimationEnabled);
  ledRestBrightness = settingValue(SettingKey::RestLedBrightness);
  globalBrightness = settingValue(SettingKey::GlobalBrightness);
  ledCurrentLimitMode = settingValue(SettingKey::LedCurrentLimitMode);
  syncLedCurrentLimit();
  syncLedSettingsToRuntime();
  setupLEDs();
  bootLedAnimationReady.store(true, std::memory_order_release);
  load_synth_presets();
  load_synth_wavetables();
  load_geometry_objects();
  restoreSynthStateForProfile(activeProfileIndex);
  // A sound whose app stopped the board must not do it again at every start.
  if (FaultGuard::previous().synthApp) holdSynthApp();
  setupGFX();
  setupRotary();
  setupMenu();
  setupHardware();
  initializeSynthWaveTables();
  // Core 1 is still playing the LED splash, which reads only the LED limits
  // set above and fixed hardware positions. Apply the saved state now so the
  // board is ready when the splash ends. The OLED stays blank until then.
  syncSettingsToRuntime(false);
  recomputePitchBendFactor();
  synthRuntimeReady.store(true, std::memory_order_release);
  normalLedFrameReady.store(true, std::memory_order_release);
  populateStorageStatusMenuPage();
  waitForBootLedAnimation();
  if (!waitForAudioTransport()) {
    playbackMode = SYNTH_OFF;
    sendToLog("Audio transport startup timed out; continuing with onboard synth disabled.");
  }
  menuHome();
  startRotarySampling();
  reportAppRestart();
}
namespace {
constexpr uint64_t FAULT_HEALTHY_AFTER_MICROS = 10000000ULL;
bool faultGuardHealthy = false;

// One timed group of loop work. The groups keep the loop's order; a group that
// runs in several places accumulates into one entry.
template <typename Work>
inline auto timed(LoopStats::Service service, Work&& work) {
  LoopStats::Scope scope(service);
  return work();
}
inline void serviceDisplayTransfer() {
  timed(LoopStats::Display, [] { u8g2.serviceTransfer(); });
}
}  // namespace

void hexboardLoop() {        // run on first core
  timeTracker();     // Time tracking functions
  if (LoopStats::measuring) {
    LoopStats::passes.add(static_cast<uint32_t>(lapTime));
  }
  if (!faultGuardHealthy && runTime > FAULT_HEALTHY_AFTER_MICROS) {
    faultGuardHealthy = true;
    FaultGuard::markHealthy();
  }
  timed(LoopStats::UsbMidi, [] {
    serviceUsbMidiOutput();
    servicePendingMPEChannelReleases();
  });
  serviceDisplayTransfer();
  timed(LoopStats::Debug, [] { serviceSerialDebugMessages(); });
  // An app replaces everything below.
  if (timed(LoopStats::App, [] { return serviceAppHost(); })) return;
  bool presetSyncOwnsUi = timed(LoopStats::Transfer, [] { return servicePresetSyncTransfer(); });
  bool displayNoticeOwnsUi =
    !presetSyncOwnsUi && timed(LoopStats::Overlays, [] { return serviceDisplayNotice(); });
  timed(LoopStats::Envelopes, [] {
    refreshVolumeEnvelopeModulation();
    processEnvelopeReleases();
    retryPendingReleases();
  });
  if (!presetSyncOwnsUi && !displayNoticeOwnsUi) {
    timed(LoopStats::Menu, [] { screenSaver(); });  // Reduces wear-and-tear on OLED panel
  }
  timed(LoopStats::Scan, [] { readHexes(); });  // Read and store the digital button states of the scanning matrix
  serviceDisplayTransfer();
  if (presetSyncOwnsUi) {
    timed(LoopStats::Rotary, [] { dealWithRotary(); });
    return;
  }
  if (sequencerPhase != SequencerPhase::Closed) timed(LoopStats::Sequencer, [] { serviceSequencerMode(); });
  timed(LoopStats::Performance, [] {
    arpeggiate();      // arpeggiate if synth mode allows it
    runMetronome();
    updateWheels();    // deal with the pitch/mod wheel
  });
  timed(LoopStats::MidiIn, [] { processIncomingMIDI(); });  // respond to external MIDI input
  serviceDisplayTransfer();
  if (timed(LoopStats::Transfer, [] { return servicePresetSyncTransfer(); })) {
    return;
  }
  if (!shouldDeferMidiInLedRefresh()) {
    timed(LoopStats::Leds, [] { lightUpLEDs(); });   // refresh LEDs
  }
  serviceDisplayTransfer();
  if (!displayNoticeOwnsUi) {
    timed(LoopStats::Rotary, [] { dealWithRotary(); });  // deal with menu
  }
  if (delegatedControlState.active) {
    timed(LoopStats::Overlays, [] { drawDelegatedControlScreen(); });
    serviceDisplayTransfer();
    timed(LoopStats::AutoSave, [] { checkAndAutoSave(); });  // save settings
    return;
  }
  timed(LoopStats::Menu, [displayNoticeOwnsUi] {
    serviceSynthPresetMenuRebuild();
    serviceSynthPresetMenuAudition();
    serviceSynthWavetableMenuRebuild();
    if (!displayNoticeOwnsUi) serviceAppsMenu();
    serviceUserGeometryMenuRebuild();
    serviceUserGeometryMenuAudition();
    restoreMenuAfterDelegatedControl();
    serviceVirtualListLauncherLabelScroll();
  });
  timed(LoopStats::Overlays, [&displayNoticeOwnsUi] {
    serviceFlashSaveScreen();
    displayNoticeOwnsUi = serviceDisplayNotice();
    if (!flashSaveScreenVisible && !displayNoticeOwnsUi && sequencerModeActive()) {
      drawSequencerModeDisplay();
    }
    if (!flashSaveScreenVisible && !displayNoticeOwnsUi) {
      drawCommandWheelOverlay();
    }
    if (!displayNoticeOwnsUi) {
      drawPlayedNotesOverlay(); // shows the notes of keys pressed on the screen
    }
  });
  serviceDisplayTransfer();
  timed(LoopStats::AutoSave, [] { checkAndAutoSave(); });  // save settings
}
void hexboardSetup1() {  // set up on second core
  FaultGuard::paintStack();
  setupSynthOutputs();
  while (!bootLedAnimationReady.load(std::memory_order_acquire)) {
    tight_loop_contents();
  }
  runBootLedSelfCheckSplash();
  while (!normalLedFrameReady.load(std::memory_order_acquire)) {
    tight_loop_contents();
  }
  finishBootLedSelfCheck();
  bootLedAnimationComplete.store(true, std::memory_order_release);
  while (!synthRuntimeReady.load(std::memory_order_acquire)) {
    tight_loop_contents();
  }
  setupAudioDma();
}
// Runs on the second core and never returns: the Arduino loop that would call
// it again lives in flash, and the audio renderer must not wait on flash reads.
void RAM_FUNC(hexboardLoop1)() {
  while (true) {
    serviceAudioDmaBuffers();
    serviceAppCore1();
  }
}
