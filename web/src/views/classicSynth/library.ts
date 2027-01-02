// Sounds and wavetables as Sync keeps them: reading, checking, sorting and saving in
// this browser. Nothing here draws anything.
import { writeStoredText } from "../../editor/autosave.ts";
import {
  createFactorySynthWavetables,
  crunchSerumWavetable,
  deterministicObjectId,
  objectIdToHex,
  parseHexBoardWavetable,
  SAMPLER_ENVELOPE_OVERRIDE_ALL,
  type SerumWavetableCrunchOptions,
  SYNTH_WAVETABLE_FRAME_COUNT,
  SYNTH_WAVETABLE_MIP_SAMPLE_BYTES,
  SYNTH_WAVETABLE_SAMPLE_BYTES,
  type SynthPresetSampler,
  type SynthPresetValues,
  synthWavetableMipLevelSampleCount,
  synthAppName,
  synthWavetableMipLevelSamples
} from "../../catalogs/index.ts";
import { createBasicShapesSamples } from "../../catalogs/factoryWavetables.ts";
import { crc32 } from "../../protocol/crc32.ts";
import { HEXBOARD_PRESET_NAME_MAX_BYTES } from "../../catalogs/hexboardPresetCapacity.ts";
import { builtInWavetableFolder, clampUtf8Bytes, normalizeDisplayFolderPath, rootFolderPath } from "../../catalogs/deviceFolder.ts";
import {
  type EditableSynthValueKey,
  type EditableSynthValues,
  synthValueKeys,
  synthVibratoSpeedNoise
} from "./classicSynthModel.ts";

export type LibrarySpace = "computer" | "hexboard";
export type SynthLibraryKind = "presets" | "wavetables";
export type WavetableImportFormat = "serum-vital" | "hexboard";

export interface WavetableImportSource {
  fileName: string;
  format: WavetableImportFormat;
  bytes: Uint8Array;
}

export interface RenderedWavetableImport {
  source: WavetableImportSource;
  samples?: Uint8Array;
  sampleCrc?: number;
  error?: string;
}


export interface EditableSynthPreset {
  objectIdHex: string;
  deviceHandle?: number;
  name: string;
  folderPath: string;
  wavetableName: string;
  wavetableFolderPath: string;
  favorite: boolean;
  values: EditableSynthValues;
  /** Classic sampler sounds play this instrument; Sync sets it when the sound is made. */
  sampler?: SynthPresetSampler;
  /** Sounds of a synth app; see catalogs/synthApp.ts. */
  app?: string;
  /** Listed by the HexBoard but not read: everything but the name and folder is made up. */
  unread?: boolean;
}

export interface EditableSynthWavetable {
  objectIdHex: string;
  deviceHandle?: number;
  name: string;
  folderPath: string;
  samples?: Uint8Array;
  sampleCrc?: number;
}

export interface DraggedPreset {
  space: LibrarySpace;
  objectIdHex: string;
}

export interface PresetOrganizationRequest {
  space: LibrarySpace;
  preset: EditableSynthPreset;
  initialFolderPath?: string;
}

export type WavetableResolutionChoice =
  | { kind: "upload" }
  | { kind: "alternate"; wavetable: { name: string; folderPath: string } }
  | null;

export interface WavetableResolutionRequest {
  presetName: string;
  requiredName: string;
  matchingComputerWavetable?: EditableSynthWavetable;
  resolve: (choice: WavetableResolutionChoice) => void;
}

