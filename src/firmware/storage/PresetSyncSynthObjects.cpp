#include "../engine/AppStore.h"
#include "../FirmwareModule.h"
#include <memory>
#include <new>
#include "../app/DiagnosticsTiming.h"
#include "../app/RuntimeDefaults.h"
#include "../menu/MenuAndDisplay.h"
#include "../menu/SynthPresetMenu.h"
#include "../menu/SynthWavetableMenu.h"
#include "../synth/BuiltinWavetables.h"
#include "../synth/CompactSamplerCodec.h"
#include "../synth/SynthAudio.h"
#include "../synth/SynthDefaults.h"
#include "PresetSync.h"
#include "Settings.h"
#include "SynthPresetStorage.h"
#include "SynthWavetableStorage.h"

std::vector<uint8_t> buildSynthPresetObjectBody(const SynthPresetSlot& preset) {
  std::vector<uint8_t> body;
  body.reserve(192);
  body.push_back('H');
  body.push_back('B');
  body.push_back('S');
  body.push_back('1');
  body.push_back(PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET);
  body.push_back(1);
  body.push_back(0);
  body.push_back(0);
  presetSyncAppendTextTlv(body, PRESET_SYNC_TLV_NAME, preset.name, sizeof(preset.name));
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_OBJECT_ID, preset.objectId, sizeof(preset.objectId));
  static constexpr char source[] = "device";
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_SOURCE, reinterpret_cast<const uint8_t*>(source), sizeof(source) - 1);
  presetSyncAppendTextTlv(body, PRESET_SYNC_TLV_FOLDER_PATH, preset.folderPath, sizeof(preset.folderPath));
  uint8_t schemaVersion = SYNTH_PRESET_SCHEMA_VERSION;
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_SYNTH_SCHEMA_VERSION, &schemaVersion, 1);
  presetSyncAppendTextTlv(body,
                          PRESET_SYNC_TLV_SYNTH_WAVETABLE_FOLDER_PATH,
                          preset.wavetableFolderPath,
                          sizeof(preset.wavetableFolderPath));
  presetSyncAppendTextTlv(body,
                          PRESET_SYNC_TLV_SYNTH_WAVETABLE_NAME,
                          preset.wavetableName,
                          sizeof(preset.wavetableName));
  std::vector<uint8_t> values;
  values.reserve(SYNTH_PRESET_VALUE_COUNT * 2);
  for (size_t i = 0; i < synthPresetKeys.size(); ++i) {
    values.push_back(static_cast<uint8_t>(synthPresetKeys[i]));
    values.push_back(preset.values[i]);
  }
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_SYNTH_VALUES, values.data(), static_cast<uint16_t>(values.size()));
  uint8_t favorite = preset.favorite ? 1 : 0;
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_FAVORITE, &favorite, 1);
  if (preset.samplerName[0]) {
    presetSyncAppendTextTlv(body, PRESET_SYNC_TLV_SYNTH_SAMPLER_NAME, preset.samplerName, sizeof(preset.samplerName));
    uint8_t envelopeOverride = preset.samplerEnvelopeOverride & SAMPLER_ENVELOPE_OVERRIDE_ALL;
    presetSyncAppendTlv(body, PRESET_SYNC_TLV_SYNTH_SAMPLER_ENVELOPE_OVERRIDE, &envelopeOverride, 1);
  }
  return body;
}

int synthPresetKeyIndex(uint8_t settingKey) {
  for (size_t i = 0; i < synthPresetKeys.size(); ++i) {
    if (static_cast<uint8_t>(synthPresetKeys[i]) == settingKey) {
      return static_cast<int>(i);
    }
  }
  return -1;
}

bool parseSynthPresetObjectBody(const std::vector<uint8_t>& body, SynthPresetSlot& preset, std::string& error) {
  if (body.size() < 8 || body[0] != 'H' || body[1] != 'B' || body[2] != 'S' || body[3] != '1') {
    error = "bad object magic";
    return false;
  }
  if (body[4] != PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET) {
    error = "not synth preset";
    return false;
  }
  if (body[5] != 1) {
    error = "unsupported synth preset object schema";
    return false;
  }

  preset = SynthPresetSlot{};
  preset.valid = 1;
  snprintf(preset.folderPath, sizeof(preset.folderPath), "%s", SYNTH_PRESET_ROOT_FOLDER);
  for (size_t i = 0; i < synthPresetKeys.size(); ++i) {
    preset.values[i] = factoryDefaults[static_cast<uint8_t>(synthPresetKeys[i])];
  }

  bool sawName = false;
  bool sawObjectId = false;
  bool sawValues = false;
  size_t cursor = 8;
  while (cursor < body.size()) {
    if (cursor + 3 > body.size()) {
      error = "truncated TLV header";
      return false;
    }
    uint8_t tag = body[cursor++];
    uint16_t length = static_cast<uint16_t>(body[cursor]) | (static_cast<uint16_t>(body[cursor + 1]) << 8);
    cursor += 2;
    if (cursor + length > body.size()) {
      error = "truncated TLV value";
      return false;
    }
    const uint8_t* value = body.data() + cursor;

    switch (tag) {
      case PRESET_SYNC_TLV_NAME:
        copyPresetSyncText(preset.name, sizeof(preset.name), value, length);
        sawName = preset.name[0] != '\0';
        break;
      case PRESET_SYNC_TLV_OBJECT_ID:
        if (length != sizeof(preset.objectId)) {
          error = "bad object id length";
          return false;
        }
        memcpy(preset.objectId, value, sizeof(preset.objectId));
        sawObjectId = true;
        break;
      case PRESET_SYNC_TLV_FOLDER_PATH:
        copyPresetSyncText(preset.folderPath, sizeof(preset.folderPath), value, length);
        if (!preset.folderPath[0]) {
          snprintf(preset.folderPath, sizeof(preset.folderPath), "%s", SYNTH_PRESET_ROOT_FOLDER);
        }
        break;
      case PRESET_SYNC_TLV_SYNTH_VALUES:
        if ((length % 2) != 0) {
          error = "bad synth values length";
          return false;
        }
        for (uint16_t i = 0; i < length; i += 2) {
          int keyIndex = synthPresetKeyIndex(value[i]);
          if (keyIndex >= 0) {
            preset.values[keyIndex] = value[i + 1];
          }
        }
        sawValues = true;
        break;
      case PRESET_SYNC_TLV_SYNTH_SCHEMA_VERSION:
        if (length >= 1 && value[0] > SYNTH_PRESET_SCHEMA_VERSION) {
          error = "unsupported synth preset value schema";
          return false;
        }
        break;
      case PRESET_SYNC_TLV_FAVORITE:
        if (length >= 1) {
          preset.favorite = value[0] ? 1 : 0;
        }
        break;
      case PRESET_SYNC_TLV_SYNTH_WAVETABLE_NAME:
        copyPresetSyncText(preset.wavetableName, sizeof(preset.wavetableName), value, length);
        break;
      case PRESET_SYNC_TLV_SYNTH_WAVETABLE_FOLDER_PATH:
        copyPresetSyncText(preset.wavetableFolderPath, sizeof(preset.wavetableFolderPath), value, length);
        break;
      case PRESET_SYNC_TLV_SYNTH_SAMPLER_NAME:
        if (!HEXBOARD_ENABLE_SAMPLER && length > 0) {
          error = "sampler sounds are not supported";
          return false;
        }
        copyPresetSyncText(preset.samplerName, sizeof(preset.samplerName), value, length);
        break;
      case PRESET_SYNC_TLV_SYNTH_SAMPLER_ENVELOPE_OVERRIDE:
        if (length != 1 || (value[0] & ~SAMPLER_ENVELOPE_OVERRIDE_ALL) != 0) {
          error = "bad sampler envelope override";
          return false;
        }
        preset.samplerEnvelopeOverride = value[0];
        break;
      default:
        break;
    }

    cursor += length;
  }

  if (!sawName || !sawObjectId || !sawValues) {
    error = "missing required synth preset TLV";
    return false;
  }
  if (!preset.samplerName[0]) {
    preset.samplerEnvelopeOverride = 0;
  }
  normalizeSynthPresetValues(preset);
  normalizeSynthPresetMetadata(preset, 0);
  return true;
}

