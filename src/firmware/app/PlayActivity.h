#pragma once

// True while a key or command button is down, the sequencer transport runs, or
// a host transfer owns the board. An RP2040 flash write mutes audio and pauses
// scanning on both cores, so background flash work waits for this to clear.
bool instrumentBusy();