const computerLibraryStorageKey = "hexboard.synthPresetComputerLibrary.v1";
const computerWavetableStorageKey = "hexboard.synthWavetableComputerLibrary.v1";
const computerWavetableFactorySeedStorageKey = "hexboard.synthWavetableFactorySeed.v1";
export const synthPresetFoldersStorageKey = "hexboard.synthPresetFolders.v1";
export const synthWavetableFoldersStorageKey = "hexboard.synthWavetableFolders.v1";
export const presetFileFormat = "hexboard.synthPreset.v1";
export const presetLibraryFileFormat = "hexboard.synthPresetLibrary.v1";
const wavetableFileFormat = "hexboard.synthWavetable.v1";
const factoryWavetableFolder = "/";
export const basicWavetableName = "Basic Shapes";
const deviceNameMaxBytes = 31;
export const defaultPreset: EditableSynthPreset = {
  objectIdHex: objectIdToHex(deterministicObjectId("Soft String Pad")),
  name: "Soft String Pad",
  folderPath: "Pads",
  wavetableName: "Classic",
  wavetableFolderPath: factoryWavetableFolder,
  favorite: true,
  values: {
    PlaybackMode: 3,
    Waveform: 27,
    SynthDrive: 0,
    SynthModTarget: 0,
    SynthModAmount: 127,
    SynthVibratoSpeed: 5,
    ArpeggiatorDivision: 32,
    SynthBPM: 120,
    EnvelopeAttackIndex: 12,
    EnvelopeHoldIndex: 0,
    EnvelopeDecayIndex: 14,
    EnvelopeSustainLevel: 100,
    EnvelopeReleaseIndex: 14,
    EffectEnvelopeTarget: 1,
    EffectEnvelopeAmount: 254,
    EffectEnvelopeAttackIndex: 0,
    EffectEnvelopeHoldIndex: 0,
    EffectEnvelopeDecayIndex: 0,
    EffectEnvelopeSustainLevel: 0,
    EffectEnvelopeReleaseIndex: 0,
    EffectEnvelope2Target: 2,
    EffectEnvelope2Amount: 254,
    EffectEnvelope2AttackIndex: 0,
    EffectEnvelope2HoldIndex: 0,
    EffectEnvelope2DecayIndex: 0,
    EffectEnvelope2SustainLevel: 0,
    EffectEnvelope2ReleaseIndex: 0,
    SynthPortamentoTimeIndex: 0,
    ArpeggiatorDirection: 0,
    ArpeggiatorNoteLength: 100,
    SynthWavetablePosition: 0,
    SynthLfoTarget: 0,
    SynthLfoAmount: 127,
    SynthLfoWave: 0,
    SynthLfoSpeed: 6
  }
};

const initialComputerPresets: EditableSynthPreset[] = [
  defaultPreset,
  {
    objectIdHex: objectIdToHex(deterministicObjectId("Bright Mono Lead")),
    name: "Bright Mono Lead",
    folderPath: "Leads",
    wavetableName: basicWavetableName,
    wavetableFolderPath: builtInWavetableFolder,
    favorite: false,
    values: {
      ...defaultPreset.values,
      PlaybackMode: 1,
      Waveform: 27,
      SynthDrive: 2,
      SynthModTarget: 2,
      SynthModAmount: 100,
      SynthVibratoSpeed: 4,
      SynthPortamentoTimeIndex: 6,
      SynthWavetablePosition: 85,
      EnvelopeAttackIndex: 0,
      EnvelopeHoldIndex: 0,
      EnvelopeDecayIndex: 4,
      EnvelopeSustainLevel: 110,
      EnvelopeReleaseIndex: 5,
      EffectEnvelopeTarget: 0,
      EffectEnvelopeAmount: 127,
      EffectEnvelope2Target: 0,
      EffectEnvelope2Amount: 127
    }
  }
];

export const defaultFolders = [rootFolderPath];
export const defaultUserWavetableFolder = rootFolderPath;

export const builtInWavetables = [
  { name: "Basic Shapes", folderPath: builtInWavetableFolder }
] as const;

