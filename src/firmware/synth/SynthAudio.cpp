#include "SynthAudioInternal.h"

volatile uint16_t metronomeBeepSamplesRemaining = 0;
volatile uint32_t metronomeBeepPhaseIncrement = METRONOME_BEEP_NORMAL_INCREMENT;
uint32_t metronomeBeepPhase = 0;
static volatile byte synthMasterVolumeGain = HEADPHONE_VOLUME_CAP_FULL;
static volatile byte synthMasterVolumeControl = HEADPHONE_VOLUME_CAP_FULL;

uint8_t RAM_FUNC(perceptualAudioGain7)(uint8_t value) {
  if (value > 127) {
    value = 127;
  }
  // Blend 25% linear with 75% square law. Factoring the blend keeps this to
  // one multiply while preserving both endpoints.
  uint16_t blendFactorQ7 = static_cast<uint16_t>(value - (value >> 2) + 32u);
  return static_cast<uint8_t>((static_cast<uint16_t>(value) * blendFactorQ7) >> 7);
}

uint16_t RAM_FUNC(perceptualAudioGain16)(uint16_t value) {
  uint32_t blendFactorQ16 = static_cast<uint32_t>(value) - (value >> 2) + 16384u;
  return static_cast<uint16_t>((static_cast<uint32_t>(value) * blendFactorQ16) >> 16);
}

void RAM_FUNC(setSynthMasterVolumeControl)(byte value) {
  if (value > 127) {
    value = 127;
  }
  synthMasterVolumeControl = value;
  synthMasterVolumeGain = perceptualAudioGain7(value);
}

void RAM_FUNC(recordAudioBufferProfileSample)(uint32_t startTime, uint8_t voices, uint8_t flags) {
  uint32_t dt = timer_hw->timerawl - startTime;
  isrCycleAvailableUs = AUDIO_DMA_BUFFER_MICROS;
  if (dt < isrCycleMin) {
    isrCycleMin = dt;
  }
  if (dt > isrCycleMax) {
    isrCycleMax = dt;
    isrCycleMaxVoices = voices;
    isrCycleMaxFlags = flags;
  }
  if (dt > AUDIO_DMA_BUFFER_MICROS) {
    isrCycleOverrunCount++;
  }
  if (flags & ISR_PROFILE_FLAG_PIEZO_SCALE) {
    isrCyclePiezoScaleCount++;
  }
  isrCycleSum += dt;
  isrCycleCount++;
}

uint32_t RAM_FUNC(oscillatorIncrementFromFrequency)(float frequency) {
  if (frequency <= 0.0f) {
    return 0;
  }
  constexpr float incrementScale = 4294967296.0f / static_cast<float>(AUDIO_SAMPLE_RATE_HZ);
  float increment = frequency * incrementScale;
  const float maxIncrement = static_cast<float>(std::numeric_limits<uint32_t>::max());
  if (increment >= maxIncrement) {
    return std::numeric_limits<uint32_t>::max();
  }
  // increment is positive here, so this matches round() without calling the
  // flash-resident math library from the renderer.
  return static_cast<uint32_t>(increment + 0.5f);
}

void RAM_FUNC(smoothUint32Toward)(uint32_t& current, uint32_t target, uint8_t shift) {
  if (current == target) {
    return;
  }
  if (target > current) {
    uint32_t step = (target - current) >> shift;
    if (step == 0) {
      step = 1;
    }
    current += step;
    if (current > target) {
      current = target;
    }
  } else {
    uint32_t step = (current - target) >> shift;
    if (step == 0) {
      step = 1;
    }
    current -= step;
    if (current < target) {
      current = target;
    }
  }
}

void RAM_FUNC(smoothUint32Toward)(uint32_t& current, uint32_t target, uint8_t shift, uint8_t elapsedTicks) {
  if (elapsedTicks == 0 || current == target) {
    return;
  }
  if (target > current) {
    uint32_t difference = target - current;
    uint64_t step = difference >> shift;
    if (step == 0) {
      step = 1;
    }
    step *= elapsedTicks;
    current += static_cast<uint32_t>(step >= difference ? difference : step);
  } else {
    uint32_t difference = current - target;
    uint64_t step = difference >> shift;
    if (step == 0) {
      step = 1;
    }
    step *= elapsedTicks;
    current -= static_cast<uint32_t>(step >= difference ? difference : step);
  }
}

void RAM_FUNC(smoothUint16Toward)(uint16_t& current, uint16_t target, uint8_t shift) {
  if (current == target) {
    return;
  }
  if (target > current) {
    uint16_t step = (target - current) >> shift;
    if (step == 0) {
      step = 1;
    }
    current += step;
    if (current > target) {
      current = target;
    }
  } else {
    uint16_t step = (current - target) >> shift;
    if (step == 0) {
      step = 1;
    }
    current -= step;
    if (current < target) {
      current = target;
    }
  }
}

