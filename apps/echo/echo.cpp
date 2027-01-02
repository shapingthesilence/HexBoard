// Echo: repeat a growing sequence of lights and notes.
//
// The board is split into six pads. Each round plays the sequence with one more
// step; press the right pads, in order. A pad is one large button: any number of
// its keys pressed together count once. The encoder button restarts.
#include "AppInterface.h"

namespace {

constexpr uint32_t PADS = 6;
constexpr uint32_t LONGEST = 99;
constexpr uint32_t PAD_HUES[PADS] = { 0, 45, 120, 180, 240, 300 };
constexpr uint32_t PAD_MILLIHERTZ[PADS] = { 261626, 293665, 329628, 391995, 440000, 523251 };
constexpr uint32_t MISS_MILLIHERTZ = 92499;
constexpr uint32_t NOBODY = PADS;
// Fingers of one press land within this time, even if the first has already lifted.
constexpr uint32_t SAME_PRESS_MICROS = 100000;

enum class Phase : uint8_t { Pause, Show, Gap, Listen, Over, Won };

const HbHost* host;
Phase phase;
uint32_t phaseStarted;
uint32_t sequence[LONGEST];
uint32_t length, position, best, random;
uint32_t litPad, litUntil;
uint8_t padOfKey[HB_KEY_COUNT];  // PADS for the command buttons
bool keyHeld[HB_KEY_COUNT];
uint32_t keysHeld[PADS];
uint32_t lastPress;

// Written on Core 0, read by makeSound on Core 1. The count changes last.
volatile uint32_t toneStep;
volatile uint32_t toneCount;

uint32_t nextRandom() {
  random ^= random << 13;
  random ^= random >> 17;
  random ^= random << 5;
  return random;
}

void playTone(uint32_t millihertz) {
  toneStep = static_cast<uint32_t>((static_cast<uint64_t>(millihertz) << 32) / (1000ull * host->sample_rate));
  __atomic_thread_fence(__ATOMIC_RELEASE);
  toneCount = toneCount + 1;
}

// The time shortens from 420 ms to 190 ms a step as the sequence grows.
uint32_t stepMicros() { return (length < 24 ? 430 - length * 10 : 190) * 1000u; }

void drawLights() {
  for (uint32_t key = 0; key < host->key_count; ++key) {
    const uint32_t pad = padOfKey[key];
    if (pad >= PADS) { host->set_light(key, 0, 0, 0); continue; }
    const bool lit = pad == litPad;
    host->set_light(key, phase == Phase::Over ? 0 : PAD_HUES[pad], 255, lit ? 255 : 60);
  }
}

void light(uint32_t pad, uint32_t now, uint32_t duration) {
  litPad = pad;
  litUntil = now + duration;
  drawLights();
}

char* writeNumber(char* out, uint32_t value) {
  char digits[10];
  uint32_t count = 0;
  do { digits[count++] = static_cast<char>('0' + value % 10); value /= 10; } while (value);
  while (count) *out++ = digits[--count];
  *out = 0;
  return out;
}

void drawScreen() {
  char line[24] = "Round ";
  host->screen_clear();
  host->screen_text(44, 28, "Echo", 1);
  writeNumber(line + 6, length);
  host->screen_text(37, 56, line, 0);
  const char* state = phase == Phase::Over ? "Missed! Press knob" : phase == Phase::Won ? "You won! Press knob" : phase == Phase::Listen ? "Your turn" : "Listen";
  uint32_t characters = 0;
  while (state[characters]) ++characters;
  host->screen_text(64 - static_cast<int32_t>(characters) * 3, 76, state, 0);
  line[0] = 'B'; line[1] = 'e'; line[2] = 's'; line[3] = 't'; line[4] = ' ';
  writeNumber(line + 5, best);
  host->screen_text(40, 98, line, 0);
  host->screen_text(10, 122, "Hold knob: leave", 0);
  host->screen_show();
}

void enter(Phase next, uint32_t now) {
  phase = next;
  phaseStarted = now;
  drawLights();
  drawScreen();
}

void addStep(uint32_t now) {
  sequence[length++] = nextRandom() % PADS;
  position = 0;
  enter(Phase::Pause, now);
}

void newGame(uint32_t now) {
  length = 0;
  litPad = NOBODY;
  addStep(now);
}

int32_t start(const HbHost* table) {
  host = table;
  random = host->seed ? host->seed : 1;
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) {
    int32_t column = 0, row = 0;
    const bool playable = host->key_position(key, &column, &row);
    padOfKey[key] = static_cast<uint8_t>(playable ? (row < 7 ? 0 : 3) + (column < 7 ? 0 : column < 14 ? 1 : 2) : PADS);
  }
  lastPress = host->time_us() - SAME_PRESS_MICROS;
  newGame(host->time_us());
  return 0;
}

