#include "SynthAudio.h"

#include "../app/RuntimeDefaults.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/SynthWavetableMenu.h"
#include "../storage/SettingBindings.h"
#include "../storage/Settings.h"

void updateEffectEnvelopes() {
  updateSynthModulationParams();
  updateEffectEnvelopeParamsFromSettings();
}

void syncSynthSettingsToRuntime() {
  // The playback mode and the sound source come first: a changed mode ends all
  // notes, and the rest of the settings apply to the new source.
  const byte previousPlaybackMode = playbackMode;
  findSettingBinding(SettingKey::PlaybackMode)->load();
  settings[static_cast<uint8_t>(SettingKey::PlaybackMode)] = playbackMode;
  if (playbackMode != previousPlaybackMode) {
    resetSynthFreqs();
  }
  currWave = settingValue(SettingKey::Waveform);
  synthWavetablePosition = settingValue(SettingKey::SynthWavetablePosition);
  if (!currentSynthWavetableReferenceValid) {
    selectSynthWavetableForWaveform(currWave, true);
    settings[static_cast<uint8_t>(SettingKey::SynthWavetablePosition)] =
      synthWavetablePosition;
  }
  syncCompactSamplerSelection();
  loadSelectedSynthWavetable();
  updateCurrentSynthWavetableMenuLabel();

  for (const SettingBinding& setting : synthSettings) {
    if (setting.key != SettingKey::PlaybackMode && setting.key != SettingKey::Waveform
        && setting.key != SettingKey::SynthWavetablePosition) {
      setting.load();
    }
  }

  updateArpeggiatorDirection();
  updateSynthPortamentoSettings();
  updateSynthModulationParams();
  updateEnvelopeParamsFromSettings();
  updateEffectEnvelopeParamsFromSettings();
  updateArpeggiatorTiming();
  updateSynthMenuVisibility();
}