const synthValueBounds: Record<EditableSynthValueKey, readonly [number, number]> = {
  PlaybackMode: [0, 6],
  Waveform: [0, 28],
  SynthDrive: [0, 3],
  SynthModTarget: [0, 11],
  SynthModAmount: [0, 254],
  SynthVibratoSpeed: [0, synthVibratoSpeedNoise],
  ArpeggiatorDivision: [1, 32],
  SynthBPM: [1, 255],
  EnvelopeAttackIndex: [0, 20],
  EnvelopeHoldIndex: [0, 20],
  EnvelopeDecayIndex: [0, 20],
  EnvelopeSustainLevel: [0, 127],
  EnvelopeReleaseIndex: [0, 20],
  EffectEnvelopeTarget: [0, 6],
  EffectEnvelopeAmount: [0, 254],
  EffectEnvelopeAttackIndex: [0, 20],
  EffectEnvelopeHoldIndex: [0, 20],
  EffectEnvelopeDecayIndex: [0, 20],
  EffectEnvelopeSustainLevel: [0, 127],
  EffectEnvelopeReleaseIndex: [0, 20],
  EffectEnvelope2Target: [0, 6],
  EffectEnvelope2Amount: [0, 254],
  EffectEnvelope2AttackIndex: [0, 20],
  EffectEnvelope2HoldIndex: [0, 20],
  EffectEnvelope2DecayIndex: [0, 20],
  EffectEnvelope2SustainLevel: [0, 127],
  EffectEnvelope2ReleaseIndex: [0, 20],
  SynthPortamentoTimeIndex: [0, 19],
  ArpeggiatorDirection: [0, 6],
  ArpeggiatorNoteLength: [1, 100],
  SynthWavetablePosition: [0, 127],
  SynthLfoTarget: [0, 6],
  SynthLfoAmount: [0, 254],
  SynthLfoWave: [0, 5],
  SynthLfoSpeed: [0, 19]
};

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function clampSynthValue(key: EditableSynthValueKey, value: number): number {
  if (key === "PlaybackMode" && value === 5) {
    return 3;
  }
  const [min, max] = synthValueBounds[key];
  return clampNumber(value, min, max);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeObjectIdHex(value: unknown, seed: string): string {
  if (typeof value === "string") {
    const normalized = value.replace(/[^0-9a-f]/gi, "").toLowerCase();
    if (normalized.length === 32) {
      return normalized;
    }
  }
  return objectIdToHex(deterministicObjectId(seed));
}

export function clonePreset(preset: EditableSynthPreset): EditableSynthPreset {
  return {
    ...preset,
    values: { ...preset.values },
    ...(preset.sampler ? { sampler: { ...preset.sampler } } : {})
  };
}

function samplerFromUnknown(value: unknown): SynthPresetSampler | undefined {
  if (!isRecord(value) || typeof value.name !== "string" || !value.name.trim()) return undefined;
  const mask = typeof value.envelopeOverride === "number" && Number.isInteger(value.envelopeOverride)
    ? value.envelopeOverride & SAMPLER_ENVELOPE_OVERRIDE_ALL
    : 0;
  return { name: clampUtf8Bytes(value.name.trim(), deviceNameMaxBytes), envelopeOverride: mask };
}

export function cloneWavetable(wavetable: EditableSynthWavetable): EditableSynthWavetable {
  return {
    ...wavetable,
    samples: wavetable.samples ? new Uint8Array(wavetable.samples) : undefined
  };
}

export function folderLabel(folderPath: string): string {
  if (folderPath === rootFolderPath || folderPath === builtInWavetableFolder) {
    return "Root";
  }
  return folderPath.startsWith("/") ? folderPath.slice(1) : folderPath;
}

export function compareFolderPaths(left: string, right: string): number {
  if (left === rootFolderPath) {
    return -1;
  }
  if (right === rootFolderPath) {
    return 1;
  }
  return folderLabel(left).localeCompare(folderLabel(right));
}

export function wavetableOptionValue(folderPath: string, name: string): string {
  const ref = normalizeWavetableReference(folderPath, name);
  return `${ref.folderPath}\u0000${ref.name}`;
}

export function wavetableReferenceFromOptionValue(value: string): { folderPath: string; name: string } {
  const [folderPath, name] = value.split("\u0000");
  return normalizeWavetableReference(folderPath, name);
}

export function normalizeWavetableReference(folderPath: string | undefined, name: string | undefined) {
  return {
    folderPath: normalizeDisplayFolderPath(folderPath ?? builtInWavetableFolder),
    name: normalizedWavetableName(name?.trim() ? name : basicWavetableName)
  };
}

export function normalizedPresetName(name: string): string {
  return clampUtf8Bytes(name.trim() || "Untitled", HEXBOARD_PRESET_NAME_MAX_BYTES);
}

export function normalizedWavetableName(name: string): string {
  return clampUtf8Bytes(name.trim() || "Wavetable", deviceNameMaxBytes);
}

export function presetSaveKey(preset: EditableSynthPreset): string {
  return `${normalizeDisplayFolderPath(preset.folderPath).toLocaleLowerCase()}\u0000${normalizedPresetName(preset.name).toLocaleLowerCase()}`;
}

export function wavetableSaveKey(wavetable: Pick<EditableSynthWavetable, "folderPath" | "name">): string {
  return normalizedWavetableName(wavetable.name);
}

export function findWavetableByFolderAndName(wavetables: EditableSynthWavetable[], wavetable: EditableSynthWavetable): EditableSynthWavetable | undefined {
  const saveKey = wavetableSaveKey(wavetable);
  return wavetables.find((candidate) => wavetableSaveKey(candidate) === saveKey);
}

export function freshPresetObjectIdHex(preset: EditableSynthPreset): string {
  const nonce = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}:${Math.random()}`;
  return objectIdToHex(deterministicObjectId(`synth:${preset.folderPath}:${preset.name}:${nonce}`));
}

export function normalizedPresetForSave(preset: EditableSynthPreset): EditableSynthPreset {
  const wavetable = normalizeWavetableReference(preset.wavetableFolderPath, preset.wavetableName);
  return {
    ...clonePreset(preset),
    name: normalizedPresetName(preset.name),
    folderPath: normalizeDisplayFolderPath(preset.folderPath),
    wavetableName: wavetable.name,
    wavetableFolderPath: wavetable.folderPath
  };
}

export function comparePresets(left: EditableSynthPreset, right: EditableSynthPreset): number {
  return `${left.folderPath}/${left.name}`.localeCompare(`${right.folderPath}/${right.name}`);
}

export function compareWavetables(left: EditableSynthWavetable, right: EditableSynthWavetable): number {
  return `${left.folderPath}/${left.name}`.localeCompare(`${right.folderPath}/${right.name}`);
}

let factoryWavetableCache: EditableSynthWavetable[] | null = null;

export function factoryWavetableSources(): EditableSynthWavetable[] {
  if (!factoryWavetableCache) {
    factoryWavetableCache = createFactorySynthWavetables()
      .map((wavetable) => ({
        ...wavetable,
        sampleCrc: crc32(wavetable.samples)
      }))
      .sort(compareWavetables);
  }
  return factoryWavetableCache;
}

function factoryComputerWavetables(): EditableSynthWavetable[] {
  return factoryWavetableSources().map(cloneWavetable);
}

function uniqueWavetablesByName(wavetables: EditableSynthWavetable[]): EditableSynthWavetable[] {
  const unique = new Map<string, EditableSynthWavetable>();
  for (const wavetable of wavetables) {
    const key = wavetableSaveKey(wavetable);
    if (!unique.has(key)) {
      unique.set(key, cloneWavetable(wavetable));
    }
  }
  return Array.from(unique.values()).sort(compareWavetables);
}

function mergeMissingFactoryWavetables(wavetables: EditableSynthWavetable[]): EditableSynthWavetable[] {
  const existingKeys = new Set(wavetables.map((wavetable) => wavetableSaveKey(wavetable)));
  const additions = factoryComputerWavetables().filter((wavetable) => !existingKeys.has(wavetableSaveKey(wavetable)));
  return uniqueWavetablesByName([...wavetables, ...additions]);
}

export function upsertPreset(presets: EditableSynthPreset[], preset: EditableSynthPreset): EditableSynthPreset[] {
  const nextPreset = clonePreset(preset);
  const index = presets.findIndex((candidate) => candidate.objectIdHex === nextPreset.objectIdHex);
  if (index === -1) {
    return [...presets, nextPreset].sort(comparePresets);
  }
  const next = [...presets];
  next[index] = nextPreset;
  return next.sort(comparePresets);
}

export function removePreset(presets: EditableSynthPreset[], objectIdHex: string): EditableSynthPreset[] {
  return presets.filter((preset) => preset.objectIdHex !== objectIdHex);
}

export function upsertWavetable(wavetables: EditableSynthWavetable[], wavetable: EditableSynthWavetable): EditableSynthWavetable[] {
  const nextWavetable = cloneWavetable(wavetable);
  const index = wavetables.findIndex((candidate) => candidate.objectIdHex === nextWavetable.objectIdHex);
  if (index === -1) {
    return [...wavetables, nextWavetable].sort(compareWavetables);
  }
  const next = [...wavetables];
  next[index] = nextWavetable;
  return next.sort(compareWavetables);
}

export function removeWavetable(wavetables: EditableSynthWavetable[], objectIdHex: string): EditableSynthWavetable[] {
  return wavetables.filter((wavetable) => wavetable.objectIdHex !== objectIdHex);
}

export function exportPreset(preset: EditableSynthPreset) {
  return {
    objectId: preset.objectIdHex,
    name: preset.name,
    folderPath: preset.folderPath,
    wavetable: {
      name: preset.wavetableName,
      folderPath: preset.wavetableFolderPath
    },
    favorite: preset.favorite,
    values: preset.values satisfies SynthPresetValues,
    ...(preset.sampler ? { sampler: { ...preset.sampler } } : {}),
    ...(preset.app ? { app: preset.app } : {})
  };
}

function wavetableReferenceFromUnknown(source: Record<string, unknown>): { name: string; folderPath: string } | null {
  if (isRecord(source.wavetable)) {
    const name = typeof source.wavetable.name === "string" ? source.wavetable.name : "";
    const folderPath = typeof source.wavetable.folderPath === "string" ? source.wavetable.folderPath : "";
    if (name.trim()) {
      return normalizeWavetableReference(folderPath, name);
    }
  }
  return null;
}

function presetFromUnknown(value: unknown): EditableSynthPreset {
  const source = isRecord(value) && value.format === presetFileFormat ? value.preset : value;
  if (!isRecord(source)) {
    throw new Error("Preset file does not contain a synth preset object");
  }

  const name = normalizedPresetName(typeof source.name === "string" && source.name.trim() ? source.name : "Imported Preset");
  const folderPath = typeof source.folderPath === "string" && source.folderPath.trim() ? normalizeDisplayFolderPath(source.folderPath) : rootFolderPath;
  const importedValues = isRecord(source.values) ? source.values : {};
  const values = { ...defaultPreset.values };

  for (const key of synthValueKeys) {
    const rawValue = importedValues[key];
    if (typeof rawValue === "number") {
      values[key] = clampSynthValue(key, rawValue);
    }
  }
  const wavetable = wavetableReferenceFromUnknown(source)
    ?? { name: basicWavetableName, folderPath: builtInWavetableFolder };
  values.Waveform = 27;

  return {
    objectIdHex: normalizeObjectIdHex(source.objectId, `synth:${folderPath}:${name}:${Date.now()}`),
    name,
    folderPath,
    wavetableName: wavetable.name,
    wavetableFolderPath: wavetable.folderPath,
    favorite: source.favorite === true,
    values,
    ...(samplerFromUnknown(source.sampler) ? { sampler: samplerFromUnknown(source.sampler) }
      : synthAppName(source.app) ? { app: source.app as string } : {})
  };
}

export function presetsFromUnknown(value: unknown): EditableSynthPreset[] {
  if (isRecord(value) && value.format === presetLibraryFileFormat && Array.isArray(value.presets)) {
    if (value.presets.length === 0) {
      throw new Error("Preset library file does not contain any presets");
    }
    return value.presets.map(presetFromUnknown);
  }
  return [presetFromUnknown(value)];
}

export function mergePresetBatch(
  target: EditableSynthPreset[],
  incoming: EditableSynthPreset[]
): { presets: EditableSynthPreset[]; conflicts: EditableSynthPreset[]; ids: string[] } {
  let presets = target.map(clonePreset);
  const conflicts: EditableSynthPreset[] = [];
  const ids: string[] = [];
  for (const source of incoming) {
    const normalized = normalizedPresetForSave(source);
    const sameObject = presets.find((candidate) => candidate.objectIdHex === normalized.objectIdHex);
    const sameDestination = presets.find((candidate) =>
      candidate.objectIdHex !== normalized.objectIdHex && presetSaveKey(candidate) === presetSaveKey(normalized)
    );
    if (sameDestination) conflicts.push(sameDestination);
    const merged = {
      ...normalized,
      objectIdHex: sameObject?.objectIdHex ?? sameDestination?.objectIdHex ?? normalized.objectIdHex,
      deviceHandle: undefined
    };
    ids.push(merged.objectIdHex);
    presets = upsertPreset(
      sameDestination ? removePreset(presets, sameDestination.objectIdHex) : presets,
      merged
    );
  }
  return {
    presets,
    ids,
    conflicts: Array.from(new Map(conflicts.map((preset) => [preset.objectIdHex, preset])).values())
  };
}

/** Folder filter that shows starred sounds from every folder. */
export const favoritesFilter = "\u0000favorites";

export function filterLibraryPresets(
  presets: EditableSynthPreset[],
  selectedFolder: string | null,
  searchQuery: string
): EditableSynthPreset[] {
  const query = searchQuery.trim().toLocaleLowerCase();
  return presets.filter((preset) => {
    if (selectedFolder === favoritesFilter ? !preset.favorite : selectedFolder !== null && preset.folderPath !== selectedFolder) {
      return false;
    }
    return query.length === 0
      || preset.name.toLocaleLowerCase().includes(query)
      || folderLabel(preset.folderPath).toLocaleLowerCase().includes(query);
  });
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const output = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    output[index] = binary.charCodeAt(index);
  }
  return output;
}

export function exportWavetable(wavetable: EditableSynthWavetable) {
  return {
    objectId: wavetable.objectIdHex,
    name: wavetable.name,
    folderPath: wavetable.folderPath,
    sampleCrc: wavetable.sampleCrc,
    samplesBase64: wavetable.samples ? bytesToBase64(wavetable.samples) : undefined
  };
}

function wavetableFromUnknown(value: unknown): EditableSynthWavetable {
  const source = isRecord(value) && value.format === wavetableFileFormat ? value.wavetable : value;
  if (!isRecord(source)) {
    throw new Error("Wavetable file does not contain a synth wavetable object");
  }
  const name = normalizedWavetableName(typeof source.name === "string" && source.name.trim() ? source.name : "Imported Wavetable");
  const folderPath = typeof source.folderPath === "string" && source.folderPath.trim() ? normalizeDisplayFolderPath(source.folderPath) : defaultUserWavetableFolder;
  let samples: Uint8Array | undefined;
  if (typeof source.samplesBase64 === "string" && source.samplesBase64) {
    samples = base64ToBytes(source.samplesBase64);
    if (samples.length !== SYNTH_WAVETABLE_SAMPLE_BYTES && samples.length !== SYNTH_WAVETABLE_MIP_SAMPLE_BYTES) {
      throw new Error("Wavetable file has the wrong sample length");
    }
  }
  return {
    objectIdHex: normalizeObjectIdHex(source.objectId, `wavetable:${folderPath}:${name}:${source.sampleCrc ?? Date.now()}`),
    name,
    folderPath,
    samples,
    sampleCrc: typeof source.sampleCrc === "number" ? source.sampleCrc : samples ? crc32(samples) : undefined
  };
}

export function loadComputerPresets(): EditableSynthPreset[] {
  if (typeof window === "undefined") {
    return initialComputerPresets.map(clonePreset);
  }

  try {
    const stored = window.localStorage.getItem(computerLibraryStorageKey);
    const parsed = stored ? JSON.parse(stored) : null;
    if (Array.isArray(parsed)) {
      const presets = parsed.map(presetFromUnknown);
      if (presets.length > 0) {
        return presets.sort(comparePresets);
      }
    }
  } catch {
    window.localStorage.removeItem(computerLibraryStorageKey);
  }

  return initialComputerPresets.map(clonePreset);
}

export function saveComputerPresets(presets: EditableSynthPreset[]) {
  if (typeof window === "undefined") {
    return;
  }
  writeStoredText(window.localStorage, computerLibraryStorageKey, JSON.stringify(presets.map(exportPreset)));
}

export function loadComputerWavetables(): EditableSynthWavetable[] {
  if (typeof window === "undefined") {
    return factoryComputerWavetables();
  }

  try {
    const factorySeeded = window.localStorage.getItem(computerWavetableFactorySeedStorageKey) === "2";
    const stored = window.localStorage.getItem(computerWavetableStorageKey);
    const parsed = stored ? JSON.parse(stored) : null;
    if (Array.isArray(parsed)) {
      const wavetables = parsed.map(wavetableFromUnknown);
      if (!factorySeeded) {
        writeStoredText(window.localStorage, computerWavetableFactorySeedStorageKey, "2");
        return mergeMissingFactoryWavetables(wavetables);
      }
      return uniqueWavetablesByName(wavetables);
    }
  } catch {
    window.localStorage.removeItem(computerWavetableStorageKey);
  }

  writeStoredText(window.localStorage, computerWavetableFactorySeedStorageKey, "2");
  return factoryComputerWavetables();
}

export function saveComputerWavetables(wavetables: EditableSynthWavetable[]) {
  if (typeof window === "undefined") {
    return;
  }
  writeStoredText(window.localStorage, computerWavetableStorageKey, JSON.stringify(wavetables.map(exportWavetable)));
}

export function loadStoredFolders(storageKey: string): string[] {
  if (typeof window === "undefined") {
    return [rootFolderPath];
  }
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as unknown;
    if (Array.isArray(parsed)) {
      return Array.from(new Set([
        rootFolderPath,
        ...parsed.filter((folder): folder is string => typeof folder === "string").map(normalizeDisplayFolderPath)
      ]));
    }
  } catch {
    window.localStorage.removeItem(storageKey);
  }
  return [rootFolderPath];
}

export function saveStoredFolders(storageKey: string, folders: string[]) {
  if (typeof window !== "undefined") {
    writeStoredText(window.localStorage, storageKey, JSON.stringify(folders.filter((folder) => folder !== rootFolderPath && folder !== builtInWavetableFolder)));
  }
}

function librarySpaceLabel(space: LibrarySpace): string {
  return space === "computer" ? "Browser Library" : "HexBoard Library";
}

export function renderWavetableImportSource(source: WavetableImportSource, options: SerumWavetableCrunchOptions): Uint8Array {
  return source.format === "hexboard"
    ? parseHexBoardWavetable(source.bytes)
    : crunchSerumWavetable(source.bytes, options);
}

export function wavetableFramePreviewPath(samples: Uint8Array, frame: number, mipLevel: number): string {
  const clampedFrame = Math.max(0, Math.min(SYNTH_WAVETABLE_FRAME_COUNT - 1, frame));
  const levelSamples = synthWavetableMipLevelSamples(samples, mipLevel);
  const sampleCount = synthWavetableMipLevelSampleCount(mipLevel);
  const start = clampedFrame * sampleCount;
  const points: string[] = [];
  for (let sample = 0; sample < sampleCount; sample += 1) {
    const x = (sample / (sampleCount - 1)) * 100;
    const normalized = ((levelSamples[start + sample] ?? 128) - 128) / 128;
    const y = 50 - normalized * 44;
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return `M ${points.join(" L ")}`;
}
export const basicShapesSamples = createBasicShapesSamples();