bool parseSynthWavetableObjectBody(const std::vector<uint8_t>& body, ParsedSynthWavetableObject& wavetable, std::string& error) {
  if (body.size() < 8 || body[0] != 'H' || body[1] != 'B' || body[2] != 'S' || body[3] != '1') {
    error = "bad object magic";
    return false;
  }
  if (body[4] != PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE) {
    error = "not synth wavetable";
    return false;
  }
  if (body[5] != 1) {
    error = "unsupported synth wavetable object schema";
    return false;
  }

  wavetable = ParsedSynthWavetableObject{};
  snprintf(wavetable.folderPath, sizeof(wavetable.folderPath), "%s", SYNTH_WAVETABLE_ROOT_FOLDER);
  bool sawFrameCount = false;
  bool sawSampleCount = false;
  bool sawSamples = false;
  size_t cursor = 8;
  while (cursor < body.size()) {
    if (cursor + 3 > body.size()) {
      error = "truncated TLV header";
      return false;
    }
    uint8_t tag = body[cursor++];
    uint16_t length = static_cast<uint16_t>(body[cursor]) | (static_cast<uint16_t>(body[cursor + 1]) << 8);
    cursor += 2;
    if (cursor + length > body.size()) {
      error = "truncated TLV value";
      return false;
    }
    const uint8_t* value = body.data() + cursor;

    switch (tag) {
      case PRESET_SYNC_TLV_NAME:
        copyPresetSyncText(wavetable.name, sizeof(wavetable.name), value, length);
        break;
      case PRESET_SYNC_TLV_OBJECT_ID:
        if (length != sizeof(wavetable.objectId)) {
          error = "bad object id length";
          return false;
        }
        memcpy(wavetable.objectId, value, sizeof(wavetable.objectId));
        wavetable.sawObjectId = true;
        break;
      case PRESET_SYNC_TLV_FOLDER_PATH:
        copyPresetSyncText(wavetable.folderPath, sizeof(wavetable.folderPath), value, length);
        if (!wavetable.folderPath[0]) {
          snprintf(wavetable.folderPath, sizeof(wavetable.folderPath), "%s", SYNTH_WAVETABLE_ROOT_FOLDER);
        }
        break;
      case PRESET_SYNC_TLV_WAVETABLE_FRAME_COUNT:
        if (length != 1 || value[0] != SYNTH_WAVETABLE_FRAME_COUNT) {
          error = "bad wavetable frame count";
          return false;
        }
        sawFrameCount = true;
        break;
      case PRESET_SYNC_TLV_WAVETABLE_SAMPLE_COUNT: {
        if (length != 2) {
          error = "bad wavetable sample count length";
          return false;
        }
        uint16_t sampleCount = static_cast<uint16_t>(value[0]) | (static_cast<uint16_t>(value[1]) << 8);
        if (sampleCount != SYNTH_WAVE_SAMPLE_COUNT) {
          error = "bad wavetable sample count";
          return false;
        }
        sawSampleCount = true;
        break;
      }
      case PRESET_SYNC_TLV_WAVETABLE_MIP_LEVELS:
        if (length != 1 || value[0] < 1 || value[0] > SYNTH_WAVETABLE_MIP_LEVEL_COUNT) {
          error = "bad wavetable mip level count";
          return false;
        }
        wavetable.mipLevelCount = value[0];
        break;
      case PRESET_SYNC_TLV_WAVETABLE_SAMPLES:
        if (length == 0 || wavetable.sampleBytes.size() + length > SYNTH_WAVETABLE_MIP_SAMPLE_BYTES) {
          error = "bad wavetable sample data length";
          return false;
        }
        wavetable.sampleBytes.insert(wavetable.sampleBytes.end(), value, value + length);
        wavetable.sawSamples = true;
        sawSamples = true;
        break;
      default:
        break;
    }

    cursor += length;
  }

  if (sawSamples && (!sawFrameCount || !sawSampleCount || wavetable.sampleBytes.empty())) {
    error = "missing required wavetable sample metadata";
    return false;
  }
  if (sawSamples) {
    wavetable.sampleLength = wavetable.sampleBytes.size();
    if (!isSupportedSynthWavetableSampleLength(wavetable.sampleLength)) {
      error = "bad wavetable sample data length";
      return false;
    }
    uint8_t expectedMipLevels = wavetable.sampleLength == SYNTH_WAVETABLE_MIP_SAMPLE_BYTES
      ? SYNTH_WAVETABLE_MIP_LEVEL_COUNT
      : 1;
    if (wavetable.mipLevelCount != expectedMipLevels) {
      error = "wavetable mip level count does not match sample data";
      return false;
    }
    wavetable.samples = wavetable.sampleBytes.data();
  }
  if (!wavetable.name[0]) {
    error = "missing wavetable name";
    return false;
  }
  return true;
}

