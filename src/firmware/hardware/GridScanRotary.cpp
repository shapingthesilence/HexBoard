#include "../FirmwareModule.h"
#include "hardware/irq.h"
#include "hardware/timer.h"
#include "CommandButtons.h"
#include "GridState.h"
#include "HardwareConfig.h"
#include "../engine/AppHost.h"
#include "../app/DiagnosticsTiming.h"
#include "../app/PlatformCommon.h"
#include "../app/RuntimeDefaults.h"
#include "../midi/MidiRouting.h"
#include "../midi/MidiTransport.h"
#include "../midi/DelegatedControl.h"
#include "../midi/NoteDispatch.h"
#include "../sequencer/SequencerMode.h"
#include "GridScanRotary.h"
#include "../menu/CommandWheelOverlay.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/PlayedNotesOverlay.h"
#include "../menu/VirtualListMenu.h"
#include "../synth/SynthAudio.h"
#include "../tuning/DynamicJustIntonation.h"

// @interface
/*
    This section of the code handles reading
    the rotary knob and physical hex buttons.

    Documentation:
      Rotary knob code derived from:
        https://github.com/buxtronix/arduino/tree/master/libraries/Rotary
    Copyright 2011 Ben Buxton. Licenced under the GNU GPL Version 3.
    Contact: bb@cactii.net

    when the mechanical rotary knob is turned,
    the two pins go through a set sequence of
    states during one physical "click", as follows:
      Direction          Binary state of pin A\B
      Counterclockwise = 1\1, 0\1, 0\0, 1\0, 1\1
      Clockwise        = 1\1, 1\0, 0\0, 0\1, 1\1

    The neutral state of the knob is 1\1; a turn
    is complete when 1\1 is reached again after
    passing through all the valid states above,
    at which point action should be taken depending
    on the direction of the turn.

    The variable rotaryState stores all of this
    data and refreshes it on each timer sample.
      Value    Meaning
      0, 4     Knob is in neutral state
      1, 2, 3  CCW turn state 1, 2, 3
      5, 6, 7  CW  turn state 1, 2, 3
      8, 16    Completed turn CCW, CW
  */
byte rotaryState = 0;
// Well under the few milliseconds between phase changes of a fast turn.
constexpr uint32_t ROTARY_SAMPLE_MICROS = 125;
// Above the default, so USB and display work cannot delay a sample for long.
constexpr uint8_t ROTARY_IRQ_PRIORITY = 0x40;
byte rotaryStateTable[8][4] = {
  { 0, 5, 1, 0 }, { 2, 0, 1, 0 }, { 2, 3, 1, 0 }, { 2, 3, 0, 8 }, { 0, 5, 1, 0 }, { 6, 5, 0, 0 }, { 6, 5, 7, 0 }, { 6, 0, 7, 16 }
};
byte storeRotaryTurn = 0;
bool rotaryButtonPressed = false;
constexpr uint64_t APP_EXIT_HOLD_MICROS = 1500000ULL;
constexpr uint64_t ROTARY_PANIC_HOLD_MICROS = 2000000ULL;  // 2 seconds
uint64_t rotaryPressStart = 0;
bool rotaryPanicLatched = false;
bool rotaryPanicSuppressClick = false;
byte lastVelocityWheelGestureMask = 0;
byte lastModulationWheelGestureMask = 0;
byte lastPitchBendWheelGestureMask = 0;

namespace {
bool encoderCommandConsumed[2] = {}; // the top two command buttons
byte simulatedRotaryTurn = 0;
}

constexpr uint64_t COMMAND_WHEEL_UPDATE_INTERVAL_MICROS = 10000ULL;

