// Sounds and wavetables as the HexBoard sends and stores them.
import {
  bytesToHex,
  createSynthPresetObject,
  createSynthWavetableMetadataObject,
  createSynthWavetableObject,
  deterministicObjectId,
  objectIdFromHex,
  objectIdToHex,
  SAMPLER_ENVELOPE_OVERRIDE_ALL,
  synthAppName,
  SYNTH_WAVETABLE_MIP_SAMPLE_BYTES,
  SYNTH_WAVETABLE_SAMPLE_BYTES,
  SynthPresetTlv,
  SynthSettingKey,
  SynthWavetableTlv
} from "../../catalogs/index.ts";
import { crc32 } from "../../protocol/crc32.ts";
import {
  builtInWavetableFolder,
  decodeDeviceFolderPath,
  encodeDeviceFolderPath,
  normalizeDisplayFolderPath,
  rootFolderPath
} from "../../catalogs/deviceFolder.ts";
import type { ObjectListRecord } from "../../protocol/index.ts";
import { CommonTlv, decodeObjectBody, textFromBytes } from "../../protocol/tlv.ts";
import { type EditableSynthValueKey, synthValueKeys } from "./classicSynthModel.ts";
import {
  basicWavetableName,
  clampSynthValue,
  defaultPreset,
  type EditableSynthPreset,
  type EditableSynthWavetable,
  normalizedPresetName,
  normalizedWavetableName,
  normalizeWavetableReference
} from "./library.ts";

function encodeDeviceWavetableFolderPath(folderPath: string): string {
  const normalized = normalizeDisplayFolderPath(folderPath);
  return normalized === builtInWavetableFolder ? normalized : encodeDeviceFolderPath(normalized);
}

export function encodeEditablePreset(preset: EditableSynthPreset) {
  const wavetable = normalizeWavetableReference(preset.wavetableFolderPath, preset.wavetableName);
  return createSynthPresetObject({
    objectId: objectIdFromHex(preset.objectIdHex),
    name: normalizedPresetName(preset.name),
    folderPath: encodeDeviceFolderPath(preset.folderPath),
    favorite: preset.favorite,
    wavetable: {
      folderPath: encodeDeviceWavetableFolderPath(wavetable.folderPath),
      name: wavetable.name
    },
    values: {
      ...preset.values,
      Waveform: 27
    },
    ...(preset.sampler ? { sampler: preset.sampler } : {}),
    ...(preset.app ? { app: preset.app } : {})
  });
}

export function presetFromObjectBody(body: Uint8Array, deviceHandle?: number): EditableSynthPreset {
  const decoded = decodeObjectBody(body);
  const values = { ...defaultPreset.values };
  let objectIdHex = objectIdToHex(deterministicObjectId(`device:${deviceHandle ?? Date.now()}`));
  let name = "Device Preset";
  let folderPath = rootFolderPath;
  let wavetableName = "";
  let wavetableFolderPath = "";
  let favorite = false;
  let samplerName = "";
  let samplerEnvelopeOverride = 0;
  let app = "";

  for (const record of decoded.records) {
    if (record.tag === CommonTlv.Name) {
      name = textFromBytes(record.value) || name;
    } else if (record.tag === CommonTlv.ObjectId && record.value.length === 16) {
      objectIdHex = objectIdToHex(record.value);
    } else if (record.tag === CommonTlv.FolderPath) {
      folderPath = decodeDeviceFolderPath(textFromBytes(record.value) || rootFolderPath);
    } else if (record.tag === SynthPresetTlv.Favorite && record.value.length > 0) {
      favorite = record.value[0] !== 0;
    } else if (record.tag === SynthPresetTlv.WavetableName) {
      wavetableName = textFromBytes(record.value);
    } else if (record.tag === SynthPresetTlv.WavetableFolderPath) {
      wavetableFolderPath = decodeDeviceFolderPath(textFromBytes(record.value) || builtInWavetableFolder);
    } else if (record.tag === SynthPresetTlv.SamplerName) {
      samplerName = textFromBytes(record.value);
    } else if (record.tag === SynthPresetTlv.SamplerEnvelopeOverride && record.value.length > 0) {
      samplerEnvelopeOverride = record.value[0] & SAMPLER_ENVELOPE_OVERRIDE_ALL;
    } else if (record.tag === SynthPresetTlv.SynthApp && record.value.length > 0) {
      app = bytesToHex(record.value);
      if (!synthAppName(app)) throw new Error("This sound’s app cannot be read");
    } else if (record.tag === SynthPresetTlv.SynthValues) {
      for (let index = 0; index + 1 < record.value.length; index += 2) {
        const setting = Object.entries(SynthSettingKey).find(([, value]) => value === record.value[index])?.[0] as EditableSynthValueKey | undefined;
        if (setting && synthValueKeys.includes(setting)) {
          values[setting] = clampSynthValue(setting, record.value[index + 1]);
        }
      }
    }
  }
  const wavetable = normalizeWavetableReference(wavetableFolderPath, wavetableName);
  values.Waveform = 27;

  return {
    objectIdHex,
    deviceHandle,
    name,
    folderPath,
    wavetableName: wavetable.name,
    wavetableFolderPath: wavetable.folderPath,
    favorite,
    values,
    ...(samplerName ? { sampler: { name: samplerName, envelopeOverride: samplerEnvelopeOverride } } : {}),
    ...(app ? { app } : {})
  };
}