bool presetSyncReadExact(File& f, uint8_t* output, size_t length) {
  return length == 0 || f.read(output, length) == length;
}

bool presetSyncSkipBytes(File& f, size_t length) {
  uint8_t discard[96];
  while (length > 0) {
    size_t chunkLength = std::min(sizeof(discard), length);
    if (!presetSyncReadExact(f, discard, chunkLength)) {
      return false;
    }
    length -= chunkLength;
  }
  return true;
}

bool presetSyncReadTextTlv(File& f, char* destination, size_t destinationLength, size_t sourceLength) {
  if (destinationLength == 0) {
    return presetSyncSkipBytes(f, sourceLength);
  }
  size_t copyLength = std::min(destinationLength - 1, sourceLength);
  if (!presetSyncReadExact(f, reinterpret_cast<uint8_t*>(destination), copyLength)) {
    return false;
  }
  destination[copyLength] = '\0';
  return presetSyncSkipBytes(f, sourceLength - copyLength);
}

bool presetSyncCopySampleTlv(File& input, File& output, size_t length) {
  uint8_t buffer[128];
  while (length > 0) {
    size_t chunkLength = std::min(sizeof(buffer), length);
    if (!presetSyncReadExact(input, buffer, chunkLength)) {
      return false;
    }
    if (output.write(buffer, chunkLength) != chunkLength) {
      return false;
    }
    length -= chunkLength;
  }
  return true;
}

bool validateParsedSynthWavetableObject(ParsedSynthWavetableObject& wavetable,
                                        bool sawFrameCount,
                                        bool sawSampleCount,
                                        std::string& error) {
  if (wavetable.sawSamples && (!sawFrameCount || !sawSampleCount || wavetable.sampleLength == 0)) {
    error = "missing required wavetable sample metadata";
    return false;
  }
  if (wavetable.sawSamples) {
    if (!isSupportedSynthWavetableSampleLength(wavetable.sampleLength)) {
      error = "bad wavetable sample data length";
      return false;
    }
    uint8_t expectedMipLevels = wavetable.sampleLength == SYNTH_WAVETABLE_MIP_SAMPLE_BYTES
      ? SYNTH_WAVETABLE_MIP_LEVEL_COUNT
      : 1;
    if (wavetable.mipLevelCount != expectedMipLevels) {
      error = "wavetable mip level count does not match sample data";
      return false;
    }
  }
  if (!wavetable.name[0]) {
    error = "missing wavetable name";
    return false;
  }
  return true;
}

bool parseSynthWavetableObjectFile(const char* bodyPath,
                                   ParsedSynthWavetableObject& wavetable,
                                   const char* sampleOutputPath,
                                   std::string& error) {
  if (!bodyPath || !bodyPath[0] || !sampleOutputPath || !sampleOutputPath[0]) {
    error = "missing wavetable temp file";
    return false;
  }

  File body = LittleFS.open(bodyPath, "r");
  if (!body) {
    error = "missing wavetable object temp file";
    return false;
  }

  wavetable = ParsedSynthWavetableObject{};
  snprintf(wavetable.folderPath, sizeof(wavetable.folderPath), "%s", SYNTH_WAVETABLE_ROOT_FOLDER);

  size_t bodySize = body.size();
  if (bodySize < 8) {
    error = "bad object magic";
    body.close();
    return false;
  }

  uint8_t header[8] = {};
  if (!presetSyncReadExact(body, header, sizeof(header))) {
    error = "bad object magic";
    body.close();
    return false;
  }
  if (header[0] != 'H' || header[1] != 'B' || header[2] != 'S' || header[3] != '1') {
    error = "bad object magic";
    body.close();
    return false;
  }
  if (header[4] != PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE) {
    error = "not synth wavetable";
    body.close();
    return false;
  }
  if (header[5] != 1) {
    error = "unsupported synth wavetable object schema";
    body.close();
    return false;
  }

  LittleFS.remove(sampleOutputPath);
  File sampleOutput;
  bool sawFrameCount = false;
  bool sawSampleCount = false;
  size_t cursor = 8;
  while (cursor < bodySize) {
    if (cursor + 3 > bodySize) {
      error = "truncated TLV header";
      body.close();
      if (sampleOutput) {
        sampleOutput.close();
      }
      LittleFS.remove(sampleOutputPath);
      return false;
    }

    uint8_t tlvHeader[3] = {};
    if (!presetSyncReadExact(body, tlvHeader, sizeof(tlvHeader))) {
      error = "truncated TLV header";
      body.close();
      if (sampleOutput) {
        sampleOutput.close();
      }
      LittleFS.remove(sampleOutputPath);
      return false;
    }
    uint8_t tag = tlvHeader[0];
    uint16_t length = static_cast<uint16_t>(tlvHeader[1]) | (static_cast<uint16_t>(tlvHeader[2]) << 8);
    cursor += 3;
    if (cursor + length > bodySize) {
      error = "truncated TLV value";
      body.close();
      if (sampleOutput) {
        sampleOutput.close();
      }
      LittleFS.remove(sampleOutputPath);
      return false;
    }

    bool ok = true;
    switch (tag) {
      case PRESET_SYNC_TLV_NAME:
        ok = presetSyncReadTextTlv(body, wavetable.name, sizeof(wavetable.name), length);
        break;
      case PRESET_SYNC_TLV_OBJECT_ID:
        if (length != sizeof(wavetable.objectId)) {
          error = "bad object id length";
          ok = false;
          break;
        }
        ok = presetSyncReadExact(body, wavetable.objectId, sizeof(wavetable.objectId));
        wavetable.sawObjectId = ok;
        break;
      case PRESET_SYNC_TLV_FOLDER_PATH:
        ok = presetSyncReadTextTlv(body, wavetable.folderPath, sizeof(wavetable.folderPath), length);
        if (ok && !wavetable.folderPath[0]) {
          snprintf(wavetable.folderPath, sizeof(wavetable.folderPath), "%s", SYNTH_WAVETABLE_ROOT_FOLDER);
        }
        break;
      case PRESET_SYNC_TLV_WAVETABLE_FRAME_COUNT: {
        uint8_t value = 0;
        ok = length == 1 && presetSyncReadExact(body, &value, 1);
        if (ok && value != SYNTH_WAVETABLE_FRAME_COUNT) {
          error = "bad wavetable frame count";
          ok = false;
        }
        sawFrameCount = ok;
        break;
      }
      case PRESET_SYNC_TLV_WAVETABLE_SAMPLE_COUNT: {
        uint8_t value[2] = {};
        ok = length == sizeof(value) && presetSyncReadExact(body, value, sizeof(value));
        uint16_t sampleCount = static_cast<uint16_t>(value[0]) | (static_cast<uint16_t>(value[1]) << 8);
        if (ok && sampleCount != SYNTH_WAVE_SAMPLE_COUNT) {
          error = "bad wavetable sample count";
          ok = false;
        }
        sawSampleCount = ok;
        break;
      }
      case PRESET_SYNC_TLV_WAVETABLE_MIP_LEVELS: {
        uint8_t value = 0;
        ok = length == 1 && presetSyncReadExact(body, &value, 1);
        if (ok && (value < 1 || value > SYNTH_WAVETABLE_MIP_LEVEL_COUNT)) {
          error = "bad wavetable mip level count";
          ok = false;
        }
        if (ok) {
          wavetable.mipLevelCount = value;
        }
        break;
      }
      case PRESET_SYNC_TLV_WAVETABLE_SAMPLES:
        if (length == 0 || wavetable.sampleLength + length > SYNTH_WAVETABLE_MIP_SAMPLE_BYTES) {
          error = "bad wavetable sample data length";
          ok = false;
          break;
        }
        if (!sampleOutput) {
          sampleOutput = LittleFS.open(sampleOutputPath, "w");
          if (!sampleOutput) {
            error = "unable to open wavetable sample temp file";
            ok = false;
            break;
          }
        }
        ok = presetSyncCopySampleTlv(body, sampleOutput, length);
        if (ok) {
          wavetable.sampleLength += length;
          wavetable.sawSamples = true;
        }
        break;
      default:
        ok = presetSyncSkipBytes(body, length);
        break;
    }

    if (!ok) {
      if (error.empty()) {
        error = "truncated TLV value";
      }
      body.close();
      if (sampleOutput) {
        sampleOutput.close();
      }
      LittleFS.remove(sampleOutputPath);
      return false;
    }
    cursor += length;
  }

  body.close();
  if (sampleOutput) {
    sampleOutput.close();
  }

  if (!validateParsedSynthWavetableObject(wavetable, sawFrameCount, sawSampleCount, error)) {
    LittleFS.remove(sampleOutputPath);
    return false;
  }
  return true;
}

