#pragma once
#include "Arduino.h"
// USB MIDI with no host attached: nothing arrives and what is sent is dropped.
struct midiEventPacket_t { uint8_t header, byte1, byte2, byte3; };
class SimulatedMidiUsb {
public:
  void begin() {}
  void setName(const char*) {}
  bool connected() { return false; }
  uint32_t available() { return 0; }
  int read() { return -1; }
  void sendMIDI(midiEventPacket_t) {}
  bool writePacket(const uint8_t*) { return true; }
  size_t write(uint8_t) { return 1; }
  size_t write(const uint8_t*, size_t size) { return size; }
  void flush() {}
};
extern SimulatedMidiUsb MidiUSB;
