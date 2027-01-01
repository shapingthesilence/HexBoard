// Plays the same performance through the firmware's arpeggiator and through the
// reference scheduler, with the firmware's own voices. Run by test_arpeggiator.py.
#include "synth/SynthVoiceAllocation.cpp"
#include "arpeggiator_reference.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>

namespace {

struct Player {
  const char* name;
  void (*on)(byte);
  void (*off)(byte);
  void (*service)();
  void (*timing)();
  void (*order)();
  void (*reset)();
  bool (*noteOn)(float, byte, SynthPreviewNoteHandle&);
  void (*noteOff)(SynthPreviewNoteHandle&);
};
const Player firmware = {
  "firmware", trySynthNoteOn, trySynthNoteOff, arpeggiate, updateArpeggiatorTiming, updateArpeggiatorDirection, resetSynthFreqs,
  [](float frequency, byte note, SynthPreviewNoteHandle& handle) { return startSynthPreviewNote(0, frequency, note, 100, handle); },
  stopSynthPreviewNote
};
const Player expected = {
  "reference", reference::trySynthNoteOn, reference::trySynthNoteOff, reference::arpeggiate, reference::updateArpeggiatorTiming,
  reference::updateArpeggiatorDirection, reference::resetSynthFreqs, reference::startSynthPreviewNote, reference::stopSynthPreviewNote
};

SynthPreviewNoteHandle notes[4];

void startOver(const Player& play, uint64_t time, byte mode) {
  runTime = time;
  playbackMode = mode;
  for (Key& key : h) key = Key{};
  for (int i = SYNTH_PREVIEW_SLOT_START; i < BTN_COUNT; ++i) h[i].isCmd = true;  // As setupGrid() leaves them.
  pressedKeyIDs.clear();
  for (auto& note : notes) note = {};
  delegatedControlState.active = false;
  arpeggiator = {};
  reference::arpeggiateTime = reference::arpeggiateNoteTime = 0;
  reference::arpeggiatorRandomState = 0xA341316Cu;
  nextVoiceGeneration = 1;
  play.reset();
  play.timing();
  play.order();
  events.clear();
}

void press(const Player& play, int key) {
  h[key].timePressed = runTime;
  pressedKeyIDs.active[key] = true;
  play.on(key);
}

void lift(const Player& play, int key) {
  pressedKeyIDs.active[key] = false;
  play.off(key);
}

void endVoice(int channel) { publishVoiceFreed(channel, voiceGenerations[channel]); }

// The parts of the other core and of the main loop that come before the keys.
void serviceVoices() {
  bool refresh = false;
  for (int i = 0; i < POLYPHONY_LIMIT; ++i) {
    if (pendingSynthStealOwners[i] != NO_SYNTH_OWNER) finishSynthStealFade(i, envelopeStates[i], refresh);
    if (voiceEndsAt[i] && runTime >= voiceEndsAt[i]) {
      voiceEndsAt[i] = 0;
      endVoice(i);
    }
  }
  processEnvelopeReleases();
}

// +key starts, -key ends, ~key takes over a sounding note.
std::string textOf(uint64_t start) {
  std::string text;
  for (const Event& event : events) {
    char what = event.what == '=' ? '+' : event.what;
    if (what == 'f' && event.glide && !event.resetPhase) what = '~';
    if (what == '+' || what == '-' || what == '~') {
      text += (text.empty() ? "" : " ") + std::to_string(event.at - start) + what + std::to_string(event.key);
    }
  }
  return text;
}

// A script is a list of <micros><action>, each applied in the first loop at or
// after its time. Actions: +key -key, name=value, name<key>=value.
std::string perform(const Player& play, byte mode, const char* script, uint64_t start, uint64_t end, uint64_t loop) {
  synthBPM = 120;
  arpeggiatorDivision = 16;
  arpeggiatorNoteLength = 50;
  arpeggiatorDirection = ARP_DIRECTION_UP;
  releaseMicros = 50000;
  startOver(play, start, mode);
  const struct { int key; float frequency; } keys[] = { { 10, 200 }, { 20, 300 }, { 30, 400 }, { 40, 250 }, { 50, 300 } };
  for (auto& k : keys) {
    h[k.key].frequency = k.frequency;
    h[k.key].midiNoteIndex = h[k.key].note = k.key;
  }
  const char* at = script;
  char* rest;
  for (uint64_t time = 0; time <= end; time += loop) {
    while (*at && strtoull(at, &rest, 10) <= time) {
      char name[12] = "";
      int key = 0;
      unsigned long long value = 0;
      at = rest;
      if (*at == '+' || *at == '-') {
        runTime = start + time;
        sscanf(at + 1, "%d", &key);
        serviceVoices();
        (*at == '+' ? press : lift)(play, key);
      } else {
        sscanf(at, "%11[a-z]", name);
        sscanf(at + strlen(name), "%d", &key);
        if (const char* equals = strchr(at, '=')) value = strtoull(equals + 1, nullptr, 10);
        runTime = start + time;
        const std::string action = name;
        if (action == "length") arpeggiatorNoteLength = value;
        else if (action == "bpm") { synthBPM = value; play.timing(); }
        else if (action == "division") { arpeggiatorDivision = value; play.timing(); }
        else if (action == "order") { arpeggiatorDirection = value; play.order(); }
        else if (action == "mode") { playbackMode = value; play.reset(); }
        else if (action == "retune") h[key].frequency = value;
        else if (action == "refuse") h[key].isCmd = value;
        else if (action == "note") play.noteOn(value, 60, notes[key]);
        else if (action == "stop") play.noteOff(notes[key]);
        else if (action == "end") { assert(h[key].synthCh); endVoice(h[key].synthCh - 1); }
        else if (action == "busy") delegatedControlState.active = value;
        else if (action == "pause") time += value;
        else if (action == "reset") play.reset();
        else { printf("Unknown action in script: %s\n", at); exit(1); }
      }
      while (*at && *at != ' ') ++at;
      while (*at == ' ') ++at;
    }
    runTime = start + time;
    serviceVoices();
    play.service();
  }
  return textOf(start);
}

void check(const char* name, byte mode, const char* script, const char* want, uint64_t end, uint64_t loop = 1000) {
  // The second clock passes 32 bits during the performance; Random depends on the clock.
  for (uint64_t start : { uint64_t(0), (uint64_t(1) << 32) - 150000 }) {
    const std::string reference = perform(expected, mode, script, start, end, loop);
    const std::vector<Event> wanted = events;
    const std::string got = perform(firmware, mode, script, start, end, loop);
    const bool fixed = start == 0 || !strstr(script, "order=6");
    if (got != reference || events != wanted || (fixed && got != want)) {
      printf("%s, clock from %llu\n  script    %s\n  expected  %s\n  reference %s\n  firmware  %s\n",
             name, static_cast<unsigned long long>(start), script, want, reference.c_str(), got.c_str());
      exit(1);
    }
  }
}

#define CHORD "0+20 5000+30 9000+10 "

void checkScripts() {
  constexpr byte MONO = SYNTH_ARPEGGIO, POLY = SYNTH_POLY_ARPEGGIO;
  check("Full length", MONO, "0length=100 0division=32 " CHORD,
        "0+20 63000-20 63000+20 125000-20 125000+30 188000-30 188000+10 250000-10 250000+20 313000-20 313000+30", 320000);
  const char* orders[][2] = {
    { "0order=0 " CHORD, "0+20 63000-20 125000+20 188000-20 250000+30 313000-30 375000+10 438000-10 500000+20 563000-20 625000+30" },
    { "0order=1 " CHORD, "0+20 63000-20 125000+20 188000-20 250000+10 313000-10 375000+30 438000-30 500000+20 563000-20 625000+10" },
    { "0order=2 " CHORD, "0+20 63000-20 125000+30 188000-30 250000+10 313000-10 375000+20 438000-20 500000+30 563000-30 625000+10" },
    { "0order=3 " CHORD, "0+20 63000-20 125000+30 188000-30 250000+20 313000-20 375000+10 438000-10 500000+30 563000-30 625000+20" },
    { "0order=4 " CHORD, "0+20 63000-20 125000+20 188000-20 250000+30 313000-30 375000+20 438000-20 500000+10 563000-10 625000+20" },
    { "0order=5 " CHORD, "0+20 63000-20 125000+20 188000-20 250000+10 313000-10 375000+20 438000-20 500000+30 563000-30 625000+20" },
    { "0order=6 " CHORD, "0+20 63000-20 125000+20 188000-20 250000+10 313000-10 375000+30 438000-30 500000+10 563000-10 625000+30" },
  };
  for (auto& order : orders) check("Every order", POLY, order[0], order[1], 630000);
  check("Chord in one scan", POLY, "0+10 0+20 0+30",
        "0+10 63000-10 125000+20 188000-20 250000+30 313000-30 375000+10", 380000);
  check("Keys released and pressed", POLY, CHORD "20000-20 300000-30 310000-10 320000+30",
        "0+20 20000-20 125000+30 188000-30 250000+10 310000-10 320000+30 383000-30 445000+30", 450000);
  check("Edits while playing", MONO, CHORD "20000length=80 140000bpm=240 300000order=1 420000bpm=60",
        "0+20 100000-20 125000+20 175000-20 188000+30 238000-30 250000+10 300000-10 313000+30 363000-30 375000+20 575000-20 "
        "625000+10 825000-10 875000+30", 900000);
  check("Length shortened mid-note", POLY, "0+20 30000length=20 140000length=100", "0+20 30000-20 125000+20 250000-20 250000+20", 260000);
  check("Short delay keeps the later steps in time", POLY, CHORD "230000pause=60000",
        "0+20 63000-20 125000+20 188000-20 290000+30 353000-30 375000+10 438000-10 500000+20", 510000);
  check("Late loop plays one step", MONO, CHORD "130000pause=400000",
        "0+20 63000-20 125000+20 530000-20 530000+30 593000-30 655000+10", 660000);
  check("Retuned keys and equal pitch", POLY, CHORD "10000+50 130000retune10=500",
        "0+20 63000-20 125000+20 188000-20 250000+30 313000-30 375000+10 438000-10 500000+20 563000-20 625000+50", 630000);
  check("Pressed again in played order", POLY, "0order=2 " CHORD "20000-20 30000+20",
        "0+20 20000-20 125000+10 188000-10 250000+20 313000-20 375000+30 438000-30 500000+10", 510000);
  check("Key added and dropped", POLY, CHORD "270000+40 520000-10",
        "0+20 63000-20 125000+20 188000-20 250000+30 313000-30 375000+30 438000-30 500000+10 520000-10 625000+20 688000-20 "
        "750000+30 813000-30 875000+40", 880000);
  check("Reset forgets held keys", MONO, CHORD "130000reset 400000-20 410000+20",
        "0+20 63000-20 125000+20 410000+20 473000-20 535000+20", 540000);
  check("Slow loop", MONO, "0bpm=137 0division=24 0length=33 " CHORD,
        "0+20 25500-20 73100+20 98600-20 146200+30 171700-30 219300+10 244800-10", 250000, 1700);

  check("Refused first key sounds once", POLY, "0refuse20=1 0+20 200000+30", "0+20 63000-20 200000+30 263000-30 325000+30", 330000);
  check("Refused later key is not played", POLY, "0refuse30=1 0+20 5000+30", "0+20 63000-20 125000+20 188000-20 250000+20", 260000);
  check("Repeated releases", POLY, "0+20 5000+30 20000-20 21000-20 22000-20 200000-30 201000-30 202000-20",
        "0+20 20000-20 125000+30 188000-30", 400000);
  check("Voice ends before its key", POLY, "0+20 30000end20 200000-20", "0+20 125000+20 188000-20", 400000);
  check("Voice ends before its key", MONO, "0+20 30000end20 200000-20", "0+20 63000-20 125000+20 188000-20", 400000);
  check("Mode changes", POLY, CHORD "70000mode=2 80000-10 90000+10 300000mode=1 310000+30 320000-30 330000mode=6 340000+20",
        "0+20 63000-20 90000+10 153000-10 215000+10 278000-10 310000+30 320000-30 340000+20 403000-20 465000+20", 470000);
  check("Mono retrigger", SYNTH_MONO_RETRIGGER, CHORD "20000-30 30000-10 31000-10 40000-20",
        "0+20 5000+30 9000+10 30000+20 40000-20", 300000);
  check("Mono legato", SYNTH_MONO_LEGATO, CHORD "20000-30 30000-10 31000-10 40000-20",
        "0+20 5000~30 9000~10 30000~20 40000-20", 300000);
  check("Chord buttons and sequencer notes", POLY, "0note1=300 0note2=200 0note3=250 260000stop3 400000stop1 401000stop2",
        "0+141 63000-141 125000+143 188000-143 250000+141 313000-141 375000+142 401000-142", 500000);
  check("Chord button beside a held key", POLY, "0+20 5000note1=200 5000note2=400 260000stop1 260000stop2",
        "0+20 63000-20 125000+20 188000-20 250000+142 260000-142 375000+20", 380000);
  check("Chord button in a mono mode", SYNTH_MONO_RETRIGGER, "0note1=300 0note2=200 50000stop1 60000stop2", "0+141 0+142 60000-142", 100000);
  check("Notes beside held keys", MONO, "0+20 5000note1=200 130000stop1", "0+20 63000-20 125000+20 188000-20 250000+20", 260000);

  // Longer than 32 signed bits, and a little longer than all 32.
  check("38 minute pause", POLY, CHORD "30000pause=2300000000",
        "0+20 2300030000-20 2300030000+20 2300093000-20 2300155000+30", 2300160000);
  check("72 minute pause", POLY, CHORD "30000pause=4294967296",
        "0+20 4294997296-20 4294997296+20 4295060296-20 4295122296+30", 4295130000);
  check("Another program has the keys", POLY, CHORD "30000busy=1 31000pause=2300000000 31000busy=0",
        "0+20 2300031000-20 2300031000+20 2300094000-20 2300156000+30", 2300160000);
}

struct Trace {
  std::vector<Event> events;
  std::vector<uint32_t> owners;  // Which voice every key has, after each loop.
};

Trace performRandomly(const Player& play, uint32_t seed) {
  std::mt19937 random(seed);
  const auto below = [&](uint32_t limit) { return static_cast<uint32_t>(random() % limit); };
  const byte modes[] = { SYNTH_ARPEGGIO, SYNTH_POLY_ARPEGGIO, SYNTH_ARPEGGIO, SYNTH_POLY_ARPEGGIO, SYNTH_MONO_RETRIGGER,
                         SYNTH_MONO_LEGATO, SYNTH_POLY, SYNTH_OFF };
  const auto tempo = [&] {
    synthBPM = below(3) ? 120 + below(136) : below(256);
    arpeggiatorDivision = below(4) ? 2 << below(5) : below(256);
  };
  tempo();
  arpeggiatorNoteLength = 1 + below(100);
  arpeggiatorDirection = below(ARP_DIRECTION_COUNT);
  releaseMicros = below(3) ? below(100000) : 2000000;  // Long tails make the voices run out.
  synthPortamentoTicks = below(2) * 100;
  startOver(play, below(2) ? below(1000000) : (uint64_t(1) << 32) - below(3000000), modes[below(4)]);
  for (int i = 0; i < SYNTH_PREVIEW_SLOT_START; ++i) {
    Key& key = h[i];
    key.midiNoteIndex = key.stepsFromC = 40 + below(40);
    key.note = below(50) ? key.midiNoteIndex : UNUSED_NOTE;
    key.isCmd = !below(50);
    key.frequency = 100 + key.midiNoteIndex * (below(20) ? 1.0f : 1.01f);
  }
  Trace trace;
  std::vector<byte> down;
  for (int loop = 0; loop < 1500; ++loop) {
    runTime += below(200) ? 300 + below(2500) : below(50) ? below(400000) : uint64_t(below(3)) << 31;
    serviceVoices();
    if (!below(40)) {
      for (int count = 1 + below(below(30) ? 5 : 40); count; --count) {
        const byte key = below(140);
        if (std::find(down.begin(), down.end(), key) == down.end()) down.push_back(key);
        press(play, key);
      }
    }
    if (!down.empty() && !below(40)) {
      for (size_t count = below(3) ? 1 : down.size(); count; --count) {
        const size_t i = below(down.size());
        lift(play, down[i]);
        if (below(4)) down.erase(down.begin() + i);  // Otherwise released again later.
        if (down.empty()) break;
      }
    }
    if (!below(60)) lift(play, below(140));
    if (!below(60)) {
      auto& note = notes[below(4)];
      if (note.active) play.noteOff(note);
      else play.noteOn(100 + below(100), below(128), note);
    }
    if (!below(80)) endVoice(below(POLYPHONY_LIMIT));
    if (!below(300)) { tempo(); play.timing(); }
    if (!below(200)) arpeggiatorNoteLength = 1 + below(100);
    if (!below(300)) { arpeggiatorDirection = below(ARP_DIRECTION_COUNT + 1); play.order(); }
    if (!below(200)) {
      for (Key& key : h) if (!below(4)) key.frequency *= 1 + below(3) * 0.1f;
    }
    if (!below(500)) {
      playbackMode = modes[below(8)];
      play.reset();
      if (below(2)) down.clear();
    }
    if (!below(300)) delegatedControlState.active = !delegatedControlState.active;
    play.service();
    uint32_t owners = 0;
    for (const Key& key : h) owners = owners * 31 + key.synthCh;
    trace.owners.push_back(owners);
  }
  trace.events = events;
  return trace;
}

void checkRandomPerformances() {
  size_t played = 0;
  for (uint32_t seed = 0; seed < 1500; ++seed) {
    const Trace want = performRandomly(expected, seed), got = performRandomly(firmware, seed);
    played += want.events.size();
    if (want.events == got.events && want.owners == got.owners) continue;
    size_t i = 0;
    while (i < want.events.size() && i < got.events.size() && want.events[i] == got.events[i]) ++i;
    printf("Random performance %u differs at event %zu of %zu\n", seed, i, want.events.size());
    for (const auto* side : { &want, &got }) {
      printf("  %s", side == &want ? "reference" : "firmware ");
      for (size_t j = i < 3 ? 0 : i - 3; j < i + 3 && j < side->events.size(); ++j) {
        const Event& event = side->events[j];
        printf("  %llu%c%d/%d", static_cast<unsigned long long>(event.at), event.what, event.key, event.channel);
      }
      printf("\n");
    }
    exit(1);
  }
  assert(played > 100000);
}

// Every tempo and division a setting can hold, with every length for a few.
void checkStepLengths() {
  for (int bpm = 0; bpm < 256; ++bpm) for (int division = 0; division < 256; ++division) {
    const int lengths = bpm % 50 == 0 && division % 15 == 0 ? 100 : 1;
    for (int length = 1; length <= lengths; ++length) {
      synthBPM = bpm;
      arpeggiatorDivision = division;
      arpeggiatorNoteLength = lengths == 1 ? 1 + (bpm + division) % 100 : length;
      std::vector<Event> traces[2];
      for (const Player* play : { &expected, &firmware }) {
        startOver(*play, 0, SYNTH_POLY_ARPEGGIO);
        h[20].note = 60;
        press(*play, 20);
        const uint64_t step = reference::arpeggiateLength, gate = step * arpeggiatorNoteLength / 100;
        for (uint64_t time : { gate - 1, gate, step - 1, step }) {
          if (time + 1 == 0 || time < runTime) continue;
          runTime = time;
          play->service();
        }
        traces[play == &firmware] = events;
      }
      if (traces[0] != traces[1]) {
        printf("Step length differs at %d BPM, 1/%d, %d%%\n", bpm, division, arpeggiatorNoteLength);
        exit(1);
      }
    }
  }
}

// A minute of steps stays within one loop of the exact tempo, whatever the loop takes.
void checkTempo() {
  struct Voices {
    uint32_t steps = 0;
    bool before(uint8_t a, uint8_t b) { return a < b; }
    void start(uint8_t) { ++steps; }
    void stop() {}
  };
  std::mt19937 random(1);
  for (uint32_t step : { 7353u, 31250u, 62500u, 125000u }) {
    Voices voices;
    hexcore::Arpeggiator<BTN_COUNT> arp;
    arp.setStep(step);
    arp.hold(1);
    arp.begin(1, 0, voices);
    for (uint64_t time = 0; time < 60000000; time += 300 + random() % 3000) {
      const uint32_t before = voices.steps;
      arp.service(time, voices);
      if (voices.steps != before && time - uint64_t(before) * step > 3300) {
        printf("Step %u of %u us came at %llu\n", before, step, static_cast<unsigned long long>(time));
        exit(1);
      }
    }
    assert(voices.steps >= 60000000 / step);
  }
}

// Keys pressed from low to high are already in order for Up, so its first step
// after any other order takes one comparison per key.
void checkOrderChanges() {
  struct Voices {
    int comparisons = 0;
    bool before(uint8_t a, uint8_t b) { ++comparisons; return a < b; }
    void start(uint8_t) {}
    void stop() {}
  } voices;
  for (int order = 0; order < ARP_DIRECTION_COUNT; ++order) {
    hexcore::Arpeggiator<BTN_COUNT> arp;
    uint64_t time = 0;
    arp.setOrder(static_cast<hexcore::ArpeggiatorOrder>(order));
    for (int key = 0; key < 32; ++key) arp.hold(key);
    arp.service(time += 62500, voices);
    arp.setOrder(hexcore::ArpeggiatorOrder::Up);
    voices.comparisons = 0;
    arp.service(time += 62500, voices);
    if (voices.comparisons != 31) {
      printf("The first step after order %d took %d comparisons\n", order, voices.comparisons);
      exit(1);
    }
  }
}

}  // namespace

int main() {
  checkScripts();
  checkOrderChanges();
  checkTempo();
  checkStepLengths();
  checkRandomPerformances();
}
