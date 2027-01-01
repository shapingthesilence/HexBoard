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
  commandEncoder = settingEnabled(SettingKey::CommandEncoder);
  rotaryInvertPreference = settingEnabled(SettingKey::RotaryInvert);
  updateEffectiveRotaryInvert();
  autoSave = settingEnabled(SettingKey::AutoSave);
  MPEpitchBendSemis = settingValue(SettingKey::MPEpitchBend);
  mpeUserMode = settingValue(SettingKey::MPEMode);
  if (mpeUserMode > MPE_MODE_FORCE) {
    mpeUserMode = MPE_MODE_AUTO;
  }
  extraMPE = settingEnabled(SettingKey::ExtraMPE);
  mpeLowestChannel = settingValue(SettingKey::MPELowestChannel);
  mpeHighestChannel = settingValue(SettingKey::MPEHighestChannel);
  mpeLowPriorityMode = settingEnabled(SettingKey::MPELowPriority);
  clampMPEChannelRange();
  defaultMidiChannel = settingValue(SettingKey::DefaultMIDIChannel);
  if (!isValidMidiChannel(defaultMidiChannel)) {
    defaultMidiChannel = MIDI_CHANNEL_MIN;
  }
  CC74value = settingValue(SettingKey::CC74Value);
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
  paletteBeginsAtKeyCenter = settingEnabled(SettingKey::PaletteCenterOnKey);
  wheelMode = settingEnabled(SettingKey::WheelAltMode);
  pbSticky = settingEnabled(SettingKey::PBSticky);
  modSticky = settingEnabled(SettingKey::ModSticky);

  {
    uint8_t exponent = settingValue(SettingKey::PBWheelSpeed);
    if (exponent < 6) exponent = 6;
    if (exponent > 14) exponent = 14;
    pbWheelSpeed = 1 << exponent;
  }
  modWheelSpeed = settingValue(SettingKey::ModWheelSpeed);
  if (modWheelSpeed > 127) modWheelSpeed = 127;
  velWheelSpeed = settingValue(SettingKey::VelWheelSpeed);
  if (velWheelSpeed > 127) velWheelSpeed = 127;

  syncSynthSettingsToRuntime();
  synthBuzzerEnabled = decodeStoredBuzzerEnabled(settingValue(SettingKey::AudioDestination));
  syncAudioDestinationToRuntime();
  setHeadphoneVolumeCap(normalizeSynthOutputVolumeCap(settingValue(SettingKey::HeadphoneVolumeCap)));
  setPiezoVolumeCap(normalizeSynthOutputVolumeCap(settingValue(SettingKey::PiezoVolumeCap)));
  settings[static_cast<uint8_t>(SettingKey::HeadphoneVolumeCap)] = headphoneVolumeCap;
  settings[static_cast<uint8_t>(SettingKey::PiezoVolumeCap)] = piezoVolumeCap;
  syncActiveSynthOutputVolumeMenuValue();
  metronomeMode = settingValue(SettingKey::MetronomeMode);
  metronomeSignatureIndex = settingValue(SettingKey::MetronomeSignature);
  colorMode = settingValue(SettingKey::ColorMode);
  ledRestBrightness = settingValue(SettingKey::RestLedBrightness);
  ledDimBrightness = settingValue(SettingKey::DimLedBrightness);
  globalBrightness = settingValue(SettingKey::GlobalBrightness);
  syncLedSettingsToRuntime();
  updateLedDitherMenuVisibility();
  ledCurrentLimitMode = settingValue(SettingKey::LedCurrentLimitMode);
  syncLedCurrentLimit();
  animationType = settingValue(SettingKey::AnimationType);
  programChange = settingValue(SettingKey::ProgramChange);

  useJustIntonationBPM = settingEnabled(SettingKey::JustIntonationBPMSync);
  justIntonationBPM_Multiplier = settingValue(SettingKey::BPMMultiplier);
  useDynamicJustIntonation = settingEnabled(SettingKey::DynamicJI);
  dynamicJIRatioTable = normalizeDynamicJIRatioTable(settingValue(SettingKey::DynamicJIRatioTable));
  bootAnimationEnabled = settingEnabled(SettingKey::BootAnimationEnabled);
  noteDisplayMode = normalizeNoteDisplayMode(settingValue(SettingKey::DisplayPlayedNotes));
  settings[static_cast<uint8_t>(SettingKey::DisplayPlayedNotes)] = noteDisplayMode;
  sequencer::applyLightSettingsFromProfile();
  sequencer::applyPlaybackPreferencesFromProfile();

  // Now *apply* them to the engine/UI:
  applyGeometryRuntimeFromStorage();
  refreshMenuChoicesForCurrentTuning();
  rebuildUserGeometryMenuItems();
  rebuildRuntimeStateFromCurrentSelection();
  if (programChange > 0) {
    sendProgramChange();
  }
  if (redrawMenu) {
    menuHome();                  // Refresh main screen to match rotation
  }
}