void tick(uint32_t now) {
  if (litPad != NOBODY && static_cast<int32_t>(now - litUntil) >= 0) {
    litPad = NOBODY;
    drawLights();
  }
  const uint32_t elapsed = now - phaseStarted;
  if (phase == Phase::Pause && elapsed >= 900000) {
    phase = Phase::Show;
    phaseStarted = now;
    playTone(PAD_MILLIHERTZ[sequence[position]]);
    light(sequence[position], now, stepMicros() * 3 / 4);
  } else if (phase == Phase::Show && elapsed >= stepMicros()) {
    if (++position == length) {
      position = 0;
      enter(Phase::Listen, now);
    } else {
      phaseStarted = now;
      playTone(PAD_MILLIHERTZ[sequence[position]]);
      light(sequence[position], now, stepMicros() * 3 / 4);
    }
  } else if (phase == Phase::Gap && elapsed >= 400000) {
    addStep(now);
  }
}

// True when this key starts a new press of its pad.
bool startsPress(const HbEvent* input) {
  const bool down = input->type == HB_EVENT_KEY_DOWN;
  if ((!down && input->type != HB_EVENT_KEY_UP) || input->key >= HB_KEY_COUNT) return false;
  const uint32_t pad = padOfKey[input->key];
  if (pad >= PADS || keyHeld[input->key] == down) return false;
  keyHeld[input->key] = down;
  if (!down) { --keysHeld[pad]; return false; }
  if (keysHeld[pad]++ || input->time_us - lastPress < SAME_PRESS_MICROS) return false;
  lastPress = input->time_us;
  return true;
}

void event(const HbEvent* input) {
  const uint32_t now = input->time_us;
  if (input->type == HB_EVENT_BUTTON_UP) { newGame(now); return; }
  if (!startsPress(input) || phase != Phase::Listen) return;
  const uint32_t pad = padOfKey[input->key];
  if (pad != sequence[position]) {
    playTone(MISS_MILLIHERTZ);
    enter(Phase::Over, now);
    light(sequence[position], now, 1500000);
    return;
  }
  playTone(PAD_MILLIHERTZ[pad]);
  light(pad, now, 200000);
  if (++position < length) return;
  if (length > best) best = length;
  enter(length == LONGEST ? Phase::Won : Phase::Gap, now);
}

// A triangle wave that dies away over about half a second.
void makeSound(int16_t* samples, uint32_t frames) {
  static uint32_t heard, phaseNow, step, level;
  static int32_t last, leftover;  // leftover fades out the note that a new one cuts off.
  const uint32_t count = toneCount;
  if (count != heard) {
    __atomic_thread_fence(__ATOMIC_ACQUIRE);
    heard = count;
    step = toneStep;
    phaseNow = 0x40000000u;  // A triangle crosses zero here.
    leftover = last * 256;
    level = 20000u << 8;
  }
  for (uint32_t i = 0; i < frames; ++i) {
    phaseNow += step;
    int32_t triangle = static_cast<int32_t>(phaseNow >> 15);
    triangle = triangle < 65536 ? triangle - 32768 : 98304 - triangle;
    last = ((triangle * static_cast<int32_t>(level >> 8)) >> 15) + leftover / 256;
    last = last > 32767 ? 32767 : last < -32768 ? -32768 : last;
    samples[i] = static_cast<int16_t>(last);
    leftover -= leftover / 32;
    if (leftover > -256 && leftover < 256) leftover = 0;
    level -= level >> 12;
    if (level < 4096) level = 0;  // The fade would stop here, leaving a faint buzz.
  }
}

}  // namespace

HB_APP(echoApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 0x5e, 0x21, 0x9c, 0x07, 0x3b, 0xd4, 0x4e, 0x6a, 0x91, 0x0f, 0x72, 0xc8, 0x15, 0xa6, 0x3d, 0xe0 },
  "Echo", 1, start, tick, event, nullptr, makeSound, nullptr, nullptr, {}
};