/** Stands in for a sound that could not be read, so that it can still be deleted. */
export function presetFromObjectListRecord(record: ObjectListRecord): EditableSynthPreset {
  return {
    objectIdHex: objectIdToHex(record.objectId),
    deviceHandle: record.handle,
    unread: true,
    name: record.name || `Preset ${record.handle + 1}`,
    folderPath: decodeDeviceFolderPath(record.folderPath || rootFolderPath),
    wavetableName: basicWavetableName,
    wavetableFolderPath: builtInWavetableFolder,
    favorite: (record.flags & 0x02) !== 0,
    values: { ...defaultPreset.values }
  };
}

export function encodeEditableWavetable(wavetable: EditableSynthWavetable) {
  if (!wavetable.samples || (wavetable.samples.length !== SYNTH_WAVETABLE_SAMPLE_BYTES && wavetable.samples.length !== SYNTH_WAVETABLE_MIP_SAMPLE_BYTES)) {
    throw new Error(`${wavetable.name} does not have local sample data`);
  }
  return createSynthWavetableObject({
    objectId: objectIdFromHex(wavetable.objectIdHex),
    name: normalizedWavetableName(wavetable.name),
    folderPath: encodeDeviceFolderPath(wavetable.folderPath),
    samples: wavetable.samples,
    tags: ["wavetable"]
  });
}

export function encodeEditableWavetableMetadata(wavetable: EditableSynthWavetable) {
  return createSynthWavetableMetadataObject({
    objectId: objectIdFromHex(wavetable.objectIdHex),
    name: normalizedWavetableName(wavetable.name),
    folderPath: encodeDeviceFolderPath(wavetable.folderPath),
    tags: ["wavetable"]
  });
}

export function wavetableFromObjectBody(body: Uint8Array, deviceHandle?: number): EditableSynthWavetable {
  const decoded = decodeObjectBody(body);
  let objectIdHex = objectIdToHex(deterministicObjectId(`device-wavetable:${deviceHandle ?? Date.now()}`));
  let name = "Device Wavetable";
  let folderPath = rootFolderPath;
  let samples: Uint8Array | undefined;
  const sampleChunks: Uint8Array[] = [];
  let sampleLength = 0;

  for (const record of decoded.records) {
    if (record.tag === CommonTlv.Name) {
      name = textFromBytes(record.value) || name;
    } else if (record.tag === CommonTlv.ObjectId && record.value.length === 16) {
      objectIdHex = objectIdToHex(record.value);
    } else if (record.tag === CommonTlv.FolderPath) {
      folderPath = decodeDeviceFolderPath(textFromBytes(record.value) || rootFolderPath);
    } else if (record.tag === SynthWavetableTlv.Samples) {
      sampleChunks.push(record.value);
      sampleLength += record.value.length;
    }
  }
  if (sampleLength === SYNTH_WAVETABLE_SAMPLE_BYTES || sampleLength === SYNTH_WAVETABLE_MIP_SAMPLE_BYTES) {
    samples = new Uint8Array(sampleLength);
    let offset = 0;
    for (const chunk of sampleChunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
  }

  return {
    objectIdHex,
    deviceHandle,
    name,
    folderPath,
    samples,
    sampleCrc: samples ? crc32(samples) : undefined
  };
}

export function wavetableFromObjectListRecord(record: ObjectListRecord): EditableSynthWavetable {
  return {
    objectIdHex: objectIdToHex(record.objectId),
    deviceHandle: record.handle,
    name: record.name || `Wavetable ${record.handle + 1}`,
    folderPath: decodeDeviceFolderPath(record.folderPath || rootFolderPath)
  };
}

export function downloadBytes(bytes: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function safeFileName(value: string): string {
  const sanitized = value.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "");
  return sanitized || "hexboard-synth-preset";
}
