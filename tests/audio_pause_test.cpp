#include "../src/firmware/synth/AudioPause.h"

#include <cassert>
#include <thread>

int main() {
  {
    AudioPauseGate gate;
    assert(!gate.hold() && !gate.requested() && !gate.acknowledged() && !gate.nested());
    assert(!gate.end());  // An unmatched end must not restart audio.

    // An engine change inside a flash save: only the save restarts audio.
    assert(gate.begin());
    assert(gate.requested() && !gate.acknowledged());
    assert(gate.hold() && gate.acknowledged());
    assert(!gate.begin() && gate.acknowledged());
    assert(!gate.end());
    assert(gate.hold() && gate.requested());
    assert(gate.end());
    assert(gate.hold());  // Still held while Core 0 restarts the transport.
    gate.release();
    assert(!gate.hold() && !gate.requested());

    // The answer to the previous pause does not count for the next one.
    assert(gate.begin() && !gate.acknowledged());

    // The save continues without an answer, but the engine change inside it
    // must still see that Core 1 has not stopped.
    assert(!gate.begin() && !gate.acknowledged());
    assert(!gate.end() && gate.end());
    gate.release();
    assert(!gate.end());
  }
  {
    // Core 1 is never inside its work between acknowledgement and release.
    AudioPauseGate gate;
    std::atomic<bool> inside{false}, stop{false};
    std::thread core1([&] {
      while (!stop.load()) {
        if (gate.hold()) { std::this_thread::yield(); continue; }
        inside = true;
        for (int i = 0; i < 20; ++i) std::this_thread::yield();
        inside = false;
      }
    });
    for (int i = 1; i <= 2000; ++i) {
      assert(gate.begin());
      while (!gate.acknowledged()) std::this_thread::yield();
      assert(!gate.begin() && gate.acknowledged());
      assert(!inside);
      std::this_thread::yield();
      assert(!gate.end() && gate.end());
      assert(!inside);
      gate.release();
    }
    stop = true;
    core1.join();
  }
}