std::vector<uint8_t> buildSynthWavetableObjectPrefix(const SynthWavetableSlot& wavetable, size_t sampleLength) {
  std::vector<uint8_t> body;
  body.reserve(256);
  body.push_back('H');
  body.push_back('B');
  body.push_back('S');
  body.push_back('1');
  body.push_back(PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE);
  body.push_back(1);
  body.push_back(sampleLength == SYNTH_WAVETABLE_MIP_SAMPLE_BYTES ? 2 : 0);
  body.push_back(0);
  presetSyncAppendTextTlv(body, PRESET_SYNC_TLV_NAME, wavetable.name, sizeof(wavetable.name));
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_OBJECT_ID, wavetable.objectId, sizeof(wavetable.objectId));
  const char source[] = "hexboard";
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_SOURCE, reinterpret_cast<const uint8_t*>(source), sizeof(source) - 1);
  presetSyncAppendTextTlv(body, PRESET_SYNC_TLV_FOLDER_PATH, wavetable.folderPath, sizeof(wavetable.folderPath));
  uint8_t frameCount = SYNTH_WAVETABLE_FRAME_COUNT;
  uint8_t sampleCountBytes[2] = {
    static_cast<uint8_t>(SYNTH_WAVE_SAMPLE_COUNT & 0xFF),
    static_cast<uint8_t>((SYNTH_WAVE_SAMPLE_COUNT >> 8) & 0xFF)
  };
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_WAVETABLE_FRAME_COUNT, &frameCount, 1);
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_WAVETABLE_SAMPLE_COUNT, sampleCountBytes, sizeof(sampleCountBytes));
  uint8_t mipLevels = sampleLength == SYNTH_WAVETABLE_MIP_SAMPLE_BYTES ? SYNTH_WAVETABLE_MIP_LEVEL_COUNT : 1;
  presetSyncAppendTlv(body, PRESET_SYNC_TLV_WAVETABLE_MIP_LEVELS, &mipLevels, 1);
  return body;
}

void applyParsedSynthWavetableToRuntime(const SynthWavetableSlot& wavetable, const uint8_t* samples, size_t sampleLength) {
  if (compactSamplerActive() && !useCompactSamplerWavetableEngine()) return;
  synthWaveTableLoadInProgress = true;
  loadActiveSynthWavetableSamples(samples, sampleLength);
  setActiveSynthWaveFrameCount(SYNTH_WAVETABLE_FRAME_COUNT);
  setCurrentSynthWavetableReference(wavetable.folderPath, wavetable.name);
  currWave = WAVEFORM_BASIC_WAVETABLE;
  settings[static_cast<uint8_t>(SettingKey::Waveform)] = WAVEFORM_BASIC_WAVETABLE;
  loadedSynthWaveform = currWave;
  snprintf(loadedSynthWavetableName, sizeof(loadedSynthWavetableName), "%s", currentSynthWavetableName);
  snprintf(loadedSynthWavetableFolderPath, sizeof(loadedSynthWavetableFolderPath), "%s", currentSynthWavetableFolderPath);
  resetSynthRenderCaches();
  synthWaveTableLoadInProgress = false;
}