void RAM_FUNC(smoothUint16Toward)(uint16_t& current, uint16_t target, uint8_t shift, uint8_t elapsedTicks) {
  if (elapsedTicks == 0 || current == target) {
    return;
  }
  if (target > current) {
    uint16_t difference = target - current;
    uint32_t step = difference >> shift;
    if (step == 0) {
      step = 1;
    }
    step *= elapsedTicks;
    current += static_cast<uint16_t>(step >= difference ? difference : step);
  } else {
    uint16_t difference = current - target;
    uint32_t step = difference >> shift;
    if (step == 0) {
      step = 1;
    }
    step *= elapsedTicks;
    current -= static_cast<uint16_t>(step >= difference ? difference : step);
  }
}

uint32_t RAM_FUNC(ticksFromMicros)(uint32_t micros) {
  if (micros == 0) {
    return 0;
  }
  return static_cast<uint32_t>((static_cast<uint64_t>(micros) * AUDIO_SAMPLE_RATE_HZ + 999999ULL) / 1000000ULL);
}

uint32_t RAM_FUNC(envelopeAudioLevel)(uint32_t level) {
  if (level > envelopeMaxLevel) {
    level = envelopeMaxLevel;
  }
  return level >> ENVELOPE_LEVEL_SCALE_SHIFT;
}

uint16_t RAM_FUNC(releaseIncrementForLevel)(uint32_t level) {
  if (level == 0) {
    return 1;
  }
  uint32_t bucket = (level - 1) >> ENVELOPE_RELEASE_INCREMENT_SHIFT;
  if (bucket >= envelopeReleaseIncrementByLevel.size()) {
    bucket = envelopeReleaseIncrementByLevel.size() - 1;
  }
  uint16_t increment = envelopeReleaseIncrementByLevel[bucket];
  return increment ? increment : 1;
}

uint16_t RAM_FUNC(effectReleaseIncrementForLevel)(uint8_t envelopeIndex, uint32_t level) {
  if (level == 0) {
    return 1;
  }
  uint32_t bucket = (level - 1) >> ENVELOPE_RELEASE_INCREMENT_SHIFT;
  if (bucket >= effectEnvelopeReleaseIncrementByLevel[envelopeIndex].size()) {
    bucket = effectEnvelopeReleaseIncrementByLevel[envelopeIndex].size() - 1;
  }
  uint16_t increment = effectEnvelopeReleaseIncrementByLevel[envelopeIndex][bucket];
  return increment ? increment : 1;
}


int32_t RAM_FUNC(readMetronomeBeepSample)() {
  uint16_t remaining = metronomeBeepSamplesRemaining;
  if (remaining == 0) {
    return 0;
  }

  metronomeBeepSamplesRemaining = remaining - 1;
  metronomeBeepPhase += metronomeBeepPhaseIncrement;
  int32_t sample = (metronomeBeepPhase & 0x80000000u) ? METRONOME_BEEP_LEVEL : -METRONOME_BEEP_LEVEL;
  return (sample * static_cast<int32_t>(synthMasterVolumeGain)) >> 7;
}

bool RAM_FUNC(metronomeBrightnessSelected)() {
  return metronomeMode == METRONOME_MODE_BRIGHTNESS;
}

bool RAM_FUNC(metronomeSideButtonsSelected)() {
  return metronomeMode == METRONOME_MODE_SIDE_BUTTONS;
}

bool RAM_FUNC(metronomeBeepSelected)() {
  return metronomeMode == METRONOME_MODE_BEEP;
}

bool RAM_FUNC(metronomeEnabled)() {
  return metronomeMode != METRONOME_MODE_OFF;
}

bool RAM_FUNC(metronomeVisualFlashActive)() {
  return (metronomeBrightnessSelected() || metronomeSideButtonsSelected()) && runTime < metronomeVisualFlashUntil;
}

void RAM_FUNC(resetMetronomeState)() {
  metronomeBeatCursor = 0;
  metronomeNextBeatTime = 0;
  metronomeVisualFlashUntil = 0;
  metronomeAccent = false;
  metronomeBeepSamplesRemaining = 0;
}

void updateMetronomeTiming() {
  if (metronomeMode > METRONOME_MODE_SIDE_BUTTONS) {
    metronomeMode = METRONOME_MODE_OFF;
  }
  if (metronomeSignatureIndex >= METRONOME_SIGNATURE_COUNT) {
    metronomeSignatureIndex = 0;
  }

  const MetronomeSignature& signature = metronomeSignatures[metronomeSignatureIndex];
  metronomeBeatsPerMeasure = signature.beats ? signature.beats : 1;
  uint8_t noteValue = signature.noteValue ? signature.noteValue : 4;

  uint32_t bpm = synthBPM;
  if (bpm == 0) {
    bpm = 1;
  }
  uint64_t wholeNoteMicros = (240000000ULL + (bpm / 2)) / bpm;
  metronomeBeatIntervalMicros = (wholeNoteMicros + (noteValue / 2)) / noteValue;
  if (metronomeBeatIntervalMicros == 0) {
    metronomeBeatIntervalMicros = 1;
  }
  resetMetronomeState();
}

