#include "ColorModes.h"

#include <cmath>

namespace {

constexpr float HUE_CIRCLE_DEGREES = 360.0f;
constexpr float OCTAVE_CENTS = 1200.0f;

int positiveRemainder(int value, int modulus) {
  const int result = value % modulus;
  return result < 0 ? result + modulus : result;
}

float positiveRemainder(float value, float modulus) {
  const float result = fmodf(value, modulus);
  return result < 0.0f ? result + modulus : result;
}

// The start note is red, and a cycle of the tuning goes once around the wheel.
LedHsv rainbowColor(const ColorNote& note) {
  return {360 * ((float)note.degree / (float)note.cycleLength), SAT_VIVID, VALUE_NORMAL};
}

// Steps to multiply by so that notes a fifth apart get neighboring colors: the
// number that undoes multiplying by the tuning's fifth. In 19 EDO a fifth is 11
// steps, and 11 * 7 = 77 = 1 (mod 19). Some are hand-picked instead.
// web/src/catalogs/layoutsCatalog.ts has the same table.
struct FifthsMultiplier { uint8_t cycleLength, multiplier; };
constexpr FifthsMultiplier FIFTHS_MULTIPLIERS[] = {
  {9, 5},    // hand-picked
  {11, 7},   // a 19 EDO fifth
  {13, 5},   // hand-picked; 23 and 64 also work
  {17, 12},
  {19, 7},
  {20, 12},  // 17 EDO: two chains of its fifths
  {22, 17},
  {24, 11},  // hand-picked: this tuning is unruly
  {31, 19},
  {41, 12},
  {43, 31},
  {46, 29},
  {53, 12},
  {58, 12},  // 29 EDO: two chains of its fifths
  {72, 7},   // 12 EDO: six chains of its fifths
  {80, 63},
  {87, 41},  // hand-picked; 46 also works
};

// A rainbow in the order of the circle of fifths.
LedHsv fifthsColor(const ColorNote& note) {
  const float octaveSteps = OCTAVE_CENTS / note.stepCents;  // tunings need not repeat at the octave
  const float octaveDegree = positiveRemainder(static_cast<float>(note.steps), octaveSteps);
  // Without an entry, either the tuning has no fifths or its own fifth works.
  float multiplier = 1200.0f * (std::log(1.5f) / std::log(2.0f)) / note.stepCents;
  for (const FifthsMultiplier& entry : FIFTHS_MULTIPLIERS) {
    if (entry.cycleLength == note.cycleLength) multiplier = entry.multiplier;
  }
  const float position = positiveRemainder(octaveDegree * multiplier, octaveSteps);
  return {HUE_CIRCLE_DEGREES * (position / octaveSteps), SAT_VIVID, VALUE_NORMAL};
}

// Colors each interval by its quality: an adaptation of an algorithm by
// Nicholas Fox and Kite Giedraitis.
LedHsv altColor(const ColorNote& note) {
  float cents = note.stepCents * note.degree;
  bool perf = false;
  float center = 0.0;
  if (cents < 50) { perf = true; center = 0.0; }
  else if ((cents >= 50) && (cents < 250)) { center = 147.1; }
  else if ((cents >= 250) && (cents < 450)) { center = 351.0; }
  else if ((cents >= 450) && (cents < 600)) { perf = true; center = 498.0; }
  else if ((cents >= 600) && (cents <= 750)) { perf = true; center = 702.0; }
  else if ((cents > 750) && (cents <= 950)) { center = 849.0; }
  else if ((cents > 950) && (cents <= 1150)) { center = 1053.0; }
  else if ((cents > 1150) && (cents < 1250)) { perf = true; center = 1200.0; }
  else if ((cents >= 1250) && (cents < 1450)) { center = 1347.1; }
  else if ((cents >= 1450) && (cents < 1650)) { center = 1551.0; }
  else if ((cents >= 1650) && (cents < 1850)) { perf = true; center = 1698.0; }
  else if ((cents >= 1800) && (cents <= 1950)) { perf = true; center = 1902.0; }
  float offCenter = cents - center;
  const int hue = positiveRemainder((int)(150 + (perf * ((offCenter > 0) ? -72 : 72)) - std::round(1.44 * offCenter)), 360);
  float deSaturate = perf * (std::abs(offCenter) < 20) * (1 - (0.02 * std::abs(offCenter)));
  return {(float)hue, (uint8_t)(255 - std::round(255 * deSaturate)), cents ? VALUE_SHADE : VALUE_NORMAL};
}

// Where a note falls on a piano keyboard.
struct PianoKey {
  float pitchClass;  // 0 to 12, with a fraction between keys
  int nearest;       // 0 (C) to 11
  bool black;
};

PianoKey pianoKey(const ColorNote& note) {
  constexpr bool BLACK[12] = {false, true, false, true, false, false, true, false, true, false, true, false};
  const float octaveSteps = OCTAVE_CENTS / note.stepCents;
  PianoKey key;
  key.pitchClass = 12 * positiveRemainder(static_cast<float>(note.steps), octaveSteps) / octaveSteps;
  key.nearest = positiveRemainder(static_cast<int>(roundf(key.pitchClass)), 12);
  key.black = BLACK[key.nearest];
  return key;
}

// White keys lit in pale colors, black keys dark.
LedHsv pianoColor(const ColorNote& note) {
  const PianoKey key = pianoKey(note);
  return {HUE_CIRCLE_DEGREES * key.nearest / 12, SAT_TINT, key.black ? VALUE_BLACK : VALUE_NORMAL};
}

// White keys one color, black keys its opposite, shifted by how far the note is
// from the piano key.
LedHsv altPianoColor(const ColorNote& note) {
  constexpr float WHITE_KEY_HUE = 30.0f;
  const PianoKey key = pianoKey(note);
  const float shift = (roundf(key.pitchClass) - key.pitchClass) * 180.0f;
  return {positiveRemainder(WHITE_KEY_HUE + (key.black ? 180.0f : 0.0f) + shift, HUE_CIRCLE_DEGREES),
          SAT_VIVID, VALUE_NORMAL};
}

// The color of a glowing wire at a temperature, from Planck's law at each LED's
// wavelength.
namespace incandescence {
constexpr float lambda_r = 625e-9;  // average wavelengths of LED diodes
constexpr float lambda_g = 525e-9;
constexpr float lambda_b = 460e-9;

constexpr float C1 = 3.74183e-16;  // W*m^2
constexpr float C2 = 1.4388e-2;    // m*K

constexpr float MIN_TEMPERATURE_KELVIN = 800.0f;
constexpr float MAX_TEMPERATURE_KELVIN = 2400.0f;

float planckRadiation(float lambda, float temp) {
  return (C1 / (pow(lambda, 5))) / (exp(C2 / (lambda * temp)) - 1);
}

float getCoefficient(float lambda, float referenceTemperature) {
  float radiation = planckRadiation(lambda, referenceTemperature);
  return radiation / 256.0f;
}

LedHsv getColor(int32_t temp) {
  float r = planckRadiation(lambda_r, temp);
  float g = planckRadiation(lambda_g, temp);
  float b = planckRadiation(lambda_b, temp);

  float maxVal = std::max(std::max(r, g), b);

  float minVal = std::min(std::min(r, g), b);
  float delta = maxVal - minVal;
  float h = 0, s = 0, v = 0;

  if (delta > 0.00001) {
    s = delta / maxVal;
    if (maxVal == r) {
      h = 60.0 * fmodf(((g - b) / delta), 6.0);
      v = r / getCoefficient(lambda_r, MAX_TEMPERATURE_KELVIN);
    } else if (maxVal == g) {
      h = 60.0 * (((g - b) / delta) + 2.0);
      v = g / getCoefficient(lambda_g, MAX_TEMPERATURE_KELVIN);
    } else {
      h = 60.0 * (((g - b) / delta) + 4.0);
      v = b / getCoefficient(lambda_b, MAX_TEMPERATURE_KELVIN);
    }
    v = std::min(std::max(v, 0.0f), 255.0f);
  }

  if (h < 0.0) h += 360.0;
  return LedHsv{ h, s * 255, v };
}
}  // namespace incandescence

// White keys glow hot and black keys barely; notes between keys are in between.
LedHsv filamentColor(const ColorNote& note) {
  const PianoKey key = pianoKey(note);
  const float distance = fabsf(roundf(key.pitchClass) - key.pitchClass);
  const float heat = key.black ? distance : 1.0f - distance;
  const float temperature = sqrtf(heat)
                              * (incandescence::MAX_TEMPERATURE_KELVIN - incandescence::MIN_TEMPERATURE_KELVIN)
                            + incandescence::MIN_TEMPERATURE_KELVIN;
  return incandescence::getColor(static_cast<int32_t>(roundf(temperature)));
}

// The naturals (C D E F G A B) are white, sharps of them warm, flats cool, and a
// note exactly halfway purple. Tunings without such a scale get the rainbow.
LedHsv diatonicColor(const ColorNote& note) {
  // The scale is five large and two small steps. Two fifths, less an octave,
  // make a large one; the small ones share what is left.
  const int fifth = (int)std::round(1200.0f * (std::log(1.5f) / std::log(2.0f)) / note.stepCents);
  const int large = positiveRemainder(2 * fifth, note.cycleLength);
  const int rest = note.cycleLength - 5 * large;
  const int small = rest / 2;
  if (rest < 0 || rest % 2 != 0 || large == small || large <= 0 || small <= 0) return rainbowColor(note);

  // C D E F G A B, and the C above.
  const int naturals[8] = {0, large, 2 * large, 2 * large + small, 3 * large + small,
                           4 * large + small, 5 * large + small, note.cycleLength};
  int natural = 6;
  while (naturals[natural] > note.degree) --natural;
  const int above = note.degree - naturals[natural];
  const int below = naturals[natural + 1] - note.degree;
  if (above == 0) return {HUE_NONE, SAT_BW, VALUE_NORMAL};
  if (above == below) return {HUE_PURPLE, SAT_DULL, VALUE_NORMAL};
  // Each further step away turns the hue and darkens it a little.
  const bool sharp = above < below;
  const int extra = (sharp ? above : below) - 1;
  const float hue = sharp ? fmodf(360.0f + HUE_ORANGE - (float)extra * 36.0f, 360.0f)
                          : fmodf(HUE_BLUE + (float)extra * 36.0f, 360.0f);
  return {hue, SAT_VIVID, std::max((int)VALUE_SHADE, (int)VALUE_NORMAL - extra * 16)};
}

}  // namespace

const ColorModeEntry COLOR_MODES[COLOR_MODE_COUNT] = {
  {"Rainbow", ColorMode::Rainbow, rainbowColor},
  {"Diatonic", ColorMode::Diatonic, diatonicColor},
  {"Alt", ColorMode::Alt, altColor},
  {"Fifths", ColorMode::Fifths, fifthsColor},
  {"Piano", ColorMode::Piano, pianoColor},
  {"Alt Piano", ColorMode::AltPiano, altPianoColor},
  {"Filament", ColorMode::Filament, filamentColor},
  {"Custom", ColorMode::Custom, nullptr},
};

LedHsv (*colorFunctionForMode(uint8_t mode))(const ColorNote&) {
  for (const ColorModeEntry& entry : COLOR_MODES) {
    if (entry.mode == mode) return entry.color;
  }
  return nullptr;
}
