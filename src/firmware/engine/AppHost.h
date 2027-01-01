#pragma once

#include <atomic>
#include <cstdint>

// Runs one app in the engine region in place of the sound engine. Everything is
// Core 0 only except appRunning() and serviceAppCore1().

extern std::atomic<bool> appRunningFlag;
// True while an app owns the region, the keys, the encoder, lights and screen.
// Always inlined: the key scan runs from RAM and must not call into flash.
__attribute__((always_inline)) inline bool appRunning() { return appRunningFlag.load(std::memory_order_relaxed); }

uint8_t appCount();
const char* appName(uint8_t index);
// Starts the app on the next main loop pass, outside the caller's menu or parser.
void requestApp(uint8_t index);
void requestAppExit();
// Main loop. Returns true while an app runs and nothing else may.
bool serviceAppHost();
// After boot: says so if the last restart was forced by an app that hung.
void reportAppRestart();

// Input, from the key scan and the encoder.
void appKeyEvent(uint8_t key, bool down);
void appEncoderTurn(int8_t steps);
void appEncoderButton(bool down);

// Core 1 loop: runs an app's core1_run, which has the core until it returns.
void serviceAppCore1();
