#pragma once
#include "LedColor.h"
#include "LedTiming.h"
#include <stddef.h>
#include <stdint.h>
#include <string.h>

// Per-phase channel sums of an encoded bank: the current model's input. They
// travel with a bank so a few changed pixels can be re-encoded on their own.
struct LedBankSums {
  uint32_t phase[4] = {};
  uint32_t peak() const {
    uint32_t most = 0;
    for (uint32_t sum : phase) if (sum > most) most = sum;
    return most;
  }
};

// Replaces one pixel in all four phases of an encoded bank and keeps the sums
// in step. The bytes it replaces are read back from the bank itself.
inline void encodeLedPixel(uint32_t* words, size_t count, size_t pixel, LedColor color,
                           uint8_t phases, LedBankSums& sums) {
  const size_t phaseWords = 1 + count * 3 / 4;
  uint16_t channels[] = {quantizeLedChannel(color.g, phases),
                         quantizeLedChannel(color.r, phases),
                         quantizeLedChannel(color.b, phases)};
  for (unsigned phase = 0; phase < 4; ++phase) {
    uint32_t* payload = words + phase * phaseWords + 1;
    // Rotate whole pixels; equal RGB channels pulse together to preserve whites.
    uint8_t shiftedPhase = (phase + pixel) % phases;
    for (unsigned channel = 0; channel < 3; ++channel) {
      uint8_t value = ledChannelPhase(channels[channel], phases, shiftedPhase);
      size_t byteIndex = pixel * 3 + channel;
      unsigned shift = 24 - 8 * (byteIndex % 4);
      uint32_t& word = payload[byteIndex / 4];
      sums.phase[phase] += value;
      sums.phase[phase] -= (word >> shift) & 255u;
      word = (word & ~(255u << shift)) | (static_cast<uint32_t>(value) << shift);
    }
  }
}

// Four physical phases in every DMA cycle. 9-bit banks contain A,B,A,B;
// 8-bit banks repeat the same frame. count must be a multiple of four.
inline uint32_t encodeLedBank(uint32_t* words, const LedColor* frame, size_t count,
                              uint8_t phases, uint16_t scale, LedBankSums* sumsOut = nullptr) {
  const size_t phaseWords = 1 + count * 3 / 4;
  memset(words, 0, 4 * phaseWords * sizeof(uint32_t));
  LedBankSums sums;
  for (unsigned phase = 0; phase < 4; ++phase) words[phase * phaseWords] = ledFrameHeader(count, LED_FRAME_PERIOD_MIN_US);
  for (size_t pixel = 0; pixel < count; ++pixel) {
    encodeLedPixel(words, count, pixel, scaleLedColor16(frame[pixel], scale), phases, sums);
  }
  if (sumsOut) *sumsOut = sums;
  return sums.peak();
}

// The conservative model: 1mA idle/pixel + 20mA/channel. Sums are compared
// before rounding to mA. Zero milliamps means no limit.
inline uint32_t ledAllowedChannelSum(size_t count, uint16_t currentLimitMilliamps) {
  if (currentLimitMilliamps == 0) return UINT32_MAX;
  return currentLimitMilliamps > count ? (currentLimitMilliamps - count) * 255u / 20u : 0;
}

// Returns true when the frame was encoded at full scale; sumsOut then
// describes the bank and later frames may update it pixel by pixel.
inline bool encodeLimitedLedBank(uint32_t* words, const LedColor* frame, size_t count,
                                  uint8_t phases, uint16_t currentLimitMilliamps,
                                  LedBankSums* sumsOut = nullptr) {
  uint32_t peak = encodeLedBank(words, frame, count, phases, 65535, sumsOut);
  uint32_t allowed = ledAllowedChannelSum(count, currentLimitMilliamps);
  if (peak <= allowed) return true;
  uint16_t low = 0, high = 65535;
  // Per-phase quantization is monotone. A bounded search finds a safe scale,
  // one common scale for every phase.
  for (unsigned iteration = 0; iteration < 16; ++iteration) {
    uint16_t mid = low + (static_cast<uint32_t>(high) - low + 1) / 2;
    if (encodeLedBank(words, frame, count, phases, mid) <= allowed) low = mid;
    else high = mid - 1;
  }
  encodeLedBank(words, frame, count, phases, low);
  return false;
}

// Re-encodes only the pixels that differ from previousFrame, in a bank that
// holds previousFrame at full scale with these sums. False means the result
// would exceed the limit: the bank is then unusable and needs a limited encode.
inline bool updateLedBank(uint32_t* words, const LedColor* frame, const LedColor* previousFrame,
                          size_t count, uint8_t phases, uint16_t currentLimitMilliamps,
                          LedBankSums& sums) {
  for (size_t pixel = 0; pixel < count; ++pixel) {
    if (frame[pixel] != previousFrame[pixel]) {
      encodeLedPixel(words, count, pixel, frame[pixel], phases, sums);
    }
  }
  return sums.peak() <= ledAllowedChannelSum(count, currentLimitMilliamps);
}

// Timing lives in the same immutable bank as its pixels. A timing-only edit
// changes the header, so the transport's duplicate-bank check cannot drop it.
inline void setLedBankFramePeriod(uint32_t* words, size_t count, int periodMicros) {
  const size_t phaseWords = 1 + count * 3 / 4;
  for (unsigned phase = 0; phase < 4; ++phase) {
    words[phase * phaseWords] = ledFrameHeader(count, periodMicros);
  }
}
