#pragma once
#include "Arduino.h"
// The OLED's bus. The simulator shows the frame buffer itself (simulator.cpp).
class TwoWire {
public:
  void setSDA(uint8_t) {}
  void setSCL(uint8_t) {}
  void setClock(uint32_t) {}
  void begin() {}
  void end() {}
  void beginTransmission(uint8_t) {}
  uint8_t endTransmission(bool = true) { return 0; }
  size_t write(uint8_t) { return 1; }
  size_t write(const uint8_t*, size_t size) { return size; }
};
extern TwoWire Wire;
