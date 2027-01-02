#include "SequencerPerformanceMonitor.h"

#include "SequencerMemory.h"
#include "../app/DiagnosticsTiming.h"
#include "../storage/Settings.h"

namespace sequencer {
namespace {

constexpr uint64_t kPerformanceRefreshMicros = 250000ULL;
constexpr uint16_t kMaxDisplayedPercent = 999;

struct Data {
  bool active = false;
  bool previousIsrProfilingEnabled = false;
  uint64_t lastSampleAt = 0;
  SequencerPerformanceSnapshot snapshot;
};
Data* data = nullptr;

uint16_t audioPercentFromProfile() {
  if (isrProfileCount == 0 || isrProfileAvailableUs == 0) {
    return 0;
  }

  uint32_t percent = static_cast<uint32_t>(
    (static_cast<uint64_t>(isrProfileAvgUs) * 100ULL + (isrProfileAvailableUs / 2ULL)) /
    isrProfileAvailableUs);
  return static_cast<uint16_t>(percent > kMaxDisplayedPercent ? kMaxDisplayedPercent : percent);
}

void refreshHeapStats() {
#if defined(ARDUINO_ARCH_RP2040)
  int usedHeap = rp2040.getUsedHeap();
  int totalHeap = rp2040.getTotalHeap();
  data->snapshot.heapUsedBytes = usedHeap > 0 ? static_cast<uint32_t>(usedHeap) : 0;
  data->snapshot.heapTotalBytes = totalHeap > 0 ? static_cast<uint32_t>(totalHeap) : 0;
#else
  data->snapshot.heapUsedBytes = 0;
  data->snapshot.heapTotalBytes = 0;
#endif
}

void refreshStorageStats() {
  FSInfo storageInfo;
  if (fileSystemExists && LittleFS.info(storageInfo)) {
    data->snapshot.storageAvailable = true;
    data->snapshot.storageUsedBytes = storageInfo.usedBytes;
    data->snapshot.storageTotalBytes = storageInfo.totalBytes;
    return;
  }

  data->snapshot.storageAvailable = false;
  data->snapshot.storageUsedBytes = 0;
  data->snapshot.storageTotalBytes = 0;
}

}  // namespace

bool allocatePerformanceMonitor() { return allocate(data); }
void freePerformanceMonitor() { release(data); }

bool performanceMonitorActive() {
  return data->active;
}

void resetPerformanceMonitorState() {
  if (data->active) {
    hidePerformanceMonitor();
  }
  data->active = false;
  data->lastSampleAt = 0;
  data->snapshot = SequencerPerformanceSnapshot{};
}

void showPerformanceMonitor() {
  if (data->active) {
    refreshPerformanceMonitorStats(false);
    return;
  }

  data->previousIsrProfilingEnabled = isrProfilingEnabled;
  data->active = true;
  data->lastSampleAt = 0;
  resetMidiInputMonitorStats();
  isrProfilingEnabled = true;
  readAndResetISRProfile();
  refreshPerformanceMonitorStats(true);
}

void hidePerformanceMonitor() {
  if (!data->active) {
    return;
  }

  data->active = false;
  data->lastSampleAt = 0;
  isrProfilingEnabled = data->previousIsrProfilingEnabled;
}

void refreshPerformanceMonitorStats(bool forceRefresh) {
  if (!data->active) {
    return;
  }

  if (!forceRefresh &&
      data->lastSampleAt != 0 &&
      (runTime - data->lastSampleAt) < kPerformanceRefreshMicros) {
    return;
  }

  refreshHeapStats();
  refreshStorageStats();
  readAndResetISRProfile();
  data->snapshot.audioEnginePercent = audioPercentFromProfile();
  data->snapshot.midi = midiInputMonitorStats();
  data->lastSampleAt = runTime;
}

const SequencerPerformanceSnapshot& performanceMonitorSnapshot() {
  return data->snapshot;
}

void formatPerformanceMonitorByteLabel(uint64_t bytes, char* out, size_t outSize) {
  if (out == nullptr || outSize == 0) {
    return;
  }

  if (bytes >= (1024ULL * 1024ULL)) {
    snprintf(out,
             outSize,
             "%lluM",
             static_cast<unsigned long long>((bytes + (512ULL * 1024ULL)) / (1024ULL * 1024ULL)));
  } else if (bytes >= 1024ULL) {
    snprintf(out, outSize, "%lluK", static_cast<unsigned long long>((bytes + 512ULL) / 1024ULL));
  } else {
    snprintf(out, outSize, "%lluB", static_cast<unsigned long long>(bytes));
  }
}

}  // namespace sequencer
