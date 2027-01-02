// Pluck: an instrument with sixteen strings, in the tuning and layout you chose.
//
// Each string is a loop of memory one vibration long. A pluck fills it with noise;
// every pass round the loop smooths and softens it, as a real string does. The keys
// and MIDI play it, and the knob sets how bright the pluck is.
#include "AppInterface.h"

namespace {

constexpr uint32_t STRINGS = 16;
constexpr uint32_t LONGEST = 1536;  // samples: 26 Hz. Lower notes sound an octave up.
constexpr uint32_t SHORTEST = 6;    // about 6 kHz. Higher notes sound an octave down.
constexpr uint32_t MIDI_NOTES = 256;  // MIDI note n is played as "key" 256 + n.
constexpr uint32_t BRIGHTEST = 8;
// MIDI notes 120 to 131, in thousandths of a hertz. Each octave down is half of this.
constexpr uint32_t TOP_OCTAVE[12] = { 8372018, 8869844, 9397273, 9956063, 10548082, 11175303,
                                      11839822, 12543854, 13289750, 14080000, 14917240, 15804266 };

const HbHost* host;
uint32_t brightness = 5;

// What a pass round the loop keeps of each sample and of the one before it. 32768 is 1.
struct Keep { int32_t here, before; };

// A note for Core 1 to play or let go. Core 0 works out everything it can beforehand.
struct Command {
  uint16_t key;
  uint16_t length;    // whole samples in the loop
  int32_t allpass;    // the rest of a sample, as a filter; 32768 is 1
  Keep held, released;
  int32_t strength;   // 0 lets the note go
  int32_t sharpness;  // of the pluck, 1 to BRIGHTEST
};
constexpr uint32_t COMMANDS = 32;
Command commands[COMMANDS];
volatile uint32_t written;  // Core 0 writes this after the command it counts.
volatile uint32_t carriedOut;  // Core 1 writes this.

// Only Core 1 uses these.
struct String {
  int16_t* loop;
  Command note;
  uint32_t position, pluckLeft, settleLeft, age, silence;
  int32_t sum, mean, pluck, before, allpassIn, allpassOut, remainder, allpassRemainder;
  bool sounding;
};
String strings[STRINGS];
uint32_t plucks, random;

void send(const Command& command) {
  if (written - carriedOut == COMMANDS) return;
  commands[written % COMMANDS] = command;
  __atomic_thread_fence(__ATOMIC_RELEASE);
  written = written + 1;
}

// What a pass must keep for the note to fade to a thousandth in this time.
Keep keep(uint32_t millihertz, uint32_t milliseconds, int32_t smoothing) {
  const uint32_t lost = static_cast<uint32_t>(6908ull * 32768 * 1000 / (static_cast<uint64_t>(millihertz) * milliseconds));
  const int32_t kept = 32768 - static_cast<int32_t>(lost < 1 ? 1 : lost > 16384 ? 16384 : lost);
  const int32_t before = kept * smoothing >> 15;
  return { kept - before, before };
}

// How much of the sample before is mixed in. Half sounds most like a string, but would
// end notes above 1156 Hz too soon: from there on it falls with the third power.
int32_t smoothingFor(uint32_t millihertz) {
  const uint64_t hertz = millihertz / 1000;
  if (hertz <= 1156) return 16384;
  const int32_t share = static_cast<int32_t>(12650000000000ull / (hertz * hertz * hertz));
  return share + (share * share >> 13);
}

void pluck(uint32_t key, uint32_t millihertz, uint32_t velocity) {
  if (!millihertz) return;
  // The loop's length in samples, times 65536.
  uint64_t period = (static_cast<uint64_t>(host->sample_rate) * 1000 << 16) / millihertz;
  while (period > static_cast<uint64_t>(LONGEST) << 16) { period /= 2; millihertz *= 2; }
  while (period < SHORTEST << 16) { period *= 2; millihertz /= 2; }
  // Smoothing takes up to half a sample. The allpass filter takes 0.1 to 1.1 samples.
  const int32_t smoothing = smoothingFor(millihertz);
  const uint32_t rest = static_cast<uint32_t>(period) - 2 * smoothing - 6554;
  const int32_t fraction = static_cast<int32_t>(rest & 0xFFFF) + 6554;
  Command command;
  command.key = static_cast<uint16_t>(key);
  command.length = static_cast<uint16_t>(rest >> 16);
  command.allpass = (65536 - fraction) * 32768LL / (65536 + fraction);
  command.held = keep(millihertz, 5000, smoothing);
  command.released = keep(millihertz, 300, smoothing);
  command.strength = static_cast<int32_t>(1200 + velocity * 60);
  command.sharpness = static_cast<int32_t>(brightness);
  send(command);
}

void letGo(uint32_t key) {
  Command command = {};
  command.key = static_cast<uint16_t>(key);
  send(command);
}

// Notes an octave apart share a color, in every tuning.
void drawKey(uint32_t key, bool held) {
  uint32_t pitch = host->key_pitch(key);
  if (!pitch) { host->set_light(key, 0, 0, 0); return; }
  while (pitch >= 523252) pitch /= 2;
  while (pitch < 261626) pitch *= 2;
  host->set_light(key, (pitch - 261626) * 360 / 261626, held ? 120 : 255, held ? 255 : 70);
}

void drawScreen() {
  host->screen_clear();
  host->screen_text(39, 28, "Pluck", 1);
  host->screen_text(34, 62, "Brightness", 0);
  host->screen_box(24, 70, 80, 10, 1);
  host->screen_box(25 + 78 * brightness / BRIGHTEST, 71, 78 - 78 * brightness / BRIGHTEST, 8, 0);
  host->screen_text(10, 122, "Hold knob: leave", 0);
  host->screen_show();
}

int32_t start(const HbHost* table) {
  host = table;
  if (host->memory_bytes < STRINGS * LONGEST * sizeof(int16_t)) return 1;
  for (uint32_t i = 0; i < STRINGS; ++i) strings[i].loop = static_cast<int16_t*>(host->memory) + i * LONGEST;
  random = host->seed ? host->seed : 1;
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) drawKey(key, false);
  drawScreen();
  return 0;
}

