#pragma once

#include <cstdint>

// Decides which held key an arpeggiator plays and when. The board owns the
// sound: it passes the time in microseconds and a Voices object with
//   bool before(uint8_t a, uint8_t b)  whether a sorts below b; keys never tie
//   void start(uint8_t key)
//   void stop()                        ends the note started last
//
// A board may define ARPEGGIATOR_CODE to place the time-critical functions. If
// that names a section, nothing else may use the same section. GCC 12 silently
// ignores a section here and GCC 16 honors it, so check the addresses of the
// hexcore functions in the ELF after changing compilers.
#ifndef ARPEGGIATOR_CODE
#define ARPEGGIATOR_CODE
#endif

namespace hexcore {

enum class ArpeggiatorOrder : uint8_t { Up, Down, Played, ReversePlayed, UpDown, DownUp, Random };

template <unsigned kKeys>
class Arpeggiator {
  static_assert(kKeys > 0 && kKeys <= 255, "Keys are counted in one byte");

 public:
  bool empty() const { return count_ == 0; }

  // The key pressed last; there must be one.
  uint8_t newest() const { return played_[count_ - 1]; }

  ARPEGGIATOR_CODE bool holds(uint8_t key) const { return find(key) < count_; }

  // Holding a key again makes it the newest.
  ARPEGGIATOR_CODE void hold(uint8_t key) {
    release(key);
    if (count_ == kKeys) return;
    played_[count_++] = key;
    keysChanged_ = true;
  }

  // Does not end the key's note; closeGate() does.
  ARPEGGIATOR_CODE void release(uint8_t key) {
    unsigned i = find(key);
    if (i == count_) return;
    --count_;
    for (; i < count_; ++i) played_[i] = played_[i + 1];
    keysChanged_ = true;
    if (empty()) position_ = 0;
  }

  // Forgets the held keys and the open gate without calling stop().
  ARPEGGIATOR_CODE void clear() {
    count_ = 0;
    position_ = 0;
    gateOpen_ = false;
  }

  void setOrder(ArpeggiatorOrder order) {
    order_ = order;
    position_ = 0;
    keysChanged_ = true;  // Reversing the last result would be the slowest sort.
  }

  // Both apply to the note that is sounding.
  void setStep(uint32_t micros) {
    stepMicros_ = micros;
    updateGate();
  }
  void setGate(uint8_t percent) {
    if (percent == gatePercent_) return;
    gatePercent_ = percent;
    updateGate();
  }

  // Plays the first key of a phrase at once. The key need not be held.
  template <class Voices>
  ARPEGGIATOR_CODE void begin(uint8_t key, uint64_t now, Voices& voices) {
    stepStart_ = now;
    play(key, now, voices);
    if (!empty() && order_ != ArpeggiatorOrder::Random) position_ = 1;
  }

  // A step that plays late leaves the times of those after it, so the tempo
  // holds. After a pause of a step or more, one step plays and the next is
  // timed from it.
  template <class Voices>
  ARPEGGIATOR_CODE void service(uint64_t now, Voices& voices) {
    if (gateOpen_ && now - noteStart_ >= gateMicros_) closeGate(voices);
    const uint64_t elapsed = now - stepStart_;
    if (empty() || elapsed < stepMicros_) return;
    stepStart_ = elapsed - stepMicros_ < stepMicros_ ? stepStart_ + stepMicros_ : now;
    play(next(now, voices), now, voices);
  }

  template <class Voices>
  ARPEGGIATOR_CODE void closeGate(Voices& voices) {
    if (!gateOpen_) return;
    gateOpen_ = false;
    voices.stop();
  }

 private:
  ARPEGGIATOR_CODE unsigned find(uint8_t key) const {
    unsigned i = 0;
    while (i < count_ && played_[i] != key) ++i;
    return i;
  }

  void updateGate() {
    const uint32_t percent = stepMicros_ / 100;  // Split, so that it fits 32 bits.
    gateMicros_ = percent * gatePercent_ + (stepMicros_ - percent * 100) * gatePercent_ / 100;
  }

  template <class Voices>
  ARPEGGIATOR_CODE void play(uint8_t key, uint64_t now, Voices& voices) {
    closeGate(voices);
    noteStart_ = now;
    gateOpen_ = true;
    voices.start(key);
  }

  template <class Voices>
  ARPEGGIATOR_CODE uint8_t next(uint64_t now, Voices& voices) {
    const unsigned count = count_;
    if (order_ == ArpeggiatorOrder::Random) {
      random_ = random_ * 1664525u + 1013904223u + static_cast<uint32_t>(now);
      return played_[(random_ >> 16) % count];
    }
    // Up-down and down-up do not repeat the end notes.
    const bool both = order_ == ArpeggiatorOrder::UpDown || order_ == ArpeggiatorOrder::DownUp;
    const unsigned steps = both && count > 2 ? 2 * count - 2 : count;
    if (position_ >= steps) position_ = 0;
    unsigned index = position_++;
    if (index >= count) index = steps - index;
    if (order_ == ArpeggiatorOrder::Played) return played_[index];
    if (order_ == ArpeggiatorOrder::ReversePlayed) return played_[count - 1 - index];
    sort(order_ == ArpeggiatorOrder::Down || order_ == ArpeggiatorOrder::DownUp, voices);
    return sorted_[index];
  }

  // Runs at every step, because held keys can be retuned. Keeping the last
  // result makes that one comparison per key until the keys or order change.
  template <class Voices>
  ARPEGGIATOR_CODE void sort(bool descending, Voices& voices) {
    const unsigned count = count_;
    if (keysChanged_) {
      for (unsigned i = 0; i < count; ++i) sorted_[i] = played_[i];
      keysChanged_ = false;
    }
    for (unsigned i = 1; i < count; ++i) {
      uint8_t* place = &sorted_[i];
      const uint8_t key = *place;
      for (; place != sorted_; --place) {
        const uint8_t other = place[-1];
        if (!voices.before(descending ? other : key, descending ? key : other)) break;
        *place = other;
      }
      *place = key;
    }
  }

  uint64_t stepStart_ = 0;  // when the last step was due
  uint64_t noteStart_ = 0;  // when it played
  uint32_t stepMicros_ = 62500;
  uint32_t gateMicros_ = 62500;
  uint32_t random_ = 0xA341316Cu;
  uint16_t position_ = 0;
  uint8_t gatePercent_ = 100;
  uint8_t count_ = 0;
  ArpeggiatorOrder order_ = ArpeggiatorOrder::Up;
  bool gateOpen_ = false;
  bool keysChanged_ = false;
  uint8_t played_[kKeys] = {};
  uint8_t sorted_[kKeys] = {};
};

}  // namespace hexcore
