// Plays a small app through the synth-app engine with the firmware's own voice
// allocation and envelopes. Run by test_synth_app_engine.py.
#include "synth/SynthEnvelopes.cpp"
#include "synth/SynthVoiceAllocation.cpp"
#include "synth/SynthAppEngine.cpp"

namespace {
#define CHECK(condition) do { if (!(condition)) { std::fprintf(stderr, "line %d: %s\n", __LINE__, #condition); std::abort(); } } while (0)

// ---- The app: a constant level, so that the output shows the envelope alone ----
struct AppVoice { uint32_t starts = 0, startPitch = 0, pitch = 0, velocity = 0, blocks = 0; };
AppVoice appVoices[HB_SYNTH_VOICES];
uint32_t blocksUntilSilent = 0;  // 0: rings for ever
bool steadyPitch = false;  // Each note keeps the pitch it began with.
bool rendered[HB_SYNTH_VOICES];
bool stuck = false;  // The app never returns, as the other core sees it.
const HbParameter parameters[] = { { "Tone", 100, 40, 0, nullptr }, { "Body", 1, 1, 0, nullptr } };
const HbSynth testApp = { 2, parameters,
  [](uint32_t voice, uint32_t pitch, uint32_t velocity) {
    AppVoice& v = appVoices[voice];
    CHECK(pitch && pitch < 0x80000000u && velocity >= 1 && velocity <= 127);
    ++v.starts; v.startPitch = v.pitch = pitch; v.velocity = velocity; v.blocks = 0;
  },
  [](uint32_t voice, uint32_t pitch, int16_t* samples, uint32_t frames) -> uint32_t {
    AppVoice& v = appVoices[voice];
    CHECK(v.starts && frames == 64 && pitch && pitch < 0x80000000u);
    CHECK(!steadyPitch || pitch == v.startPitch);
    v.pitch = pitch; ++v.blocks; rendered[voice] = true;
    if (stuck) {
      CHECK(!synthAppHangs(5000000) && !synthAppHangs(5900000) && synthAppHangs(6100000));
      stuck = false;
    }
    for (uint32_t i = 0; i < frames; ++i) samples[i] = 8000;
    return !blocksUntilSilent || v.blocks < blocksUntilSilent;
  } };

// ---- Both cores ----
std::mt19937 rng(7);
int chance = 0;           // of the other core running at each shared variable, in 1000
bool core1 = false;       // Which core is running,
int panicAfter = -1;       // Shared variables until a note and a panic interrupt Core 1.
bool otherWaits = false;  // and whether the other one is in the middle of something.
std::vector<int32_t> sound;
uint8_t playing = 0;
uint32_t pitchOf(float frequency) { return static_cast<uint32_t>(frequency * 4294967296.0 / AUDIO_SAMPLE_RATE_HZ); }

void block() {
  core1 = true;
  std::memset(rendered, 0, sizeof(rendered));
  sound.clear();
  for (uint32_t i = 0; i < FRAMES; ++i) {
    uint32_t levels = 0;
    sound.push_back(nextSynthAppSample(levels, playing));
    CHECK(levels <= 8 * 65535u);
  }
  core1 = false;
}
void mainLoop() { runTime += 500; processEnvelopeReleases(); retryPendingReleases(); arpeggiate(); }
void run(int blocks) { for (int i = 0; i < blocks; ++i) { block(); mainLoop(); } }
int sounding() { return static_cast<int>(std::count(rendered, rendered + 8, true)); }
bool allFree() {
  for (int i = 0; i < 8; ++i) if (channelInUse[i] || synthChannelOwners[i] != NO_SYNTH_OWNER) return false;
  return !isPolyPlaybackMode(playbackMode) || synthChQueue.channels.size() == currentSynthVoiceLimit();
}

void playRandomly();

void startOver(byte mode) {
  chance = 0;
  playbackMode = mode;
  blocksUntilSilent = 0;
  steadyPitch = false;
  synthPortamentoTicks = 0;
  vibratoNow = 0;
  envelopeParams = EnvelopeParams{};
  envelopeParams.releaseTicks = 640;
  for (Key& key : h) key = Key{};
  for (int i = 0; i < BTN_COUNT; ++i) {
    h[i].note = h[i].midiNoteIndex = i % 128; h[i].stepsFromC = i; h[i].frequency = 100.0f + 7 * i;
    h[i].isCmd = i >= SYNTH_PREVIEW_SLOT_START;
  }
  pressedKeyIDs.clear();
  resetSynthFreqs();
  startSynthAppEngine(testApp);
  for (AppVoice& voice : appVoices) voice = AppVoice{};
}
void down(byte key) { runTime += 10; pressedKeyIDs.active[key] = true; h[key].timePressed = runTime; trySynthNoteOn(key); }
void up(byte key) { pressedKeyIDs.active[key] = false; trySynthNoteOff(key); }
uint32_t totalStarts() { uint32_t n = 0; for (const AppVoice& v : appVoices) n += v.starts; return n; }

void testNotes() {
  startOver(SYNTH_POLY);
  down(5);
  block();
  CHECK(sounding() == 1 && playing == 1 && totalStarts() == 1);
  // No attack time: full level from the first sample.
  CHECK(sound[0] > 7990 && sound[63] > 7990);
  const int voice = h[5].synthCh - 1;
  CHECK(appVoices[voice].startPitch == pitchOf(h[5].frequency) && appVoices[voice].velocity == 127);
  up(5);
  block();
  CHECK(sound[0] > sound[63] && sound[63] > 6000);  // 64 of 640 samples of release.
  for (int i = 1; i < 64; ++i) CHECK(sound[i] <= sound[i - 1]);
  run(12);
  CHECK(allFree() && !sounding());

  // Attack rises without a step; a release during it falls from where it was.
  envelopeParams.attackTicks = 6400; envelopeParams.attackIncrement = envelopeMaxLevel / 6400;
  down(6);
  int32_t last = 0;
  for (int i = 0; i < 20; ++i) { block(); for (int32_t s : sound) { CHECK(s >= last && s - last < 10); last = s; } }
  up(6);
  block();
  CHECK(std::abs(sound[0] - last) < 20);
  run(14);
  CHECK(allFree());

  // A tap between two blocks is heard.
  startOver(SYNTH_POLY);
  down(7); up(7);
  block();
  CHECK(sounding() == 1 && totalStarts() == 1);
  run(14);
  CHECK(allFree());

  // An app that lets a note die gives the voice back while the key is held.
  blocksUntilSilent = 3;
  down(8);
  run(2);
  CHECK(!allFree());
  block();
  CHECK(sound[63] < 200);
  run(1);
  CHECK(allFree() && !sounding());
  up(8);

  // No sustain: the note ends by itself.
  startOver(SYNTH_POLY);
  envelopeParams.sustainLevel = 0; envelopeParams.decayTicks = 640; envelopeParams.decayIncrement = envelopeMaxLevel / 640;
  down(9);
  run(14);
  CHECK(allFree());
  up(9);

  // A key without a pitch makes no sound and keeps no voice.
  startOver(SYNTH_POLY);
  h[10].frequency = 0;
  down(10);
  run(2);
  up(10);
  run(2);
  CHECK(allFree() && totalStarts() == 0);
}

void testStealing() {
  startOver(SYNTH_POLY);
  for (byte key = 20; key < 28; ++key) down(key);
  run(3);
  CHECK(sounding() == 8);
  down(40);
  const int voice = h[40].synthCh - 1;
  const uint32_t before = appVoices[voice].startPitch;
  block();
  CHECK(appVoices[voice].starts == 1 && appVoices[voice].pitch == before);  // Fades out at its own pitch.
  CHECK(sound[63] < sound[0] - 7000);
  block();
  CHECK(appVoices[voice].starts == 2 && appVoices[voice].pitch == pitchOf(h[40].frequency));
  // Stolen and let go before the sound has seen either.
  down(41);
  const int second = h[41].synthCh - 1;
  const uint32_t starts = appVoices[second].starts;
  up(41);
  run(20);
  CHECK(appVoices[second].starts == starts + 1 && !channelInUse[second]);
  for (int key = 0; key < BTN_COUNT; ++key) if (pressedKeyIDs.active[key]) up(key);
  run(20);
  CHECK(allFree() && !sounding());
  // A panic ends everything, and a start it overtakes is never heard.
  down(50);
  resetSynthFreqs();
  const uint32_t all = totalStarts();
  run(3);
  CHECK(totalStarts() == all && !sounding() && allFree());
  // Nor if both come at any point of a block.
  for (int point = 0; point < 200; ++point) {
    startOver(SYNTH_POLY);
    panicAfter = point;
    block();
    panicAfter = -1;
    run(4);
    CHECK(!sounding() && allFree());
  }
}

void testPitch() {
  startOver(SYNTH_MONO_LEGATO);
  down(10);
  run(2);
  AppVoice& voice = appVoices[0];
  const uint32_t low = pitchOf(h[10].frequency), high = pitchOf(h[90].frequency);
  CHECK(voice.pitch == low);
  synthPortamentoTicks = 640;
  down(90);
  uint32_t last = low;
  for (int i = 0; i < 9; ++i) { block(); CHECK(voice.pitch > last && voice.pitch < high); last = voice.pitch; }
  block();
  CHECK(voice.pitch == high && voice.starts == 1);
  up(90);
  for (int i = 0; i < 9; ++i) { block(); CHECK(voice.pitch < last || i == 0); last = voice.pitch; }
  block();
  CHECK(voice.pitch == low && voice.starts == 1);
  up(10);
  run(20);
  CHECK(!sounding());

  // Each note starts again, and glides from the last.
  playbackMode = SYNTH_MONO_RETRIGGER;
  down(10);
  run(2);
  down(90);
  run(2);
  CHECK(voice.starts == 3 && voice.startPitch == low && voice.pitch > low && voice.pitch < high);
  run(12);
  CHECK(voice.pitch == high);

  // Vibrato, to the wavetable engine's depth, and bends, which are smoothed.
  vibratoNow = 16000;
  block();
  CHECK(std::abs(voice.pitch / (high * (1 + 16000 / 262144.0)) - 1) < 1e-4);
  vibratoNow = 0;
  setSynthFreq(h[90].frequency * 1.1f, 1);
  block();
  CHECK(voice.pitch > high && voice.pitch < pitchOf(h[90].frequency * 1.05f));
  run(200);
  CHECK(voice.pitch == pitchOf(h[90].frequency * 1.1f));
  // The highest pitches stay below half a cycle for each sample.
  vibratoNow = 16000;
  setSynthFreq(40000, 1);
  run(300);
  CHECK(voices[0].pitch == 0x7FFFFFFF);
}

void testPreviewNotes() {
  startOver(SYNTH_POLY);
  SynthPreviewNoteHandle handle;
  CHECK(startSynthPreviewNote(0, 440, 69, 64, handle));
  block();
  const int voice = h[handle.slot].synthCh - 1;
  CHECK(appVoices[voice].velocity == 64 && std::abs(sound[0] - 4000) < 20);  // The gain stand-in is linear.
  stopSynthPreviewNote(handle);
  block();
  CHECK(sound[63] > 2500);  // The release keeps the gain.
  run(14);
  CHECK(allFree());
}

void testValues() {
  SynthAppReference sound;
  std::strcpy(sound.name, "Test");
  std::memset(sound.values, SYNTH_APP_VALUE_UNSET, sizeof(sound.values));
  sound.values[1] = 9;  // From a version with more choices.
  stopSynthAppEngine();
  requestSynthApp(&sound);
  const volatile uint8_t* live = prepareSynthAppValues(testApp);
  CHECK(live[0] == 40 && live[1] == 1);
  CHECK(requestedSynthApp().values[0] == SYNTH_APP_VALUE_UNSET && requestedSynthApp().values[1] == 9);  // Saved as they were.
  CHECK(synthAppParameterCount() == 0);
  startSynthAppEngine(testApp);
  CHECK(synthAppParameterCount() == 2);
  setSynthAppValue(0, 200);
  setSynthAppValue(2, 1);
  CHECK(live[0] == 100 && requestedSynthApp().values[0] == 100 && requestedSynthApp().values[2] == SYNTH_APP_VALUE_UNSET);
  holdSynthApp();
  CHECK(synthAppHeld() && synthAppRequested());
  requestSynthApp(nullptr);
  CHECK(!synthAppHeld() && !synthAppRequested() && synthAppParameterCount() == 0);
}

// Settings that a sound leaves out count as the app's first values.
void testSameSound() {
  SynthAppReference sound;
  std::strcpy(sound.name, "Test");
  std::memset(sound.values, SYNTH_APP_VALUE_UNSET, sizeof(sound.values));
  requestSynthApp(&sound);
  startSynthAppEngine(testApp);
  setSynthAppValue(0, 41);
  CHECK(!requestedSynthAppIs(sound));
  setSynthAppValue(0, 40);
  CHECK(requestedSynthAppIs(sound));
  sound.objectId[3] ^= 1;
  CHECK(!requestedSynthAppIs(sound));
  requestSynthApp(nullptr);
}

void testHang() {
  startOver(SYNTH_POLY);
  CHECK(!synthAppHangs(1000000) && !synthAppHangs(4000000));  // Nothing is playing.
  down(20);
  run(2);
  stuck = true;
  run(1);
  CHECK(!stuck && !synthAppHangs(9000000));
}

void playRandomly() {
  const byte key = 20 + rng() % 14;
  if (rng() % 60 == 0) { panicStopOutput(); pressedKeyIDs.clear(); }
  else if (rng() % 2) mainLoop();
  else if (pressedKeyIDs.active[key]) up(key);
  else down(key);
}

// Random playing while the cores interrupt each other between any two steps.
void testRaces(byte mode, int rounds) {
  for (int round = 0; round < rounds; ++round) {
    startOver(mode);
    rng.seed(round * 8 + mode);
    synthPortamentoTicks = round % 3 ? 0 : 500;
    envelopeParams.releaseTicks = 100 + rng() % 2000;
    steadyPitch = mode == SYNTH_POLY;
    if (round % 4 == 1) blocksUntilSilent = 1;
    chance = 2 + rng() % 40;
    for (int step = 0; step < 300; ++step) {
      if (rng() % 3 == 0) block();
      else playRandomly();
    }
    chance = 0;
    run(200);
    // Every held voice sounds, at its own key's pitch.
    for (int i = 0; i < 8; ++i) {
      const int owner = synthChannelOwners[i];
      if (blocksUntilSilent) {
        CHECK(!rendered[i]);
      } else if (owner >= 0 && h[owner].synthCh == i + 1) {
        CHECK(rendered[i] && appVoices[i].pitch == pitchOf(h[owner].frequency));
      } else {
        CHECK(!rendered[i]);
      }
    }
    const int held = static_cast<int>(std::count(pressedKeyIDs.active.begin(), pressedKeyIDs.active.end(), true));
    if (!isPolyPlaybackMode(mode)) CHECK(sounding() == (held && !blocksUntilSilent ? 1 : 0));
    chance = 100;
    for (int key = 0; key < BTN_COUNT; ++key) if (pressedKeyIDs.active[key]) up(key);
    chance = 0;
    run(60);
    CHECK(!sounding() && allFree());
  }
}
}  // namespace

void otherCore() {
  if (core1 && panicAfter >= 0 && panicAfter-- == 0) {
    core1 = false; down(50); resetSynthFreqs(); core1 = true;
  }
  if (otherWaits || !chance || static_cast<int>(rng() % 1000) >= chance) return;
  otherWaits = true;
  if (core1) { core1 = false; for (int i = rng() % 4; i >= 0; --i) playRandomly(); core1 = true; }
  else block();
  otherWaits = false;
}

int main() {
  testNotes();
  testStealing();
  testPitch();
  testPreviewNotes();
  testValues();
  testSameSound();
  testHang();
  testRaces(SYNTH_POLY, 1500);
  testRaces(SYNTH_MONO_RETRIGGER, 800);
  testRaces(SYNTH_MONO_LEGATO, 800);
  std::puts("synth apps: notes, stealing, pitch, settings, hangs and races between the cores");
}