bool loadActiveSynthWavetableSamplesFromFile(const char* samplePath, size_t sampleLength) {
  if (!samplePath || !samplePath[0] || !isSupportedSynthWavetableSampleLength(sampleLength)) {
    return false;
  }
  File f = LittleFS.open(samplePath, "r");
  if (!f) {
    return false;
  }
  size_t bytesRead = f.read(&synthWavetableSamples.base[0][0], SYNTH_WAVETABLE_SAMPLE_BYTES);
  if (bytesRead != SYNTH_WAVETABLE_SAMPLE_BYTES) {
    f.close();
    return false;
  }
  if (sampleLength == SYNTH_WAVETABLE_MIP_SAMPLE_BYTES) {
    size_t extraBytesRead = f.read(synthWavetableSamples.mips, SYNTH_WAVETABLE_MIP_EXTRA_SAMPLE_BYTES);
    if (extraBytesRead != SYNTH_WAVETABLE_MIP_EXTRA_SAMPLE_BYTES) {
      f.close();
      return false;
    }
    setActiveSynthWavetableMipLevelCount(SYNTH_WAVETABLE_MIP_LEVEL_COUNT);
  } else {
    rebuildActiveSynthWavetableFixedMipsFromBase();
  }
  f.close();
  return true;
}

bool applyParsedSynthWavetableFileToRuntime(const SynthWavetableSlot& wavetable, const char* samplePath, size_t sampleLength) {
  if (compactSamplerActive() && !useCompactSamplerWavetableEngine()) return false;
  synthWaveTableLoadInProgress = true;
  bool loaded = loadActiveSynthWavetableSamplesFromFile(samplePath, sampleLength);
  if (!loaded) {
    synthWaveTableLoadInProgress = false;
    return false;
  }
  setActiveSynthWaveFrameCount(SYNTH_WAVETABLE_FRAME_COUNT);
  setCurrentSynthWavetableReference(wavetable.folderPath, wavetable.name);
  currWave = WAVEFORM_BASIC_WAVETABLE;
  settings[static_cast<uint8_t>(SettingKey::Waveform)] = WAVEFORM_BASIC_WAVETABLE;
  loadedSynthWaveform = currWave;
  snprintf(loadedSynthWavetableName, sizeof(loadedSynthWavetableName), "%s", currentSynthWavetableName);
  snprintf(loadedSynthWavetableFolderPath, sizeof(loadedSynthWavetableFolderPath), "%s", currentSynthWavetableFolderPath);
  resetSynthRenderCaches();
  synthWaveTableLoadInProgress = false;
  return true;
}

bool copySynthWavetableSampleFile(const char* sourcePath, const char* destinationPath, size_t sampleLength) {
  if (!sourcePath || !sourcePath[0] || !destinationPath || !destinationPath[0]
      || !isSupportedSynthWavetableSampleLength(sampleLength)) {
    return false;
  }
  File input = LittleFS.open(sourcePath, "r");
  if (!input) {
    return false;
  }
  File output = LittleFS.open(destinationPath, "w");
  if (!output) {
    input.close();
    return false;
  }
  uint8_t buffer[128];
  size_t remaining = sampleLength;
  bool ok = true;
  while (remaining > 0) {
    size_t chunkLength = std::min(sizeof(buffer), remaining);
    if (input.read(buffer, chunkLength) != chunkLength || output.write(buffer, chunkLength) != chunkLength) {
      ok = false;
      break;
    }
    remaining -= chunkLength;
  }
  input.close();
  output.close();
  if (!ok) {
    LittleFS.remove(destinationPath);
  }
  return ok;
}

bool synthWavetableNameCanUseSlot(const SynthWavetableSlot& wavetable, int slotIndex) {
  if (findBuiltinSynthWavetableByName(wavetable.name) >= 0) {
    sendToLog("Synth wavetable name is reserved by a built-in wavetable.");
    return false;
  }
  int duplicate = findSynthWavetableByName(wavetable.name);
  if (duplicate >= 0 && duplicate != slotIndex) {
    sendToLog("Synth wavetable name already exists.");
    return false;
  }
  return true;
}

bool saveParsedSynthWavetable(const ParsedSynthWavetableObject& parsed) {
  if (!fileSystemExists) {
    sendToLog("File system not available.");
    return false;
  }
  SynthWavetableSlot wavetable = {};
  wavetable.valid = 1;
  if (parsed.sawObjectId) {
    memcpy(wavetable.objectId, parsed.objectId, sizeof(wavetable.objectId));
  }
  snprintf(wavetable.name, sizeof(wavetable.name), "%s", parsed.name);
  snprintf(wavetable.folderPath, sizeof(wavetable.folderPath), "%s", parsed.folderPath);
  normalizeSynthWavetableMetadata(wavetable, parsed.samples, parsed.sampleLength);
  pruneMissingSynthWavetables();

  if (findBuiltinSynthWavetableByName(wavetable.name) >= 0) {
    sendToLog("Synth wavetable name is reserved by a built-in wavetable.");
    return false;
  }
  int slotIndex = chooseSynthWavetableWriteSlot(wavetable);
  if (slotIndex < 0) {
    sendToLog("Synth wavetable library is full.");
    return false;
  }
  if (!synthWavetableNameCanUseSlot(wavetable, slotIndex)) {
    return false;
  }

  if (static_cast<size_t>(slotIndex) < synthWavetables.size()) {
    removeSynthWavetableSampleFiles(synthWavetables[slotIndex]);
  }
  if (!writeSynthWavetableSampleFile(wavetable, parsed.samples, parsed.sampleLength)) {
    return false;
  }
  if (static_cast<size_t>(slotIndex) == synthWavetables.size()) {
    synthWavetables.push_back(wavetable);
  } else {
    synthWavetables[slotIndex] = wavetable;
  }
  save_synth_wavetables();
  requestSynthWavetableMenuRebuild();
  return true;
}