void RAM_FUNC(readHexes)() {

  // Optimized button reading using SIO registers - much faster!
  for (byte r = 0; r < VISIBLE_ROW_COUNT; r++) { // Normal operation scans only the 140 physical buttons.
    sio_hw->gpio_clr = multiplexerMask;       // Set all multiplexer pins to LOW.
    sio_hw->gpio_set = rowSelectMask[r];      // Set the current row's select pins HIGH.
    busy_wait_us_32(12);                      // Allow the row selection to settle without blocking interrupts.
    uint32_t a = sio_hw->gpio_in;             // Reads all GPIO pins at once into a variable
    uint32_t b = sio_hw->gpio_in;             // optional second sample
    uint32_t stable = a & b;                  // double-sample filtering to reduce noise
    uint16_t base = r * COLCOUNT;             // base index for this row - less multiplication in the loop
    for (byte c = 0; c < COLCOUNT; ++c) {     // Now iterate through each of the column pins
      byte i = base + c;                      // index of this button
      bool didYouPressHex = ((stable & columnMasks[c]) == 0); // check if this column pin is LOW
      h[i].interpBtnPress(didYouPressHex, static_cast<uint32_t>(runTime));
      if (h[i].btnState == BTN_STATE_NEWPRESS) {
        h[i].timePressed = runTime;  // log the time
      }
    }
  }

  if (appRunning()) {
    for (byte i = 0; i < LED_COUNT; i++) {
      if (h[i].btnState == BTN_STATE_NEWPRESS) appKeyEvent(i, true);
      else if (h[i].btnState == BTN_STATE_RELEASED) appKeyEvent(i, false);
    }
    return;
  }

  // Keep the bottom button's normal wheel action while latching top-button
  // chord presses as menu navigation until release.
  const bool shortcutEnabled = commandEncoder && !delegatedControlState.active
    && !presetSyncTransferActive;
  const bool modifierHeld = shortcutEnabled && (h[assignCmd[6]].btnState & 1);
  const byte shortcutCommands[2] = {0, 1};
  for (byte slot = 0; slot < 2; ++slot) {
    const byte state = h[assignCmd[shortcutCommands[slot]]].btnState;
    if (state == BTN_STATE_OFF) encoderCommandConsumed[slot] = false;
    if (modifierHeld && state == BTN_STATE_NEWPRESS) {
      encoderCommandConsumed[slot] = true;
      const bool down = slot == 1;
      simulatedRotaryTurn = (down == rotaryInvert) ? 8 : 16;
    }
  }

  for (byte i = 0; i < LED_COUNT; i++) {  // Dispatch only physical button edges.
    if ((i == assignCmd[0] && encoderCommandConsumed[0])
        || (i == assignCmd[1] && encoderCommandConsumed[1])) continue;
    // Release state is authoritative: recover a normal note if its one-shot
    // release edge was consumed while another input mode owned this button.
    if (h[i].btnState == BTN_STATE_OFF
        && (h[i].MIDIch || h[i].synthCh || pressedKeyIDs.contains(i))) {
      tryMIDInoteOff(i);
      trySynthNoteOff(i);
    }
    switch (h[i].btnState) {
      case BTN_STATE_NEWPRESS:  // just pressed
        if (presetSyncTransferActive) {
          break;
        } else if (delegatedControlState.active) {
          delegatedButtonEvent(i, true);
        } else if (h[i].isCmd) {
          cmdOn(i);
        } else if (sequencerModeActive()) {
          handleSequencerButtonEvent(i, true);
        } else if (mappedButtonHasAdvancedAction(i)) {
          tryMappedButtonActionOn(i);
        } else if (h[i].note != UNUSED_NOTE && (h[i].inScale || !scaleLock)) {
          tryMIDInoteOn(i);
          trySynthNoteOn(i);
        }
        break;
      case BTN_STATE_RELEASED:  // just released
        if (delegatedControlState.active) {
          delegatedButtonEvent(i, false);
        } else if (h[i].isCmd) {
          cmdOff(i);
        } else if (sequencerModeActive()) {
          handleSequencerButtonEvent(i, false);
        } else if (mappedButtonHasAdvancedAction(i)) {
          tryMappedButtonActionOff(i);
        } else {
          tryMIDInoteOff(i);
          trySynthNoteOff(i);
        }
        break;
      case BTN_STATE_HELD:  // held
        break;
      default:  // inactive
        break;
    }
  }
}

static void RAM_FUNC(notifyCommandWheelValue)(CommandWheelOverlayType type,
                                              const wheelDef& wheel) {
  notifyCommandWheelOverlay(type,
                            wheel.curValue,
                            wheel.minValue,
                            wheel.maxValue);
}

static byte RAM_FUNC(commandWheelGestureMask)(const wheelDef& wheel) {
  if (*wheel.alternateMode && (*wheel.midBtn >> 1)) {
    byte mask = 0;
    if (*wheel.topBtn == BTN_STATE_NEWPRESS) {
      mask |= 0b100;
    }
    if (*wheel.botBtn == BTN_STATE_NEWPRESS) {
      mask |= 0b001;
    }
    return mask;
  }

  byte mask = 0;
  if (*wheel.topBtn >> 1) {
    mask |= 0b100;
  }
  if (*wheel.midBtn >> 1) {
    mask |= 0b010;
  }
  if (*wheel.botBtn >> 1) {
    mask |= 0b001;
  }
  return mask;
}

