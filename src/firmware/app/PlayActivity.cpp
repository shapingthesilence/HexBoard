#include "../FirmwareModule.h"
#include "PlayActivity.h"
#include "../hardware/GridState.h"
#include "../midi/MidiTransport.h"
#include "../sequencer/SequencerTransport.h"

bool instrumentBusy() {
  if (presetSyncTransferActive || sequencer::transportRunning()) {
    return true;
  }
  for (byte i = 0; i < LED_COUNT; ++i) {
    if (h[i].btnState != BTN_STATE_OFF) {
      return true;
    }
  }
  return false;
}
