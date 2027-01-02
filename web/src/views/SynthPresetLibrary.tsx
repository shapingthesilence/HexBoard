import { sameContent, useEditorDrafts } from "../editor/drafts.ts";
import { type ChangeEvent, type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deterministicObjectId,
  encodeHexBoardWavetableWav,
  objectIdToHex,
  SAMPLER_ENVELOPE_OVERRIDE_ALL,
  synthAppName,
  type SerumWavetableCrunchOptions,
  SYNTH_WAVETABLE_FRAME_COUNT,
  SynthSettingKey,
  synthWavetableMipLevelCount,
  synthWavetableMipLevelHarmonicLimit,
  synthWavetableMipLevelSampleCount,
  type WavetableFrameReduction,
  type WavetableNormalization
} from "../catalogs/index.ts";
import { SynthPreviewController, type SynthPreviewPatch, type SynthVoiceShapeListener } from "../audio/synthPreview.ts";
import { SynthMidiPreview } from "../components/SynthMidiPreview.tsx";
import { PresetSyncClient } from "../midi/presetSyncClient.ts";
import type { MidiTransport } from "../midi/types.ts";
import { WebMidiTransport } from "../midi/webMidi.ts";
import { crc32 } from "../protocol/crc32.ts";
import { HEXBOARD_PRESET_NAME_MAX_BYTES, hexboardPresetCapacityProblem } from "../catalogs/hexboardPresetCapacity.ts";
import {
  builtInWavetableFolder,
  deviceFolderMaxBytes,
  normalizeDisplayFolderPath,
  rootFolderPath
} from "../catalogs/deviceFolder.ts";
import { SynthWavetableSelector } from "../protocol/index.ts";
import { EditorBar, EditorBarFavorite, EditorBarField, NewFolderForm, SaveState } from "../components/EditorBar.tsx";
import { FolderControls } from "../components/FolderControls.tsx";
import { LibraryDialog, LibraryTabs } from "../components/Library.tsx";
import { type LibraryOrganizationConflict, OrganizeLibraryItemDialog } from "../components/OrganizeLibraryItemDialog.tsx";
import { formatByteLength, formatHex } from "./format.ts";
import { type EditableSynthValueKey, synthValueKeys } from "./classicSynth/classicSynthModel.ts";
import { ClassicKnob, ClassicSoundEditor } from "./classicSynth/ClassicSoundEditor.tsx";
import { ClassicAppSoundEditor, ClassicSamplerSoundEditor } from "./classicSynth/ClassicSamplerSoundEditor.tsx";
import { ClassicSamplerClient } from "../advanced/synth/sampler/classicClient.ts";
import type { SamplerSoundTarget } from "../advanced/synth/classicSampler/soundFile.ts";
import { sourceStore } from "../advanced/synth/sampler/classic/sourceStore.ts";
import { decodeHexSound, encodeHexSound, HEXSOUND_EXTENSION } from "../catalogs/hexSound.ts";
import { deleteBrowserInstrument, readBrowserInstrument, writeBrowserInstrument } from "../catalogs/samplerInstrumentStore.ts";
import {
  base64ToBytes,
  basicShapesSamples,
  basicWavetableName,
  builtInWavetables,
  bytesToBase64,
  clampNumber,
  clampSynthValue,
  clonePreset,
  cloneWavetable,
  compareFolderPaths,
  comparePresets,
  compareWavetables,
  defaultFolders,
  defaultPreset,
  defaultUserWavetableFolder,
  type DraggedPreset,
  type EditableSynthPreset,
  type EditableSynthWavetable,
  exportPreset,
  exportWavetable,
  factoryWavetableSources,
  findWavetableByFolderAndName,
  folderLabel,
  freshPresetObjectIdHex,
  isRecord,
  type LibrarySpace,
  loadComputerPresets,
  loadComputerWavetables,
  loadStoredFolders,
  mergePresetBatch,
  normalizedPresetForSave,
  normalizedPresetName,
  normalizedWavetableName,
  normalizeWavetableReference,
  presetFileFormat,
  presetLibraryFileFormat,
  type PresetOrganizationRequest,
  presetSaveKey,
  presetsFromUnknown,
  removePreset,
  removeWavetable,
  type RenderedWavetableImport,
  renderWavetableImportSource,
  saveComputerPresets,
  saveComputerWavetables,
  saveStoredFolders,
  type SynthLibraryKind,
  synthPresetFoldersStorageKey,
  synthWavetableFoldersStorageKey,
  upsertPreset,
  upsertWavetable,
  wavetableFramePreviewPath,
  type WavetableImportFormat,
  type WavetableImportSource,
  wavetableOptionValue,
  wavetableReferenceFromOptionValue,
  type WavetableResolutionChoice,
  type WavetableResolutionRequest,
  wavetableSaveKey
} from "./classicSynth/library.ts";
import {
  downloadBytes,
  encodeEditablePreset,
  encodeEditableWavetable,
  encodeEditableWavetableMetadata,
  presetFromObjectBody,
  presetFromObjectListRecord,
  safeFileName,
  wavetableFromObjectBody,
  wavetableFromObjectListRecord
} from "./classicSynth/objects.ts";
import { auditionKeyRows, auditionNoteFromKey, eventTargetAcceptsText, midiNoteLabel } from "./classicSynth/keyboardAudition.ts";
import { LibrarySpacePanel, WavetableLibraryPanel } from "./classicSynth/LibraryPanels.tsx";

interface SynthPresetLibraryProps {
  transport: MidiTransport;
  /** Opens a sampler sound's samples in the sampler editor. */
  onEditInstrument?: (sound: SamplerSoundTarget) => void;
  /** Starts a new sampler sound in the sampler editor, when the board has the sampler engine. */
  onNewSamplerSound?: () => void;
  /** The sound of the HexBoard to open once its library is read, by object id. */
  openFirst?: string;
}

