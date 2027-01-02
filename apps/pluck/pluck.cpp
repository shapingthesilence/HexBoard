// Pluck: a synth app that plays plucked strings.
//
// Each voice is a string: a loop of memory one vibration long. A pluck fills it with
// noise; every pass round the loop smooths and softens it, as a real string does.
// The HexBoard plays the notes and applies volume, envelope, glide and vibrato.
#include "AppInterface.h"

namespace {

constexpr uint32_t VOICES = 8;
constexpr uint32_t LOOP = 2048;  // samples; a power of two, so positions wrap with &
constexpr uint32_t LONGEST = LOOP - 1;  // 20 Hz. Lower notes sound an octave up.
constexpr uint32_t SHORTEST = 6;        // about 7 kHz. Higher notes sound an octave down.
constexpr int32_t LOUDNESS = 24000;

// The settings, in the order of the list at the end.
enum { BRIGHTNESS, DECAY };
constexpr uint32_t DECAY_MILLISECONDS[] = { 400, 800, 1500, 3000, 6000, 12000 };
const char* const DECAY_NAMES[] = { "0.4 s", "0.8 s", "1.5 s", "3 s", "6 s", "12 s" };

const HbHost* host;
uint32_t random;

struct String {
  int16_t* loop;
  uint32_t position, pluckLeft, settleLeft, silence;
  int32_t sharpness;  // of the pluck, 1024 at most
  int32_t sum, mean, pluck, before, allpassIn, allpassOut, remainder, allpassRemainder;
  // What tune() works out. 32768 is 1.
  uint32_t pitch, decay;
  uint32_t length;              // whole samples in the loop
  int32_t allpass;              // the rest of a sample, as a filter
  int32_t keepHere, keepBefore;  // what a pass keeps of each sample and the one before
};
String strings[VOICES];

// How much of the sample before is mixed in. Half sounds most like a string, but would
// end notes above 1156 Hz too soon: from there on it falls with the third power.
int32_t smoothingFor(uint32_t hertz) {
  if (hertz <= 1156) return 16384;
  const int32_t share = static_cast<int32_t>(12650000000000ull / (static_cast<uint64_t>(hertz) * hertz * hertz));
  return share + (share * share >> 13);
}

void tune(String& string, uint32_t pitch, uint32_t decay) {
  string.pitch = pitch;
  string.decay = decay;
  // The loop's length in samples, times 65536.
  uint64_t period = (1ull << 48) / pitch;
  while (period > static_cast<uint64_t>(LONGEST) << 16) { period /= 2; pitch *= 2; }
  while (period < SHORTEST << 16) { period *= 2; pitch /= 2; }
  const uint32_t millihertz = static_cast<uint32_t>(static_cast<uint64_t>(pitch) * host->sample_rate * 125 >> 29);
  // Smoothing takes up to half a sample. The allpass filter takes 0.1 to 1.1 samples.
  const int32_t smoothing = smoothingFor(millihertz / 1000);
  const uint32_t rest = static_cast<uint32_t>(period) - 2 * smoothing - 6554;
  const int32_t fraction = static_cast<int32_t>(rest & 0xFFFF) + 6554;
  string.length = rest >> 16;
  string.allpass = static_cast<int32_t>((65536 - fraction) * 32768LL / (65536 + fraction));
  // What a pass must lose for the note to fade to a thousandth in the chosen time.
  const uint64_t passes = static_cast<uint64_t>(millihertz) * DECAY_MILLISECONDS[decay];
  const uint32_t lost = static_cast<uint32_t>(6908ull * 32768 * 1000 / passes);
  const int32_t kept = 32768 - static_cast<int32_t>(lost < 1 ? 1 : lost > 16384 ? 16384 : lost);
  string.keepBefore = kept * smoothing >> 15;
  string.keepHere = kept - string.keepBefore;
}

int32_t start(const HbHost* table) {
  host = table;
  if (host->memory_bytes < VOICES * LOOP * sizeof(int16_t)) return 1;
  for (uint32_t i = 0; i < VOICES; ++i) strings[i].loop = static_cast<int16_t*>(host->memory) + i * LOOP;
  random = host->seed ? host->seed : 1;
  return 0;
}

void noteOn(uint32_t voice, uint32_t pitch, uint32_t velocity) {
  String& string = strings[voice];
  int16_t* const loop = string.loop;
  string = {};
  string.loop = loop;
  tune(string, pitch, host->parameters[DECAY]);
  string.pluckLeft = string.settleLeft = string.length;
  // A soft pluck is duller too.
  string.sharpness = static_cast<int32_t>((host->parameters[BRIGHTNESS] + 1) * (64 + velocity / 2));
}

uint32_t render(uint32_t voice, uint32_t pitch, int16_t* samples, uint32_t frames) {
  String& string = strings[voice];
  const uint32_t decay = host->parameters[DECAY];
  if (pitch != string.pitch || decay != string.decay) tune(string, pitch, decay);
  const uint32_t halfway = string.length / 2;
  int32_t loudest = 0;
  for (uint32_t i = 0; i < frames; ++i) {
    int32_t sample;
    if (string.pluckLeft) {  // Once round the loop: one plain wave, so the note is always there, and noise.
      random ^= random << 13;
      random ^= random >> 17;
      random ^= random << 5;
      const int32_t wave = string.pluckLeft > halfway ? LOUDNESS : -LOUDNESS;
      const int32_t target = (wave + (random & 1 ? LOUDNESS : -LOUDNESS)) / 2;
      string.pluck += (target - string.pluck) * string.sharpness >> 10;
      sample = string.pluck;
      string.sum += sample;
      if (--string.pluckLeft == 0) string.mean = string.sum / static_cast<int32_t>(string.settleLeft);
    } else {
      // An offset would outlast the note, so the first pass takes it away.
      int32_t here = string.loop[(string.position - string.length) & (LOOP - 1)];
      if (string.settleLeft) { --string.settleLeft; here -= string.mean; }
      // The remainders keep a quiet note from sticking or stopping short.
      const int32_t smoothed = here * string.keepHere + string.before * string.keepBefore + string.remainder;
      string.before = here;
      string.remainder = smoothed & 0x7FFF;
      const int32_t in = smoothed >> 15;
      const int32_t delayed = string.allpass * (in - string.allpassOut) + string.allpassRemainder;
      string.allpassRemainder = delayed & 0x7FFF;
      sample = (delayed >> 15) + string.allpassIn;
      string.allpassIn = in;
      string.allpassOut = sample;
    }
    sample = sample > 32767 ? 32767 : sample < -32768 ? -32768 : sample;
    string.loop[string.position++ & (LOOP - 1)] = static_cast<int16_t>(sample);
    samples[i] = static_cast<int16_t>(sample);
    loudest |= sample < 0 ? -sample : sample;
  }
  // A loop may be longer than a block, so wait for the longest to pass.
  string.silence = loudest < 32 ? string.silence + frames : 0;
  return string.silence <= LOOP;
}

const HbParameter parameters[] = {
  // name, highest setting, first setting, 0, the settings' names or nullptr for numbers
  { "Brightness", 7, 4, 0, nullptr },
  { "Decay", 5, 4, 0, DECAY_NAMES },
};
const HbSynth synth = { sizeof(parameters) / sizeof(parameters[0]), parameters, noteOn, render };

}  // namespace

HB_APP(pluckApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 0x12, 0xa3, 0x44, 0x1a, 0x72, 0xb2, 0xb3, 0x5a, 0x71, 0xfd, 0x7f, 0xca, 0xa0, 0xc6, 0x5f, 0x0c },
  "Pluck", 2, start, nullptr, nullptr, nullptr, nullptr, nullptr, &synth, {}
};
