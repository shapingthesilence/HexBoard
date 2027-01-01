import { encodeDeviceFolderPath } from "../../../catalogs/deviceFolder.ts";
import { decodeHexSound, encodeHexSound } from "../../../catalogs/hexSound.ts";
import { objectIdFromHex, objectIdToHex } from "../../../catalogs/objectId.ts";
import { SAMPLER_ENVELOPE_OVERRIDE_ALL, SynthPresetTlv, SynthSettingKey, type SynthPresetValues, type SynthSettingName } from "../../../catalogs/synthPresets.ts";
import { CommonTlv, decodeObjectBody, encodeObjectBody, tlv, tlvText, tlvU8, type TlvRecord } from "../../../protocol/tlv.ts";
import type { BoardPreset } from "../sampler/classic/board.mjs";
import { instrumentNameFromHbc, newSamplerSound } from "../sampler/classicClient.ts";

/** A sampler sound whose samples are opened for editing. */
export interface SamplerSoundTarget {
  name: string;
  folderPath: string;
  /** The sound's settings, kept when its samples are replaced. */
  presetBody: Uint8Array;
  instrument: Uint8Array;
}

/** What the settings saved around a sound's samples say about the sampler. */
export interface SoundBody { objectIdHex: string; values: SynthPresetValues; envelopeOverride: number }

const settingNames = new Map(Object.entries(SynthSettingKey).map(([name, key]) => [key as number, name as SynthSettingName]));

export function readSoundBody(body: Uint8Array): SoundBody {
  const { records } = decodeObjectBody(body);
  const valueOf = (tag: number) => records.find((record) => record.tag === tag)?.value;
  const id = valueOf(CommonTlv.ObjectId);
  if (!id) throw new Error("The sound has no identity");
  const pairs = valueOf(SynthPresetTlv.SynthValues) ?? new Uint8Array();
  const values: SynthPresetValues = {};
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const name = settingNames.get(pairs[i]);
    if (name) values[name] = pairs[i + 1];
  }
  return {
    objectIdHex: objectIdToHex(id), values,
    envelopeOverride: (valueOf(SynthPresetTlv.SamplerEnvelopeOverride)?.[0] ?? 0) & SAMPLER_ENVELOPE_OVERRIDE_ALL,
  };
}

/** The part of those settings that changes how the samples sound. */
export const boardPreset = ({ values }: SoundBody, envelopeOverride: number, name: string): BoardPreset =>
  ({ values, sampler: { name, envelopeOverride } });

interface SoundFileInput {
  instrument: Uint8Array;
  name: string;
  /** As Sync shows it. */
  folder: string;
  /** The sound this replaces or becomes. Without it the identity follows from the name and folder. */
  objectIdHex?: string;
  /** Settings to keep from the sound being updated. */
  body?: Uint8Array;
  /** Amp envelope stages of the sound's own settings that replace those of the samples. */
  envelopeOverride?: number;
}

/** A sound as the HexBoard stores it (`.hexsound`). */
export function soundFile({ instrument, name, folder, objectIdHex, body, envelopeOverride = 0 }: SoundFileInput): Uint8Array {
  const folderPath = encodeDeviceFolderPath(folder);
  const base = body ?? decodeHexSound(newSamplerSound(instrument, { name, folderPath }).sound).presetBody;
  const changes = [
    tlvText(CommonTlv.Name, name),
    tlvText(CommonTlv.FolderPath, folderPath),
    tlvText(SynthPresetTlv.SamplerName, instrumentNameFromHbc(instrument)),
    tlvU8(SynthPresetTlv.SamplerEnvelopeOverride, envelopeOverride),
    ...(objectIdHex ? [tlv(CommonTlv.ObjectId, objectIdFromHex(objectIdHex))] : []),
  ];
  return encodeHexSound(withRecords(base, changes), instrument);
}

/** The object with these records in place of its own. */
function withRecords(body: Uint8Array, changes: TlvRecord[]): Uint8Array {
  const object = decodeObjectBody(body);
  const kept = object.records.map((record) => changes.find(({ tag }) => tag === record.tag) ?? record);
  const added = changes.filter(({ tag }) => !object.records.some((record) => record.tag === tag));
  return encodeObjectBody({ ...object, records: [...kept, ...added] });
}

/** An identity no other sound has. */
export const freshObjectIdHex = () => objectIdToHex(crypto.getRandomValues(new Uint8Array(16)));
export const objectIdOf = (sound: Uint8Array) => readSoundBody(decodeHexSound(sound).presetBody).objectIdHex;