bool saveParsedSynthWavetableSampleFile(const ParsedSynthWavetableObject& parsed, const char* samplePath) {
  if (!fileSystemExists) {
    sendToLog("File system not available.");
    return false;
  }
  if (!parsed.sawSamples || !isSupportedSynthWavetableSampleLength(parsed.sampleLength)) {
    sendToLog("Error: Unsupported wavetable sample length.");
    return false;
  }

  SynthWavetableSlot wavetable = {};
  wavetable.valid = 1;
  if (parsed.sawObjectId) {
    memcpy(wavetable.objectId, parsed.objectId, sizeof(wavetable.objectId));
  }
  snprintf(wavetable.name, sizeof(wavetable.name), "%s", parsed.name);
  snprintf(wavetable.folderPath, sizeof(wavetable.folderPath), "%s", parsed.folderPath);
  normalizeSynthWavetableMetadata(wavetable, nullptr, parsed.sampleLength);
  pruneMissingSynthWavetables();

  if (findBuiltinSynthWavetableByName(wavetable.name) >= 0) {
    sendToLog("Synth wavetable name is reserved by a built-in wavetable.");
    return false;
  }
  int slotIndex = chooseSynthWavetableWriteSlot(wavetable);
  if (slotIndex < 0) {
    sendToLog("Synth wavetable library is full.");
    return false;
  }
  if (!synthWavetableNameCanUseSlot(wavetable, slotIndex)) {
    return false;
  }

  if (static_cast<size_t>(slotIndex) < synthWavetables.size()) {
    removeSynthWavetableSampleFiles(synthWavetables[slotIndex]);
  }
  if (!copySynthWavetableSampleFile(samplePath, wavetable.samplePath, parsed.sampleLength)) {
    sendToLog("Error: Incomplete wavetable sample file write.");
    return false;
  }
  if (static_cast<size_t>(slotIndex) == synthWavetables.size()) {
    synthWavetables.push_back(wavetable);
  } else {
    synthWavetables[slotIndex] = wavetable;
  }
  save_synth_wavetables();
  requestSynthWavetableMenuRebuild();
  return true;
}

bool updateSynthWavetableMetadata(uint16_t handle, const ParsedSynthWavetableObject& parsed) {
  if (!fileSystemExists) {
    sendToLog("File system not available.");
    return false;
  }
  if (handle >= synthWavetables.size() || !synthWavetables[handle].valid) {
    sendToLog("Synth wavetable metadata update target missing.");
    return false;
  }

  SynthWavetableSlot updated = synthWavetables[handle];
  if (parsed.sawObjectId
      && memcmp(updated.objectId, parsed.objectId, sizeof(updated.objectId)) != 0) {
    sendToLog("Synth wavetable metadata update object id mismatch.");
    return false;
  }
  snprintf(updated.name, sizeof(updated.name), "%s", parsed.name);
  snprintf(updated.folderPath, sizeof(updated.folderPath), "%s", parsed.folderPath);
  normalizeSynthWavetableMetadata(updated);

  if (findBuiltinSynthWavetableByName(updated.name) >= 0) {
    sendToLog("Synth wavetable metadata update uses a reserved built-in name.");
    return false;
  }
  int duplicate = findSynthWavetableByName(updated.name);
  if (duplicate >= 0 && duplicate != static_cast<int>(handle)) {
    sendToLog("Synth wavetable metadata update duplicate name.");
    return false;
  }

  bool updatesCurrent =
    strncmp(currentSynthWavetableName, synthWavetables[handle].name, sizeof(currentSynthWavetableName)) == 0
    && strncmp(currentSynthWavetableFolderPath,
               synthWavetables[handle].folderPath,
               sizeof(currentSynthWavetableFolderPath)) == 0;

  synthWavetables[handle] = updated;
  save_synth_wavetables();
  requestSynthWavetableMenuRebuild();

  if (updatesCurrent) {
    setCurrentSynthWavetableReference(updated.folderPath, updated.name);
    markSettingsDirty();
  }
  return true;
}

size_t presetSyncMaxRawObjectBytesForType(uint8_t objectType) {
  switch (objectType) {
    case PRESET_SYNC_OBJECT_TYPE_USER_TUNING:
    case PRESET_SYNC_OBJECT_TYPE_USER_LAYOUT:
    case PRESET_SYNC_OBJECT_TYPE_SCALE_COLOR_MAP:
    case PRESET_SYNC_OBJECT_TYPE_EXPLICIT_BUTTON_MAP:
    case PRESET_SYNC_OBJECT_TYPE_USER_SCALE:
      return GEOMETRY_OBJECT_MAX_RAW_BYTES;
    case PRESET_SYNC_OBJECT_TYPE_COMPACT_SAMPLER:
      return HEXBOARD_ENABLE_SAMPLER ? 6 + PRESET_SYNC_MAX_SYNTH_PRESET_BYTES + CompactSampler::kFileBytes : 0;
    case PRESET_SYNC_OBJECT_TYPE_SYNTH_PRESET:
      return PRESET_SYNC_MAX_SYNTH_PRESET_BYTES;
    case PRESET_SYNC_OBJECT_TYPE_SYNTH_WAVETABLE:
      return PRESET_SYNC_MAX_SYNTH_WAVETABLE_BYTES;
    case PRESET_SYNC_OBJECT_TYPE_GEOMETRY_BUNDLE:
      return GEOMETRY_BUNDLE_MAX_RAW_BYTES;
    case PRESET_SYNC_OBJECT_TYPE_GEOMETRY_ORDER:
      return PRESET_SYNC_MAX_GEOMETRY_ORDER_BYTES;
    case PRESET_SYNC_OBJECT_TYPE_APP:
      return APP_MAX_BYTES;
    default:
      return 0;
  }
}

// Returns a catalog handle, SYNTH_PRESET_CATALOG_NEW_HANDLE, or -1.
int chooseSynthPresetWriteSlot(uint16_t handle, const SynthPresetSlot& preset) {
  ensureSynthPresetCatalogIndexed(false);
  if (handle != PRESET_SYNC_NEW_OBJECT_HANDLE && handle < synthPresetCatalogHandleLimit()) {
    SynthPresetCatalogEntry entry;
    if (readSynthPresetCatalogEntry(handle, entry)
        && memcmp(entry.objectId, preset.objectId, SYNTH_PRESET_OBJECT_ID_LENGTH) == 0) {
      return handle;
    }
    sendToLog("Synth preset write handle does not match its object id.");
    return -1;
  }
  uint16_t existing = 0;
  if (findSynthPresetCatalogHandle(preset.objectId, existing)) {
    return existing;
  }
  if (synthPresetCatalogCount() < SYNTH_PRESET_MAX_COUNT) {
    return SYNTH_PRESET_CATALOG_NEW_HANDLE;
  }
  return -1;
}

