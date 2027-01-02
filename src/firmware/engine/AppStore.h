#pragma once

#include <cstddef>
#include <cstdint>
#include <LittleFS.h>
#include "AppImage.h"

// The apps this board has: the ones built into the firmware, then the ones Sync
// installed. An installed app is its image in /apps/<object id>.hbapp, followed by
// one more byte until somebody first picks it on the board. Nothing is kept in RAM
// or indexed, and nothing runs from here: see AppHost.

// The size the linker always gives the engine region.
constexpr uint32_t APP_MAX_BYTES = CompactSampler::kPcmBytes;
constexpr uint8_t INSTALLED_APP_MAX_COUNT = 16;
// Handles of built-in apps. An installed app's handle is its place in the
// directory, which changes when one is installed or removed.
constexpr uint16_t BUILTIN_APP_HANDLE = 0x2000;

// New: it could run, but it came over MIDI and nobody has picked it on the board yet.
enum class AppState : uint8_t { Ready, New, NeedsNewerFirmware, NeedsUpdate, Damaged };

struct AppRecord {
  // The header up to app_version. The id of an installed app is its file's, and an
  // unreadable name is replaced, so every app can be shown and removed.
  uint8_t identity[AppImage::kIdentityBytes];
  AppState state;  // From the header; the code is checked when it is installed and started.
  bool synth;      // A synth app. Known only for an app that can run.

  const uint8_t* objectId() const { return identity + AppImage::kObjectIdOffset; }
  const char* name() const { return reinterpret_cast<const char*>(identity + AppImage::kNameOffset); }
};

// An app's image, in flash or in an open file.
struct AppSource {
  const uint8_t* image = nullptr;
  File file;
  uint32_t bytes = 0;
  AppRecord app;
};

using AppVisitor = bool (*)(void* context, uint16_t handle, const AppRecord& app);
// Visits every app until `visit` returns false.
void visitApps(AppVisitor visit, void* context);
bool findApp(uint16_t handle, AppRecord& app);
bool isBuiltinApp(const uint8_t* objectId);
// Opens an app whatever its state. False if it is gone. A built-in app comes first.
bool openApp(const uint8_t* objectId, AppSource& source);

// Checks a complete uploaded file and moves it into place, over an older version
// if there is one. Until that single step the older version stays. Returns 0 or a
// PRESET_SYNC_ERROR. The caller has made flash writes safe.
uint8_t installApp(const char* stagedPath);
bool removeInstalledApp(const uint8_t* objectId);
// Somebody picked a New app on the board: it is Ready until it is replaced.
void acceptInstalledApp(const AppRecord& app);
