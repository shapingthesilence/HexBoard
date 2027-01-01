#pragma once

#ifndef HEXBOARD_ENABLE_SAMPLER
#error "Build HexBoard with make, not the Arduino IDE. See Building The Firmware in README.md."
#endif

void hexboardSetup();
void hexboardLoop();
void hexboardSetup1();
void hexboardLoop1();