uint8_t presetSyncStoreError(SynthPresetStoreResult result) {
  switch (result) {
    case SynthPresetStoreResult::Stored: return 0;
    case SynthPresetStoreResult::MissingInstrument: return PRESET_SYNC_ERROR_OBJECT_MISSING;
    case SynthPresetStoreResult::HandleMismatch: return PRESET_SYNC_ERROR_VALIDATION_FAILED;
    default: return PRESET_SYNC_ERROR_STORAGE_FULL;
  }
}

uint8_t storeSamplerSoundObjectFile(const char* path, uint16_t handle, uint8_t writeFlags) {
  File f = LittleFS.open(path, "r");
  uint8_t head[6] = {};
  if (!f || f.read(head, sizeof(head)) != sizeof(head) || memcmp(head, "HXS1", 4) != 0) {
    return PRESET_SYNC_ERROR_VALIDATION_FAILED;
  }
  const size_t bodyLength = head[4] | (static_cast<size_t>(head[5]) << 8);
  const uint32_t fileLength = f.size();
  if (!bodyLength || bodyLength > PRESET_SYNC_MAX_SYNTH_PRESET_BYTES || fileLength <= sizeof(head) + bodyLength) {
    return PRESET_SYNC_ERROR_BAD_LENGTH;
  }
  std::vector<uint8_t> body(bodyLength);
  const bool read = f.read(body.data(), bodyLength) == bodyLength;
  f.close();
  // This runs deep in the SysEx handler on Core 0's 4 KiB stack: keep the
  // preset record on the heap.
  std::unique_ptr<SynthPresetSlot> parsed(new (std::nothrow) SynthPresetSlot);
  if (!parsed) {
    return PRESET_SYNC_ERROR_STORAGE_FULL;
  }
  SynthPresetSlot& preset = *parsed;
  std::string error;
  if (!read || !parseSynthPresetObjectBody(body, preset, error)) {
    sendToLog("Preset sync rejected sampler sound: " + error);
    return PRESET_SYNC_ERROR_VALIDATION_FAILED;
  }
  SynthPresetInstrumentSource instrument;
  instrument.path = path;
  instrument.offset = static_cast<uint32_t>(sizeof(head) + bodyLength);
  instrument.length = fileLength - instrument.offset;
  // The instrument names itself; the sound's sampler name follows it.
  if (!validateCompactSamplerInstrument(path, instrument.offset, instrument.length,
                                        preset.samplerName, sizeof(preset.samplerName))) {
    return PRESET_SYNC_ERROR_VALIDATION_FAILED;
  }
  const int slot = chooseSynthPresetWriteSlot(handle, preset);
  if (slot < 0) {
    return PRESET_SYNC_ERROR_STORAGE_FULL;
  }
  uint16_t storedHandle = 0;
  const SynthPresetStoreResult result =
    writeSynthPresetToCatalogSlot(static_cast<uint16_t>(slot), preset, &storedHandle, &instrument);
  if (result != SynthPresetStoreResult::Stored) {
    return presetSyncStoreError(result);
  }
  requestSynthPresetMenuRebuild();
  if (writeFlags & PRESET_SYNC_WRITE_APPLY_TO_RUNTIME) {
    loadSynthPresetFromSlot(storedHandle);
  }
  return 0;
}

void applySynthPresetRuntimeOnly(const SynthPresetSlot& preset) {
  applySynthPresetToSettings(preset);
  syncSynthSettingsToRuntime();
  markSettingsDirty();
}

bool isPresetSyncSynthSettingKey(SettingKey key) {
  for (SettingKey synthKey : synthPresetKeys) {
    if (synthKey == key) {
      return true;
    }
  }
  return false;
}

