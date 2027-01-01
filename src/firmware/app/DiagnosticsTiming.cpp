#include "../FirmwareModule.h"
#include "DiagnosticsTiming.h"
#include "FaultGuard.h"
#include "LoopStats.h"
#include "PlatformCommon.h"
#include "SerialDebugCommand.h"
#include "../engine/AppHost.h"
#include "../engine/AppStore.h"
#include "../menu/MenuAndDisplay.h"
#include "../sequencer/SequencerUsbBackup.h"
#include "../synth/SynthAudio.h"

// @diagnostics
/*
    This section of the code handles
    optional sending of log messages
    to the Serial port
  */
bool debugMessages = false;
bool serialDebugEnabled = false;
bool serialDebugGeneralMessages = true;
bool serialDebugHeapMessages = true;
bool serialDebugAudioMessages = false;

namespace {
constexpr uint64_t SERIAL_DEBUG_REPORT_INTERVAL_MICROS = 2000000ULL;

bool serialDebugGeneralSuppressed = false;
bool serialDebugPeriodicSuppressed = false;
uint32_t serialDebugMinFreeHeap = 0;
uint64_t serialDebugLastReportMicros = 0;
uint32_t serialDebugWorstAudioCpuTenths = 0;
SerialDebugCommandParser serialDebugCommandParser;
}  // namespace

void captureAndResetISRProfile(bool resumeProfiling);
uint32_t profileCpuTenths(uint32_t usedUs, uint32_t availableUs);
std::string formatProfileCpuPercentTenths(uint32_t cpuTenths);

uint32_t readRuntimeFreeHeapBytes() {
#if defined(ARDUINO_ARCH_RP2040)
  int freeHeap = rp2040.getFreeHeap();
  return freeHeap > 0 ? static_cast<uint32_t>(freeHeap) : 0;
#else
  return 0;
#endif
}

void resetSerialDebugMinFreeHeap() {
  serialDebugMinFreeHeap = 0;
  serialDebugLastReportMicros = runTime;
}

void resetSerialDebugAudioStats() {
  serialDebugWorstAudioCpuTenths = 0;
  // Disabling diagnostics must also remove the audio profiling overhead.
  captureAndResetISRProfile(serialDebugEnabled && serialDebugAudioMessages);
}

void updateSerialDebugRuntime() {
  debugMessages = serialDebugEnabled && serialDebugGeneralMessages && !serialDebugGeneralSuppressed;
  if (!serialDebugEnabled) {
    resetSerialDebugMinFreeHeap();
    serialDebugWorstAudioCpuTenths = 0;
  }
}

void setSerialDebugGeneralSuppressed(bool suppressed) {
  serialDebugGeneralSuppressed = suppressed;
  updateSerialDebugRuntime();
}

void setSerialDebugPeriodicSuppressed(bool suppressed) {
  serialDebugPeriodicSuppressed = suppressed;
}