export function SynthPresetLibrary({ transport, onEditInstrument, onNewSamplerSound, openFirst }: SynthPresetLibraryProps) {
  const connected = transport.connected;
  const drafts = useEditorDrafts<EditableSynthPreset>("hexboard-synth-drafts-v1", (value): value is EditableSynthPreset => {
    if (!isRecord(value) || typeof value.objectIdHex !== "string" || !/^[a-f0-9]{32}$/i.test(value.objectIdHex) || typeof value.name !== "string" || typeof value.folderPath !== "string" || typeof value.wavetableName !== "string" || typeof value.wavetableFolderPath !== "string" || !isRecord(value.values)) return false;
    if (value.app !== undefined && !synthAppName(value.app)) return false;
    return synthValueKeys.every(key => typeof (value.values as Record<string, unknown>)[key] === "number" && Number.isFinite((value.values as Record<string, unknown>)[key]));
  });
  const restoredDraft = drafts.entries[drafts.active];
  const [draftBase, setDraftBase] = useState(() => restoredDraft?.base ?? clonePreset(defaultPreset));
  const [savedDeviceContent, setSavedDeviceContent] = useState<Record<string, string>>({});
  const [libraryKind, setLibraryKind] = useState<SynthLibraryKind>("presets");
  const [computerPresets, setComputerPresets] = useState(loadComputerPresets);
  const [hexboardPresets, setHexboardPresets] = useState<EditableSynthPreset[]>([]);
  const [computerWavetables, setComputerWavetables] = useState(loadComputerWavetables);
  const [hexboardWavetables, setHexboardWavetables] = useState<EditableSynthWavetable[]>([]);
  const [preset, setPreset] = useState<EditableSynthPreset>(() => restoredDraft?.value ?? clonePreset(defaultPreset));
  const [openedSource, setOpenedSource] = useState<LibrarySpace>(drafts.active.startsWith("hexboard:") ? "hexboard" : "computer");
  const [customFolders, setCustomFolders] = useState(() => loadStoredFolders(synthPresetFoldersStorageKey));
  const [customWavetableFolders, setCustomWavetableFolders] = useState(() => loadStoredFolders(synthWavetableFoldersStorageKey));
  const [newFolder, setNewFolder] = useState("");
  const [creatingPresetFolder, setCreatingPresetFolder] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const presetFolderSelectRef = useRef<HTMLSelectElement>(null);
  const [newWavetableFolder, setNewWavetableFolder] = useState("");
  const [wavetableImportName, setWavetableImportName] = useState("");
  const [wavetableImportFolder, setWavetableImportFolder] = useState(defaultUserWavetableFolder);
  const [wavetableImportDialogOpen, setWavetableImportDialogOpen] = useState(false);
  const [wavetableImportFormat, setWavetableImportFormat] = useState<WavetableImportFormat>("serum-vital");
  const [wavetablePreviewFrame, setWavetablePreviewFrame] = useState(0);
  const [wavetablePreviewMipLevel, setWavetablePreviewMipLevel] = useState(0);
  const [wavetableFrameReduction, setWavetableFrameReduction] = useState<WavetableFrameReduction>("interpolated");
  const [wavetableNormalization, setWavetableNormalization] = useState<WavetableNormalization>("whole-table");
  const [wavetableSmooth, setWavetableSmooth] = useState(false);
  const [wavetableDither, setWavetableDither] = useState(false);
  const [wavetableImportSource, setWavetableImportSource] = useState<WavetableImportSource | null>(null);
  const [autoSend, setAutoSend] = useState(false);
  const [editorHydrated, setEditorHydrated] = useState(() => !transport.connected);
  const [libraryStorageError, setLibraryStorageError] = useState("");
  const [syncStatus, setSyncStatus] = useState("Ready");
  const [copyingPreviewWavetable, setCopyingPreviewWavetable] = useState(false);
  const [auditionOpen, setAuditionOpen] = useState(false);
  const [previewOctave, setPreviewOctave] = useState(4);
  const [previewStatus, setPreviewStatus] = useState("Ready");
  const [previewVolume, setPreviewVolume] = useState(0.8);
  const [previewMod, setPreviewMod] = useState(0);
  const [previewResetToken, setPreviewResetToken] = useState(0);
  const [heldPreviewNotes, setHeldPreviewNotes] = useState<number[]>([]);
  const [lastFrameCount, setLastFrameCount] = useState(0);
  const [draggedPreset, setDraggedPreset] = useState<DraggedPreset | null>(null);
  const [presetOrganizationRequest, setPresetOrganizationRequest] = useState<PresetOrganizationRequest | null>(null);
  const [selectedPresetIds, setSelectedPresetIds] = useState<Record<LibrarySpace, string[]>>({
    computer: [],
    hexboard: []
  });
  const [bulkPresetBusy, setBulkPresetBusy] = useState(false);
  const [wavetableResolutionRequest, setWavetableResolutionRequest] =
    useState<WavetableResolutionRequest | null>(null);
  const [wavetableResolutionAlternate, setWavetableResolutionAlternate] =
    useState(basicWavetableName);
  const [folderFilters, setFolderFilters] = useState<Record<LibrarySpace, string | null>>({
    computer: null,
    hexboard: null
  });
  const [wavetableFolderFilters, setWavetableFolderFilters] = useState<Record<LibrarySpace, string | null>>({
    computer: null,
    hexboard: null
  });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wavetableFileInputRef = useRef<HTMLInputElement>(null);
  const previewControllerRef = useRef<SynthPreviewController | null>(null);
  const previewChordTimerRef = useRef<number | null>(null);
  const previewStopGeneration = useRef(0);
  const pressedPreviewKeys = useRef(new Map<string, number>());
  const latestPreviewPatch = useRef<SynthPreviewPatch | null>(null);
  const latestPreviewVolume = useRef(previewVolume);
  const latestPreviewMod = useRef(previewMod);
  const skipNextAutoSend = useRef(true);
  const lastPreviewIdentity = useRef("");
  const liveRefusals = useRef(0);
  const pendingLiveSynthParam = useRef<{ key: EditableSynthValueKey; value: number } | null>(null);

  const draftKey = `${openedSource}:${preset.objectIdHex}`;
  const playsInBrowser = !preset.sampler && !preset.app;
  const hasDraft = !sameContent(preset, draftBase);
  const browserSaved = computerPresets.some(item => sameContent(exportPreset(item), exportPreset(preset)));
  const deviceSaved = connected && savedDeviceContent[preset.objectIdHex] === JSON.stringify(exportPreset(preset));
  const latestPreset = useRef(preset);
  latestPreset.current = preset;
  const presetAtStart = useRef(preset);
  useEffect(() => { drafts.remember(draftKey, preset, draftBase); }, [draftKey, preset, draftBase]);
  useEffect(() => { setSavedDeviceContent({}); lastPreviewIdentity.current = ""; setAutoSend(false); }, [transport]);
  function discardPresetDraft() {
    skipNextAutoSend.current = true;
    setPreset(clonePreset(draftBase));
    setSyncStatus("Draft discarded");
  }
  function newPreset() {
    const next = { ...clonePreset(defaultPreset), objectIdHex: objectIdToHex(deterministicObjectId(`draft:${Date.now()}`)), name: "Untitled sound" };
    setDraftBase(next);
    setPreset(next);
    setOpenedSource("computer");
    skipNextAutoSend.current = true;
    setSyncStatus("New sound");
  }
  const client = useMemo(() => new PresetSyncClient(transport), [transport]);
  const samplerClient = useMemo(() => new ClassicSamplerClient(transport, client), [client, transport]);
  // The board is not playing this sound, so the next edit sends all of it.
  useEffect(() => client.watchLiveRefusals((error) => {
    liveRefusals.current += 1;
    lastPreviewIdentity.current = "";
    setSyncStatus(`Not previewing: ${error.message}`);
  }), [client]);

  /** The instrument inside a sampler sound: read from the board for a board
   *  sound, else from the Browser Library, else from the board's copy. */
  async function instrumentForPreset(source: EditableSynthPreset): Promise<Uint8Array> {
    if (connected && source.deviceHandle !== undefined) {
      return decodeHexSound(await samplerClient.readSound(source.deviceHandle)).instrument;
    }
    const stored = await readBrowserInstrument(source.objectIdHex);
    if (stored) return stored;
    const listed = hexboardPresets.find((item) => item.objectIdHex === source.objectIdHex && item.sampler && item.deviceHandle !== undefined);
    if (connected && listed?.deviceHandle !== undefined) {
      return decodeHexSound(await samplerClient.readSound(listed.deviceHandle)).instrument;
    }
    throw new Error(`The samples of “${source.name}” are missing${connected ? "" : ". Connect the HexBoard that holds it"}`);
  }

  async function editInstrument(source: EditableSynthPreset) {
    if (!onEditInstrument) return;
    try {
      setSyncStatus(`Reading the samples of ${source.name}...`);
      const instrument = await instrumentForPreset(source);
      onEditInstrument({ name: source.name, folderPath: source.folderPath, presetBody: encodeEditablePreset(source).body, instrument });
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to read the samples");
    }
  }
  const allFolders = useMemo(
    () =>
      Array.from(
        new Set([
          ...defaultFolders,
          ...customFolders,
          ...computerPresets.map((candidate) => candidate.folderPath),
          ...hexboardPresets.map((candidate) => candidate.folderPath),
          preset.folderPath
        ].filter(Boolean))
      ).sort(compareFolderPaths),
    [computerPresets, customFolders, hexboardPresets, preset.folderPath]
  );
  const allWavetableFolders = useMemo(
    () =>
      Array.from(
        new Set([
          rootFolderPath,
          defaultUserWavetableFolder,
          ...builtInWavetables.map((wavetable) => wavetable.folderPath),
          ...customWavetableFolders,
          ...computerWavetables.map((candidate) => candidate.folderPath),
          ...hexboardWavetables.map((candidate) => candidate.folderPath),
          preset.wavetableFolderPath,
          wavetableImportFolder
        ].filter(Boolean))
      ).sort(compareFolderPaths),
    [computerWavetables, customWavetableFolders, hexboardWavetables, preset.wavetableFolderPath, wavetableImportFolder]
  );
  const computerPresetFolders = useMemo(() => Array.from(new Set([
    rootFolderPath,
    ...customFolders,
    ...computerPresets.map((candidate) => candidate.folderPath)
  ])).sort(compareFolderPaths), [computerPresets, customFolders]);
  const hexboardPresetFolders = useMemo(() => Array.from(new Set([
    rootFolderPath,
    ...hexboardPresets.map((candidate) => candidate.folderPath)
  ])).sort(compareFolderPaths), [hexboardPresets]);
  const computerWavetableFolders = useMemo(() => Array.from(new Set([
    rootFolderPath,
    ...customWavetableFolders,
    ...computerWavetables.map((candidate) => candidate.folderPath)
  ])).filter((folder) => folder !== builtInWavetableFolder)
    .sort(compareFolderPaths), [computerWavetables, customWavetableFolders]);
  const hexboardWavetableFolders = useMemo(() => Array.from(new Set([
    rootFolderPath,
    ...hexboardWavetables.map((candidate) => candidate.folderPath)
  ])).filter((folder) => folder !== builtInWavetableFolder)
    .sort(compareFolderPaths), [hexboardWavetables]);
  const wavetableOptions = useMemo(() => {
    const optionFromReference = (ref: { name: string; folderPath: string }) => ({
      value: wavetableOptionValue(ref.folderPath, ref.name),
      label: `${folderLabel(ref.folderPath)} / ${ref.name}`
    });
    const sortReferences = (refs: Array<{ name: string; folderPath: string }>) =>
      refs.sort((left, right) => `${folderLabel(left.folderPath)}/${left.name}`.localeCompare(`${folderLabel(right.folderPath)}/${right.name}`));
    const uniqueDevice = new Map<string, { name: string; folderPath: string }>();
    for (const ref of [...builtInWavetables, ...hexboardWavetables]) {
      const normalized = normalizeWavetableReference(ref.folderPath, ref.name);
      uniqueDevice.set(wavetableSaveKey(normalized), normalized);
    }
    const uniqueComputer = new Map<string, { name: string; folderPath: string }>();
    for (const ref of computerWavetables) {
      const normalized = normalizeWavetableReference(ref.folderPath, ref.name);
      const key = wavetableSaveKey(normalized);
      if (!uniqueDevice.has(key)) {
        uniqueComputer.set(key, normalized);
      }
    }
    const selected = normalizeWavetableReference(preset.wavetableFolderPath, preset.wavetableName);
    const selectedKey = wavetableSaveKey(selected);
    const unavailable = !uniqueDevice.has(selectedKey) && !uniqueComputer.has(selectedKey)
      ? [optionFromReference(selected)]
      : [];
    return {
      device: sortReferences(Array.from(uniqueDevice.values())).map(optionFromReference),
      computer: sortReferences(Array.from(uniqueComputer.values())).map(optionFromReference),
      unavailable
    };
  }, [computerWavetables, hexboardWavetables, preset.wavetableFolderPath, preset.wavetableName]);
  const selectedPreviewWavetable = useMemo(() => {
    if (preset.wavetableName === basicWavetableName) return { samples: basicShapesSamples };
    const selectedKey = wavetableSaveKey(normalizeWavetableReference(preset.wavetableFolderPath, preset.wavetableName));
    return [...computerWavetables, ...hexboardWavetables, ...factoryWavetableSources()].find((wavetable) =>
      wavetable.samples && wavetableSaveKey(wavetable) === selectedKey
    );
  }, [computerWavetables, hexboardWavetables, preset.wavetableFolderPath, preset.wavetableName]);
  const requiredHexBoardWavetable = connected ? hexboardWavetables.find((wavetable) =>
    wavetable.deviceHandle !== undefined && wavetableSaveKey(wavetable) ===
      wavetableSaveKey(normalizeWavetableReference(preset.wavetableFolderPath, preset.wavetableName))
  ) : undefined;
  const previewPatch = useMemo<SynthPreviewPatch>(() => ({
    wavetableName: preset.wavetableName,
    wavetableFolderPath: preset.wavetableFolderPath,
    wavetableSamples: selectedPreviewWavetable?.samples,
    values: preset.values
  }), [preset.values, preset.wavetableFolderPath, preset.wavetableName, selectedPreviewWavetable?.samples]);
  const liveSendPatch = useMemo(() => ({
    values: preset.values,
    wavetableName: preset.wavetableName,
    wavetableFolderPath: preset.wavetableFolderPath,
    sampler: preset.sampler,
    app: preset.app
  }), [preset.values, preset.wavetableFolderPath, preset.wavetableName, preset.sampler, preset.app]);
  const draftPreset = useMemo(() => encodeEditablePreset(preset), [preset]);
  const monoModeSelected = preset.values.PlaybackMode === 1 || preset.values.PlaybackMode === 4;
  const arpModeSelected = preset.values.PlaybackMode === 2 || preset.values.PlaybackMode === 6;
  const wavetableImportOptions = useMemo<Required<SerumWavetableCrunchOptions>>(() => ({
    frameReduction: wavetableFrameReduction,
    normalization: wavetableNormalization,
    smooth: wavetableSmooth,
    dither: wavetableDither
  }), [wavetableDither, wavetableFrameReduction, wavetableNormalization, wavetableSmooth]);
  const renderedWavetableImport = useMemo<RenderedWavetableImport | null>(() => {
    if (!wavetableImportSource) {
      return null;
    }
    try {
      const samples = renderWavetableImportSource(wavetableImportSource, wavetableImportOptions);
      return {
        source: wavetableImportSource,
        samples,
        sampleCrc: crc32(samples)
      };
    } catch (error) {
      return {
        source: wavetableImportSource,
        error: error instanceof Error ? error.message : "Failed to render wavetable preview"
      };
    }
  }, [wavetableImportOptions, wavetableImportSource]);
  const renderedWavetableMipLevelCount = renderedWavetableImport?.samples
    ? synthWavetableMipLevelCount(renderedWavetableImport.samples)
    : 1;
  const renderedWavetableMipSampleCount = synthWavetableMipLevelSampleCount(
    Math.min(wavetablePreviewMipLevel, renderedWavetableMipLevelCount - 1)
  );
  const renderedWavetableMipHarmonicLimit = synthWavetableMipLevelHarmonicLimit(
    Math.min(wavetablePreviewMipLevel, renderedWavetableMipLevelCount - 1)
  );
  const wavetablePreviewPath = useMemo(
    () => renderedWavetableImport?.samples
      ? wavetableFramePreviewPath(renderedWavetableImport.samples, wavetablePreviewFrame, Math.min(wavetablePreviewMipLevel, renderedWavetableMipLevelCount - 1))
      : "",
    [renderedWavetableImport?.samples, renderedWavetableMipLevelCount, wavetablePreviewFrame, wavetablePreviewMipLevel]
  );
  const wavetableImportControlsDisabled = wavetableImportFormat === "hexboard" || renderedWavetableImport?.source.format === "hexboard";

  useEffect(() => {
    try { saveComputerPresets(computerPresets); setLibraryStorageError(""); }
    catch { setLibraryStorageError("Browser save failed. Export a file to keep your work."); }
  }, [computerPresets]);

  useEffect(() => {
    try { saveComputerWavetables(computerWavetables); }
    catch { setSyncStatus("Wavetable could not be saved in this browser. Export a file to keep it."); }
  }, [computerWavetables]);

  useEffect(() => {
    saveStoredFolders(synthPresetFoldersStorageKey, customFolders);
  }, [customFolders]);

  useEffect(() => {
    saveStoredFolders(synthWavetableFoldersStorageKey, customWavetableFolders);
  }, [customWavetableFolders]);

  useEffect(() => {
    latestPreviewPatch.current = previewPatch;
    previewControllerRef.current?.setPatch(previewPatch);
  }, [previewPatch]);

  useEffect(() => {
    latestPreviewVolume.current = previewVolume;
    previewControllerRef.current?.setVolume(previewVolume);
  }, [previewVolume]);

  useEffect(() => {
    latestPreviewMod.current = previewMod;
    previewControllerRef.current?.setMod(previewMod);
  }, [previewMod]);

  useEffect(() => {
    if (!auditionOpen || !playsInBrowser) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || eventTargetAcceptsText(event)) {
        return;
      }
      const note = auditionNoteFromKey(event.key, previewOctave);
      if (note === null || pressedPreviewKeys.current.has(event.key.toLowerCase())) {
        return;
      }
      event.preventDefault();
      pressedPreviewKeys.current.set(event.key.toLowerCase(), note);
      void startPreviewNote(note);
    }

    function handleKeyUp(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      const note = pressedPreviewKeys.current.get(key);
      if (note === undefined) {
        return;
      }
      event.preventDefault();
      pressedPreviewKeys.current.delete(key);
      stopPreviewNote(note);
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      pressedPreviewKeys.current.clear();
    };
  }, [auditionOpen, playsInBrowser, previewOctave]);

  // MIDI preview remains active when the test keyboard is collapsed.
  useEffect(() => {
    const releaseOnBlur = () => stopAllPreviewNotes();
    const releaseWhenHidden = () => { if (document.hidden) stopAllPreviewNotes(); };
    window.addEventListener("blur", releaseOnBlur);
    document.addEventListener("visibilitychange", releaseWhenHidden);
    return () => {
      window.removeEventListener("blur", releaseOnBlur);
      document.removeEventListener("visibilitychange", releaseWhenHidden);
    };
  }, []);

  useEffect(() => () => {
    if (previewChordTimerRef.current !== null) {
      window.clearTimeout(previewChordTimerRef.current);
    }
    void previewControllerRef.current?.close();
  }, []);

  useEffect(() => {
    if (!transport.connected) {
      setHexboardPresets([]);
      setHexboardWavetables([]);
      setEditorHydrated(true);
      return;
    }

    let cancelled = false;
    setEditorHydrated(false);
    skipNextAutoSend.current = true;

    const hydrateTimer = window.setTimeout(() => void (async () => {
      setEditorHydrated(true);
      if (!cancelled) {
        const first = (await refreshHexBoardLibrary("Loaded HexBoard Library"))?.find(({ objectIdHex }) => objectIdHex === openFirst);
        // Not once the player has opened or changed a sound, such as before a reconnect.
        if (first && !cancelled && latestPreset.current === presetAtStart.current) openPreset("hexboard", first);
        await refreshHexBoardWavetables("Loaded HexBoard Wavetables");
      }
    })(), 0);

    return () => {
      cancelled = true;
      window.clearTimeout(hydrateTimer);
    };
  }, [client, transport]);

  useEffect(() => {
    if (!connected || !autoSend || !editorHydrated) {
      return;
    }
    if (skipNextAutoSend.current) {
      skipNextAutoSend.current = false;
      return;
    }

    const timeout = window.setTimeout(() => {
      const liveParam = pendingLiveSynthParam.current;
      pendingLiveSynthParam.current = null;
      if (liveParam && lastPreviewIdentity.current === preset.objectIdHex) {
        void sendLiveParameterPreview(liveParam, "Auto-sent");
      } else {
        void sendPreview("Auto-sent");
      }
    }, 120);

    return () => window.clearTimeout(timeout);
  }, [connected, autoSend, editorHydrated, liveSendPatch]);

  function updateValue(key: EditableSynthValueKey, value: number) {
    setSyncStatus("Ready");
    const clampedValue = clampSynthValue(key, value);
    skipNextAutoSend.current = false;
    pendingLiveSynthParam.current = { key, value: clampedValue };
    setEditorHydrated(true);
    setPreset((current) => ({
      ...current,
      values: {
        ...current.values,
        [key]: clampedValue
      }
    }));
  }

  function updatePresetMetadata(update: (current: EditableSynthPreset) => EditableSynthPreset) {
    skipNextAutoSend.current = false;
    pendingLiveSynthParam.current = null;
    setEditorHydrated(true);
    setPreset(update);
  }

  function updatePresetName(name: string) {
    setSyncStatus("Ready");
    setPreset((current) => ({ ...current, name }));
  }

  function previewController(): SynthPreviewController {
    if (!previewControllerRef.current) {
      previewControllerRef.current = new SynthPreviewController();
      previewControllerRef.current.setPatch(latestPreviewPatch.current ?? previewPatch);
      previewControllerRef.current.setVolume(latestPreviewVolume.current);
      previewControllerRef.current.setMod(latestPreviewMod.current);
    }
    return previewControllerRef.current;
  }

  // Stable for the editor's live pictures; the controller is created lazily and lives as long as this view.
  const subscribeVoiceShape = useCallback((listener: SynthVoiceShapeListener) => previewController().onVoiceShape(listener), []);

  async function startPreviewNote(note: number) {
    try {
      setHeldPreviewNotes((current) => current.includes(note) ? current : [...current, note]);
      setPreviewStatus(`Playing ${midiNoteLabel(note)}`);
      await previewController().noteOn(note);
    } catch (error) {
      stopPreviewNote(note);
      setPreviewStatus(error instanceof Error ? error.message : "Failed to start browser audio");
    }
  }

  function stopPreviewNote(note: number) {
    previewControllerRef.current?.noteOff(note);
    setHeldPreviewNotes((current) => current.filter((heldNote) => heldNote !== note));
  }

  function stopAllPreviewNotes(status = "Stopped") {
    setPreviewResetToken(current => current + 1);
    previewStopGeneration.current++;
    if (previewChordTimerRef.current !== null) {
      window.clearTimeout(previewChordTimerRef.current);
      previewChordTimerRef.current = null;
    }
    pressedPreviewKeys.current.clear();
    previewControllerRef.current?.allNotesOff();
    setHeldPreviewNotes([]);
    setPreviewStatus(status);
  }

  function setAuditionExpanded(open: boolean) {
    if (!open) {
      // Release only typing/onscreen/chord notes; keep the MIDI router running.
      previewStopGeneration.current++;
      if (previewChordTimerRef.current !== null) {
        window.clearTimeout(previewChordTimerRef.current);
        previewChordTimerRef.current = null;
      }
      pressedPreviewKeys.current.clear();
      heldPreviewNotes.forEach(stopPreviewNote);
    }
    setAuditionOpen(open);
  }

  function changePreviewOctave(octave: number) {
    stopAllPreviewNotes("Octave changed");
    setPreviewOctave(clampNumber(octave, 1, 7));
  }

  async function playPreviewChord() {
    stopAllPreviewNotes("Starting chord");
    const generation = previewStopGeneration.current;
    const root = (previewOctave + 1) * 12;
    const notes = [root, root + 7, root + 12, root + 16, root + 19];
    await Promise.all(notes.map((note) => startPreviewNote(note)));
    if (generation !== previewStopGeneration.current) return;
    previewChordTimerRef.current = window.setTimeout(() => {
      stopAllPreviewNotes("Chord played");
    }, 1400);
  }

  function createPresetFolder(name: string): string | null {
    const folder = normalizeDisplayFolderPath(name);
    if (!folder || folder === rootFolderPath) {
      setSyncStatus("Enter a folder name first");
      return null;
    }
    setCustomFolders((current) => Array.from(new Set([...current, folder])).sort(compareFolderPaths));
    setSyncStatus(`Folder ${folderLabel(folder)} ready in Browser Library`);
    return folder;
  }

  function addFolder() {
    if (createPresetFolder(newFolder) !== null) setNewFolder("");
  }

  function selectPresetFolder(value: string) {
    if (value === "new") {
      setCreatingPresetFolder(true);
      return;
    }
    setCreatingPresetFolder(false);
    updatePresetMetadata((current) => ({ ...current, folderPath: value.slice("folder:".length) }));
  }

  function addWavetableFolder() {
    const folder = normalizeDisplayFolderPath(newWavetableFolder);
    if (folder === rootFolderPath && !newWavetableFolder.trim()) {
      setSyncStatus("Enter a folder name first");
      return;
    }
    setCustomWavetableFolders((current) => Array.from(new Set([...current, folder])).sort());
    setNewWavetableFolder("");
    setSyncStatus(`Created ${folderLabel(folder)} in Browser Wavetables`);
  }

  function deletePresetFolder(folderPath: string) {
    const count = computerPresets.filter((candidate) => candidate.folderPath === folderPath).length;
    if (count > 0) {
      setSyncStatus(`Move or erase the ${count} preset${count === 1 ? "" : "s"} in ${folderLabel(folderPath)} first`);
      return;
    }
    setCustomFolders((current) => current.filter((folder) => folder !== folderPath));
    setFolderFilters((current) => ({ ...current, computer: current.computer === folderPath ? null : current.computer }));
    setPreset((current) => current.folderPath === folderPath ? { ...current, folderPath: rootFolderPath } : current);
    setSyncStatus(`Deleted ${folderLabel(folderPath)} from Browser Library`);
  }

  function deleteWavetableFolder(folderPath: string) {
    const count = computerWavetables.filter((candidate) => candidate.folderPath === folderPath).length;
    if (count > 0) {
      setSyncStatus(`Move or erase the ${count} wavetable${count === 1 ? "" : "s"} in ${folderLabel(folderPath)} first`);
      return;
    }
    setCustomWavetableFolders((current) => current.filter((folder) => folder !== folderPath));
    setWavetableFolderFilters((current) => ({ ...current, computer: current.computer === folderPath ? null : current.computer }));
    setWavetableImportFolder((current) => current === folderPath ? rootFolderPath : current);
    setSyncStatus(`Deleted ${folderLabel(folderPath)} from Browser Wavetables`);
  }

  function applyPresetWavetable(wavetable: { name: string; folderPath: string }) {
    skipNextAutoSend.current = true;
    pendingLiveSynthParam.current = null;
    setEditorHydrated(true);
    setPreset((current) => ({
      ...current,
      sampler: undefined,
      app: undefined,
      wavetableName: wavetable.name,
      wavetableFolderPath: wavetable.folderPath,
      values: {
        ...current.values,
        Waveform: 27
      }
    }));
  }

  async function sendLiveWavetableSelection(wavetable: { name: string; folderPath: string }) {
    if (!connected || !autoSend) {
      return;
    }
    const referenceKey = wavetableSaveKey(wavetable);
    const builtInIndex = builtInWavetables.findIndex((candidate) => wavetableSaveKey(candidate) === referenceKey);
    const deviceWavetable = hexboardWavetables.find((candidate) => wavetableSaveKey(candidate) === referenceKey);
    const selector = builtInIndex >= 0 ? SynthWavetableSelector.BuiltIn : SynthWavetableSelector.Catalog;
    const index = builtInIndex >= 0 ? builtInIndex : deviceWavetable?.deviceHandle;
    if (index === undefined) {
      setSyncStatus(`Cannot live-select ${wavetable.name}: its HexBoard handle is unavailable`);
      return;
    }
    try {
      await client.sendSynthWavetableSelect(selector, index);
      setLastFrameCount(1);
      setSyncStatus(`Previewing ${wavetable.name} on HexBoard`);
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to select synth wavetable");
    }
  }

  async function selectPresetWavetable(value: string) {
    if (value === "import-wavetable") {
      setWavetableImportDialogOpen(true);
      return;
    }
    const wavetable = wavetableReferenceFromOptionValue(value);
    if (!connected || !autoSend) { applyPresetWavetable(wavetable); return; }
    const referenceKey = wavetableSaveKey(wavetable);
    const isOnDevice = builtInWavetables.some((candidate) => wavetableSaveKey(candidate) === referenceKey)
      || hexboardWavetables.some((candidate) => wavetableSaveKey(candidate) === referenceKey);
    if (isOnDevice) {
      applyPresetWavetable(wavetable);
      await sendLiveWavetableSelection(wavetable);
      return;
    }

    const computerWavetable = computerWavetables.find((candidate) => wavetableSaveKey(candidate) === referenceKey);
    if (!computerWavetable) {
      setSyncStatus(`${wavetable.name} is not available on HexBoard`);
      return;
    }
    if (!computerWavetable.samples) {
      setSyncStatus(`Cannot copy ${computerWavetable.name} to HexBoard: sample data is not loaded`);
      return;
    }
    if (!window.confirm(
      `"${computerWavetable.name}" is only in Browser Wavetables. Copy it to HexBoard and use it for this preset?`
    )) {
      setSyncStatus("Wavetable selection canceled");
      return;
    }

    const uploaded = await uploadWavetableToHexBoard(computerWavetable, "Copied");
    if (uploaded) {
      applyPresetWavetable(uploaded);
    }
  }

  /** Writing or copying a sound that was not read would put made-up settings in its place. */
  function blockedByFailedRead(...sounds: EditableSynthPreset[]): boolean {
    const unread = sounds.find((sound) => sound.unread);
    if (unread) setSyncStatus(`${unread.name} could not be read from HexBoard. Nothing was changed. Refresh the library, then try again.`);
    return unread !== undefined;
  }

  function openPreset(source: LibrarySpace, nextPreset: EditableSynthPreset) {
    if (blockedByFailedRead(nextPreset)) return;
    if (source === "hexboard") setSavedDeviceContent(current => ({ ...current, [nextPreset.objectIdHex]: JSON.stringify(exportPreset(nextPreset)) }));
    // Without edits, what was just read is newer: the sound may have changed on the board.
    const remembered = drafts.entries[`${source}:${nextPreset.objectIdHex}`];
    const entry = remembered && !sameContent(remembered.value, remembered.base) ? remembered : undefined;
    const selectedPreset = clonePreset(entry?.value ?? nextPreset);
    setDraftBase(entry?.base ?? clonePreset(nextPreset));
    stopAllPreviewNotes("Loaded preset");
    skipNextAutoSend.current = true;
    lastPreviewIdentity.current = "";
    setEditorHydrated(true);
    setPreset(selectedPreset);
    setOpenedSource(source);
    setSyncStatus(entry ? "Resumed draft" : "Opened sound");
    if (connected && autoSend) void sendPresetPreview(selectedPreset, "Previewing");
  }

  function findPreset(dragged: DraggedPreset): EditableSynthPreset | undefined {
    const presets = dragged.space === "computer" ? computerPresets : hexboardPresets;
    return presets.find((candidate) => candidate.objectIdHex === dragged.objectIdHex);
  }

  function selectFolderFilter(space: LibrarySpace, folderPath: string | null) {
    setFolderFilters((current) => ({
      ...current,
      [space]: folderPath
    }));
  }

  function selectWavetableFolderFilter(space: LibrarySpace, folderPath: string | null) {
    setWavetableFolderFilters((current) => ({
      ...current,
      [space]: folderPath
    }));
  }

  function confirmPresetOverwrite(targetLabel: string, existing: EditableSynthPreset, deletesExisting: boolean): boolean {
    const deletionWarning = deletesExisting
      ? " The existing preset will be permanently deleted after the replacement is saved."
      : " This permanently replaces the existing destination preset.";
    return window.confirm(
      `Overwrite “${existing.name}” in ${folderLabel(existing.folderPath)} on ${targetLabel}?${deletionWarning}`
    );
  }

  function preparePresetForLibrarySave(
    nextPreset: EditableSynthPreset,
    targetPresets: EditableSynthPreset[],
    targetLabel: string,
    keepDeviceHandle: boolean,
    confirmOverwrite = true
  ): { preset: EditableSynthPreset; overwritten: boolean; replacedPreset?: EditableSynthPreset } | null {
    const normalized = normalizedPresetForSave(nextPreset);
    const current = targetPresets.find((candidate) => candidate.objectIdHex === normalized.objectIdHex);
    const existing = targetPresets.find((candidate) =>
      candidate.objectIdHex !== normalized.objectIdHex && presetSaveKey(candidate) === presetSaveKey(normalized)
    );
    if (existing && confirmOverwrite && !confirmPresetOverwrite(targetLabel, existing, current !== undefined)) {
      return null;
    }
    if (current) {
      return {
        preset: {
          ...normalized,
          objectIdHex: current.objectIdHex,
          deviceHandle: keepDeviceHandle ? current.deviceHandle : undefined
        },
        overwritten: existing !== undefined,
        ...(existing ? { replacedPreset: existing } : {})
      };
    }
    if (existing) {
      return {
        preset: {
          ...normalized,
          objectIdHex: existing.objectIdHex,
          deviceHandle: keepDeviceHandle ? existing.deviceHandle : undefined
        },
        overwritten: true
      };
    }

    return {
      preset: {
        ...normalized,
        objectIdHex: freshPresetObjectIdHex(normalized),
        deviceHandle: undefined
      },
      overwritten: false
    };
  }

  function organizationConflict(
    space: LibrarySpace,
    source: EditableSynthPreset,
    name: string,
    folderPath: string
  ): EditableSynthPreset | undefined {
    const candidates = space === "computer" ? computerPresets : hexboardPresets;
    const destinationKey = presetSaveKey({ ...source, name, folderPath });
    return candidates.find((candidate) =>
      candidate.objectIdHex !== source.objectIdHex && presetSaveKey(candidate) === destinationKey
    );
  }

  function organizationConflictSummary(
    space: LibrarySpace,
    source: EditableSynthPreset,
    name: string,
    folderPath: string
  ): LibraryOrganizationConflict | null {
    const conflict = organizationConflict(space, source, name, folderPath);
    return conflict ? { name: conflict.name, folderPath: conflict.folderPath } : null;
  }

  async function organizePresetInPlace(
    request: PresetOrganizationRequest,
    name: string,
    folderPath: string,
    favorite = request.preset.favorite,
    favoriteOnly = false
  ): Promise<boolean> {
    if (blockedByFailedRead(request.preset)) return false;
    const nextPreset = normalizedPresetForSave({ ...clonePreset(request.preset), name, folderPath, favorite });
    // A star toggled on the open sound keeps its unsaved edits.
    const updateOpenPreset = (stored: EditableSynthPreset) => {
      skipNextAutoSend.current = true;
      if (!favoriteOnly) {
        setDraftBase(clonePreset(stored));
        setPreset(clonePreset(stored));
        return;
      }
      setPreset((current) => ({ ...current, favorite: stored.favorite }));
      setDraftBase((base) => ({ ...base, favorite: stored.favorite }));
    };
    const conflict = organizationConflict(request.space, request.preset, nextPreset.name, nextPreset.folderPath);
    if (request.space === "computer") {
      setComputerPresets((current) => {
        const withoutConflict = conflict ? removePreset(current, conflict.objectIdHex) : current;
        return upsertPreset(withoutConflict, { ...nextPreset, deviceHandle: undefined });
      });
      setCustomFolders((current) => Array.from(new Set([...current, nextPreset.folderPath])).sort(compareFolderPaths));
      if (openedSource === "computer" && preset.objectIdHex === request.preset.objectIdHex) {
        updateOpenPreset({ ...nextPreset, deviceHandle: undefined });
      }
      setSyncStatus(
        `${conflict ? "Replaced existing preset and updated" : "Updated"} ${nextPreset.name} in Browser Library`
      );
      return true;
    }

    const capacityProblem = hexboardPresetCapacityProblem(hexboardPresets, [nextPreset]);
    if (capacityProblem) {
      setSyncStatus(capacityProblem);
      return false;
    }

    if (!transport.connected || request.preset.deviceHandle === undefined) {
      setHexboardPresets((current) => {
        const withoutConflict = conflict ? removePreset(current, conflict.objectIdHex) : current;
        return upsertPreset(withoutConflict, { ...nextPreset, deviceHandle: request.preset.deviceHandle });
      });
      if (openedSource === "hexboard" && preset.objectIdHex === request.preset.objectIdHex) {
        updateOpenPreset(nextPreset);
      }
      setSyncStatus(
        `${conflict ? "Replaced existing preset and updated" : "Updated"} ${nextPreset.name} in HexBoard Library`
      );
      return true;
    }

    try {
      setSyncStatus(`Updating ${request.preset.name} in HexBoard Library...`);
      // The list may be older than the sound: it can also be saved on the board.
      const stored = presetFromObjectBody(await client.readSynthPreset(request.preset.deviceHandle), request.preset.deviceHandle);
      if (stored.objectIdHex !== request.preset.objectIdHex) {
        setSyncStatus("The sounds on HexBoard have changed. Nothing was changed. Refresh the library, then try again.");
        return false;
      }
      const updated = { ...stored, name: nextPreset.name, folderPath: nextPreset.folderPath, favorite: nextPreset.favorite };
      const frames = await client.sendSynthPresetUpdateConfirmed(encodeEditablePreset(updated), request.preset.deviceHandle);
      if (conflict) {
        await client.deleteSynthPresetsById([conflict.objectIdHex]);
      }
      setLastFrameCount(frames.length);
      await refreshHexBoardLibrary(
        `${conflict ? "Replaced existing preset and updated" : "Updated"} ${nextPreset.name} in HexBoard Library`
      );
      if (openedSource === "hexboard" && preset.objectIdHex === request.preset.objectIdHex) {
        updateOpenPreset(updated);
      }
      return true;
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to update HexBoard preset");
      return false;
    }
  }

  function togglePresetFavorite(space: LibrarySpace, item: EditableSynthPreset) {
    void organizePresetInPlace({ space, preset: clonePreset(item) }, item.name, item.folderPath, !item.favorite, true);
  }

  async function saveToComputer(nextPreset = preset, prefix = "Saved") {
    if (blockedByFailedRead(nextPreset)) return;
    const decision = preparePresetForLibrarySave(nextPreset, computerPresets, "Browser Library", false);
    if (!decision) {
      setSyncStatus("Save canceled");
      return;
    }
    const normalized = {
      ...decision.preset,
      deviceHandle: undefined
    };
    // A sampler sound keeps its instrument in the browser's instrument store.
    if (normalized.sampler) {
      try {
        await writeBrowserInstrument(normalized.objectIdHex, await instrumentForPreset(nextPreset));
      } catch (error) {
        setSyncStatus(error instanceof Error ? error.message : "Failed to copy the samples");
        return;
      }
    }
    setComputerPresets((current) => {
      const withoutReplaced = decision.replacedPreset
        ? removePreset(current, decision.replacedPreset.objectIdHex)
        : current;
      return upsertPreset(withoutReplaced, normalized);
    });
    setCustomFolders((current) => Array.from(new Set([...current, normalized.folderPath])).sort(compareFolderPaths));
    skipNextAutoSend.current = true;
    drafts.forget(draftKey);
    setDraftBase(clonePreset(normalized));
    setPreset(clonePreset(normalized));
    setOpenedSource("computer");
    setSyncStatus(`${decision.overwritten ? "Overwrote" : prefix} ${normalized.name} in Browser Library`);
  }

  async function sendPresetPreview(nextPreset: EditableSynthPreset, prefix = "Sent") {
    if (!connected) return;
    pendingLiveSynthParam.current = null;
    // The board plays a sampler sound's instrument from the sound it stores.
    if (nextPreset.sampler && !hexboardPresets.some((item) => item.objectIdHex === nextPreset.objectIdHex)) {
      setSyncStatus(`Save ${nextPreset.name} to HexBoard to hear it there`);
      return;
    }
    try {
      const resolved = await ensurePresetWavetableOnHexBoard(nextPreset);
      if (!resolved) return;
      const refusals = liveRefusals.current;
      const frames = await client.sendSynthPresetPreview(encodeEditablePreset(resolved));
      if (liveRefusals.current !== refusals) return;
      lastPreviewIdentity.current = nextPreset.objectIdHex;
      setLastFrameCount(frames.length);
      setSyncStatus("Previewing on HexBoard · not saved");
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to send synth preset");
    }
  }

  async function sendPreview(prefix = "Sent") {
    await sendPresetPreview(preset, prefix);
  }

  async function sendLiveParameterPreview(param: { key: EditableSynthValueKey; value: number }, prefix = "Sent") {
    if (!connected) return;
    try {
      await client.sendSynthParameterPreview(SynthSettingKey[param.key], param.value);
      setLastFrameCount(1);
      setSyncStatus("Previewing on HexBoard · not saved");
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to send synth parameter");
    }
  }

  function requestWavetableResolution(
    nextPreset: EditableSynthPreset,
    matchingComputerWavetable?: EditableSynthWavetable
  ): Promise<WavetableResolutionChoice> {
    setWavetableResolutionAlternate(basicWavetableName);
    return new Promise((resolve) => {
      setWavetableResolutionRequest({
        presetName: nextPreset.name,
        requiredName: nextPreset.wavetableName,
        matchingComputerWavetable,
        resolve
      });
    });
  }

  function closeWavetableResolution(choice: WavetableResolutionChoice) {
    wavetableResolutionRequest?.resolve(choice);
    setWavetableResolutionRequest(null);
  }

  async function ensurePresetWavetableOnHexBoard(nextPreset: EditableSynthPreset): Promise<EditableSynthPreset | null> {
    if (nextPreset.sampler || nextPreset.app) {
      return clonePreset(nextPreset);
    }
    const reference = normalizeWavetableReference(nextPreset.wavetableFolderPath, nextPreset.wavetableName);
    const referenceKey = wavetableSaveKey(reference);
    const deviceWavetable = [...builtInWavetables, ...hexboardWavetables]
      .find((wavetable) => wavetableSaveKey(wavetable) === referenceKey);
    if (deviceWavetable) {
      return {
        ...clonePreset(nextPreset),
        wavetableName: deviceWavetable.name,
        wavetableFolderPath: deviceWavetable.folderPath
      };
    }

    const computerWavetable = computerWavetables.find((wavetable) => wavetableSaveKey(wavetable) === referenceKey);
    const choice = await requestWavetableResolution(nextPreset, computerWavetable);
    if (!choice) {
      setSyncStatus("Save canceled");
      return null;
    }
    if (choice.kind === "alternate") {
      return {
        ...clonePreset(nextPreset),
        wavetableName: choice.wavetable.name,
        wavetableFolderPath: choice.wavetable.folderPath
      };
    }
    if (!computerWavetable?.samples) {
      setSyncStatus(`Cannot copy ${reference.name} to HexBoard: matching sample data is not loaded`);
      return null;
    }
    const uploaded = await uploadWavetableToHexBoard(computerWavetable, "Copied");
    return uploaded
      ? {
          ...clonePreset(nextPreset),
          wavetableName: uploaded.name,
          wavetableFolderPath: uploaded.folderPath
        }
      : null;
  }

  async function uploadToHexBoard(
    nextPreset = preset,
    prefix = "Saved",
    options: { confirmOverwrite?: boolean; refresh?: boolean; updateEditor?: boolean } = {}
  ): Promise<boolean> {
    if (!connected) { setSyncStatus("Connect HexBoard to save this sound"); return false; }
    const resolvedPreset = await ensurePresetWavetableOnHexBoard(nextPreset);
    if (!resolvedPreset) {
      return false;
    }
    const decision = preparePresetForLibrarySave(
      resolvedPreset,
      hexboardPresets,
      "HexBoard Library",
      true,
      options.confirmOverwrite ?? true
    );
    if (!decision) {
      setSyncStatus("Save canceled");
      return false;
    }
    const normalized = decision.preset;
    const capacityProblem = hexboardPresetCapacityProblem(hexboardPresets, [normalized]);
    if (capacityProblem) {
      setSyncStatus(capacityProblem);
      return false;
    }
    try {
      const encodedPreset = encodeEditablePreset(normalized);
      // A sampler sound already on the board keeps its instrument; any other
      // sampler sound goes with its instrument as one .hexsound.
      const samplerUpload = normalized.sampler && transport.connected
        && !(normalized.objectIdHex === nextPreset.objectIdHex
          && hexboardPresets.some((item) => item.objectIdHex === normalized.objectIdHex && item.sampler));
      let frames: number[][] = [];
      if (samplerUpload) {
        const instrument = await instrumentForPreset(nextPreset);
        await samplerClient.sendSound(encodeHexSound(encodedPreset.body, instrument), {
          progress: (sent, total) => setSyncStatus(`Copying ${normalized.name} · ${Math.round(sent / total * 100)}%`)
        });
      } else {
        frames = !transport.connected
          ? await client.sendSynthPresetSave(encodedPreset)
          : await client.sendSynthPresetSaveConfirmed(encodedPreset);
      }
      if (decision.replacedPreset && transport.connected) {
        await client.deleteSynthPresetsById([decision.replacedPreset.objectIdHex]);
      }
      setLastFrameCount(frames.length);
      setSavedDeviceContent(current => ({ ...current, [normalized.objectIdHex]: JSON.stringify(exportPreset(normalized)) }));
      if ((options.updateEditor ?? true) && sameContent(latestPreset.current, nextPreset)) {
        skipNextAutoSend.current = true;
        if (openedSource === "hexboard") {
          drafts.forget(draftKey);
          setDraftBase(clonePreset(normalized));
        }
        setPreset(clonePreset(normalized));
      }
      if (!transport.connected) {
        setHexboardPresets((current) => {
          const withoutReplaced = decision.replacedPreset
            ? removePreset(current, decision.replacedPreset.objectIdHex)
            : current;
          return upsertPreset(withoutReplaced, normalized);
        });
        setSyncStatus(`${decision.overwritten ? "Overwrote" : prefix} ${normalized.name} on HexBoard`);
      } else if (options.refresh ?? true) {
        await refreshHexBoardLibrary(`${decision.overwritten ? "Overwrote" : prefix} ${normalized.name} on HexBoard`);
      }
      return true;
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to save synth preset");
      return false;
    }
  }

  function confirmWavetableOverwrite(targetLabel: string, existing: EditableSynthWavetable): boolean {
    return window.confirm(`Overwrite "${existing.name}" in ${folderLabel(existing.folderPath)} on ${targetLabel}?`);
  }

  function prepareWavetableForLibrarySave(
    nextWavetable: EditableSynthWavetable,
    targetWavetables: EditableSynthWavetable[],
    targetLabel: string,
    keepDeviceHandle: boolean
  ): { wavetable: EditableSynthWavetable; overwritten: boolean } | null {
    const normalized = {
      ...cloneWavetable(nextWavetable),
      name: normalizedWavetableName(nextWavetable.name),
      folderPath: normalizeDisplayFolderPath(nextWavetable.folderPath)
    };
    const existing = findWavetableByFolderAndName(targetWavetables, normalized);
    if (existing) {
      if (!confirmWavetableOverwrite(targetLabel, existing)) {
        return null;
      }
      return {
        wavetable: {
          ...normalized,
          objectIdHex: existing.objectIdHex,
          deviceHandle: keepDeviceHandle ? existing.deviceHandle : undefined
        },
        overwritten: true
      };
    }

    return {
      wavetable: {
        ...normalized,
        deviceHandle: undefined
      },
      overwritten: false
    };
  }

  function saveWavetableToComputer(nextWavetable: EditableSynthWavetable, prefix = "Saved") {
    const decision = prepareWavetableForLibrarySave(nextWavetable, computerWavetables, "Browser Wavetables", false);
    if (!decision) {
      setSyncStatus("Save canceled");
      return;
    }
    const normalized = {
      ...decision.wavetable,
      deviceHandle: undefined
    };
    setComputerWavetables((current) => upsertWavetable(current, normalized));
    setCustomWavetableFolders((current) => Array.from(new Set([...current, normalized.folderPath])).sort());
    setSyncStatus(`${decision.overwritten ? "Overwrote" : prefix} ${normalized.name} in Browser Wavetables`);
  }

  async function uploadWavetableToHexBoard(nextWavetable: EditableSynthWavetable, prefix = "Saved"): Promise<EditableSynthWavetable | null> {
    if (!connected) { setSyncStatus("Wavetable saved in browser"); return null; }
    if (builtInWavetables.some((wavetable) => wavetableSaveKey(wavetable) === wavetableSaveKey(nextWavetable))) {
      setSyncStatus(`Cannot copy ${nextWavetable.name} to HexBoard: that name is reserved by a built-in wavetable`);
      return null;
    }
    const decision = prepareWavetableForLibrarySave(nextWavetable, hexboardWavetables, "HexBoard Wavetables", true);
    if (!decision) {
      setSyncStatus("Save canceled");
      return null;
    }
    const normalized = decision.wavetable;
    try {
      const encodedWavetable = encodeEditableWavetable(normalized);
      const frames = !transport.connected
        ? await client.sendSynthWavetableImport(encodedWavetable)
        : await client.sendSynthWavetableImportConfirmed(encodedWavetable);
      setLastFrameCount(frames.length);
      if (!transport.connected) {
        setHexboardWavetables((current) => upsertWavetable(current, normalized));
        setSyncStatus(`${decision.overwritten ? "Overwrote" : prefix} ${normalized.name} in HexBoard Wavetables with ${frames.length} frame${frames.length === 1 ? "" : "s"}`);
      } else {
        await refreshHexBoardWavetables(`${decision.overwritten ? "Overwrote" : prefix} ${normalized.name} in HexBoard Wavetables with ${frames.length} frame${frames.length === 1 ? "" : "s"}`);
      }
      return normalized;
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to save synth wavetable");
      return null;
    }
  }

  async function loadHexBoardWavetableSamples(nextWavetable: EditableSynthWavetable): Promise<EditableSynthWavetable> {
    if (nextWavetable.samples) {
      return nextWavetable;
    }
    if (!transport.connected || nextWavetable.deviceHandle === undefined) {
      return nextWavetable;
    }
    setSyncStatus(`Reading ${nextWavetable.name} sample data from HexBoard...`);
    const loaded = wavetableFromObjectBody(await client.readSynthWavetable(nextWavetable.deviceHandle), nextWavetable.deviceHandle);
    setHexboardWavetables((current) => upsertWavetable(current, loaded));
    return loaded;
  }

  async function downloadWavetableFromHexBoard(nextWavetable: EditableSynthWavetable) {
    try {
      const loaded = await loadHexBoardWavetableSamples(nextWavetable);
      if (!loaded.samples) {
        setSyncStatus(`${loaded.name} does not have sample data loaded to copy`);
        return;
      }
      saveWavetableToComputer(loaded, "Copied");
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to copy HexBoard wavetable to Browser Library");
    }
  }

  async function copyPreviewWavetableFromHexBoard() {
    if (!requiredHexBoardWavetable || copyingPreviewWavetable) return;
    setCopyingPreviewWavetable(true);
    try {
      await downloadWavetableFromHexBoard(requiredHexBoardWavetable);
    } finally {
      setCopyingPreviewWavetable(false);
    }
  }

  function useWavetableAsPresetSource(nextWavetable: EditableSynthWavetable) {
    setLibraryOpen(false);
    void selectPresetWavetable(wavetableOptionValue(nextWavetable.folderPath, nextWavetable.name));
  }

  function eraseWavetable(space: LibrarySpace, erasedWavetable: EditableSynthWavetable) {
    if (space === "computer") {
      setComputerWavetables((current) => removeWavetable(current, erasedWavetable.objectIdHex));
      setSyncStatus(`Erased ${erasedWavetable.name} from Browser Wavetables`);
      return;
    }

    if (!transport.connected || erasedWavetable.deviceHandle === undefined) {
      setHexboardWavetables((current) => removeWavetable(current, erasedWavetable.objectIdHex));
      setSyncStatus(`Erased ${erasedWavetable.name} from HexBoard Wavetables`);
      return;
    }

    void client.deleteSynthWavetable(erasedWavetable.deviceHandle)
      .then(() => refreshHexBoardWavetables(`Erased ${erasedWavetable.name} from HexBoard Wavetables`))
      .catch((error) => setSyncStatus(error instanceof Error ? error.message : "Failed to erase HexBoard wavetable"));
  }

  async function editWavetable(space: LibrarySpace, editedWavetable: EditableSynthWavetable) {
    const name = window.prompt("Wavetable name", editedWavetable.name);
    if (name === null) {
      setSyncStatus("Edit canceled");
      return;
    }
    const folderPath = window.prompt("Wavetable folder", editedWavetable.folderPath);
    if (folderPath === null) {
      setSyncStatus("Edit canceled");
      return;
    }
    const renamed = {
      ...cloneWavetable(editedWavetable),
      name: normalizedWavetableName(name),
      folderPath: normalizeDisplayFolderPath(folderPath)
    };

    if (space === "computer") {
      const duplicate = computerWavetables.find((candidate) =>
        candidate.objectIdHex !== renamed.objectIdHex && wavetableSaveKey(candidate) === wavetableSaveKey(renamed)
      );
      if (duplicate && !confirmWavetableOverwrite("Browser Wavetables", duplicate)) {
        setSyncStatus("Edit canceled");
        return;
      }
      setComputerWavetables((current) => {
        const withoutDuplicate = duplicate ? removeWavetable(current, duplicate.objectIdHex) : current;
        return upsertWavetable(withoutDuplicate, renamed);
      });
      setCustomWavetableFolders((current) => Array.from(new Set([...current, renamed.folderPath])).sort());
      setSyncStatus(`Updated ${renamed.name} in Browser Wavetables`);
      return;
    }

    if (renamed.deviceHandle === undefined) {
      setHexboardWavetables((current) => upsertWavetable(current, renamed));
      setSyncStatus(`Updated ${renamed.name} in HexBoard Wavetables`);
      return;
    }

    const duplicate = hexboardWavetables.find((candidate) =>
      candidate.objectIdHex !== renamed.objectIdHex && wavetableSaveKey(candidate) === wavetableSaveKey(renamed)
    );
    if (duplicate) {
      setSyncStatus(`Cannot rename: ${renamed.name} already exists on HexBoard`);
      return;
    }

    try {
      const frames = await client.sendSynthWavetableMetadataUpdate(encodeEditableWavetableMetadata(renamed), renamed.deviceHandle);
      setLastFrameCount(frames.length);
      await refreshHexBoardWavetables(`Updated ${renamed.name} in HexBoard Wavetables with ${frames.length} frame${frames.length === 1 ? "" : "s"}`);
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to update HexBoard wavetable");
    }
  }

  /** Forgets the original of a sampler sound deleted from the HexBoard, unless this browser's library still has the sound. */
  function forgetOriginal(deleted: EditableSynthPreset) {
    if (deleted.sampler && !computerPresets.some((candidate) => candidate.objectIdHex === deleted.objectIdHex)) void sourceStore.remove(deleted.objectIdHex);
  }

  function downloadFromHexBoard(nextPreset: EditableSynthPreset) {
    void saveToComputer(nextPreset, "Copied");
  }

  function erasePreset(space: LibrarySpace, erasedPreset: EditableSynthPreset) {
    const libraryLabel = space === "computer" ? "Browser Library" : "HexBoard Library";
    if (!window.confirm(
      `Delete “${erasedPreset.name}” from ${folderLabel(erasedPreset.folderPath)} in ${libraryLabel}? This cannot be undone.`
    )) {
      setSyncStatus("Delete canceled");
      return;
    }
    if (space === "computer") {
      setComputerPresets((current) => removePreset(current, erasedPreset.objectIdHex));
      if (erasedPreset.sampler) void deleteBrowserInstrument(erasedPreset.objectIdHex);
      setSyncStatus(`Deleted ${erasedPreset.name} from Browser Library`);
      return;
    }

    if (!transport.connected || erasedPreset.deviceHandle === undefined) {
      setHexboardPresets((current) => removePreset(current, erasedPreset.objectIdHex));
      setSyncStatus(`Deleted ${erasedPreset.name} from HexBoard Library`);
      return;
    }

    void client.deleteSynthPresetsById([erasedPreset.objectIdHex])
      .then(() => {
        forgetOriginal(erasedPreset);
        return refreshHexBoardLibrary(`Deleted ${erasedPreset.name} from HexBoard Library`);
      })
      .catch((error) => setSyncStatus(error instanceof Error ? error.message : "Failed to delete HexBoard preset"));
  }

  async function downloadPresetFile(nextPreset: EditableSynthPreset) {
    if (blockedByFailedRead(nextPreset)) return;
    if (nextPreset.sampler) {
      try {
        const sound = encodeHexSound(encodeEditablePreset(nextPreset).body, await instrumentForPreset(nextPreset));
        downloadBytes(sound, `${safeFileName(nextPreset.name)}${HEXSOUND_EXTENSION}`);
        setSyncStatus(`Exported ${nextPreset.name} with its samples as a sound file`);
      } catch (error) {
        setSyncStatus(error instanceof Error ? error.message : "Failed to export the sound");
      }
      return;
    }
    const blob = new Blob(
      [
        JSON.stringify(
          {
            format: presetFileFormat,
            preset: exportPreset(nextPreset)
          },
          null,
          2
        )
      ],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeFileName(`${nextPreset.folderPath}-${nextPreset.name}`)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setSyncStatus(`Exported ${nextPreset.name} as a preset file`);
  }

  async function downloadPresetLibraryFile(presetsToExport: EditableSynthPreset[]) {
    if (blockedByFailedRead(...presetsToExport)) return;
    let presets: Record<string, unknown>[];
    try {
      // Sampler sounds carry their instrument so the file is complete.
      presets = await Promise.all(presetsToExport.map(async (item) => item.sampler
        ? { ...exportPreset(item), instrumentBase64: bytesToBase64(await instrumentForPreset(item)) }
        : exportPreset(item)));
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to export the sounds");
      return;
    }
    const blob = new Blob(
      [JSON.stringify({
        format: presetLibraryFileFormat,
        presets
      }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hexboard-presets-${presetsToExport.length}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setSyncStatus(`Exported ${presetsToExport.length} presets as one library file`);
  }

  function selectedPresets(space: LibrarySpace): EditableSynthPreset[] {
    const selected = new Set(selectedPresetIds[space]);
    const source = space === "computer" ? computerPresets : hexboardPresets;
    return source.filter((candidate) => selected.has(candidate.objectIdHex));
  }

  function setPresetSelected(space: LibrarySpace, objectIdHex: string, selected: boolean) {
    setSelectedPresetIds((current) => {
      const ids = new Set(current[space]);
      if (selected) ids.add(objectIdHex);
      else ids.delete(objectIdHex);
      return { ...current, [space]: [...ids] };
    });
  }

  function selectVisiblePresets(space: LibrarySpace, objectIds: string[], selected: boolean) {
    setSelectedPresetIds((current) => {
      const ids = new Set(current[space]);
      for (const objectIdHex of objectIds) {
        if (selected) ids.add(objectIdHex);
        else ids.delete(objectIdHex);
      }
      return { ...current, [space]: [...ids] };
    });
  }

  function clearPresetSelection(space: LibrarySpace) {
    setSelectedPresetIds((current) => ({ ...current, [space]: [] }));
  }

  function confirmPresetBatchConflicts(action: string, conflicts: EditableSynthPreset[]): boolean {
    if (conflicts.length === 0) return true;
    const preview = conflicts.slice(0, 6)
      .map((conflict) => `• ${folderLabel(conflict.folderPath)} / ${conflict.name}`)
      .join("\n");
    const remainder = conflicts.length > 6 ? `\n• …and ${conflicts.length - 6} more` : "";
    return window.confirm(
      `${action} will overwrite ${conflicts.length} existing preset${conflicts.length === 1 ? "" : "s"}:\n\n${preview}${remainder}`
      + "\n\nExisting destination presets are permanently deleted only after their replacements save successfully. Continue?"
    );
  }

  async function transferSelectedPresets(space: LibrarySpace) {
    const sources = selectedPresets(space);
    if (sources.length === 0 || blockedByFailedRead(...sources)) return;
    if (space === "hexboard") {
      const merged = mergePresetBatch(computerPresets, sources);
      if (!confirmPresetBatchConflicts("Copying these presets to Browser Library", merged.conflicts)) {
        setSyncStatus("Bulk copy canceled");
        return;
      }
      try {
        for (const [index, source] of sources.entries()) {
          if (!source.sampler) continue;
          setSyncStatus(`Copying the samples of ${source.name}...`);
          await writeBrowserInstrument(merged.ids[index], await instrumentForPreset(source));
        }
      } catch (error) {
        setSyncStatus(`Nothing copied. ${error instanceof Error ? error.message : "Failed to copy the samples"}`);
        return;
      }
      setComputerPresets(merged.presets);
      setCustomFolders((current) => Array.from(new Set([
        ...current,
        ...sources.map((source) => source.folderPath)
      ])).sort(compareFolderPaths));
      clearPresetSelection(space);
      setSyncStatus(`Copied ${sources.length} presets to Browser Library`);
      return;
    }

    const conflicts = Array.from(new Map(sources.flatMap((source) => {
      const conflict = hexboardPresets.find((candidate) =>
        candidate.objectIdHex !== source.objectIdHex && presetSaveKey(candidate) === presetSaveKey(source)
      );
      return conflict ? [[conflict.objectIdHex, conflict] as const] : [];
    })).values());
    if (!confirmPresetBatchConflicts("Copying these presets to HexBoard", conflicts)) {
      setSyncStatus("Bulk copy canceled");
      return;
    }
    // A same-named preset is replaced in place, keeping its object id.
    const planned = sources.map((source) => {
      if (hexboardPresets.some((candidate) => candidate.objectIdHex === source.objectIdHex)) return source;
      const sameName = hexboardPresets.find((candidate) => presetSaveKey(candidate) === presetSaveKey(source));
      return sameName ? { ...source, objectIdHex: sameName.objectIdHex } : source;
    });
    const capacityProblem = hexboardPresetCapacityProblem(hexboardPresets, planned);
    if (capacityProblem) {
      setSyncStatus(`Nothing copied. ${capacityProblem}`);
      return;
    }

    setBulkPresetBusy(true);
    let completed = 0;
    try {
      for (const source of sources) {
        setSyncStatus(`Copying preset ${completed + 1}/${sources.length}: ${source.name}`);
        const saved = await uploadToHexBoard(source, "Copied", {
          confirmOverwrite: false,
          refresh: false,
          updateEditor: false
        });
        if (!saved) break;
        completed += 1;
      }
      if (transport.connected) {
        await refreshHexBoardLibrary(`Copied ${completed}/${sources.length} selected presets to HexBoard`);
      }
      if (completed === sources.length) clearPresetSelection(space);
    } finally {
      setBulkPresetBusy(false);
    }
  }

  /** Deletes the selected sounds; the player confirmed them by name. */
  async function deleteSelectedPresets(space: LibrarySpace) {
    const sources = selectedPresets(space);
    if (sources.length === 0) return;
    const ids = new Set(sources.map((source) => source.objectIdHex));
    const what = sources.length === 1 ? sources[0].name : `${sources.length} sounds`;
    if (space === "computer") {
      setComputerPresets((current) => current.filter((candidate) => !ids.has(candidate.objectIdHex)));
      for (const source of sources) if (source.sampler) void deleteBrowserInstrument(source.objectIdHex);
      clearPresetSelection(space);
      setSyncStatus(`Deleted ${what} from Browser Library`);
      return;
    }
    if (!transport.connected) {
      setHexboardPresets((current) => current.filter((candidate) => !ids.has(candidate.objectIdHex)));
      clearPresetSelection(space);
      setSyncStatus(`Deleted ${what} from HexBoard Library`);
      return;
    }
    setBulkPresetBusy(true);
    let deleted = 0;
    try {
      setSyncStatus(`Deleting ${what}...`);
      await client.deleteSynthPresetsById([...ids], (objectIdHex) => {
        forgetOriginal(sources.find((source) => source.objectIdHex === objectIdHex)!);
        deleted += 1;
        setSyncStatus(`Deleted ${deleted} of ${sources.length}`);
      });
      clearPresetSelection(space);
      await refreshHexBoardLibrary(`Deleted ${what} from HexBoard Library`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Failed to delete HexBoard sounds";
      if (deleted) await refreshHexBoardLibrary(`Deleted ${deleted} of ${sources.length}. ${reason}`);
      else setSyncStatus(reason);
    } finally {
      setBulkPresetBusy(false);
    }
  }

  function exportSelectedPresets(space: LibrarySpace) {
    const sources = selectedPresets(space);
    if (sources.length > 0) void downloadPresetLibraryFile(sources);
  }

  async function downloadWavetableFile(nextWavetable: EditableSynthWavetable) {
    let exportWavetable = nextWavetable;
    try {
      exportWavetable = await loadHexBoardWavetableSamples(nextWavetable);
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to read HexBoard wavetable for export");
      return;
    }
    if (!exportWavetable.samples) {
      setSyncStatus(`${exportWavetable.name} does not have sample data loaded for export`);
      return;
    }
    const wavBytes = encodeHexBoardWavetableWav(exportWavetable.samples);
    const wavBuffer = wavBytes.buffer.slice(wavBytes.byteOffset, wavBytes.byteOffset + wavBytes.byteLength) as ArrayBuffer;
    const blob = new Blob([wavBuffer], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeFileName(`${exportWavetable.folderPath}-${exportWavetable.name}`)}.hexwav`;
    link.click();
    URL.revokeObjectURL(url);
    setSyncStatus(`Exported ${exportWavetable.name} as a HexBoard wavetable file`);
  }

  async function importPresetFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    if (files.length === 0) {
      return;
    }

    try {
      const instruments: (Uint8Array | undefined)[] = [];
      const imported = (await Promise.all(files.map(async (file) => {
        if (file.name.toLowerCase().endsWith(HEXSOUND_EXTENSION)) {
          const sound = decodeHexSound(new Uint8Array(await file.arrayBuffer()));
          return [{ preset: { ...presetFromObjectBody(sound.presetBody), deviceHandle: undefined }, instrument: sound.instrument }];
        }
        const document: unknown = JSON.parse(await file.text());
        const rows = isRecord(document) && Array.isArray(document.presets) ? document.presets : [isRecord(document) && isRecord(document.preset) ? document.preset : document];
        return presetsFromUnknown(document).map((preset, index) => {
          const row = rows[index];
          const encoded = isRecord(row) && typeof row.instrumentBase64 === "string" ? row.instrumentBase64 : "";
          return { preset, instrument: preset.sampler && encoded ? base64ToBytes(encoded) : undefined };
        });
      }))).flat();
      for (const item of imported) instruments.push(item.instrument);
      const merged = mergePresetBatch(computerPresets, imported.map((item) => item.preset));
      if (!confirmPresetBatchConflicts("Importing these files", merged.conflicts)) {
        setSyncStatus("Import canceled");
        return;
      }
      for (const [index, instrument] of instruments.entries()) {
        if (instrument) await writeBrowserInstrument(merged.ids[index], instrument);
      }
      setComputerPresets(merged.presets);
      setCustomFolders((current) => Array.from(new Set([
        ...current,
        ...imported.map((item) => item.preset.folderPath)
      ])).sort(compareFolderPaths));
      skipNextAutoSend.current = true;
      setPreset(clonePreset(merged.presets.find((item) => item.objectIdHex === merged.ids.at(-1)) ?? defaultPreset));
      setOpenedSource("computer");
      setSyncStatus(`Imported ${imported.length} preset${imported.length === 1 ? "" : "s"} into Browser Library`);
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to import preset file");
    } finally {
      input.value = "";
    }
  }

  async function importWavetableFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    try {
      const importFormat = file.name.toLowerCase().endsWith(".hexwav") ? "hexboard" : wavetableImportFormat;
      const source: WavetableImportSource = {
        fileName: file.name,
        format: importFormat,
        bytes: new Uint8Array(await file.arrayBuffer())
      };
      setWavetableImportSource(source);
      setWavetablePreviewFrame(0);
      setWavetablePreviewMipLevel(0);
      setSyncStatus(`Previewing ${file.name}`);
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to import wavetable");
    } finally {
      input.value = "";
    }
  }

  async function importRenderedWavetablePreview() {
    if (!renderedWavetableImport?.samples) {
      setSyncStatus(renderedWavetableImport?.error ?? "Choose a wavetable file before importing");
      return;
    }
    try {
      await finalizeWavetableImport(renderedWavetableImport.source.fileName, renderedWavetableImport.samples);
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : "Failed to import wavetable");
    }
  }

  async function finalizeWavetableImport(fileName: string, samples: Uint8Array) {
    const sampleCrc = crc32(samples);
    const wavetableName = normalizedWavetableName(wavetableImportName || fileName.replace(/\.[^.]+$/, ""));
    const folderPath = normalizeDisplayFolderPath(wavetableImportFolder || defaultUserWavetableFolder);
    const wavetable: EditableSynthWavetable = {
      objectIdHex: objectIdToHex(deterministicObjectId(`synth-wavetable:${folderPath}:${wavetableName}:${sampleCrc.toString(16)}`)),
      name: wavetableName,
      folderPath,
      samples,
      sampleCrc
    };
    const computerDecision = prepareWavetableForLibrarySave(wavetable, computerWavetables, "Browser Wavetables", false);
    if (!computerDecision) {
      setSyncStatus("Import canceled");
      return;
    }
    setComputerWavetables((current) => upsertWavetable(current, computerDecision.wavetable));
    setCustomWavetableFolders((current) => Array.from(new Set([...current, folderPath])).sort());
    skipNextAutoSend.current = true;
    setEditorHydrated(true);
    setPreset((current) => ({
      ...current,
      wavetableName,
      wavetableFolderPath: folderPath,
      sampler: undefined,
      app: undefined,
      values: {
        ...current.values,
        Waveform: 27,
        SynthWavetablePosition: 0
      }
    }));
    closeWavetableImportDialog();
    await uploadWavetableToHexBoard(computerDecision.wavetable, "Imported");
  }

  function closeWavetableImportDialog() {
    setWavetableImportName("");
    setWavetableImportDialogOpen(false);
    setWavetableImportSource(null);
    setWavetablePreviewFrame(0);
    setWavetablePreviewMipLevel(0);
  }

  async function loadCurrentHexBoardPatch(isCancelled: () => boolean = () => false) {
    if (!transport.connected) {
      return false;
    }
    if (transport instanceof WebMidiTransport && !transport.hasInput) {
      setSyncStatus("Connect HexBoard from the top bar before loading the current patch.");
      return false;
    }

    try {
      setSyncStatus("Loading current HexBoard patch...");
      const currentPreset = {
        ...presetFromObjectBody(await client.readCurrentSynthPreset()),
        deviceHandle: undefined
      };
      if (isCancelled() || !sameContent(latestPreset.current, preset)) {
        return false;
      }
      skipNextAutoSend.current = true;
      setDraftBase(clonePreset(currentPreset));
      setPreset(clonePreset(currentPreset));
      setOpenedSource("hexboard");
      setEditorHydrated(true);
      setSyncStatus(`Loaded current HexBoard patch into editor as ${currentPreset.name}`);
      return true;
    } catch (error) {
      if (!isCancelled()) {
        setSyncStatus(error instanceof Error ? error.message : "Failed to load current HexBoard patch");
      }
      return false;
    }
  }

  async function refreshHexBoardLibrary(successStatus = "Refreshed HexBoard Library"): Promise<EditableSynthPreset[] | undefined> {
    if (!transport.connected) {
      setSyncStatus("Connect to see your saved sounds");
      return;
    }
    if (transport instanceof WebMidiTransport && !transport.hasInput) {
      setSyncStatus("Connect HexBoard from the top bar before refreshing device presets.");
      return;
    }

    try {
      setSyncStatus("Requesting HexBoard Library...");
      const records = await client.listSynthPresets();
      setSyncStatus(`Found ${records.length} HexBoard preset record${records.length === 1 ? "" : "s"}; reading preset data...`);
      const presets: EditableSynthPreset[] = [];
      const readErrors: string[] = [];
      for (const record of records) {
        try {
          presets.push(presetFromObjectBody(await client.readSynthPreset(record.handle), record.handle));
        } catch (error) {
          presets.push(presetFromObjectListRecord(record));
          readErrors.push(`${record.name || `handle ${record.handle}`}: ${error instanceof Error ? error.message : "read failed"}`);
        }
      }
      setHexboardPresets(presets.sort(comparePresets));
      if (readErrors.length > 0) {
        setSyncStatus(`${successStatus}: listed ${presets.length} preset${presets.length === 1 ? "" : "s"}, but ${readErrors.length} full read${readErrors.length === 1 ? "" : "s"} failed. ${readErrors[0]}`);
      } else {
        setSyncStatus(`${successStatus}: ${presets.length} preset${presets.length === 1 ? "" : "s"}`);
      }
      return presets;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to refresh HexBoard Library";
      setSyncStatus(
        message.includes("Timed out")
          ? `${message}. Use Connect HexBoard in the top bar so the browser can receive HexBoard SysEx replies.`
          : message
      );
    }
  }

  async function refreshHexBoardWavetables(successStatus = "Refreshed HexBoard Wavetables") {
    if (!transport.connected) {
      setSyncStatus("Connect to see your wavetables");
      return;
    }
    if (transport instanceof WebMidiTransport && !transport.hasInput) {
      setSyncStatus("Connect HexBoard from the top bar before refreshing device wavetables.");
      return;
    }

    try {
      setSyncStatus("Requesting HexBoard Wavetables...");
      const records = await client.listSynthWavetables();
      const wavetables = records.map(wavetableFromObjectListRecord);
      setHexboardWavetables(wavetables.sort(compareWavetables));
      setSyncStatus(`${successStatus}: ${wavetables.length} wavetable${wavetables.length === 1 ? "" : "s"} listed; sample data will transfer only on Copy to Browser or Export`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to refresh HexBoard Wavetables";
      setSyncStatus(
        message.includes("Timed out")
          ? `${message}. Use Connect HexBoard in the top bar so the browser can receive HexBoard SysEx replies.`
          : message
      );
    }
  }

  function startDrag(space: LibrarySpace, objectIdHex: string, event: DragEvent<HTMLLIElement>) {
    setDraggedPreset({ space, objectIdHex });
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData("text/plain", `${space}:${objectIdHex}`);
  }

  function allowDrop(event: DragEvent<HTMLElement>) {
    if (!draggedPreset) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = draggedPreset.space === "hexboard" ? "copy" : "move";
  }

  function dropPreset(targetSpace: LibrarySpace, folderPath?: string) {
    if (!draggedPreset) {
      return;
    }

    const sourcePreset = findPreset(draggedPreset);
    setDraggedPreset(null);
    if (!sourcePreset) {
      return;
    }

    const nextPreset = {
      ...clonePreset(sourcePreset),
      folderPath: folderPath ?? sourcePreset.folderPath
    };

    if (targetSpace === draggedPreset.space) {
      if (normalizeDisplayFolderPath(nextPreset.folderPath) === normalizeDisplayFolderPath(sourcePreset.folderPath)) {
        return;
      }
      setPresetOrganizationRequest({
        space: targetSpace,
        preset: clonePreset(sourcePreset),
        initialFolderPath: nextPreset.folderPath
      });
      return;
    }

    if (targetSpace === "computer") {
      void saveToComputer(nextPreset, "Copied");
      return;
    }

    void uploadToHexBoard(nextPreset, "Copied");
  }

  const wavetableResolutionModal = wavetableResolutionRequest ? (
          <div className="modalOverlay" role="presentation" onMouseDown={() => closeWavetableResolution(null)}>
            <div
              className="modalPanel stack"
              role="dialog"
              aria-modal="true"
              aria-labelledby="wavetableResolutionTitle"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <h3 id="wavetableResolutionTitle">Missing Wavetable</h3>
              <p>
                “{wavetableResolutionRequest.presetName}” requires “{wavetableResolutionRequest.requiredName}”,
                which is not currently on this HexBoard.
              </p>
              <button
                className="primary"
                disabled={!wavetableResolutionRequest.matchingComputerWavetable?.samples}
                type="button"
                onClick={() => closeWavetableResolution({ kind: "upload" })}
              >
                Copy “{wavetableResolutionRequest.requiredName}” to HexBoard
              </button>
              {!wavetableResolutionRequest.matchingComputerWavetable?.samples ? (
                <span className="muted">No matching wavetable with loaded sample data is available in Browser Wavetables.</span>
              ) : null}
              <label className="field">
                <span>Use an alternate wavetable</span>
                <select
                  value={wavetableResolutionAlternate}
                  onChange={(event) => setWavetableResolutionAlternate(event.target.value)}
                >
                  {[...builtInWavetables, ...hexboardWavetables].map((wavetable) => (
                    <option key={`${wavetable.folderPath}-${wavetable.name}`} value={wavetable.name}>
                      {wavetable.name} — {folderLabel(wavetable.folderPath)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <button
                  type="button"
                  onClick={() => {
                    const alternate = [...builtInWavetables, ...hexboardWavetables]
                      .find((wavetable) => wavetable.name === wavetableResolutionAlternate);
                    if (alternate) {
                      closeWavetableResolution({ kind: "alternate", wavetable: alternate });
                    }
                  }}
                >
                  Use Alternate
                </button>
                <button type="button" onClick={() => closeWavetableResolution(null)}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        ) : null;

  return (
    <section className="workspace synthEditor wavetable-identity">
      <input ref={fileInputRef} className="hiddenFileInput" type="file" accept={`application/json,.json,${HEXSOUND_EXTENSION}`} multiple onChange={(event) => void importPresetFile(event)} />
      <input ref={wavetableFileInputRef} className="hiddenFileInput" type="file" accept="audio/wav,audio/wave,.wav,.hexwav" onChange={(event) => void importWavetableFile(event)} />

      <EditorBar
        itemLabel="Sound"
        library={{ open: libraryOpen, onOpen: () => setLibraryOpen(true) }}
        browse={onNewSamplerSound ? <button type="button" title="Make a sound from a SoundFont or recordings" onClick={onNewSamplerSound}>New sampler sound</button> : undefined}
        identity={<>
          <EditorBarField label="Name" grow>
            <input value={preset.name} maxLength={HEXBOARD_PRESET_NAME_MAX_BYTES} onChange={(event) => updatePresetName(event.target.value)} />
          </EditorBarField>
          <EditorBarField label="Folder">
            <select ref={presetFolderSelectRef} value={creatingPresetFolder ? "new" : `folder:${preset.folderPath}`} onChange={(event) => selectPresetFolder(event.target.value)}>
              {allFolders.map((folder) => <option key={folder} value={`folder:${folder}`}>{folderLabel(folder)}</option>)}
              <option value="new">New folder…</option>
            </select>
          </EditorBarField>
          <EditorBarFavorite on={preset.favorite} onToggle={() => updatePresetMetadata((current) => ({ ...current, favorite: !current.favorite }))} />
        </>}
        status={<>
          <SaveState browser={browserSaved ? "saved" : "draft"} device={connected ? deviceSaved ? "saved" : "unsaved" : "offline"} error={drafts.error || libraryStorageError || undefined} />
          {Object.entries(drafts.entries).some(([key, entry]) => key !== draftKey && !sameContent(entry.value, entry.base)) ? (
            <details className="overflowMenu editorBarDrafts">
              <summary>Other drafts</summary>
              <div>
                {Object.entries(drafts.entries).filter(([key, entry]) => key !== draftKey && !sameContent(entry.value, entry.base)).map(([key, entry]) => (
                  <button type="button" key={key} onClick={() => openPreset(key.startsWith("hexboard:") ? "hexboard" : "computer", entry.value)}>{entry.value.name}</button>
                ))}
              </div>
            </details>
          ) : null}
          <span role="status">{syncStatus !== "Ready" ? syncStatus : ""}</span>
        </>}
        tools={connected ? <>
          <label className="checkField">
            <input checked={autoSend} type="checkbox" onChange={(event) => { setAutoSend(event.target.checked); if (event.target.checked) void sendPreview(); }} />
            <span>Live preview</span>
          </label>
          <button type="button" onClick={() => void sendPreview("Sent")}>Preview on HexBoard</button>
        </> : null}
        saveBrowser={{ onClick: () => void saveToComputer(), disabled: browserSaved, title: browserSaved ? "No changes to save" : undefined }}
        saveHexBoard={{ onClick: () => void uploadToHexBoard(preset, "Saved"), disabled: !connected, title: connected ? undefined : "Connect a HexBoard to save on it" }}
        menu={<>
          <button type="button" onClick={() => void downloadPresetFile(preset)}>Export file</button>
          <button disabled={!connected} type="button" onClick={() => void loadCurrentHexBoardPatch()}>Load current HexBoard sound</button>
          <button disabled={!hasDraft} type="button" onClick={discardPresetDraft}>Discard draft</button>
        </>}
      />
      {creatingPresetFolder ? (
        <NewFolderForm
          onCancel={() => { setCreatingPresetFolder(false); presetFolderSelectRef.current?.focus(); }}
          onCreate={(name) => {
            const folder = createPresetFolder(name);
            if (folder === null) return false;
            updatePresetMetadata((current) => ({ ...current, folderPath: folder }));
            return true;
          }}
        />
      ) : null}

      {libraryOpen ? (
        <LibraryDialog
          title="Sound library"
          eyebrow="HexBoard Classic"
          identity="wavetable-identity"
          onClose={() => setLibraryOpen(false)}
          tabs={<LibraryTabs label="Sound library sections" value={libraryKind} options={[{ value: "presets", label: "Sounds" }, { value: "wavetables", label: "Wavetables" }]} onChange={setLibraryKind} />}
          actions={libraryKind === "presets" ? <>
            <button className="primary" type="button" onClick={() => { newPreset(); setLibraryOpen(false); }}>{onNewSamplerSound ? "New wavetable sound" : "New sound"}</button>
            {onNewSamplerSound ? <button type="button" onClick={onNewSamplerSound}>New sampler sound</button> : null}
            <button type="button" onClick={() => fileInputRef.current?.click()}>Import files</button>
            <FolderControls
              folderLabel={folderLabel}
              folders={customFolders.filter((folder) => folder !== rootFolderPath)}
              itemCount={(folder) => computerPresets.filter((candidate) => candidate.folderPath === folder).length}
              itemLabel="preset"
              newFolder={newFolder}
              onCreate={addFolder}
              onDelete={deletePresetFolder}
              onNewFolderChange={setNewFolder}
            />
          </> : <>
            <button type="button" onClick={() => setWavetableImportDialogOpen(true)}>Import wavetable</button>
            <FolderControls
              folderLabel={folderLabel}
              folders={customWavetableFolders.filter((folder) => folder !== rootFolderPath && folder !== builtInWavetableFolder)}
              itemCount={(folder) => computerWavetables.filter((candidate) => candidate.folderPath === folder).length}
              itemLabel="wavetable"
              newFolder={newWavetableFolder}
              onCreate={addWavetableFolder}
              onDelete={deleteWavetableFolder}
              onNewFolderChange={setNewWavetableFolder}
            />
          </>}
          hint={libraryKind === "presets" ? "Click a sound to load it. The library stays open so you can audition. Drag a sound across to copy it." : "Click a wavetable to use it in the current sound."}
          status={syncStatus === "Ready" ? undefined : syncStatus}
          overlays={<>
            {presetOrganizationRequest ? (
          <OrganizeLibraryItemDialog
            itemLabel="preset"
            libraryLabel={presetOrganizationRequest.space === "computer" ? "Browser Library" : "HexBoard Library"}
            name={presetOrganizationRequest.preset.name}
            folderPath={presetOrganizationRequest.preset.folderPath}
            initialFolderPath={presetOrganizationRequest.initialFolderPath}
            folders={presetOrganizationRequest.space === "computer" ? computerPresetFolders : hexboardPresetFolders}
            maxNameLength={HEXBOARD_PRESET_NAME_MAX_BYTES}
            maxFolderLength={deviceFolderMaxBytes}
            normalizeName={normalizedPresetName}
            normalizeFolderPath={normalizeDisplayFolderPath}
            folderLabel={folderLabel}
            findConflict={(name, folderPath) => organizationConflictSummary(
              presetOrganizationRequest.space,
              presetOrganizationRequest.preset,
              name,
              folderPath
            )}
            onCancel={() => setPresetOrganizationRequest(null)}
            onSave={(name, folderPath) => organizePresetInPlace(presetOrganizationRequest, name, folderPath)}
          />
        ) : null}
            {wavetableResolutionModal}
            {wavetableImportDialogOpen ? (
        <div className="modalOverlay" role="presentation" onMouseDown={closeWavetableImportDialog}>
          <div className="modalPanel stack" role="dialog" aria-modal="true" aria-labelledby="wavetableImportTitle" onMouseDown={(event) => event.stopPropagation()}>
            <div className="row between">
              <h3 id="wavetableImportTitle">Import Wavetable</h3>
              <button type="button" onClick={closeWavetableImportDialog}>
                Close
              </button>
            </div>
            <div className="stack">
              <button className="primary" type="button" onClick={() => wavetableFileInputRef.current?.click()}>
                Choose File
              </button>
              <span className="muted">Files ending in .hexwav are parsed as HexBoard wavetables automatically.</span>
            </div>
            <div className="fieldGrid compact oneColumn">
              <label className="field">
                <span>File Type</span>
                <select
                  value={wavetableImportFormat}
                  onChange={(event) => {
                    setWavetableImportFormat(event.target.value as WavetableImportFormat);
                    setWavetableImportSource(null);
                    setWavetablePreviewFrame(0);
                    setWavetablePreviewMipLevel(0);
                  }}
                >
                  <option value="serum-vital">Serum/Vital wavetable</option>
                  <option value="hexboard">HexBoard wavetable</option>
                </select>
              </label>
              <label className="field">
                <span>WT Name</span>
                <input
                  placeholder="Use file name"
                  value={wavetableImportName}
                  onChange={(event) => setWavetableImportName(event.target.value)}
                />
              </label>
              <label className="field">
                <span>WT Folder</span>
                <select value={wavetableImportFolder} onChange={(event) => setWavetableImportFolder(event.target.value)}>
                  {allWavetableFolders
                    .filter((folder) => folder !== builtInWavetableFolder)
                    .map((folder) => (
                      <option key={folder} value={folder}>
                        {folderLabel(folder)}
                      </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Frame mapping</span>
                <select
                  disabled={wavetableImportControlsDisabled}
                  value={wavetableFrameReduction}
                  onChange={(event) => setWavetableFrameReduction(event.target.value as WavetableFrameReduction)}
                >
                  <option value="nearest">Nearest source frame</option>
                  <option value="interpolated">Interpolate source frames</option>
                </select>
              </label>
              <label className="field">
                <span>Normalization</span>
                <select
                  disabled={wavetableImportControlsDisabled}
                  value={wavetableNormalization}
                  onChange={(event) => setWavetableNormalization(event.target.value as WavetableNormalization)}
                >
                  <option value="per-frame">Per-frame</option>
                  <option value="whole-table">Whole-table</option>
                </select>
              </label>
              <div className="row">
                <label className="checkField">
                  <input
                    checked={wavetableSmooth}
                    disabled={wavetableImportControlsDisabled}
                    type="checkbox"
                    onChange={(event) => setWavetableSmooth(event.target.checked)}
                  />
                  <span>Smooth</span>
                </label>
                <label className="checkField">
                  <input
                    checked={wavetableDither}
                    disabled={wavetableImportControlsDisabled}
                    type="checkbox"
                    onChange={(event) => setWavetableDither(event.target.checked)}
                  />
                  <span>Dither</span>
                </label>
              </div>
            </div>
            <div className="wavetablePreviewPanel stack">
              {renderedWavetableImport ? (
                renderedWavetableImport.error ? (
                  <div className="status warn">{renderedWavetableImport.error}</div>
                ) : (
                  <>
                    <div className="row between">
                      <span className="muted">{renderedWavetableImport.source.fileName}</span>
                      <span className="muted">CRC {(renderedWavetableImport.sampleCrc ?? 0).toString(16).toUpperCase().padStart(8, "0")}</span>
                    </div>
                    <svg className="wavetablePreviewGraph" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Wavetable frame ${wavetablePreviewFrame + 1}`}>
                      <line x1="0" x2="100" y1="50" y2="50" />
                      <path d={wavetablePreviewPath} />
                    </svg>
                    <label className="field rangeField">
                      <span>Frame {wavetablePreviewFrame + 1} / {SYNTH_WAVETABLE_FRAME_COUNT}</span>
                      <input
                        max={SYNTH_WAVETABLE_FRAME_COUNT - 1}
                        min={0}
                        type="range"
                        value={wavetablePreviewFrame}
                        onChange={(event) => setWavetablePreviewFrame(Number(event.target.value))}
                      />
                    </label>
                    <label className="field rangeField">
                      <span>Mip {Math.min(wavetablePreviewMipLevel, renderedWavetableMipLevelCount - 1) + 1} / {renderedWavetableMipLevelCount} ({renderedWavetableMipSampleCount} samples, {renderedWavetableMipHarmonicLimit} harmonics)</span>
                      <input
                        disabled={renderedWavetableMipLevelCount <= 1}
                        max={Math.max(0, renderedWavetableMipLevelCount - 1)}
                        min={0}
                        type="range"
                        value={Math.min(wavetablePreviewMipLevel, renderedWavetableMipLevelCount - 1)}
                        onChange={(event) => setWavetablePreviewMipLevel(Number(event.target.value))}
                      />
                    </label>
                  </>
                )
              ) : (
                <div className="status">No wavetable file selected</div>
              )}
            </div>
            <button className="primary" disabled={!renderedWavetableImport?.samples} type="button" onClick={() => void importRenderedWavetablePreview()}>
              Import
            </button>
          </div>
        </div>
      ) : null}
          </>}
        >
          {libraryKind === "presets" ? <>
              <LibrarySpacePanel
                connected={connected}
                draftIds={Object.entries(drafts.entries).filter(([,entry]) => !sameContent(entry.value, entry.base)).map(([key]) => key)}
                title="Browser Library"
                subtitle="Saved in this browser"
                space="computer"
                presets={computerPresets}
                folders={computerPresetFolders}
                selectedFolder={folderFilters.computer}
                selectedIds={selectedPresetIds.computer}
                bulkBusy={bulkPresetBusy}
                draggedPreset={draggedPreset}
                onAllowDrop={allowDrop}
                onDrop={dropPreset}
                onFolderSelect={selectFolderFilter}
                onDragStart={startDrag}
                onDragEnd={() => setDraggedPreset(null)}
                onOpen={openPreset}
                onOrganize={(space, item) => setPresetOrganizationRequest({ space, preset: clonePreset(item) })}
                onSelectionChange={setPresetSelected}
                onSelectVisible={selectVisiblePresets}
                onClearSelection={clearPresetSelection}
                onBulkTransfer={(space) => void transferSelectedPresets(space)}
                onBulkExport={exportSelectedPresets}
                onBulkDelete={(space) => void deleteSelectedPresets(space)}
                onUpload={(item) => void uploadToHexBoard(item)}
                onDownload={downloadFromHexBoard}
                onExport={downloadPresetFile}
                onErase={erasePreset}
                onFavorite={togglePresetFavorite}
                activeId={openedSource === "computer" ? preset.objectIdHex : undefined}
              />
              <LibrarySpacePanel
                connected={connected}
                draftIds={Object.entries(drafts.entries).filter(([,entry]) => !sameContent(entry.value, entry.base)).map(([key]) => key)}
                title="HexBoard Library"
                onRefresh={() => void refreshHexBoardLibrary()}
                subtitle="Saved on your HexBoard"
                space="hexboard"
                presets={hexboardPresets}
                folders={hexboardPresetFolders}
                selectedFolder={folderFilters.hexboard}
                selectedIds={selectedPresetIds.hexboard}
                bulkBusy={bulkPresetBusy}
                draggedPreset={draggedPreset}
                onAllowDrop={allowDrop}
                onDrop={dropPreset}
                onFolderSelect={selectFolderFilter}
                onDragStart={startDrag}
                onDragEnd={() => setDraggedPreset(null)}
                onOpen={openPreset}
                onOrganize={(space, item) => setPresetOrganizationRequest({ space, preset: clonePreset(item) })}
                onSelectionChange={setPresetSelected}
                onSelectVisible={selectVisiblePresets}
                onClearSelection={clearPresetSelection}
                onBulkTransfer={(space) => void transferSelectedPresets(space)}
                onBulkExport={exportSelectedPresets}
                onBulkDelete={(space) => void deleteSelectedPresets(space)}
                onUpload={(item) => void uploadToHexBoard(item)}
                onDownload={downloadFromHexBoard}
                onExport={downloadPresetFile}
                onErase={erasePreset}
                onFavorite={togglePresetFavorite}
                activeId={openedSource === "hexboard" ? preset.objectIdHex : undefined}
              />
          </> : <>
              <WavetableLibraryPanel
                connected={connected}
                title="Browser Wavetables"
                subtitle="Saved in this browser"
                space="computer"
                wavetables={computerWavetables}
                folders={computerWavetableFolders}
                selectedFolder={wavetableFolderFilters.computer}
                onFolderSelect={selectWavetableFolderFilter}
                onUse={useWavetableAsPresetSource}
                onUpload={(item) => void uploadWavetableToHexBoard(item)}
                onDownload={(item) => void downloadWavetableFromHexBoard(item)}
                onExport={(item) => void downloadWavetableFile(item)}
                onEdit={(item) => void editWavetable("computer", item)}
                onErase={eraseWavetable}
              />
              <WavetableLibraryPanel
                connected={connected}
                title="HexBoard Wavetables"
                subtitle="Saved on your HexBoard"
                onRefresh={() => void refreshHexBoardWavetables()}
                space="hexboard"
                wavetables={hexboardWavetables}
                folders={hexboardWavetableFolders}
                selectedFolder={wavetableFolderFilters.hexboard}
                onFolderSelect={selectWavetableFolderFilter}
                onUse={useWavetableAsPresetSource}
                onUpload={(item) => void uploadWavetableToHexBoard(item)}
                onDownload={(item) => void downloadWavetableFromHexBoard(item)}
                onExport={(item) => void downloadWavetableFile(item)}
                onEdit={(item) => void editWavetable("hexboard", item)}
                onErase={eraseWavetable}
              />
          </>}
        </LibraryDialog>
      ) : wavetableResolutionModal}

      <div className="card physical-editor wavetable-editor stack synthMainPanel">
        <div className="editorBody">
        {preset.sampler ? <>
        <header className="instrument-title"><h2>Sampler</h2><span>HexBoard Classic · samples inside the sound</span></header>
        <ClassicSamplerSoundEditor
          values={preset.values}
          onChange={updateValue}
          instrumentName={preset.sampler.name}
          onEditInstrument={onEditInstrument ? () => void editInstrument(preset) : undefined}
          envelopeOverride={preset.sampler.envelopeOverride}
          onEnvelopeOverrideChange={(mask) => updatePresetMetadata((current) => current.sampler
            ? { ...current, sampler: { ...current.sampler, envelopeOverride: mask & SAMPLER_ENVELOPE_OVERRIDE_ALL } } : current)}
          modWheel={previewMod}
        />
        </> : preset.app ? <>
        <header className="instrument-title"><h2>Synth app</h2><span>HexBoard Classic · plays on the HexBoard only</span></header>
        <ClassicAppSoundEditor values={preset.values} onChange={updateValue} appName={synthAppName(preset.app) ?? ""} modWheel={previewMod}/>
        </> : <>
        <header className="instrument-title"><h2>Wavetable</h2><span>HexBoard Classic · 16-frame wavetables</span></header>

        <section className={auditionOpen ? "auditionPanel" : "auditionPanel collapsed"}>
          <SynthMidiPreview transport={transport} connected={connected} controller={previewController}
            resetToken={previewResetToken} onStatus={setPreviewStatus} onMod={setPreviewMod}
            expanded={auditionOpen} onToggle={() => setAuditionExpanded(!auditionOpen)}
            onStop={() => stopAllPreviewNotes()}>
          {auditionOpen ? (
            <>
              <h4>Test keyboard</h4>
              <p className="muted" role="status">{previewStatus}</p>
              <p className="muted">Browser sound preview · use a MIDI controller, the keys below, or your typing keyboard. Typing and onscreen notes use 12 EDO.</p>
              <div className="auditionKeyRows">
                {auditionKeyRows.map((row, rowIndex) => (
                  <div className="auditionKeys" key={`audition-row-${rowIndex}`}>
                    {row.map((mapping) => {
                      const note = auditionNoteFromKey(mapping.key, previewOctave) ?? 60;
                      return (
                        <button
                          className={`auditionKey ${[1, 3, 6, 8, 10].includes(mapping.offset) ? "blackKey" : "whiteKey"}${heldPreviewNotes.includes(note) ? " active" : ""}`}
                          style={{ gridColumn: `${[1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 15][mapping.offset]} / span 2` }}
                          key={mapping.key}
                          type="button"
                          onPointerDown={(event) => {
                            event.preventDefault();
                            event.currentTarget.setPointerCapture(event.pointerId);
                            void startPreviewNote(note);
                          }}
                          onPointerUp={(event) => {
                            event.preventDefault();
                            stopPreviewNote(note);
                          }}
                          onPointerCancel={() => stopPreviewNote(note)}
                          onLostPointerCapture={() => stopPreviewNote(note)}
                          aria-label={`Play ${midiNoteLabel(note)}`}
                        >
                          <strong>{mapping.key}</strong>
                          <span>{midiNoteLabel(note)}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="editorGrid compact">
                <label className="field">
                  <span>Octave</span>
                  <select value={previewOctave} onChange={(event) => changePreviewOctave(Number(event.target.value))}>
                    {[1, 2, 3, 4, 5, 6, 7].map((octave) => (
                      <option key={octave} value={octave}>
                        {octave}
                      </option>
                    ))}
                  </select>
                </label>
                <ClassicKnob label="Preview Vol" value={Math.round(previewVolume * 100)} min={0} max={100} format={(value) => `${value}%`} onChange={(value) => setPreviewVolume(value / 100)} />
                <ClassicKnob label="Mod" value={previewMod} min={0} max={127} format={(value) => `${Math.round(value / 127 * 100)}%`} onChange={setPreviewMod} />
                <div className="row auditionActions">
                  <button type="button" onClick={() => void playPreviewChord()}>
                    Chord
                  </button>
                </div>
              </div>
            </>
          ) : null}
          </SynthMidiPreview>
        </section>

        <ClassicSoundEditor
          values={preset.values}
          onChange={updateValue}
          wavetableName={preset.wavetableName}
          samples={previewPatch.wavetableSamples}
          modWheel={previewMod}
          subscribeVoiceShape={subscribeVoiceShape}
          missingSamples={!previewPatch.wavetableSamples && requiredHexBoardWavetable ? (
            <button type="button" disabled={copyingPreviewWavetable} onClick={() => void copyPreviewWavetableFromHexBoard()}>
              {copyingPreviewWavetable ? "Copying…" : "Copy wavetable from HexBoard"}
            </button>
          ) : undefined}
          wavetablePicker={(
              <label className="field">
                <span>Wavetable</span>
                <select
                  value={wavetableOptionValue(preset.wavetableFolderPath, preset.wavetableName)}
                  onChange={(event) => void selectPresetWavetable(event.target.value)}
                >
                  <option value="import-wavetable">Import Wavetable...</option>
                  <optgroup label={connected ? "On HexBoard" : "Built-in"}>
                    {wavetableOptions.device.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                  {wavetableOptions.computer.length > 0 ? (
                    <optgroup label="Browser wavetables">
                      {wavetableOptions.computer.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {wavetableOptions.unavailable.length > 0 ? (
                    <optgroup label="Unavailable">
                      {wavetableOptions.unavailable.map((option) => (
                        <option disabled key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </label>
          )}
        />
        </>}

        <details className="compactDisclosure"><summary>Developer details</summary><pre className="dataPreview">
{`Frames on last send: ${lastFrameCount}
Preset body: ${formatByteLength(draftPreset.body)}
CRC: ${crc32(draftPreset.body).toString(16).toUpperCase()}

${formatHex(draftPreset.body)}`}
        </pre></details>
        </div>
      </div>
    </section>
  );
}
