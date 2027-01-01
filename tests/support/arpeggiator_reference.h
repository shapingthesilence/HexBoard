#pragma once

// The reference scheduler: a plain implementation that builds the whole note
// sequence at every step. It drives the firmware's own voices, so both sides of
// a comparison differ only in scheduling.
namespace reference {

constexpr uint16_t ARPEGGIATOR_SEQUENCE_MAX = BTN_COUNT * 2;
uint64_t arpeggiateTime = 0;  // When the last step was due.
uint64_t arpeggiateNoteTime = 0;
bool arpGateOpen = false;
uint64_t arpeggiateLength = 62500;
std::array<byte, BTN_COUNT> arpeggiatorHeldNotes = {};
uint8_t arpeggiatorHeldNoteCount = 0;
std::array<byte, ARPEGGIATOR_SEQUENCE_MAX> arpeggiatorSequence = {};
uint16_t arpeggiatorSequenceLength = 0;
uint16_t arpeggiatorSequenceCursor = 0;
uint32_t arpeggiatorRandomState = 0xA341316Cu;

int arpeggiatorHeldIndex(byte x) {
  for (uint8_t i = 0; i < arpeggiatorHeldNoteCount; ++i) {
    if (arpeggiatorHeldNotes[i] == x) {
      return i;
    }
  }
  return -1;
}

void clearArpeggiatorHeldNotes() {
  arpeggiatorHeldNoteCount = 0;
  arpeggiatorSequenceLength = 0;
  arpeggiatorSequenceCursor = 0;
}

void registerArpeggiatorNoteOff(byte x) {
  int index = arpeggiatorHeldIndex(x);
  if (index < 0) {
    return;
  }
  for (uint8_t i = static_cast<uint8_t>(index); i + 1 < arpeggiatorHeldNoteCount; ++i) {
    arpeggiatorHeldNotes[i] = arpeggiatorHeldNotes[i + 1];
  }
  --arpeggiatorHeldNoteCount;
  if (arpeggiatorHeldNoteCount == 0) {
    arpeggiatorSequenceCursor = 0;
  }
}

void registerArpeggiatorNoteOn(byte x) {
  if (x >= BTN_COUNT || h[x].note >= 128) {
    return;
  }
  const bool hiddenSlot = x >= SYNTH_PREVIEW_SLOT_START;
  if (h[x].isCmd && !(hiddenSlot && isArpPlaybackMode(playbackMode))) {
    return;
  }
  registerArpeggiatorNoteOff(x);
  if (arpeggiatorHeldNoteCount < BTN_COUNT) {
    arpeggiatorHeldNotes[arpeggiatorHeldNoteCount++] = x;
  }
}

bool arpeggiatorPitchComesBefore(byte left, byte right) {
  if (h[left].frequency < h[right].frequency) {
    return true;
  }
  if (h[left].frequency > h[right].frequency) {
    return false;
  }
  if (h[left].midiNoteIndex < h[right].midiNoteIndex) {
    return true;
  }
  if (h[left].midiNoteIndex > h[right].midiNoteIndex) {
    return false;
  }
  if (h[left].timePressed != h[right].timePressed) {
    return h[left].timePressed < h[right].timePressed;
  }
  return left < right;
}

void appendArpeggiatorSequenceNote(byte note) {
  if (arpeggiatorSequenceLength < ARPEGGIATOR_SEQUENCE_MAX) {
    arpeggiatorSequence[arpeggiatorSequenceLength++] = note;
  }
}

void sortArpeggiatorSequenceByPitch(bool descending) {
  for (uint16_t i = 1; i < arpeggiatorSequenceLength; ++i) {
    byte value = arpeggiatorSequence[i];
    uint16_t j = i;
    while (j > 0) {
      bool comesBefore = arpeggiatorPitchComesBefore(value, arpeggiatorSequence[j - 1]);
      if (descending) {
        comesBefore = arpeggiatorPitchComesBefore(arpeggiatorSequence[j - 1], value);
      }
      if (!comesBefore) {
        break;
      }
      arpeggiatorSequence[j] = arpeggiatorSequence[j - 1];
      --j;
    }
    arpeggiatorSequence[j] = value;
  }
}

void buildArpeggiatorSequence() {
  arpeggiatorSequenceLength = 0;
  if (arpeggiatorHeldNoteCount == 0) {
    arpeggiatorSequenceCursor = 0;
    return;
  }

  switch (arpeggiatorDirection) {
    case ARP_DIRECTION_ORDER_PLAYED:
      for (uint8_t i = 0; i < arpeggiatorHeldNoteCount; ++i) {
        appendArpeggiatorSequenceNote(arpeggiatorHeldNotes[i]);
      }
      break;
    case ARP_DIRECTION_REVERSE_PLAYED:
      for (uint8_t i = arpeggiatorHeldNoteCount; i > 0; --i) {
        appendArpeggiatorSequenceNote(arpeggiatorHeldNotes[i - 1]);
      }
      break;
    case ARP_DIRECTION_DOWN:
    case ARP_DIRECTION_DOWN_UP:
      for (uint8_t i = 0; i < arpeggiatorHeldNoteCount; ++i) {
        appendArpeggiatorSequenceNote(arpeggiatorHeldNotes[i]);
      }
      sortArpeggiatorSequenceByPitch(true);
      if (arpeggiatorDirection == ARP_DIRECTION_DOWN_UP && arpeggiatorSequenceLength > 2) {
        for (uint16_t i = arpeggiatorSequenceLength - 2; i > 0; --i) {
          appendArpeggiatorSequenceNote(arpeggiatorSequence[i]);
        }
      }
      break;
    case ARP_DIRECTION_UP_DOWN:
    case ARP_DIRECTION_UP:
    default:
      for (uint8_t i = 0; i < arpeggiatorHeldNoteCount; ++i) {
        appendArpeggiatorSequenceNote(arpeggiatorHeldNotes[i]);
      }
      sortArpeggiatorSequenceByPitch(false);
      if (arpeggiatorDirection == ARP_DIRECTION_UP_DOWN && arpeggiatorSequenceLength > 2) {
        for (uint16_t i = arpeggiatorSequenceLength - 2; i > 0; --i) {
          appendArpeggiatorSequenceNote(arpeggiatorSequence[i]);
        }
      }
      break;
  }

  if (arpeggiatorSequenceCursor >= arpeggiatorSequenceLength) {
    arpeggiatorSequenceCursor = 0;
  }
}

void setArpeggiatorCursorAfter(byte note) {
  if (arpeggiatorDirection == ARP_DIRECTION_RANDOM) {
    return;
  }
  buildArpeggiatorSequence();
  for (uint16_t i = 0; i < arpeggiatorSequenceLength; ++i) {
    if (arpeggiatorSequence[i] == note) {
      arpeggiatorSequenceCursor = static_cast<uint16_t>(i + 1);
      return;
    }
  }
}

byte findNewestHeldNote() {
  return arpeggiatorHeldNoteCount == 0 ? UNUSED_NOTE : arpeggiatorHeldNotes[arpeggiatorHeldNoteCount - 1];
}

byte findNextArpeggiatedNote() {
  if (arpeggiatorHeldNoteCount == 0) {
    return UNUSED_NOTE;
  }
  if (arpeggiatorDirection == ARP_DIRECTION_RANDOM) {
    arpeggiatorRandomState = (arpeggiatorRandomState * 1664525u) + 1013904223u + static_cast<uint32_t>(runTime);
    return arpeggiatorHeldNotes[(arpeggiatorRandomState >> 16) % arpeggiatorHeldNoteCount];
  }

  buildArpeggiatorSequence();
  if (arpeggiatorSequenceLength == 0) {
    return UNUSED_NOTE;
  }
  byte nextNote = arpeggiatorSequence[arpeggiatorSequenceCursor];
  arpeggiatorSequenceCursor = static_cast<uint16_t>(arpeggiatorSequenceCursor + 1);
  return nextNote;
}

void closeArpeggiatorGate() {
  if (!arpGateOpen) return;
  arpGateOpen = false;
  if (playbackMode == SYNTH_POLY_ARPEGGIO) {
    if (arpeggiatingNow < BTN_COUNT && h[arpeggiatingNow].synthCh) {
      beginEnvelopeRelease(h[arpeggiatingNow].synthCh - 1);
      h[arpeggiatingNow].synthCh = 0;
    }
    arpeggiatingNow = UNUSED_NOTE;
  } else {
    replaceMonoSynthWith(UNUSED_NOTE);
  }
}

void startArpeggiatorStep(byte x) {
  closeArpeggiatorGate();
  arpeggiateNoteTime = runTime;
  if (x == UNUSED_NOTE) return;
  if (playbackMode == SYNTH_POLY_ARPEGGIO) {
    startPolySynthNote(x);
    arpeggiatingNow = x;
  } else {
    replaceMonoSynthWith(x, true, false, true);
  }
  arpGateOpen = true;
}

void trySynthNoteOn(byte x) {
  if (playbackMode == SYNTH_OFF) return;
  if (isArpPlaybackMode(playbackMode)) {
    if (!h[x].MIDIch && !pressedKeyIDs.contains(x)) return;
    const bool first = arpeggiatorHeldNoteCount == 0;
    registerArpeggiatorNoteOn(x);
    if (first) {
      arpeggiateTime = runTime;
      startArpeggiatorStep(x);
      setArpeggiatorCursorAfter(x);
    }
  } else if (isPolyPlaybackMode(playbackMode)) {
    startPolySynthNote(x);
  } else if (h[x].MIDIch || pressedKeyIDs.contains(x)) {
    registerArpeggiatorNoteOn(x);
    replaceMonoSynthWith(x, playbackMode != SYNTH_MONO_LEGATO, true);
  }
}

void trySynthNoteOff(byte x) {
  if (isArpPlaybackMode(playbackMode)) {
    registerArpeggiatorNoteOff(x);
    if (arpeggiatingNow == x || arpeggiatorHeldNoteCount == 0) closeArpeggiatorGate();
    return;
  }
  if (playbackMode && !isPolyPlaybackMode(playbackMode)) {
    registerArpeggiatorNoteOff(x);
    if (arpeggiatingNow == x) {
      byte nextNote = findNewestHeldNote();
      if (playbackMode == SYNTH_MONO_LEGATO) {
        replaceMonoSynthWith(nextNote, false, true);
      } else {
        replaceMonoSynthWith(nextNote, true, true);
      }
    }
    return;
  }

  ::trySynthNoteOff(x);
}

void arpeggiate() {
  if (delegatedControlState.active) {
    return;
  }
  if (isArpPlaybackMode(playbackMode)) {
    const uint64_t gateLength = (arpeggiateLength * arpeggiatorNoteLength) / 100;
    if (arpGateOpen && runTime - arpeggiateNoteTime >= gateLength) closeArpeggiatorGate();
    if (arpeggiatorHeldNoteCount && runTime >= arpeggiateTime + arpeggiateLength) {
      arpeggiateTime += arpeggiateLength;
      if (runTime >= arpeggiateTime + arpeggiateLength) arpeggiateTime = runTime;  // Too late to catch up.
      startArpeggiatorStep(findNextArpeggiatedNote());
    }
  }
}

void updateArpeggiatorTiming() {
  uint32_t bpm = synthBPM;
  if (bpm == 0) {
    bpm = 1;
  }
  uint32_t division = arpeggiatorDivision;
  if (division == 0) {
    division = 1;
  }

  const uint64_t wholeNoteMicros = (240000000ULL + (bpm / 2)) / bpm;  // four quarter notes in microseconds
  arpeggiateLength = (wholeNoteMicros + (division / 2)) / division;
  if (arpeggiateLength == 0) {
    arpeggiateLength = 1;
  }
  updateMetronomeTiming();
}

void updateArpeggiatorDirection() {
  if (arpeggiatorDirection >= ARP_DIRECTION_COUNT) {
    arpeggiatorDirection = ARP_DIRECTION_UP;
  }
  arpeggiatorSequenceCursor = 0;
}

void resetSynthFreqs() {
  ::resetSynthFreqs();
  arpGateOpen = false;
  clearArpeggiatorHeldNotes();
}

bool startSynthPreviewNote(float frequency, byte note, SynthPreviewNoteHandle& handle) {
  handle = {};
  const int16_t slot = playbackMode == SYNTH_OFF ? -1 : allocateSynthPreviewSlot();
  if (slot < 0) return false;
  h[slot].note = note;
  h[slot].frequency = frequency;
  h[slot].midiNoteIndex = note;
  h[slot].timePressed = runTime;
  h[slot].MIDIch = 1;
  trySynthNoteOn(slot);
  if (h[slot].synthCh == 0 && !(isArpPlaybackMode(playbackMode) && arpeggiatorHeldIndex(slot) >= 0)) {
    clearSynthPreviewSlot(slot);
    return false;
  }
  handle = { true, slot };
  return true;
}

void stopSynthPreviewNote(SynthPreviewNoteHandle& handle) {
  if (!handle.active) return;
  trySynthNoteOff(handle.slot);
  clearSynthPreviewSlot(handle.slot);
  handle = {};
}

}  // namespace reference
