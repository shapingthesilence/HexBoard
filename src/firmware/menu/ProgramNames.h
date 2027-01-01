#pragma once

#include "../FirmwareModule.h"

// "None" and 128 programs each.
constexpr uint8_t PROGRAM_NAME_COUNT = 129;
extern SelectOptionByte optionByteRolandMT32[PROGRAM_NAME_COUNT];
extern SelectOptionByte optionByteGeneralMidi[PROGRAM_NAME_COUNT];
