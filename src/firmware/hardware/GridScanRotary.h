#pragma once

#include "../FirmwareModule.h"

void setupHardware();
void setupRotary();
void dealWithRotary();
// A button that is down now does nothing in the menus when it is released.
void ignoreHeldRotaryButton();
void RAM_FUNC(readHexes)();
void RAM_FUNC(updateWheels)();
void startRotarySampling();