void RAM_FUNC(triggerMetronomeBeat)(bool accent) {
  constexpr uint64_t METRONOME_VISUAL_FLASH_MICROS = 125000;
  metronomeAccent = accent;

  if (metronomeBrightnessSelected() || metronomeSideButtonsSelected()) {
    metronomeVisualFlashUntil = runTime + METRONOME_VISUAL_FLASH_MICROS;
  }
  if (metronomeBeepSelected()) {
    metronomeBeepPhaseIncrement = accent ? METRONOME_BEEP_ACCENT_INCREMENT : METRONOME_BEEP_NORMAL_INCREMENT;
    metronomeBeepSamplesRemaining = METRONOME_BEEP_SAMPLE_COUNT;
  }
}

void RAM_FUNC(runMetronome)() {
  if (!metronomeEnabled() || delegatedControlState.active) {
    return;
  }

  if (metronomeNextBeatTime == 0) {
    metronomeNextBeatTime = runTime;
  }

  while (runTime >= metronomeNextBeatTime) {
    bool accent = (metronomeBeatCursor == 0);
    triggerMetronomeBeat(accent);
    metronomeBeatCursor = static_cast<uint8_t>((metronomeBeatCursor + 1) % metronomeBeatsPerMeasure);
    metronomeNextBeatTime += metronomeBeatIntervalMicros;
  }
}