void tick(uint32_t /*now*/) {}

void event(const HbEvent* input) {
  if (input->type == HB_EVENT_KEY_DOWN) {
    pluck(input->key, host->key_pitch(input->key), 100);
    drawKey(input->key, true);
  } else if (input->type == HB_EVENT_KEY_UP) {
    letGo(input->key);
    drawKey(input->key, false);
  } else if (input->type == HB_EVENT_TURN) {
    const int32_t next = static_cast<int32_t>(brightness) + input->value;
    if (next < 1 || next > static_cast<int32_t>(BRIGHTEST)) return;
    brightness = static_cast<uint32_t>(next);
    drawScreen();
  } else if (input->type == HB_EVENT_MIDI) {
    const uint32_t message = input->value & 0xF0, note = input->value >> 8 & 0x7F, velocity = input->value >> 16 & 0x7F;
    if (message == 0x90 && velocity) pluck(MIDI_NOTES + note, TOP_OCTAVE[note % 12] >> (10 - note / 12), velocity);
    else if (message == 0x80 || message == 0x90) letGo(MIDI_NOTES + note);
  }
}

// Everything below runs on Core 1.

void carryOut(const Command& command) {
  if (!command.strength) {
    for (String& string : strings) if (string.note.key == command.key) string.note.held = string.note.released;
    return;
  }
  // A silent string, or the one plucked longest ago.
  String* chosen = &strings[0];
  for (String& string : strings) {
    if (!string.sounding) { chosen = &string; break; }
    if (plucks - string.age > plucks - chosen->age) chosen = &string;
  }
  int16_t* const loop = chosen->loop;
  *chosen = {};
  chosen->loop = loop;
  chosen->note = command;
  chosen->pluckLeft = chosen->settleLeft = command.length;
  chosen->age = ++plucks;
  chosen->sounding = true;
}

void play(String& string, int32_t* mix, uint32_t frames) {
  const Command note = string.note;
  int32_t loudest = 0;
  for (uint32_t i = 0; i < frames; ++i) {
    int16_t& place = string.loop[string.position];
    if (++string.position == note.length) string.position = 0;
    int32_t sample;
    if (string.pluckLeft) {  // Once round the loop: one plain wave, so the note is always there, and noise.
      random ^= random << 13;
      random ^= random >> 17;
      random ^= random << 5;
      const int32_t wave = 2 * string.pluckLeft > note.length ? note.strength : -note.strength;
      const int32_t target = (wave + (random & 1 ? note.strength : -note.strength)) / 2;
      string.pluck += (target - string.pluck) * note.sharpness >> 3;
      sample = string.pluck;
      string.sum += sample;
      if (--string.pluckLeft == 0) string.mean = string.sum / note.length;
    } else {
      // An offset would outlast the note, so the first pass takes it away.
      int32_t here = place;
      if (string.settleLeft) { --string.settleLeft; here -= string.mean; }
      // The remainders keep a quiet note from sticking or stopping short.
      const int32_t smoothed = here * note.held.here + string.before * note.held.before + string.remainder;
      string.before = here;
      string.remainder = smoothed & 0x7FFF;
      const int32_t in = smoothed >> 15;
      const int32_t delayed = note.allpass * (in - string.allpassOut) + string.allpassRemainder;
      string.allpassRemainder = delayed & 0x7FFF;
      sample = (delayed >> 15) + string.allpassIn;
      string.allpassIn = in;
      string.allpassOut = sample;
    }
    sample = sample > 32767 ? 32767 : sample < -32768 ? -32768 : sample;
    place = static_cast<int16_t>(sample);
    mix[i] += sample;
    loudest |= sample < 0 ? -sample : sample;
  }
  // Too quiet for the output's steps of 64, where rounding can keep a short loop humming.
  // A loop may be longer than a block, so wait for the longest to pass.
  string.silence = loudest < 32 ? string.silence + frames : 0;
  if (string.silence > LONGEST) string.sounding = false;
}

void makeSound(int16_t* samples, uint32_t frames) {
  while (carriedOut != written) {
    __atomic_thread_fence(__ATOMIC_ACQUIRE);
    carryOut(commands[carriedOut % COMMANDS]);
    __atomic_thread_fence(__ATOMIC_RELEASE);
    carriedOut = carriedOut + 1;
  }
  static int32_t mix[64];
  for (uint32_t done = 0; done < frames;) {
    const uint32_t part = frames - done < 64 ? frames - done : 64;
    for (uint32_t i = 0; i < part; ++i) mix[i] = 0;
    for (String& string : strings) if (string.sounding) play(string, mix, part);
    for (uint32_t i = 0; i < part; ++i) {
      const int32_t sample = mix[i];
      samples[done + i] = static_cast<int16_t>(sample > 32767 ? 32767 : sample < -32768 ? -32768 : sample);
    }
    done += part;
  }
}

}  // namespace

HB_APP(pluckApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 0x12, 0xa3, 0x44, 0x1a, 0x72, 0xb2, 0xb3, 0x5a, 0x71, 0xfd, 0x7f, 0xca, 0xa0, 0xc6, 0x5f, 0x0c },
  "Pluck", 1, start, tick, event, nullptr, makeSound, nullptr, nullptr, {}
};