static void RAM_FUNC(notifyCommandWheelGesture)(CommandWheelOverlayType type,
                                                const wheelDef& wheel,
                                                int16_t previousTarget,
                                                byte& lastGestureMask) {
  byte gestureMask = commandWheelGestureMask(wheel);
  bool targetChanged = wheel.targetValue != previousTarget;
  bool newGesture = gestureMask != 0 && gestureMask != lastGestureMask;

  if (targetChanged || newGesture) {
    notifyCommandWheelValue(type, wheel);
  }

  lastGestureMask = gestureMask;
}

void RAM_FUNC(updateWheels)() {
  if (delegatedControlState.active) {
    return;
  }

  const byte shortcutCommands[2] = {0, 1};
  byte savedStates[2];
  for (byte slot = 0; slot < 2; ++slot) {
    savedStates[slot] = h[assignCmd[shortcutCommands[slot]]].btnState;
    if (encoderCommandConsumed[slot]) h[assignCmd[shortcutCommands[slot]]].btnState = BTN_STATE_OFF;
  }
  int16_t previousVelocityTarget = velWheel.targetValue;
  velWheel.setTargetValue();
  notifyCommandWheelGesture(CommandWheelOverlayType::Velocity,
                            velWheel,
                            previousVelocityTarget,
                            lastVelocityWheelGestureMask);
  bool upd = velWheel.updateValue(runTime, COMMAND_WHEEL_UPDATE_INTERVAL_MICROS);
  if (upd) {
    setSynthMasterVolumeControl(static_cast<byte>(velWheel.curValue));
    sendToLog("vel became " + std::to_string(velWheel.curValue));
    if (commandWheelOverlayActive()) {
      notifyCommandWheelValue(CommandWheelOverlayType::Velocity, velWheel);
    }
  }
  if (toggleWheel) {
    int16_t previousPitchBendTarget = pbWheel.targetValue;
    pbWheel.setTargetValue();
    notifyCommandWheelGesture(CommandWheelOverlayType::PitchBend,
                              pbWheel,
                              previousPitchBendTarget,
                              lastPitchBendWheelGestureMask);
    upd = pbWheel.updateValue(runTime, COMMAND_WHEEL_UPDATE_INTERVAL_MICROS);
    if (upd) {
      if (commandWheelOverlayActive()) {
        notifyCommandWheelValue(CommandWheelOverlayType::PitchBend, pbWheel);
      }
      sendMIDIpitchBendToCh1();
      updateSynthWithNewFreqs();
    }
  } else {
    int16_t previousModulationTarget = modWheel.targetValue;
    modWheel.setTargetValue();
    notifyCommandWheelGesture(CommandWheelOverlayType::Modulation,
                              modWheel,
                              previousModulationTarget,
                              lastModulationWheelGestureMask);
    upd = modWheel.updateValue(runTime, COMMAND_WHEEL_UPDATE_INTERVAL_MICROS);
    if (upd) {
      if (commandWheelOverlayActive()) {
        notifyCommandWheelValue(CommandWheelOverlayType::Modulation, modWheel);
      }
      sendMIDImodulationToCh1();
    }
  }
  for (byte slot = 0; slot < 2; ++slot) {
    h[assignCmd[shortcutCommands[slot]]].btnState = savedStates[slot];
  }
}
void setupRotary() {
  pinMode(ROT_PIN_A, INPUT_PULLUP);
  pinMode(ROT_PIN_B, INPUT_PULLUP);
  pinMode(ROT_PIN_C, INPUT_PULLUP);
}
namespace {
uint8_t rotaryAlarm = 0;

void RAM_FUNC(readKnob)() {
  // Direct pin reads: digitalRead() lives in flash and this runs in an interrupt.
  byte encoderPhase = (gpio_get(ROT_PIN_B) << 1) | gpio_get(ROT_PIN_A);
  rotaryState = rotaryStateTable[rotaryState & 7][encoderPhase];
  if (rotaryState & 24) {
    storeRotaryTurn = rotaryState;
  }
}

void RAM_FUNC(rotaryTimerIrqHandler)() {
  timer_hw->intr = 1u << rotaryAlarm;
  readKnob();
  // An alarm fires only when the clock reaches it exactly, so one set in the
  // past would be lost: schedule from now and check that it is still ahead.
  uint32_t next;
  do {
    next = timer_hw->timerawl + ROTARY_SAMPLE_MICROS;
    timer_hw->alarm[rotaryAlarm] = next;
  } while (static_cast<int32_t>(timer_hw->timerawl - next) >= 0);
}
}  // namespace

