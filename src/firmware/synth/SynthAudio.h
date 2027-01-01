#pragma once

#include "../FirmwareModule.h"
#include "../storage/PersistentDataModels.h"
#include "SynthDefaults.h"
#include "CompactSampler.h"

// Handle for non-key synth notes, currently used by Sequencer OB Synth output.
struct SynthPreviewNoteHandle {
  bool active = false;
  int16_t slot = -1;
};

void updateEnvelopeParamsFromSettings();
void refreshVolumeEnvelopeModulation(bool force = false);
void syncSynthSettingsToRuntime();
void updateEffectEnvelopeParamsFromSettings();
void updateEffectEnvelopeParamsFromSettings(uint8_t envelopeIndex);
void updateArpeggiatorTiming();
void updateArpeggiatorDirection();
void updateSynthPortamentoSettings();
void updateSynthModulationParams();
void initializeSynthWaveTables();
void initializeSynthWavetableTables();
void loadSelectedSynthWaveform();
void loadSelectedSynthWavetable();
void selectFallbackSynthWavetable();
void selectSynthWavetableForWaveform(byte waveform, bool updatePosition);
bool synthWavetableReferenceForWaveform(byte waveform, const char*& folderPath, const char*& name, uint8_t& position);
bool decodeStoredBuzzerEnabled(uint8_t storedValue);
uint8_t encodeStoredBuzzerEnabled(bool buzzerEnabled);
byte runtimeAudioDestination(bool buzzerEnabled);
void syncAudioDestinationToRuntime();
void RAM_FUNC(setSynthMasterVolumeControl)(byte value);
void setHeadphoneVolumeCap(byte value);
void setPiezoVolumeCap(byte value);
void setCurrentSynthWavetableReference(const char* folderPath, const char* name);
void setActiveSynthWaveFrameCount(uint8_t frameCount);
void setupAudioDma();
void serviceAudioDmaBuffers();
void setAudioOutputMuteTarget(bool muted);
bool audioOutputMuteSettled(bool muted);
// Core 0: fade out, stop Core 1's audio work and hold the outputs idle. Calls
// nest. False means Core 1 did not stop in time: a flash save may continue, but
// shared engine memory must not change. Always pair with endAudioPause(), which
// restarts audio and returns true only when the outermost pause ends.
bool beginAudioPause();
bool endAudioPause();
// Core 0, inside an audio pause. The engine region belongs to the caller from
// unloadSynthEngine() until reloadSynthEngine() restores the current sound.
void unloadSynthEngine();
void reloadSynthEngine();
// Rebuilds the wavetable engine in the region and loads the current wavetable.
void loadWavetableEngine();
// Replaces the synth's output with an app's samples; nullptr restores it. Change
// it only inside an audio pause.
void setAppAudioSource(void (*render)(int16_t* samples, uint32_t frames));
void recomputePitchBendFactor();
void RAM_FUNC(resetSynthRenderCaches)();
void synthWaveformChanged();
void playbackModeChanged();
void sendProgramChange();
void RAM_FUNC(resetSynthFreqs)();
void RAM_FUNC(updateSynthWithNewFreqs)();
void updateMetronomeTiming();
void metronomeModeChanged();
void RAM_FUNC(runMetronome)();
void RAM_FUNC(arpeggiate)();
void RAM_FUNC(setSynthFreq)(float frequency, byte channel, bool resetPhase = false, bool allowPortamento = false);
void RAM_FUNC(processEnvelopeReleases)();
void RAM_FUNC(retryPendingReleases)();
void RAM_FUNC(trySynthNoteOn)(byte x);
void RAM_FUNC(trySynthNoteOff)(byte x);
bool RAM_FUNC(startSynthPreviewNote)(int16_t pitchSteps, float frequency, byte displayNote, byte velocity, SynthPreviewNoteHandle& handle);
void RAM_FUNC(stopSynthPreviewNote)(SynthPreviewNoteHandle& handle);
void panicStopOutput();
void setupSynthOutputs();
// Core 0, explicit CDC performance test; no work unless started by the host.
bool synthPerformanceTestActive();
void startSynthPerformanceTest(bool piezo = false);
void stopSynthPerformanceTest();
void serviceSynthPerformanceTest();
bool RAM_FUNC(metronomeBrightnessSelected)();
bool RAM_FUNC(metronomeSideButtonsSelected)();
bool RAM_FUNC(metronomeVisualFlashActive)();

// Everything here is read only by the wavetable engine, so a sampler instrument
// may use all of it. Core 0 must not write it while the sampler is active, and
// initializeSynthWavetableTables() must run before the wavetable engine resumes.
struct SynthWavetableSamples {
  byte base[SYNTH_WAVETABLE_FRAME_COUNT][SYNTH_WAVE_SAMPLE_COUNT];
  byte mips[SYNTH_WAVETABLE_MIP_EXTRA_SAMPLE_BYTES];
  uint8_t fxModScaleByDepth[128][128];
  uint32_t pitchModPositiveQ16ByQ4[SYNTH_PITCH_MOD_RATIO_Q4_COUNT];
  uint32_t pitchModNegativeQ16ByQ4[SYNTH_PITCH_MOD_RATIO_Q4_COUNT];
};
struct SynthPcmSamples {
  int16_t frames[sizeof(SynthWavetableSamples) / 2];
};
union SynthSampleWorkspace {
  SynthWavetableSamples wavetable;
  SynthPcmSamples sampler;
};
extern SynthSampleWorkspace synthSampleWorkspace;
extern volatile bool synthWaveTableLoadInProgress;
extern volatile uint8_t activeSynthWavetableMipLevelCount;
extern byte loadedSynthWaveform;
extern char loadedSynthWavetableName[SYNTH_WAVETABLE_NAME_LENGTH];
extern char loadedSynthWavetableFolderPath[SYNTH_WAVETABLE_FOLDER_LENGTH];
extern bool synthBuzzerEnabled;
extern byte headphoneVolumeCap;
extern byte piezoVolumeCap;
extern const uint32_t AUDIO_DMA_BUFFER_MICROS;
extern std::atomic<bool> flashWriteInProgress;
extern std::atomic<bool> synthRuntimeReady;
extern std::atomic<bool> audioTransportReady;

bool isSupportedSynthWavetableSampleLength(size_t sampleLength);
void loadActiveSynthWavetableSamples(const uint8_t* samples, size_t sampleLength);
void rebuildActiveSynthWavetableFixedMipsFromBase();
void setActiveSynthWavetableMipLevelCount(uint8_t levelCount);
