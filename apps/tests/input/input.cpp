// Board test: presses keys and turns and holds the encoder by overriding its own
// input pins, so the firmware's real scanning, decoding and exit hold are tested.
#include "AppInterface.h"

namespace {
const HbHost* host;
constexpr uint32_t LOW = 2, RELEASED = 0;
constexpr uint32_t COLUMN_PIN = 14;
constexpr uint32_t ENCODER_A = 20, ENCODER_B = 21, ENCODER_BUTTON = 24;
uint32_t step, due, downs, ups, turnsUp, turnsDown, buttonDowns, buttonUps, midi, others, pitched;

void override(uint32_t pin, uint32_t mode) {
  volatile uint32_t& control = *reinterpret_cast<volatile uint32_t*>(0x40014000u + pin * 8 + 4);
  control = (control & ~(3u << 16)) | (mode << 16);
}
void number(char* out, uint32_t value) {
  for (int shift = 4; shift >= 0; shift -= 4) *out++ = "0123456789abcdef"[(value >> shift) & 15];
}
int32_t start(const HbHost* table) {
  host = table;
  due = host->time_us() + 50000;
  for (uint32_t key = 0; key < HB_KEY_COUNT; ++key) {
    const bool playable = host->key_position(key, nullptr, nullptr), pitch = host->key_pitch(key) != 0;
    if (pitch && !playable) host->log("input a command button has a pitch");
    pitched += pitch;
  }
  return 0;
}
void tick(uint32_t now) {
  if (static_cast<int32_t>(now - due) < 0) return;
  ++step;
  due = now + 3000;
  if (step == 1) { override(COLUMN_PIN, LOW); due = now + 50000; }
  else if (step == 2) { override(COLUMN_PIN, RELEASED); due = now + 50000; }
  else if (step < 43) {  // ten steps one way: A low, both low, B low, rest
    const uint32_t quarter = (step - 3) & 3;
    override(ENCODER_A, quarter < 2 ? LOW : RELEASED);
    override(ENCODER_B, quarter == 1 || quarter == 2 ? LOW : RELEASED);
  }
  else if (step == 43) { override(ENCODER_BUTTON, LOW); due = now + 50000; }
  else if (step == 44) { override(ENCODER_BUTTON, RELEASED); due = now + 50000; }
  else if (step == 45) {
    static char line[] = "input downs=00 ups=00 turns_up=00 turns_down=00 button=00 released=00 midi=00 others=00 pitched=00";
    number(line + 12, downs); number(line + 19, ups); number(line + 31, turnsUp);
    number(line + 45, turnsDown); number(line + 55, buttonDowns); number(line + 67, buttonUps);
    number(line + 75, midi); number(line + 85, others); number(line + 96, pitched);
    host->log(line);
    override(ENCODER_BUTTON, LOW);  // The firmware must end the app after 1.5 s.
    due = now + 8000000;
  } else host->log("input hold did not end the app");
}
void event(const HbEvent* input) {
  downs += input->type == HB_EVENT_KEY_DOWN;
  ups += input->type == HB_EVENT_KEY_UP;
  turnsUp += input->type == HB_EVENT_TURN && input->value < 0;
  turnsDown += input->type == HB_EVENT_TURN && input->value > 0;
  buttonDowns += input->type == HB_EVENT_BUTTON_DOWN;
  buttonUps += input->type == HB_EVENT_BUTTON_UP;
  if (input->type == HB_EVENT_MIDI) {  // What scripts/test_apps.py sends, in this order.
    static const int32_t expected[] = { 0x643C92, 0xF8, 0x003C82 };
    if (midi < 3 && input->value == expected[midi]) ++midi; else ++others;
  }
}
void stop() { override(ENCODER_BUTTON, RELEASED); }
}  // namespace

HB_APP(testApp) = {
  HB_APP_MAGIC, HB_APP_ABI_MAJOR, HB_APP_ABI_MINOR, sizeof(HbAppHeader), 0, 0, HB_APP_BASE, 0, 0,
  { 'H', 'B', 't', 'e', 's', 't', 3 }, "Test input", 1, start, tick, event, stop, nullptr, nullptr, nullptr, {}
};
