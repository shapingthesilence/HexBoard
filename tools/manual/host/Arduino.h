// The Arduino core as the manual's simulator provides it: enough of the API
// for the firmware, GEM and U8g2 to compile unchanged for a desktop or a
// browser. Time, pins and serial ports belong to the simulator (simulator.cpp).
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdarg>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

using byte = uint8_t;
using boolean = bool;
using word = uint16_t;
using pin_size_t = uint8_t;

#ifndef ARDUINO
#define ARDUINO 10819  // The build passes the same value to the C sources, whose structures depend on it.
#endif
#define PROGMEM
#define PGM_P const char*
#define PSTR(text) (text)
#define F(text) (text)
#define pgm_read_byte(address) (*reinterpret_cast<const uint8_t*>(address))
#define pgm_read_word(address) (*reinterpret_cast<const uint16_t*>(address))
#define pgm_read_dword(address) (*reinterpret_cast<const uint32_t*>(address))
#define pgm_read_ptr(address) (*reinterpret_cast<void* const*>(address))
#define strlen_P strlen
#define strcpy_P strcpy
#define strncpy_P strncpy
#define memcpy_P memcpy
#define __not_in_flash_func(name) name
#define __no_inline_not_in_flash_func(name) name
#define __time_critical_func(name) name
#define __isr
#define __in_flash(group)
#define __not_in_flash(group)
#define __dmb(...) static_cast<void>(0)
using uint = unsigned int;
#define __dsb(...) static_cast<void>(0)
#define __isb(...) static_cast<void>(0)

constexpr uint8_t LOW = 0, HIGH = 1;
constexpr uint8_t INPUT = 0, OUTPUT = 1, INPUT_PULLUP = 2, INPUT_PULLDOWN = 3;
constexpr uint8_t DEC = 10, HEX = 16, OCT = 8, BIN = 2;
constexpr uint8_t SERIAL_8N1 = 0;
constexpr double PI = 3.14159265358979323846, TWO_PI = 2 * PI;
#define bitRead(value, bit) (((value) >> (bit)) & 1)
#define bitSet(value, bit) ((value) |= (1UL << (bit)))
#define bitClear(value, bit) ((value) &= ~(1UL << (bit)))
#define lowByte(value) static_cast<uint8_t>((value) & 0xff)
#define highByte(value) static_cast<uint8_t>(((value) >> 8) & 0xff)
#define constrain(value, low, high) ((value) < (low) ? (low) : ((value) > (high) ? (high) : (value)))
// As the Arduino core: mixed argument types are allowed.
template <class A, class B> constexpr auto min(const A& a, const B& b) -> decltype((b < a) ? b : a) { return (b < a) ? b : a; }
template <class A, class B> constexpr auto max(const A& a, const B& b) -> decltype((b < a) ? a : b) { return (a < b) ? b : a; }

// The simulator's clock: microseconds since power-on (see pico/time.h).
uint64_t simulatedClock();
inline unsigned long micros() { return static_cast<unsigned long>(simulatedClock()); }
inline unsigned long millis() { return static_cast<unsigned long>(simulatedClock() / 1000); }
inline void delay(unsigned long) {}
inline void delayMicroseconds(unsigned int) {}
inline void yield() {}

// Pins: the encoder's switch and phases are the only ones the menu reads.
uint8_t simulatedPin(uint8_t pin);
inline void pinMode(uint8_t, uint8_t) {}
inline void digitalWrite(uint8_t, uint8_t) {}
inline int digitalRead(uint8_t pin) { return simulatedPin(pin); }
inline void analogWrite(uint8_t, int) {}
inline int analogRead(uint8_t) { return 0; }
inline void analogWriteFreq(uint32_t) {}
inline void analogWriteRange(uint32_t) {}
inline void analogWriteResolution(int) {}
inline void noInterrupts() {}
inline void interrupts() {}
inline long random(long limit) { return limit > 0 ? std::rand() % limit : 0; }
inline long random(long low, long high) { return high > low ? low + std::rand() % (high - low) : low; }
inline void randomSeed(unsigned long seed) { std::srand(static_cast<unsigned>(seed)); }
inline long map(long value, long inLow, long inHigh, long outLow, long outHigh) {
  return inHigh == inLow ? outLow : (value - inLow) * (outHigh - outLow) / (inHigh - inLow) + outLow;
}
char* dtostrf(double value, signed char width, unsigned char precision, char* out);
char* itoa(int value, char* out, int base);
char* utoa(unsigned value, char* out, int base);
char* ltoa(long value, char* out, int base);
char* ultoa(unsigned long value, char* out, int base);