void applySynthSettingRuntimeOnly(SettingKey key, uint8_t value) {
  settings[static_cast<uint8_t>(key)] = value;
  switch (key) {
    case SettingKey::PlaybackMode:
      playbackMode = normalizeSynthPlaybackMode(value);
      settings[static_cast<uint8_t>(SettingKey::PlaybackMode)] = playbackMode;
      playbackModeChanged();
      break;
    case SettingKey::Waveform:
      currWave = value;
      synthWaveformChanged();
      break;
    case SettingKey::SynthDrive:
      synthDrive = value > SYNTH_DRIVE_DIRTY ? SYNTH_DRIVE_OFF : value;
      break;
    case SettingKey::SynthModTarget:
      synthModTarget = value;
      updateSynthModulationParams();
      break;
    case SettingKey::SynthModAmount:
      synthModAmount = value;
      updateSynthModulationParams();
      break;
    case SettingKey::SynthVibratoSpeed:
      synthVibratoSpeed = value;
      updateSynthModulationParams();
      break;
    case SettingKey::ArpeggiatorDivision:
      arpeggiatorDivision = value == 0 ? 1 : value;
      updateArpeggiatorTiming();
      break;
    case SettingKey::SynthBPM:
      synthBPM = value == 0 ? 1 : value;
      updateArpeggiatorTiming();
      updateMetronomeTiming();
      break;
    case SettingKey::EnvelopeAttackIndex:
      envelopeAttackIndex = value;
      updateEnvelopeParamsFromSettings();
      break;
    case SettingKey::EnvelopeHoldIndex:
      envelopeHoldIndex = value;
      updateEnvelopeParamsFromSettings();
      break;
    case SettingKey::EnvelopeDecayIndex:
      envelopeDecayIndex = value;
      updateEnvelopeParamsFromSettings();
      break;
    case SettingKey::EnvelopeSustainLevel:
      envelopeSustainLevel = value;
      updateEnvelopeParamsFromSettings();
      break;
    case SettingKey::EnvelopeReleaseIndex:
      envelopeReleaseIndex = value;
      updateEnvelopeParamsFromSettings();
      break;
    case SettingKey::EffectEnvelopeTarget:
      effectEnvelopeTarget[0] = value;
      updateSynthModulationParams();
      updateEffectEnvelopeParamsFromSettings(0);
      break;
    case SettingKey::EffectEnvelopeAmount:
      effectEnvelopeAmount[0] = value;
      updateSynthModulationParams();
      updateEffectEnvelopeParamsFromSettings(0);
      break;
    case SettingKey::EffectEnvelopeAttackIndex:
      effectEnvelopeAttackIndex[0] = value;
      updateEffectEnvelopeParamsFromSettings(0);
      break;
    case SettingKey::EffectEnvelopeHoldIndex:
      effectEnvelopeHoldIndex[0] = value;
      updateEffectEnvelopeParamsFromSettings(0);
      break;
    case SettingKey::EffectEnvelopeDecayIndex:
      effectEnvelopeDecayIndex[0] = value;
      updateEffectEnvelopeParamsFromSettings(0);
      break;
    case SettingKey::EffectEnvelopeSustainLevel:
      effectEnvelopeSustainLevel[0] = value;
      updateEffectEnvelopeParamsFromSettings(0);
      break;
    case SettingKey::EffectEnvelopeReleaseIndex:
      effectEnvelopeReleaseIndex[0] = value;
      updateEffectEnvelopeParamsFromSettings(0);
      break;
    case SettingKey::EffectEnvelope2Target:
      effectEnvelopeTarget[1] = value;
      updateSynthModulationParams();
      updateEffectEnvelopeParamsFromSettings(1);
      break;
    case SettingKey::EffectEnvelope2Amount:
      effectEnvelopeAmount[1] = value;
      updateSynthModulationParams();
      updateEffectEnvelopeParamsFromSettings(1);
      break;
    case SettingKey::EffectEnvelope2AttackIndex:
      effectEnvelopeAttackIndex[1] = value;
      updateEffectEnvelopeParamsFromSettings(1);
      break;
    case SettingKey::EffectEnvelope2HoldIndex:
      effectEnvelopeHoldIndex[1] = value;
      updateEffectEnvelopeParamsFromSettings(1);
      break;
    case SettingKey::EffectEnvelope2DecayIndex:
      effectEnvelopeDecayIndex[1] = value;
      updateEffectEnvelopeParamsFromSettings(1);
      break;
    case SettingKey::EffectEnvelope2SustainLevel:
      effectEnvelopeSustainLevel[1] = value;
      updateEffectEnvelopeParamsFromSettings(1);
      break;
    case SettingKey::EffectEnvelope2ReleaseIndex:
      effectEnvelopeReleaseIndex[1] = value;
      updateEffectEnvelopeParamsFromSettings(1);
      break;
    case SettingKey::SynthPortamentoTimeIndex:
      synthPortamentoTimeIndex = value;
      updateSynthPortamentoSettings();
      break;
    case SettingKey::ArpeggiatorNoteLength:
      arpeggiatorNoteLength = constrain(value, 1, 100);
      break;
    case SettingKey::ArpeggiatorDirection:
      arpeggiatorDirection = value;
      updateArpeggiatorDirection();
      break;
    case SettingKey::SynthWavetablePosition:
      synthWavetablePosition = value;
      updateSynthModulationParams();
      break;
    case SettingKey::SynthLfoTarget:
      synthLfoTarget = value;
      updateSynthModulationParams();
      break;
    case SettingKey::SynthLfoAmount:
      synthLfoAmount = value;
      updateSynthModulationParams();
      break;
    case SettingKey::SynthLfoWave:
      synthLfoWave = value;
      updateSynthModulationParams();
      break;
    case SettingKey::SynthLfoSpeed:
      synthLfoSpeed = value;
      updateSynthModulationParams();
      break;
    default:
      break;
  }
}

void presetSyncHandleSynthParamSet(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength < 1 || ((payloadLength - 1) % 3) != 0) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_PARAM_SET, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }
  uint8_t recordCount = payload[0];
  if (recordCount == 0 || payloadLength != static_cast<size_t>(1 + recordCount * 3)) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_PARAM_SET, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }

  for (uint8_t i = 0; i < recordCount; ++i) {
    SettingKey key = static_cast<SettingKey>(payload[1 + i * 3]);
    if (!isPresetSyncSynthSettingKey(key) || payload[3 + i * 3] > 1) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_PARAM_SET, PRESET_SYNC_ERROR_VALIDATION_FAILED);
      return;
    }
  }

  for (uint8_t i = 0; i < recordCount; ++i) {
    SettingKey key = static_cast<SettingKey>(payload[1 + i * 3]);
    uint8_t value = payload[2 + i * 3] | (payload[3 + i * 3] << 7);
    applySynthSettingRuntimeOnly(key, value);
  }
  markSettingsDirty();
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_SYNTH_PARAM_SET);
}

void presetSyncHandleSynthWavetableSelect(uint16_t transactionId, const uint8_t* payload, size_t payloadLength) {
  if (payloadLength != 3) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT, PRESET_SYNC_ERROR_BAD_LENGTH);
    return;
  }

  uint8_t selector = payload[0];
  uint16_t index = presetSyncDecodeU14(payload + 1);
  const char* folderPath = nullptr;
  const char* name = nullptr;
  if (selector == PRESET_SYNC_SYNTH_WAVETABLE_SELECTOR_CATALOG) {
    if (index >= synthWavetables.size() || !synthWavetables[index].valid) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT, PRESET_SYNC_ERROR_OBJECT_MISSING);
      return;
    }
    folderPath = synthWavetables[index].folderPath;
    name = synthWavetables[index].name;
  } else if (selector == PRESET_SYNC_SYNTH_WAVETABLE_SELECTOR_BUILTIN) {
    const BuiltinSynthWavetableDefinition* wavetable = synthBuiltinWavetableAt(index);
    if (!wavetable) {
      presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT, PRESET_SYNC_ERROR_OBJECT_MISSING);
      return;
    }
    folderPath = wavetable->folderPath;
    name = wavetable->name;
  } else {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT, PRESET_SYNC_ERROR_VALIDATION_FAILED);
    return;
  }

  if (compactSamplerActive() && !useCompactSamplerWavetableEngine()) {
    presetSyncSendNack(transactionId, PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT, PRESET_SYNC_ERROR_BUSY);
    return;
  }
  setCurrentSynthWavetableReference(folderPath, name);
  currWave = WAVEFORM_BASIC_WAVETABLE;
  settings[static_cast<uint8_t>(SettingKey::Waveform)] = WAVEFORM_BASIC_WAVETABLE;
  loadSelectedSynthWavetable();
  updateCurrentSynthWavetableMenuLabel();
  markSettingsDirty();
  presetSyncSendAck(transactionId, PRESET_SYNC_MSG_SYNTH_WAVETABLE_SELECT);
}