namespace {
// HBSYS?: the previous run's fault, each core's least stack headroom, and
// core-0 loop timing since the last report. The first report starts timing.
void printSystemReport() {
  char line[112];
  const FaultGuard::Record& fault = FaultGuard::previous();
  if (!fault.valid) {
    Serial.println("HBSYS fault: none");
  } else {
    snprintf(line, sizeof(line), "HBSYS fault: core %u, service %s, pc 0x%08lx, lr 0x%08lx, sp 0x%08lx, repeats %u",
             static_cast<unsigned>(fault.core),
             fault.app ? "app" : fault.service ? LoopStats::serviceName(fault.service - 1) : "none",
             static_cast<unsigned long>(fault.pc), static_cast<unsigned long>(fault.lr),
             static_cast<unsigned long>(fault.sp), static_cast<unsigned>(fault.repeats));
    Serial.println(line);
  }
  for (unsigned core = 0; core < 2; ++core) {
    uint32_t freeBytes = 0, sizeBytes = 0;
    if (FaultGuard::stackFree(core, freeBytes, sizeBytes)) {
      snprintf(line, sizeof(line), "HBSYS stack: core %u, least free %lu of %lu bytes", core,
               static_cast<unsigned long>(freeBytes), static_cast<unsigned long>(sizeBytes));
    } else {
      snprintf(line, sizeof(line), "HBSYS stack: core %u, not tracked", core);
    }
    Serial.println(line);
  }
  if (!LoopStats::measuring) {
    LoopStats::setMeasuring(true);
    Serial.println("HBSYS loop: timing started; ask again for results");
    return;
  }
  snprintf(line, sizeof(line), "HBSYS loop: %lu passes, mean %lu us, max %lu us",
           static_cast<unsigned long>(LoopStats::passes.calls),
           static_cast<unsigned long>(LoopStats::passes.mean()),
           static_cast<unsigned long>(LoopStats::passes.maximum));
  Serial.println(line);
  for (uint8_t service = 0; service < LoopStats::ServiceCount; ++service) {
    const LoopStats::Window& window = LoopStats::services[service];
    snprintf(line, sizeof(line), "HBSYS %s: %lu calls, mean %lu us, max %lu us",
             LoopStats::serviceName(service), static_cast<unsigned long>(window.calls),
             static_cast<unsigned long>(window.mean()), static_cast<unsigned long>(window.maximum));
    Serial.println(line);
  }
  LoopStats::reset();
}

void serviceSerialDebugCommands() {
  // USB Backup owns CDC while active; never consume its commands or file bytes.
  if (sequencer::isUsbBackupActive()) {
    serialDebugCommandParser.reset();
    return;
  }
  for (unsigned int count = 0; count < 64 && Serial.available() > 0; ++count) {
    const int command = serialDebugCommandParser.consume(static_cast<uint8_t>(Serial.read()));
    if (command == SerialDebugCommandParser::NoCommand) continue;
    if (command == SerialDebugCommandParser::AudioTestStart || command == SerialDebugCommandParser::AudioTestPiezo
        || command == SerialDebugCommandParser::AudioTestJack) {
      startSynthPerformanceTest(command == SerialDebugCommandParser::AudioTestPiezo ? AUDIO_PIEZO
        : command == SerialDebugCommandParser::AudioTestJack ? AUDIO_AJACK : AUDIO_NONE);
      continue;
    }
    if (command == SerialDebugCommandParser::AudioTestStop) {
      stopSynthPerformanceTest();
      continue;
    }
    if (command == SerialDebugCommandParser::AppStop) {
      requestAppExit();
      continue;
    }
    if (command >= SerialDebugCommandParser::AppStart) {
      int remaining = command - SerialDebugCommandParser::AppStart;
      visitApps([](void* context, uint16_t, const AppRecord& app) {
        int& before = *static_cast<int*>(context);
        if (before-- == 0) requestApp(app.objectId());
        return before >= 0;
      }, &remaining);
      continue;
    }
    if (command == SerialDebugCommandParser::SystemReport) {
      printSystemReport();
      continue;
    }
    if (command == SerialDebugCommandParser::SystemReportOff) {
      LoopStats::setMeasuring(false);
      Serial.println("HBSYS loop: off");
      continue;
    }
    if (command >= 0) {
      if (synthPerformanceTestActive()) stopSynthPerformanceTest();
      serialDebugEnabled = command & 1;
      serialDebugGeneralMessages = command & 2;
      serialDebugHeapMessages = command & 4;
      serialDebugAudioMessages = command & 8;
      resetSerialDebugMinFreeHeap();
      resetSerialDebugAudioStats();
      updateSerialDebugRuntime();
      updateSerialDebugMenuVisibility();
    }
    const unsigned int flags = (serialDebugEnabled ? 1 : 0)
      | (serialDebugGeneralMessages ? 2 : 0) | (serialDebugHeapMessages ? 4 : 0)
      | (serialDebugAudioMessages ? 8 : 0);
    char response[24];
    snprintf(response, sizeof(response), "HBDBG flags: %u", flags);
    Serial.println(response);
    // The detected board revision decides the audio routing and menus.
    snprintf(response, sizeof(response), "HBDBG hardware: %u", static_cast<unsigned int>(Hardware_Version));
    Serial.println(response);
  }
}
}  // namespace

