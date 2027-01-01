#pragma once

#include <atomic>
#include <cstdint>

// Stops Core 1's audio work while Core 0 writes flash or replaces an engine.
// Pauses nest: a sampler upload holds one for its whole transfer and replaces
// the engine inside it, so only the outermost end() may restart audio.
//
// Each pause has its own number, which Core 1 echoes from its loop once it is
// outside the renderer. A late answer to an earlier pause never matches.
class AudioPauseGate {
public:
  // Core 0. True when this is the outermost pause.
  bool begin() {
    if (depth++) return false;
    if (!++sequence) ++sequence;
    request.store(sequence, std::memory_order_release);
    return true;
  }
  // Core 0. True when the outermost pause ended: restart audio, then release().
  bool end() { return depth && --depth == 0; }
  void release() { request.store(0, std::memory_order_release); }
  bool nested() const { return depth != 0; }
  // Core 0. True once Core 1 has left the renderer for the current pause.
  bool acknowledged() const {
    return depth && answer.load(std::memory_order_acquire) == request.load(std::memory_order_relaxed);
  }

  // Core 1 loop. True while paused; call only from outside the renderer.
  __attribute__((always_inline)) inline bool hold() {
    const uint32_t current = request.load(std::memory_order_acquire);
    if (!current) return false;
    answer.store(current, std::memory_order_release);
    return true;
  }
  // Core 1 interrupt. Does not answer: it may have interrupted the renderer.
  __attribute__((always_inline)) inline bool requested() const {
    return request.load(std::memory_order_acquire) != 0;
  }

private:
  std::atomic<uint32_t> request{0};  // 0 while audio runs, else the pause number
  std::atomic<uint32_t> answer{0};
  uint32_t sequence = 0;
  uint8_t depth = 0;
};