class String {
public:
  String() = default;
  String(const char* text) : text_(text ? text : "") {}
  String(const std::string& text) : text_(text) {}
  const char* c_str() const { return text_.c_str(); }
  unsigned length() const { return static_cast<unsigned>(text_.size()); }
  bool endsWith(const char* suffix) const {
    const size_t n = std::strlen(suffix);
    return text_.size() >= n && text_.compare(text_.size() - n, n, suffix) == 0;
  }
  bool startsWith(const char* prefix) const { return text_.rfind(prefix, 0) == 0; }
  bool equals(const char* other) const { return text_ == other; }
  bool operator==(const char* other) const { return text_ == other; }
  bool operator!=(const char* other) const { return text_ != other; }
  char operator[](unsigned index) const { return index < text_.size() ? text_[index] : 0; }
  String substring(unsigned from, unsigned to = ~0u) const {
    return from >= text_.size() ? String() : String(text_.substr(from, to == ~0u ? std::string::npos : to - from));
  }
  int lastIndexOf(char c) const { const auto at = text_.rfind(c); return at == std::string::npos ? -1 : static_cast<int>(at); }
  int indexOf(char c) const { const auto at = text_.find(c); return at == std::string::npos ? -1 : static_cast<int>(at); }
  bool isEmpty() const { return text_.empty(); }
private:
  std::string text_;
};

class Print {
public:
  virtual ~Print() = default;
  virtual size_t write(uint8_t value) = 0;
  virtual size_t write(const uint8_t* data, size_t size) {
    size_t written = 0;
    while (size--) written += write(*data++);
    return written;
  }
  size_t write(const char* text) { return text ? write(reinterpret_cast<const uint8_t*>(text), std::strlen(text)) : 0; }
  size_t write(const char* data, size_t size) { return write(reinterpret_cast<const uint8_t*>(data), size); }
  size_t print(const char* text) { return write(text); }
  size_t print(const String& text) { return write(text.c_str()); }
  size_t print(const std::string& text) { return write(text.c_str()); }
  size_t print(char value) { return write(static_cast<uint8_t>(value)); }
  size_t print(unsigned char value, int base = 10) { return printNumber(value, base); }
  size_t print(int value, int base = 10) { return printSigned(value, base); }
  size_t print(unsigned int value, int base = 10) { return printNumber(value, base); }
  size_t print(long value, int base = 10) { return printSigned(value, base); }
  size_t print(unsigned long value, int base = 10) { return printNumber(value, base); }
  size_t print(long long value, int base = 10) { return printSigned(value, base); }
  size_t print(unsigned long long value, int base = 10) { return printNumber(value, base); }
  size_t print(double value, int digits = 2) {
    char text[40];
    std::snprintf(text, sizeof(text), "%.*f", digits, value);
    return write(text);
  }
  size_t println() { return write("\r\n"); }
  template <typename Value> size_t println(const Value& value) { return print(value) + println(); }
  template <typename Value> size_t println(const Value& value, int format) { return print(value, format) + println(); }
  size_t printf(const char* format, ...) {
    char text[256];
    va_list arguments;
    va_start(arguments, format);
    std::vsnprintf(text, sizeof(text), format, arguments);
    va_end(arguments);
    return write(text);
  }
  virtual void flush() {}
private:
  size_t printSigned(long long value, int base) {
    if (base == 10 && value < 0) return write('-') + printNumber(static_cast<unsigned long long>(-value), 10);
    return printNumber(static_cast<unsigned long long>(value), base);
  }
  size_t printNumber(unsigned long long value, int base) {
    char text[70], *at = text + sizeof(text) - 1;
    *at = 0;
    if (base < 2) base = 10;
    do { const int digit = static_cast<int>(value % base); *--at = static_cast<char>(digit < 10 ? '0' + digit : 'A' + digit - 10); value /= base; } while (value);
    return write(at);
  }
};

class Stream : public Print {
public:
  virtual int available() { return 0; }
  virtual int read() { return -1; }
  virtual int peek() { return -1; }
  size_t readBytes(uint8_t*, size_t) { return 0; }
  size_t readBytes(char*, size_t) { return 0; }
  void setTimeout(unsigned long) {}
};

// USB serial and the MIDI jack: nothing is connected, and output is dropped.
class SimulatedSerial : public Stream {
public:
  using Print::write;
  void begin(unsigned long = 0, uint16_t = 0) {}
  void end() {}
  void setTX(uint8_t) {}
  void setRX(uint8_t) {}
  void setFIFOSize(size_t) {}
  size_t write(uint8_t) override { return 1; }
  size_t write(const uint8_t*, size_t size) override { return size; }
  int availableForWrite() { return 64; }
  explicit operator bool() const { return false; }
  bool dtr() const { return false; }
};
extern SimulatedSerial Serial, Serial1, Serial2;

struct SimulatedRP2040 {
  int getFreeHeap() { return 40000; }
  int getUsedHeap() { return 20000; }
  int getTotalHeap() { return 60000; }
  uint32_t getCycleCount() { return 0; }
  uint32_t f_cpu() { return 250000000; }
  void rebootToBootloader() {}
  void reboot() {}
  void restart() {}
  void wdt_reset() {}
  void idleOtherCore() {}
  void resumeOtherCore() {}
  void enableDoubleResetBootloader() {}
  const char* getChipID() { return "SIMULATED"; }
  int cpuid() { return 0; }
};
extern SimulatedRP2040 rp2040;
extern "C" char __StackLimit, __bss_end__;

#include "pico/time.h"
#include "hardware/gpio.h"