void serviceSerialDebugMessages() {
  serviceSerialDebugCommands();
  serviceSynthPerformanceTest();
  // The test owns the profiling window until its phase result is captured.
  if (synthPerformanceTestActive()) return;
  if (!serialDebugEnabled) {
    return;
  }

  uint32_t freeHeap = readRuntimeFreeHeapBytes();
  if (freeHeap > 0 && (serialDebugMinFreeHeap == 0 || freeHeap < serialDebugMinFreeHeap)) {
    serialDebugMinFreeHeap = freeHeap;
  }

  if (serialDebugPeriodicSuppressed) {
    return;
  }

  if ((runTime - serialDebugLastReportMicros) < SERIAL_DEBUG_REPORT_INTERVAL_MICROS) {
    return;
  }
  serialDebugLastReportMicros = runTime;

  if (serialDebugHeapMessages) {
    char line[64];
    snprintf(line,
             sizeof(line),
             "Heap free/min: %lu/%lu bytes",
             static_cast<unsigned long>(freeHeap),
             static_cast<unsigned long>(serialDebugMinFreeHeap));
    Serial.println(line);
  }

  if (serialDebugAudioMessages) {
    if (!isrProfilingEnabled) {
      captureAndResetISRProfile(true);
    }
    captureAndResetISRProfile(true);
    uint32_t avgCpuTenths = profileCpuTenths(isrProfileAvgUs, isrProfileAvailableUs);
    uint32_t maxCpuTenths = profileCpuTenths(isrProfileMaxUs, isrProfileAvailableUs);
    if (maxCpuTenths > serialDebugWorstAudioCpuTenths) {
      serialDebugWorstAudioCpuTenths = maxCpuTenths;
    }
    std::string avgCpuText = formatProfileCpuPercentTenths(avgCpuTenths);
    std::string maxCpuText = formatProfileCpuPercentTenths(maxCpuTenths);
    std::string worstCpuText = formatProfileCpuPercentTenths(serialDebugWorstAudioCpuTenths);
    char line[128];
    snprintf(line,
             sizeof(line),
             "Audio cpu avg/max/worst: %s/%s/%s, underruns/overruns/max: %lu/%lu/%lu us",
             avgCpuText.c_str(),
             maxCpuText.c_str(),
             worstCpuText.c_str(),
             static_cast<unsigned long>(isrProfileDmaUnderrunCount),
             static_cast<unsigned long>(isrProfileOverrunCount),
             static_cast<unsigned long>(isrProfileMaxUs));
    Serial.println(line);
  }
}
/*
    ISR cycle profiling — lightweight timing measurement for the
    DMA audio buffer renderer. Tracks min/max/average microseconds
    per filled audio block. Enabled/disabled at runtime via
    isrProfilingEnabled flag. Stats are read and reset atomically
    from Core 0 via readAndResetISRProfile().
  */
volatile bool isrProfilingEnabled = false;
volatile uint32_t isrCycleMin   = UINT32_MAX;
volatile uint32_t isrCycleMax   = 0;
volatile uint64_t isrCycleSum   = 0;
volatile uint32_t isrCycleCount = 0;
volatile uint32_t isrProfileMinUs  = 0;
volatile uint32_t isrProfileMaxUs  = 0;
volatile uint32_t isrProfileAvgUs  = 0;
volatile uint32_t isrProfileCount  = 0;
volatile uint32_t isrCycleAvailableUs = 0;
volatile uint32_t isrProfileAvailableUs = 0;
volatile uint32_t isrCycleOverrunCount = 0;
volatile uint32_t isrCycleReleaseStartCount = 0;
volatile uint32_t isrCyclePiezoScaleCount = 0;
volatile uint8_t isrCycleMaxVoices = 0;
volatile uint8_t isrCycleMaxFlags = 0;
volatile uint32_t isrProfileOverrunCount = 0;
volatile uint32_t isrProfileReleaseStartCount = 0;
volatile uint32_t isrProfilePiezoScaleCount = 0;
volatile uint32_t isrProfileDmaUnderrunCount = 0;
volatile uint8_t isrProfileMaxVoices = 0;
volatile uint8_t isrProfileMaxFlags = 0;

