#pragma once

#include <atomic>
#include <cstdint>

// Runs one full-screen app in the engine region in place of the sound engine, and
// loads synth apps there for synth/SynthAppEngine.cpp. Everything is Core 0 only
// except appRunning() and serviceAppCore1().

extern std::atomic<bool> appRunningFlag;
// True while a full-screen app owns the region, the keys, the encoder, lights and screen.
// Always inlined: the key scan runs from RAM and must not call into flash.
__attribute__((always_inline)) inline bool appRunning() { return appRunningFlag.load(std::memory_order_relaxed); }

// Starts the app on the next main loop pass, outside the caller's menu or parser.
// `onBoard` is true only for a choice in the Apps menu, and only that can approve a
// new app. The USB serial port starts approved ones. Sync cannot start any.
void requestApp(const uint8_t* objectId, bool onBoard);
void requestAppExit();
// Main loop. Returns true while an app runs and nothing else may.
bool serviceAppHost();
// After boot: says so if an app forced the last restart.
void reportAppRestart();

// Input, from the key scan, the encoder and the MIDI parser.
void appKeyEvent(uint8_t key, bool down);
void appEncoderTurn(int8_t steps);
void appEncoderButton(bool down);
void appMidiMessage(uint8_t status, uint8_t data1, uint8_t data2);

// Core 1 loop: runs an app's core1_run, which has the core until it returns.
void serviceAppCore1();
