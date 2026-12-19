#pragma once
#include "Arduino.h"
struct mutex_t {};
inline bool mutex_try_enter(mutex_t*, uint32_t*) { return true; }
inline void mutex_exit(mutex_t*) {}
struct SimulatedUsb {
  mutex_t mutex;
  void setManufacturer(const char*) {}
  void setProduct(const char*) {}
  void setVIDPID(uint16_t, uint16_t) {}
  void disconnect() {}
  void connect() {}
};
extern SimulatedUsb USB;