void metronomeModeChanged() {
  resetMetronomeState();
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


static __attribute__((always_inline)) inline AudioOutputLevels finishSynthMix(
    byte destination, int32_t mix, uint32_t envSum, byte voices, uint8_t profileFlags,
    int32_t metronomeSample, bool metronomeAudible) {
  AudioOutputLevels output;
  // Compute effective voices in Q8 (fixed-point, 8 fractional bits).
  // Approximate division by 65535 using >> 8, since 65535 ≈ 65536.
  // Examples:
  //  - 1 full voice: envSum ≈ 65535 => (envSum + 128) >> 8 ≈ 256  => 1.00 voices
  //  - 8 full voices: envSum ≈ 524280 => >> 8 ≈ 2048 => 8.00 voices
  uint16_t effectiveVoicesQ8 = (uint16_t)((envSum + 128u) >> 8);  // 0..2048

  // Convert to table index 0..8 and fractional part for interpolation
  uint8_t vInt = effectiveVoicesQ8 >> 8;          // 0..8
  uint8_t vFrac = effectiveVoicesQ8 & 0xFF;       // 0..255

  if (vInt > 8) vInt = 8;                         // safety

  // Smoothly interpolate attenuation between adjacent entries.
  // attenuation[] is in "64 == full scale" units.
  uint8_t a0 = attenuation[vInt];
  uint8_t a1 = attenuation[(vInt < 8) ? (vInt + 1) : 8];

  // Linear interpolation: a = a0 + (a1 - a0) * frac
  int16_t da = (int16_t)a1 - (int16_t)a0;
  uint16_t attenSmooth = (uint16_t)((int16_t)a0 + ((da * (int16_t)vFrac) >> 8));  // 0..64-ish

  // Only apply this smoothing in poly mode, keep mono behavior the same.
  uint16_t attenFinal = isPolyPlaybackMode(playbackMode) ? attenSmooth : attenuation[0];

  // Apply poly/mono attenuation where 64 = unity.
  // Sampler region gain is below 2, so eight voices sum to at most about
  // 524,272. Attenuation (<=64) and master gain (<=127), with their shifts,
  // keep both intermediate products within signed 32-bit range.
  int32_t scaled = mix;
  scaled = (scaled * (int32_t)attenFinal) >> 6;     // divide by 64

  // The piezo driver already curves this control by applying it again through
  // its moving amplitude, so do not stack the software taper onto that path.
  // MIDI continues to use the untouched raw value.
  byte destinationMasterGain = destination == AUDIO_PIEZO
                                 ? synthMasterVolumeControl
                                 : synthMasterVolumeGain;
  scaled = (scaled * static_cast<int32_t>(destinationMasterGain)) >> 7;

  // ============================================================
  // OUTPUT STAGE (JACK + PIEZO)
  //
  // We intentionally drive the two outputs differently:
  //
  // 1) Audio Jack (slice 4): classic centered PWM "DAC"
  //    - Fixed midpoint at PWM_MID (127 for 8-bit, 256 for 9-bit, 512 for 10-bit)
  //    - Symmetric headroom, lowest distortion into an audio path
  //
  // 2) Piezo (slice 3): "moving midpoint" drive
  //    - Midpoint follows the *actual amplitude* derived from envSum
  //    - Prevents the piezo from sitting at half supply when quiet
  //    - Midpoint glides down as the last voice fades (no sudden hiss stop)
  //
  // This keeps jack quality higher while making the piezo less noisy.
  // ============================================================

  // ------------------------------------------------------------
  // 1) Build a normalized signed sample from the mixed signal.
  //
  // "scaled" already includes:
  //   - mix of all voices (signed)
  //   - smooth poly attenuation (attenFinal)
  //   - perceptually tapered master volume
  //
  // We still need to convert it to a small signed number suitable for PWM.
  //
  // IMPORTANT: This OUTPUT_SHIFT is the main gain staging control.
  // If output is too quiet, decrease it. If it clips/distorts, increase it.
  // Higher PWM resolutions can typically use slightly smaller shifts.
  // ------------------------------------------------------------
  // JACK idle behavior: stay centered.
  // PIEZO idle behavior: off (0).
  if ((voices == 0 || velWheel.curValue == 0) && !metronomeAudible) {
    output.voices = voices;
    output.profileFlags = profileFlags;
    return output;
  }

  // Convert scaled mix -> signed sample in [-SHAPE_CLAMP..SHAPE_CLAMP]
  int32_t sample = 0;
  if (voices != 0 && velWheel.curValue != 0) {
    sample = scaled >> OUTPUT_SHIFT;
    if (sample >  SHAPE_CLAMP) sample =  SHAPE_CLAMP;
    if (sample < -SHAPE_CLAMP) sample = -SHAPE_CLAMP;
    if (synthDrive != SYNTH_DRIVE_OFF) {
      sample = applySynthDrive(sample);
    }
  }
  sample += metronomeSample;
  if (sample >  SHAPE_CLAMP) sample =  SHAPE_CLAMP;
  if (sample < -SHAPE_CLAMP) sample = -SHAPE_CLAMP;

  if (destination == AUDIO_AJACK) {
    synthPiezoAmplitude = 0;
    // ----- JACK: fixed midpoint with V1.2 headphone-only output cap -----
    int32_t jackSample = sample;
    if (headphoneVolumeGain < HEADPHONE_VOLUME_CAP_FULL) {
      jackSample = (jackSample * static_cast<int32_t>(headphoneVolumeGain)) >> 7;
    }
    int32_t jack = PWM_MID + jackSample;
    if (jack < 0) jack = 0;
    if (jack > (int32_t)PWM_WRAP) jack = PWM_WRAP;
    output.jack = static_cast<uint16_t>(jack);
    output.voices = voices;
    output.profileFlags = profileFlags;
    applyAudioOutputMute(output, destination);
    return output;
  }

  // ----- PIEZO: midpoint follows "actual amplitude" from envSum -----
  //
  // IMPORTANT: envSum is sum of envelopes (0..~524k). We want ONE full voice
  // (envSum ~ 65535) to produce full piezo amplitude. So we shift by 9 (8-bit),
  // 8 (9-bit), or 7 (10-bit). With multiple voices envSum grows, so we clamp.
  //
  // This makes piezo loud enough and ensures it fades smoothly as envSum falls.
  //
  // Map envSum -> A_target in [0..PWM_MID]
  uint32_t A_target = (envSum + (1u << (ENV_TO_A_SHIFT - 1))) >> ENV_TO_A_SHIFT;
  if (A_target > (uint32_t)PWM_MID) A_target = PWM_MID;

  // This second raw factor supplies the piezo path's native taper.
  A_target = (A_target * static_cast<uint32_t>(synthMasterVolumeControl)) >> 7;
  if (metronomeAudible && A_target < static_cast<uint32_t>(PWM_MID)) {
    // The beep sample is already volume-scaled. Give it full piezo headroom so
    // the moving-midpoint drive does not attenuate it a second time.
    A_target = PWM_MID;
  }
  if (piezoVolumeGain < HEADPHONE_VOLUME_CAP_FULL) {
    A_target = (A_target * static_cast<uint32_t>(piezoVolumeGain)) >> 7;
  }

  // Smooth A so the piezo hiss doesn't abruptly stop (and to avoid end-click).
  // Smaller shift = faster response; larger = smoother.
  synthPiezoAmplitude += (int16_t)((int32_t)A_target - (int32_t)synthPiezoAmplitude) >> 3;

  // If very small, turn fully off (by now it’s near 0 so this won’t click).
  if (synthPiezoAmplitude <= PIEZO_OFF_THRESHOLD) synthPiezoAmplitude = 0;

  int32_t piezoLevel = 0;
  if (synthPiezoAmplitude > 0) {
    // Scale sample [-SHAPE_CLAMP..SHAPE_CLAMP] -> outPiezo [-synthPiezoAmplitude..+synthPiezoAmplitude].
    // Use a power-of-two fixed-point scale to keep the piezo path cheap in the
    // audio renderer.
    profileFlags |= ISR_PROFILE_FLAG_PIEZO_SCALE;
    int32_t outPiezo = scalePiezoSample(sample, synthPiezoAmplitude);

    // Midpoint follows amplitude: range [0..2*synthPiezoAmplitude]
    piezoLevel = (int32_t)synthPiezoAmplitude + outPiezo;
    int32_t piezoMax = (int32_t)synthPiezoAmplitude * 2;

    if (piezoLevel < 0) piezoLevel = 0;
    if (piezoLevel > piezoMax) piezoLevel = piezoMax;
    if (piezoLevel > (int32_t)PWM_WRAP) piezoLevel = PWM_WRAP;
  }

  output.piezo = static_cast<uint16_t>(piezoLevel);
  output.voices = voices;
  output.profileFlags = profileFlags;
  applyAudioOutputMute(output, destination);
  return output;
}

AudioOutputLevels RAM_FUNC(renderAudioOutputLevels)(byte destination) {
  AudioOutputLevels output;
  if (destination == AUDIO_BOTH) {
    destination = selectedAudioDmaDestination();
  }
  if (destination == AUDIO_NONE) {
    return output;
  }
  if (flashWriteInProgress.load(std::memory_order_relaxed) || synthWaveTableLoadInProgress) {
    return output;
  }
  int32_t mix = 0;    // signed accumulator stays well within int32_t bounds
  const int32_t metronomeSample = readMetronomeBeepSample();
  const bool metronomeAudible = metronomeSample != 0;
  const bool synthControlTick = synthControlTickDue();
  bool synthWavetableContextTick = false;
  if (synthControlTick) {
    refreshSynthBaseModulationCache(SYNTH_CONTROL_RATE_SAMPLES);
    if (synthWavetableContextTickDivider == 0) {
      synthWavetableContextTick = true;
      synthWavetableContextTickDivider = SYNTH_WAVETABLE_CONTEXT_RATE_DIVIDER - 1;
    } else {
      --synthWavetableContextTickDivider;
    }
  }
  int16_t synthVibratoSample = 0;
  bool synthVibratoSampleReady = false;
  // Normalize by summed envelope levels so releasing voices change gain
  // smoothly instead of producing a jump when the active voice count drops.
  uint32_t envSum = 0;   // sum of audible envelope levels across active voices (0..8*65535)
  byte voices = 0;
  uint8_t profileFlags = 0;

  uint16_t p;
  byte t;
  const uint8_t voiceLimit = currentSynthVoiceLimit();
  const uint8_t activeWaveFrameCount = activeSynthWaveFrameCount;
  const bool activeWavetableHasFrames = activeWaveFrameCount > 1;
  const bool perVoiceWavetablePosition =
    activeWavetableHasFrames
    && ((synthEffectEnvelopeActive[0] && effectEnvelopeTarget[0] == SYNTH_MOD_TARGET_WAVETABLE_POSITION)
        || (synthEffectEnvelopeActive[1] && effectEnvelopeTarget[1] == SYNTH_MOD_TARGET_WAVETABLE_POSITION));
  if (synthControlTick && synthWavetableContextTick) {
    synthSharedWavetableFramePosition =
      (activeWavetableHasFrames && !perVoiceWavetablePosition)
        ? wavetableFramePositionFromAmount(combinedWavetablePositionAmount(synthBaseModulationCache.wavetablePosition))
        : 0;
  }
  for (byte i = 0; i < voiceLimit; i++) {
    EnvelopeState& env = envelopeStates[i];
    bool forceVoiceRenderCacheRefresh = false;
    bool snapAmpEnvelopeRenderCache = false;

    if (synthControlTick) {
      EnvelopeCommand pendingCommand = consumeEnvelopeCommand(i);
      switch (pendingCommand) {
        case EnvelopeCommand::StartAttack: {
          clearSynthStealFade(i);
          startSynthVoiceAttackInRender(i, env, forceVoiceRenderCacheRefresh);
          snapAmpEnvelopeRenderCache = voiceVolumeEnvelopeParams[i].attackTicks == 0;
          break;
        }
        case EnvelopeCommand::StartRelease: {
          const VolumeEnvelopeSettings releaseSettings = pendingVolumeEnvelopeSettings();
          clearSynthStealFade(i);
          resetSynthVoiceRenderCachePreservingAmpEnvelope(i);
          forceVoiceRenderCacheRefresh = true;
          releaseRetries[i] = 0;
          releaseRetryCountdown[i] = 0;
          if (releaseSettings.params.releaseTicks == 0 && env.level != 0
              && (playbackMode == SYNTH_MONO_RETRIGGER || isArpPlaybackMode(playbackMode))) {
            pendingSynthStealOwners[i] = NO_SYNTH_OWNER;
            synthStealFadeSamplesRemaining[i] = SYNTH_STEAL_FADE_SAMPLES;
            break;
          }
          if (releaseSettings.params.releaseTicks == 0 || env.level == 0) {
            env.level = 0;
            env.stage = EnvelopeStage::Idle;
            synth[i].increment = 0;
            synth[i].targetIncrement = 0;
            synth[i].counter = 0;
            clearSynthPortamento(i);
            resetSynthVoiceRenderCache(i);
            publishVoiceFreed(i);
          } else {
            env.stage = EnvelopeStage::Release;
            profileFlags |= ISR_PROFILE_FLAG_RELEASE_START;
            if (isrProfilingEnabled) {
              isrCycleReleaseStartCount++;
            }
            env.releaseIncrement = releaseSettings.modulatedRelease
                ? static_cast<uint16_t>(std::min<uint32_t>(65535u, std::max<uint32_t>(1u,
                    (static_cast<uint64_t>(env.level) * releaseSettings.releaseReciprocalQ32 + (1ULL << 31)) >> 32)))
                : releaseIncrementForLevel(env.level);
          }
          for (uint8_t envelopeIndex = 0; envelopeIndex < SYNTH_FX_ENVELOPE_COUNT; ++envelopeIndex) {
            EnvelopeState& effectEnv = effectEnvelopeStates[envelopeIndex][i];
            if (synthEffectEnvelopeActive[envelopeIndex]) {
              startEffectEnvelopeRelease(envelopeIndex, effectEnv);
              if (effectEnv.stage == EnvelopeStage::Idle) {
                resetCachedEffectEnvelopeModValue(envelopeIndex, i);
              }
            } else {
              resetEnvelopeState(effectEnv);
              resetCachedEffectEnvelopeModValue(envelopeIndex, i);
            }
          }
          break;
        }
        case EnvelopeCommand::StartStealFade:
          releaseRetries[i] = 0;
          releaseRetryCountdown[i] = 0;
          synthStealFadeSamplesRemaining[i] = SYNTH_STEAL_FADE_SAMPLES;
          break;
        case EnvelopeCommand::Reset: {
          clearSynthStealFade(i);
          resetSynthVoiceRenderCache(i);
          resetEnvelopeState(env);
          for (uint8_t envelopeIndex = 0; envelopeIndex < SYNTH_FX_ENVELOPE_COUNT; ++envelopeIndex) {
            resetEnvelopeState(effectEnvelopeStates[envelopeIndex][i]);
            resetCachedEffectEnvelopeModValue(envelopeIndex, i);
          }
          // Core 0 cleared the frequency and ownership before it asked for this
          // reset, and may already have given the voice to a new note.
          break;
        }
        case EnvelopeCommand::None:
        default:
          break;
      }
    }

    if (!synth[i].targetIncrement && env.stage == EnvelopeStage::Idle) {
      if (synthStealFadeInProgress(i)) {
        finishSynthStealFade(i, env, forceVoiceRenderCacheRefresh);
      }
      continue;
    }

    EnvelopeStage ampStageBeforeControlUpdate = env.stage;
    if (synthControlTick) {
      updateAmpEnvelopeState(env, voiceVolumeEnvelopeParams[i], SYNTH_CONTROL_RATE_SAMPLES);
      if (ampStageBeforeControlUpdate == EnvelopeStage::Release && env.stage == EnvelopeStage::Idle) {
        synth[i].increment = 0;
        synth[i].targetIncrement = 0;
        synth[i].counter = 0;
        clearSynthPortamento(i);
        resetSynthVoiceRenderCache(i);
        if (!synthStealFadeInProgress(i)) publishVoiceFreed(i);
      }
    }

    if (env.stage == EnvelopeStage::Idle || env.level == 0 || !synth[i].targetIncrement) {
      if (synthStealFadeInProgress(i)) finishSynthStealFade(i, env, forceVoiceRenderCacheRefresh);
      continue;
    }

    SynthVoiceRenderCache& voiceCache = synthVoiceRenderCaches[i];
    bool voiceRenderCacheWasValid = synthVoiceRenderCacheValid[i];
    if (synthControlTick || forceVoiceRenderCacheRefresh || !voiceRenderCacheWasValid) {
      retargetSynthAmpEnvelopeRenderCache(voiceCache,
                                          envelopeAudioLevel(env.level),
                                          synthControlTick ? SYNTH_CONTROL_RATE_SAMPLES : 0,
                                          snapAmpEnvelopeRenderCache,
                                          destination == AUDIO_AJACK);
    }

    if (synthControlTick || forceVoiceRenderCacheRefresh || !voiceRenderCacheWasValid) {
      bool refreshWavetableContext =
        forceVoiceRenderCacheRefresh || !voiceRenderCacheWasValid || synthWavetableContextTick;
      if (refreshWavetableContext
          && activeWavetableHasFrames
          && !perVoiceWavetablePosition
          && !synthWavetableContextTick) {
        synthSharedWavetableFramePosition =
          wavetableFramePositionFromAmount(combinedWavetablePositionAmount(synthBaseModulationCache.wavetablePosition));
      }
      refreshSynthVoiceRenderCache(i,
                                   (synthControlTick && !forceVoiceRenderCacheRefresh)
                                     ? SYNTH_FX_ENVELOPE_CONTROL_TICKS
                                     : 0,
                                   activeWavetableHasFrames,
                                   perVoiceWavetablePosition,
                                   refreshWavetableContext,
                                   activeWaveFrameCount,
                                   synthVibratoSampleReady,
                                   synthVibratoSample);
    }

    synth[i].counter += voiceCache.phaseIncrement;  // high 16 bits loop from 65535 -> 0
    p = static_cast<uint16_t>(synth[i].counter >> 16);
    if (voiceCache.phaseWarpActive) {
      if (voiceCache.foldWarpAmountQ4 != 0) {
        p = applySynthFoldPhaseWarpQ4(p, voiceCache.foldWarpAmountQ4);
      }
      if (voiceCache.dutyWarpAmountQ4 != 0) {
        p = applySynthDutyPhaseWarpQ4(p, voiceCache.dutyWarpAmountQ4);
      }
      if (voiceCache.polyWarpAmountQ4 != 0) {
        p = applySynthPolyPhaseWarpQ4(p, voiceCache.polyWarpAmountQ4);
      }
    }
    if (voiceCache.slewsActive) {
      advanceSynthVoiceSlews(voiceCache);
    }
    if (activeWavetableHasFrames) {
      const SynthWavetableReadContext& context = voiceCache.wavetableContext;
      p = context.frameB
        ? readActiveWavetableInterpolatedFrameSample(p, context)
        : readActiveWavetableFrameSample(p, context.frameA);
    } else {
      t = p >> 8;
      switch (currWave) {
        case WAVEFORM_SAW:
          p = static_cast<uint16_t>(p + 32768);
          break;
        case WAVEFORM_TRIANGLE: p = readTriangleWaveSample(p); break;
        case WAVEFORM_SQUARE: p = readSquareWaveSample(p); break;
        case WAVEFORM_HYBRID: p = readHybridWaveSample(synth[i], t); break;
        case WAVEFORM_SINE:
        case WAVEFORM_BASIC_WAVETABLE:
          p = interpolatedWaveSample(synthSampleWorkspace.wavetable.base[0], p);
          break;
        case WAVEFORM_STRINGS:
        case WAVEFORM_CLARINET:
        case WAVEFORM_MP:
        case WAVEFORM_MP_BOX_SAW:
        case WAVEFORM_MP_FRIENDLY_SQUARE:
        case WAVEFORM_MP_GLASSY:
        case WAVEFORM_MP_KOOLAID:
        case WAVEFORM_MP_MERV:
        case WAVEFORM_MP_M_BELLISH:
        case WAVEFORM_MP_OVAL:
        case WAVEFORM_MP_PRETTY_SHAPE:
        case WAVEFORM_MP_QUICK_808:
        case WAVEFORM_MP_RICH_REPEATER:
        case WAVEFORM_MP_ROUNDED_TRIANGLE:
        case WAVEFORM_MP_STARDEW:
        case WAVEFORM_MP_SYNC_THE_TITANIC:
        case WAVEFORM_MP_WEIRD_WIZARD:
        case WAVEFORM_MP_WOO:
          p = readLoadedWaveFrameSample(p);
          break;
        default: break;
      }
    }

    // Convert unipolar 0..65535 waveform into bipolar signed audio sample.
    // Centering improves headroom and reduces asymmetric clipping.
    int32_t s = (int32_t)p - 32768;  // -32768..+32767

    // Apply crude "equal loudness" compensation.
    // eq is 0..8. Treat 8 as roughly "neutral" gain.
    s = (s * (int32_t)synth[i].eq) >> 3;

    // Apply the cached amp envelope level. The envelope state advances at the
    // synth control rate; this Q8 ramp keeps per-sample output smooth.
    uint32_t envAudio = (voiceCache.ampEnvelopeLevelQ8 + 128u) >> 8;
    if (voiceCache.ampEnvelopeRampSamples != 0) {
      --voiceCache.ampEnvelopeRampSamples;
      if (voiceCache.ampEnvelopeRampSamples == 0) {
        voiceCache.ampEnvelopeLevelQ8 = voiceCache.ampEnvelopeTargetQ8;
      } else if (voiceCache.ampEnvelopeStepQ8 > 0) {
        uint32_t step = static_cast<uint32_t>(voiceCache.ampEnvelopeStepQ8);
        uint32_t remaining = voiceCache.ampEnvelopeTargetQ8 - voiceCache.ampEnvelopeLevelQ8;
        voiceCache.ampEnvelopeLevelQ8 += (step >= remaining) ? remaining : step;
      } else if (voiceCache.ampEnvelopeStepQ8 < 0) {
        uint32_t step = static_cast<uint32_t>(-voiceCache.ampEnvelopeStepQ8);
        uint32_t remaining = voiceCache.ampEnvelopeLevelQ8 - voiceCache.ampEnvelopeTargetQ8;
        voiceCache.ampEnvelopeLevelQ8 -= (step >= remaining) ? remaining : step;
      } else {
        voiceCache.ampEnvelopeLevelQ8 = voiceCache.ampEnvelopeTargetQ8;
        voiceCache.ampEnvelopeRampSamples = 0;
      }
    }
    uint32_t audibleEnvAudio = envAudio;
    uint16_t stealFadeGain = synthStealFadeGainQ8(i);
    if (stealFadeGain < 256) {
      s = (s * static_cast<int32_t>(stealFadeGain)) >> 8;
      audibleEnvAudio = (audibleEnvAudio * static_cast<uint32_t>(stealFadeGain)) >> 8;
    }
    s = (s * static_cast<int32_t>(envAudio)) >> 16;
    int16_t owner = synthChannelOwners[i].load(std::memory_order_relaxed);
    if (owner >= SYNTH_PREVIEW_SLOT_START && owner < BTN_COUNT) {
      uint8_t slotIndex = static_cast<uint8_t>(owner - SYNTH_PREVIEW_SLOT_START);
      if (slotIndex < SYNTH_PREVIEW_SLOT_COUNT) {
        // Sequencer preview slots carry per-step velocity into the shared synth mix.
        s = (s * static_cast<int32_t>(synthPreviewGainForSlot[slotIndex])) >> 7;
      }
    }

    // Accumulate signed mix
    mix += s;

    // For Step 1 smooth normalization:
    envSum += audibleEnvAudio;
    ++voices;

    if (synthStealFadeInProgress(i)) {
      --synthStealFadeSamplesRemaining[i];
      if (!synthStealFadeInProgress(i)) {
        finishSynthStealFade(i, env, forceVoiceRenderCacheRefresh);
      }
    }
  }

  return finishSynthMix(destination, mix, envSum, voices, profileFlags, metronomeSample, metronomeAudible);
}

AudioOutputLevels RAM_FUNC(renderCompactSamplerOutputLevels)(byte destination) {
  AudioOutputLevels output;
  if (destination == AUDIO_NONE || flashWriteInProgress.load(std::memory_order_relaxed)) return output;
  uint32_t envSum = 0; uint8_t voices = 0, flags = 0;
  const int32_t metronomeSample = readMetronomeBeepSample();
  const int32_t mix = renderCompactSamplerMix(envSum, voices, flags);
  return finishSynthMix(destination, mix, envSum, voices, flags, metronomeSample, metronomeSample != 0);
}

static void setupSynth(byte pin, byte slice) {
  gpio_set_function(pin, GPIO_FUNC_PWM);          // set that pin as PWM
  pwm_set_phase_correct(slice, true);             // phase correct sounds better
  pwm_set_wrap(slice, PWM_WRAP);                  // essentionally sets the "bit-rate"
  pwm_set_clkdiv(slice, 1.0f);                    // run at full clock speed
  pwm_set_chan_level(slice, PIEZO_CHNL, 0);       // initialize at zero to prevent whining sound
  pwm_set_enabled(slice, true);                   // ENGAGE!
  resetSynthFreqs();
  sendToLog("synth is ready.");
}

void setupSynthOutputs() {
  setSynthMasterVolumeControl(static_cast<byte>(velWheel.curValue));
  setupSynth(PIEZO_PIN, PIEZO_SLICE);
  setupSynth(AJACK_PIN, AJACK_SLICE);
}

std::atomic<void (*)(int16_t* samples, uint32_t frames)> appAudioSource{nullptr};

void setAppAudioSource(void (*render)(int16_t* samples, uint32_t frames)) {
  appAudioSource.store(render, std::memory_order_release);
}

// One DMA buffer of an app's 16-bit samples, at the user's volume on the
// selected output.
void RAM_FUNC(renderAppAudio)(uint32_t* buffer, byte destination) {
  static int16_t samples[AUDIO_DMA_BUFFER_SAMPLE_COUNT];
  appAudioSource.load(std::memory_order_acquire)(samples, AUDIO_DMA_BUFFER_SAMPLE_COUNT);
  const int32_t gain = static_cast<int32_t>(synthMasterVolumeGain)
      * (destination == AUDIO_PIEZO ? piezoVolumeGain : headphoneVolumeGain);
  constexpr uint8_t SCALE_SHIFT = 14 + 16 - PWM_BITS;  // Two gains of 127 and 16-bit samples.
  int32_t peak = 0;
  for (int16_t& value : samples) {
    value = static_cast<int16_t>((value * gain + (1 << (SCALE_SHIFT - 1))) >> SCALE_SHIFT);
    peak = std::max<int32_t>(peak, value < 0 ? -value : value);
  }
  // The piezo rests at zero, so its midpoint rises with the signal: quickly
  // enough not to clip the start, then falling too slowly to hear.
  const int32_t midpoint = std::min<int32_t>(peak, PWM_MID);
  for (uint16_t i = 0; i < AUDIO_DMA_BUFFER_SAMPLE_COUNT; ++i) {
    AudioOutputLevels levels;
    if (destination == AUDIO_PIEZO) {
      const int32_t amplitude = synthPiezoAmplitude;
      if (amplitude < midpoint) synthPiezoAmplitude = static_cast<uint16_t>(amplitude + ((midpoint - amplitude + 7) >> 3));
      else if (amplitude > midpoint && (i & 15) == 0) synthPiezoAmplitude = static_cast<uint16_t>(amplitude - 1);
      levels.piezo = static_cast<uint16_t>(std::clamp<int32_t>(synthPiezoAmplitude + samples[i], 0,
                                                               std::min<int32_t>(2 * synthPiezoAmplitude, PWM_WRAP)));
    } else {
      levels.jack = static_cast<uint16_t>(std::clamp<int32_t>(PWM_MID + samples[i], 0, PWM_WRAP));
    }
    applyAudioOutputMute(levels, destination);
    buffer[i] = static_cast<uint32_t>(destination == AUDIO_PIEZO ? levels.piezo : levels.jack) << AUDIO_PWM_CC_LEVEL_SHIFT;
  }
}