void captureAndResetISRProfile(bool resumeProfiling) {
  // Briefly disable profiling to get a consistent snapshot
  isrProfilingEnabled = false;
  __dmb();  // data memory barrier
  isrProfileMinUs = (isrCycleMin == UINT32_MAX) ? 0 : isrCycleMin;
  isrProfileMaxUs = isrCycleMax;
  isrProfileCount = isrCycleCount;
  isrProfileAvgUs = (isrProfileCount > 0) ? (uint32_t)(isrCycleSum / isrProfileCount) : 0;
  isrProfileAvailableUs = isrCycleAvailableUs;
  isrProfileOverrunCount = isrCycleOverrunCount;
  isrProfileReleaseStartCount = isrCycleReleaseStartCount;
  isrProfilePiezoScaleCount = isrCyclePiezoScaleCount;
  isrProfileDmaUnderrunCount = audioDmaUnderrunCount;
  isrProfileMaxVoices = isrCycleMaxVoices;
  isrProfileMaxFlags = isrCycleMaxFlags;
  // Reset counters
  isrCycleMin = UINT32_MAX;
  isrCycleMax = 0;
  isrCycleSum = 0;
  isrCycleCount = 0;
  isrCycleAvailableUs = 0;
  isrCycleOverrunCount = 0;
  isrCycleReleaseStartCount = 0;
  isrCyclePiezoScaleCount = 0;
  audioDmaUnderrunCount = 0;
  isrCycleMaxVoices = 0;
  isrCycleMaxFlags = 0;
  __dmb();
  isrProfilingEnabled = resumeProfiling;
}

void readAndResetISRProfile() {
  captureAndResetISRProfile(true);
}

void startISRProfileCapture() {
  captureAndResetISRProfile(true);
  sendToLog("ISR profile started.");
}

uint32_t profileCpuTenths(uint32_t usedUs, uint32_t availableUs) {
  if (availableUs == 0) {
    return 0;
  }
  return static_cast<uint32_t>(
    (static_cast<uint64_t>(usedUs) * 1000ull + (availableUs / 2u)) / availableUs);
}

std::string formatProfileCpuPercentTenths(uint32_t tenths) {
  return std::to_string(tenths / 10u) + "." + std::to_string(tenths % 10u) + "%";
}

std::string formatProfileCpuPercent(uint32_t usedUs, uint32_t availableUs) {
  if (availableUs == 0) {
    return "n/a";
  }
  return formatProfileCpuPercentTenths(profileCpuTenths(usedUs, availableUs));
}

void stopISRProfileCaptureAndLog() {
  captureAndResetISRProfile(false);
  std::string maxFlags = "";
  if (isrProfileMaxFlags & ISR_PROFILE_FLAG_RELEASE_START) {
    maxFlags += "release";
  }
  if (isrProfileMaxFlags & ISR_PROFILE_FLAG_PIEZO_SCALE) {
    if (!maxFlags.empty()) {
      maxFlags += "+";
    }
    maxFlags += "piezo";
  }
  if (maxFlags.empty()) {
    maxFlags = "steady";
  }
  sendToLog(
    "Audio profile min/avg/max/count: " +
    std::to_string(isrProfileMinUs) + "/" +
    std::to_string(isrProfileAvgUs) + "/" +
    std::to_string(isrProfileMaxUs) + " us, " +
    std::to_string(isrProfileCount) + " blocks, cpu min/avg/max: " +
    formatProfileCpuPercent(isrProfileMinUs, isrProfileAvailableUs) + "/" +
    formatProfileCpuPercent(isrProfileAvgUs, isrProfileAvailableUs) + "/" +
    formatProfileCpuPercent(isrProfileMaxUs, isrProfileAvailableUs) + ", overruns: " +
    std::to_string(isrProfileOverrunCount) + ", release starts: " +
    std::to_string(isrProfileReleaseStartCount) + ", piezo blocks: " +
    std::to_string(isrProfilePiezoScaleCount) + ", max voices/flags: " +
    std::to_string(isrProfileMaxVoices) + "/" + maxFlags +
    ", dma underruns: " + std::to_string(isrProfileDmaUnderrunCount));
}

// @timing
/*
    This section of the code handles basic
    timekeeping stuff
  */
#include "hardware/timer.h"  // library of code to access the processor's clock functions
uint64_t runTime = 0;        // Program loop consistent variable for time in microseconds since power on
uint64_t lapTime = 0;        // Used to keep track of how long each loop takes. Useful for rate-limiting.
uint64_t loopTime = 0;       // Used to check speed of the loop
uint64_t RAM_FUNC(readClock)() {
  uint64_t temp = timer_hw->timerawh;
  return (temp << 32) | timer_hw->timerawl;
}
void timeTracker() {
  lapTime = runTime - loopTime;
  loopTime = runTime;     // Update previousTime variable to give us a reference point for next loop
  runTime = readClock();  // Store the current time in a uniform variable for this program loop
}
