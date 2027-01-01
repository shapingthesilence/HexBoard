#include "../FirmwareModule.h"
#include "SettingsApply.h"
#include "PlatformCommon.h"
#include "RuntimeDefaults.h"
#include "../hardware/GridState.h"
#include "../hardware/LedRender.h"
#include "../menu/GeometryMenu.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/PlayedNotesOverlay.h"
#include "../midi/MidiRouting.h"
#include "../midi/MidiTransport.h"
#include "../model/PitchAssignment.h"
#include "../sequencer/SequencerLightSettings.h"
#include "../sequencer/SequencerPlaybackSettings.h"
#include "../storage/PresetSync.h"
#include "../storage/SettingBindings.h"
#include "../storage/Settings.h"
#include "../synth/SynthAudio.h"

namespace {
byte normalizeDynamicJIRatioTable(byte value) {
  switch (value) {
    case DYNAMIC_JI_RATIO_TABLE_3_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_5_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_7_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_11_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_13_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_17_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_19_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_23_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_29_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_31_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_37_LIMIT:
    case DYNAMIC_JI_RATIO_TABLE_41_LIMIT:
      return value;
    default:
      return DYNAMIC_JI_RATIO_TABLE_41_LIMIT;
  }
}

void applyGeometryRuntimeFromStorage() {
  int savedKeyStepsFromA = current.keyStepsFromA;
  if (!loadGeometryRuntimeForProfile(activeProfileIndex)) {
    clearUserGeometryRuntimeSelection();
    return;
  }
  current.keyStepsFromA = savedKeyStepsFromA;
  applyScale();
}

}  // namespace

void syncSettingsToRuntime(bool redrawMenu) {
  for (const SettingBinding& setting : profileSettings) {
    setting.load();
  }
  // Settings that need more than their own saved byte.
  updateEffectiveRotaryInvert();
  clampMPEChannelRange();
  current.tuningIndex = settingValue(SettingKey::CurrentTuning);
  current.layoutIndex = settingValue(SettingKey::CurrentLayout);
  current.scaleIndex = settingValue(SettingKey::CurrentScale);
  if (current.tuningIndex >= TUNINGCOUNT) {
    current.tuningIndex = TUNING_12EDO;
  }
  if (current.layoutIndex >= layoutCount) {
    current.layoutIndex = 0;
  }
  if (current.scaleIndex >= scaleCount) {
    current.scaleIndex = 0;
  }
  transposeSteps = decodeBiasedSetting(SettingKey::CurrentTransposeSteps);
  current.transpose = transposeSteps;
  current.keyStepsFromA = loadCurrentKeyStepsFromSettings();
  layoutRotation = settingValue(SettingKey::LayoutRotation) % 6;
  deviceRotation = settingValue(SettingKey::DeviceRotation) % 4;
  mirrorLeftRight = settingEnabled(SettingKey::MirrorLeftRight);
  mirrorUpDown = settingEnabled(SettingKey::MirrorUpDown);
  scaleLock = settingEnabled(SettingKey::ScaleLock);
  perceptual = true;

  syncSynthSettingsToRuntime();
  syncAudioDestinationToRuntime();
  setHeadphoneVolumeCap(normalizeSynthOutputVolumeCap(settingValue(SettingKey::HeadphoneVolumeCap)));
  setPiezoVolumeCap(normalizeSynthOutputVolumeCap(settingValue(SettingKey::PiezoVolumeCap)));
  settings[static_cast<uint8_t>(SettingKey::HeadphoneVolumeCap)] = headphoneVolumeCap;
  settings[static_cast<uint8_t>(SettingKey::PiezoVolumeCap)] = piezoVolumeCap;
  syncActiveSynthOutputVolumeMenuValue();
  syncLedSettingsToRuntime();
  updateLedDitherMenuVisibility();
  syncLedCurrentLimit();

  useJustIntonationBPM = settingEnabled(SettingKey::JustIntonationBPMSync);
  justIntonationBPM_Multiplier = settingValue(SettingKey::BPMMultiplier);
  useDynamicJustIntonation = settingEnabled(SettingKey::DynamicJI);
  dynamicJIRatioTable = normalizeDynamicJIRatioTable(settingValue(SettingKey::DynamicJIRatioTable));
  settings[static_cast<uint8_t>(SettingKey::DisplayPlayedNotes)] = noteDisplayMode;
  sequencer::applyLightSettingsFromProfile();
  sequencer::applyPlaybackPreferencesFromProfile();

  // Now *apply* them to the engine/UI:
  applyGeometryRuntimeFromStorage();
  keepKeyInsideTuning();
  rebuildUserGeometryMenuItems();
  rebuildRuntimeStateFromCurrentSelection();
  if (programChange > 0) {
    sendProgramChange();
  }
  if (redrawMenu) {
    menuHome();                  // Refresh main screen to match rotation
  }
}
