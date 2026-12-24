#pragma once
#include "../config/FeatureFlags.h"

// Raise both for a release. HexBoard Sync compares the first with the newest
// release on GitHub and offers the update; the menu shows the second.
#define HEXBOARD_FIRMWARE_NUMBER "2.0.0"
constexpr char HEXBOARD_FIRMWARE_LABEL[] = "Firmware 2.0";

// The Sequencer build says so, and Sync then offers the Sequencer files.
#if HEXBOARD_ENABLE_SEQUENCER
constexpr char HEXBOARD_FIRMWARE_VERSION[] = HEXBOARD_FIRMWARE_NUMBER "+sequencer";
#else
constexpr char HEXBOARD_FIRMWARE_VERSION[] = HEXBOARD_FIRMWARE_NUMBER;
#endif