// The encoder has its own timer interrupt on Core 0, so it keeps working
// whatever Core 1 is running.
void startRotarySampling() {
  rotaryAlarm = static_cast<uint8_t>(hardware_alarm_claim_unused(true));
  const uint irq = TIMER_IRQ_0 + rotaryAlarm;
  irq_set_exclusive_handler(irq, rotaryTimerIrqHandler);
  irq_set_priority(irq, ROTARY_IRQ_PRIORITY);
  hw_set_bits(&timer_hw->inte, 1u << rotaryAlarm);
  irq_set_enabled(irq, true);
  irq_set_pending(irq);  // The handler takes the first sample and sets the alarm safely.
}
void ignoreHeldRotaryButton() {
  if (!rotaryButtonPressed) return;
  rotaryPanicLatched = true;
  rotaryPanicSuppressClick = true;
}
void dealWithRotary() {
  if (appRunning() || delegatedControlState.active || presetSyncTransferActive || !commandEncoder) simulatedRotaryTurn = 0;
  byte& turn = simulatedRotaryTurn != 0 ? simulatedRotaryTurn : storeRotaryTurn;
  bool buttonPressed = (digitalRead(ROT_PIN_C) == LOW);
  bool justPressed = (!rotaryButtonPressed && buttonPressed);
  bool justReleased = (rotaryButtonPressed && !buttonPressed);

  if (appRunning()) {
    if (justPressed) {
      rotaryPressStart = runTime;
      rotaryPanicLatched = false;
      rotaryPanicSuppressClick = false;
      appEncoderButton(true);
    } else if (buttonPressed && rotaryPressStart != 0 && !rotaryPanicLatched
               && runTime - rotaryPressStart >= APP_EXIT_HOLD_MICROS) {
      requestAppExit();
      rotaryPanicLatched = true;
      rotaryPanicSuppressClick = true;
    }
    if (const byte completed = turn) {
      turn = 0;  // First, so that a step made during the app's handler is kept.
      appEncoderTurn((completed == 8) == rotaryInvert ? 1 : -1);
    }
    if (justReleased && !rotaryPanicSuppressClick) appEncoderButton(false);
    if (!buttonPressed) {
      rotaryPressStart = 0;
      rotaryPanicLatched = false;
    }
    rotaryButtonPressed = buttonPressed;
    return;
  }

  if (delegatedControlState.active) {
    if (justPressed) {
      rotaryPressStart = runTime;
      rotaryPanicLatched = false;
      rotaryPanicSuppressClick = false;
      wakeDelegatedControlScreenForInput();
      sendDelegatedEncoderEvent(DELEGATED_ENCODER_BUTTON_PRESS);
    } else if (buttonPressed && (rotaryPressStart != 0) && (!rotaryPanicLatched)) {
      if ((runTime - rotaryPressStart) >= DELEGATED_EXIT_HOLD_MICROS) {
        sendDelegatedEncoderEvent(DELEGATED_ENCODER_BUTTON_RELEASE);
        exitDelegatedControl();
        rotaryPanicLatched = true;
        rotaryPanicSuppressClick = true;
        turn = 0;
      }
    }

    if (delegatedControlState.active && turn != 0) {
      bool turnIsClockwise = (turn == 8);
      byte event = rotaryInvert
                     ? (turnIsClockwise ? DELEGATED_ENCODER_DOWN : DELEGATED_ENCODER_UP)
                     : (turnIsClockwise ? DELEGATED_ENCODER_UP : DELEGATED_ENCODER_DOWN);
      wakeDelegatedControlScreenForInput();
      sendDelegatedEncoderEvent(event);
      turn = 0;
    }

    if (delegatedControlState.active && justReleased && !rotaryPanicSuppressClick) {
      wakeDelegatedControlScreenForInput();
      sendDelegatedEncoderEvent(DELEGATED_ENCODER_BUTTON_RELEASE);
    }

    if (justReleased || !buttonPressed) {
      rotaryPressStart = 0;
      rotaryPanicLatched = false;
    }
    if (rotaryPanicSuppressClick && !buttonPressed && !rotaryButtonPressed) {
      rotaryPanicSuppressClick = false;
    }
    rotaryButtonPressed = buttonPressed;
    return;
  }

  if (justPressed) {
    rotaryPressStart = runTime;
    rotaryPanicLatched = false;
  } else if (buttonPressed && (rotaryPressStart != 0) && (!rotaryPanicLatched)) {
    if ((runTime - rotaryPressStart) >= ROTARY_PANIC_HOLD_MICROS) {
      panicStopOutput();
      rotaryPanicLatched = true;
      rotaryPanicSuppressClick = true;
    }
  }

  if (presetSyncTransferActive) {
    turn = 0;
    if (justReleased || !buttonPressed) {
      rotaryPressStart = 0;
      rotaryPanicLatched = false;
    }
    if (rotaryPanicSuppressClick && !buttonPressed && !rotaryButtonPressed) {
      rotaryPanicSuppressClick = false;
    }
    rotaryButtonPressed = buttonPressed;
    return;
  }

  bool navigationTurnReady =
    (turn != 0) && u8g2.readyForNavigationInput();

  if (navigationTurnReady || (justReleased && !rotaryPanicSuppressClick)) {
    dismissFlashSaveScreenForMenuInput();
  }

  if (sequencerModeActive() && navigationTurnReady) {
    bool turnIsClockwise = (turn == 8);
    int8_t direction = rotaryInvert
                         ? (turnIsClockwise ? 1 : -1)
                         : (turnIsClockwise ? -1 : 1);
    if (handleSequencerRotaryTurn(direction)) {
      turn = 0;
      navigationTurnReady = false;
      screenTime = 0;
    }
  }

  if (sequencerModeActive() && justReleased && !rotaryPanicSuppressClick) {
    if (handleSequencerEncoderClick()) {
      noteOverlayDirty = true;
      screenTime = 0;
      rotaryPressStart = 0;
      rotaryPanicLatched = false;
      rotaryButtonPressed = buttonPressed;
      return;
    }
  }

  if (virtualListMenuIsActive()) {
    if (justReleased && !rotaryPanicSuppressClick) {
      dismissCommandWheelOverlay();
      dismissPlayedNotesOverlayForMenuInput();
      handleVirtualListMenuKey(GEM_KEY_OK);
      noteOverlayDirty = true;
      screenTime = 0;
    }
    if (navigationTurnReady) {
      bool turnIsClockwise = (turn == 8);
      dismissCommandWheelOverlay();
      dismissPlayedNotesOverlayForMenuInput();
      byte keyCode = rotaryInvert
                       ? (turnIsClockwise ? GEM_KEY_DOWN : GEM_KEY_UP)
                       : (turnIsClockwise ? GEM_KEY_UP : GEM_KEY_DOWN);
      handleVirtualListMenuKey(keyCode);
      noteOverlayDirty = true;
      turn = 0;
      screenTime = 0;
    }
  } else if (menu.readyForKey()) {
    if (justReleased && !rotaryPanicSuppressClick) {
      dismissCommandWheelOverlay();
      dismissPlayedNotesOverlayForMenuInput();
      if (!handleVirtualListLauncherKey(GEM_KEY_OK)) {
        menu.registerKeyPress(GEM_KEY_OK);
      }
      noteOverlayDirty = true;
      screenTime = 0;
    }
    if (navigationTurnReady) {
      bool turnIsClockwise = (turn == 8);
      dismissCommandWheelOverlay();
      dismissPlayedNotesOverlayForMenuInput();
      byte keyCode = rotaryInvert
                       ? (turnIsClockwise ? GEM_KEY_DOWN : GEM_KEY_UP)
                       : (turnIsClockwise ? GEM_KEY_UP : GEM_KEY_DOWN);
      menu.registerKeyPress(keyCode);
      noteOverlayDirty = true;
      turn = 0;
      screenTime = 0;
    }
  }

  if (justReleased || !buttonPressed) {
    rotaryPressStart = 0;
    rotaryPanicLatched = false;
  }

  if (rotaryPanicSuppressClick && !buttonPressed && !rotaryButtonPressed) {
    rotaryPanicSuppressClick = false;
  }

  rotaryButtonPressed = buttonPressed;
}

void setupHardware() {
  if (Hardware_Version == HARDWARE_V1_2) {
    midiD = MIDID_USB | MIDID_SER;
    installHardwareSpecificMenuItems();
  }
  syncAudioDestinationToRuntime();
}
