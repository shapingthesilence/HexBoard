import { publishTuningTargets } from "../editor/tuningTargets.ts";
import { tuningPitch } from "../learn/tuningPractice.ts";
import { withAdvancedContentMaintenance } from "../advanced/contentMaintenance.ts";
import { decodeDeviceGeometryBundle } from "../catalogs/deviceGeometry.ts";
import { sameContent, useEditorDrafts } from "../editor/drafts.ts";
import { resolveLayoutKey } from "../catalogs/layoutKey.ts";
import { TuningRatiosControls } from "./TuningRatiosControls.tsx";
import {
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  clampGeometryMenuText,
  clampScaleDegreeColor,
  ColorMode,
  type ColorModeValue,
  createAllNotesScale,
  createDefaultDegreeColors,
  createDefaultLayout,
  createDefaultTuningBundle,
  defaultKeyLabels,
  deterministicObjectId,
  type EncodedCatalogObject,
  encodeGeometryCatalogOrder,
  encodeTuningBundle,
  GeometryLayoutScaleMaxCount,
  GeometryMenuTextMaxLength,
  hexBoardGeometry,
  hexKeyAxialCoordinate,
  type HexSpatialTransform,
  keyLabelsFromScalaIntervalLabels,
  MaxTuningDivisions,
  midiNoteToFrequency,
  normalizeKeyLabels,
  normalizeScaleDegreeColors,
  normalizeScaleDegrees,
  objectIdFromHex,
  objectIdToHex,
  parseScalaScale,
  parseTuningBundleLibrary,
  resolveTuningBundleButtonColor,
  type ScaleDegreeColor,
  serializeTuningBundle,
  transformGeneratedLayoutAroundKey,
  type TuningBundle,
  type TuningBundleButtonAction,
  type TuningBundleButtonOverride,
  type TuningBundleChordAction,
  type TuningBundleGridOverride,
  type TuningBundleLayout,
  type TuningBundleScale,
  type TuningBundleTuning
} from "../catalogs/index.ts";
import { PresetSyncClient, type TransferProgress } from "../midi/presetSyncClient.ts";
import type { MidiTransport } from "../midi/types.ts";
import { crc32 } from "../protocol/crc32.ts";
import { CapabilityFlag, type HelloResponsePayload, ObjectType } from "../protocol/index.ts";
import { EditorBar, EditorBarField, NewFolderForm, SaveState } from "../components/EditorBar.tsx";
import { FolderControls } from "../components/FolderControls.tsx";
import { LibraryDialog } from "../components/Library.tsx";
import { type LibraryOrganizationConflict, OrganizeLibraryItemDialog } from "../components/OrganizeLibraryItemDialog.tsx";
import { formatByteLength } from "./format.ts";
import {
  bundleItemOrderDragMime,
  defaultGeometryFolders,
  type DeviceGeometryObject,
  downloadTextFile,
  fileBaseName,
  geometryLibraryFileFormat,
  type GeometryLibrarySpace,
  geometryOrderWriteDebounceMs,
  type GeometryOrganizationRequest,
  type HexBoardGeometryBundleEntry,
  loadStoredBundles,
  loadStoredGeometryFolders,
  orderedComputerBundles,
  partitionHexBoardGeometryRecords,
  persistBundles,
  persistGeometryFolders,
  reorderByObjectId,
  tuningBundlesFromUnknown
} from "./tuningEditor/library.ts";
import {
  activeEncodedGeometryObjects,
  bundleEditLabel,
  bundleForDeviceEncoding,
  type BundleItemOrderDialogState,
  type BundleItemOrderKind,
  bytesEqual,
  clampInteger,
  coordinateOverrideKey,
  createUntitledBundle,
  defaultChordShape,
  defaultScalaReferenceMidiNote,
  deviceRelativeMirrorTransform,
  editableHexKeyByCoordinate,
  editRunMs,
  formatCents,
  formatHertz,
  formatIntegerList,
  formatLabelList,
  formatSignedInteger,
  geometryWorkspaceCopy,
  type GeometryWorkspaceTab,
  geometryWorkspaceTabs,
  type GuideHalo,
  hexBoardKeyAtCoord,
  isAllNotesScale,
  keyOutputMode,
  type KeyOutputMode,
  layoutAxisLabels,
  layoutCoordinateOverrides,
  type LayoutGuideFocus,
  type LayoutHistoryEntry,
  newFolderOption,
  nextChordActionId,
  noteButtonIndexOrFallback,
  overrideHasColor,
  overrideHasCustomBehavior,
  type PaintStrokeHistoryStart,
  type PaintTarget,
  type PaintTool,
  partitionCoordinateOverrides,
  previewHexHalfStepX,
  previewHexInset,
  previewHexRowStepY,
  type PreviewKey,
  removeOverrideColor,
  sanitizeEditorBundle,
  transformCoordinateOverride,
  tuningCycleLength,
  tuningPeriodCents,
  tuningStepsToCentsFromReference,
  upsertOverride,
  validateIncludedDegreesInput,
  validateKeyLabelsInput
} from "./tuningEditor/bundle.ts";
import { compareFolderPaths, folderLabel, normalizeDisplayFolderPath, rootFolderPath } from "./tuningEditor/folders.ts";
import {
  clearColorOverridesForScaleDegree,
  colorModeOptions,
  colorToCss,
  hexToScaleDegreeColor,
  paintScaleDegreeColor,
  resetOverridesToScaleDegreeColors,
  scaleDegreeColorToHex,
  withCycleColors
} from "./tuningEditor/colors.ts";
import { LayoutToolbarIcon } from "./tuningEditor/icons.tsx";
import { ChordIntervalsInput, DeferredNumberInput, NameInput, TuningControls } from "./tuningEditor/fields.tsx";
import { GeometryLibrarySpacePanel, HexBoardGeometryLibraryPanel } from "./tuningEditor/LibraryPanels.tsx";

interface TuningLayoutEditorProps {
  transport: MidiTransport;
  deviceHello?: HelloResponsePayload | null;
}

export function TuningLayoutEditor({ transport, deviceHello = null }: TuningLayoutEditorProps) {
  const connected = transport.connected;
  const drafts = useEditorDrafts<TuningBundle>("hexboard-tuning-drafts-v1", (value): value is TuningBundle => {
    if (!value || typeof value !== "object" || !("objectIdHex" in value) || typeof value.objectIdHex !== "string") return false;
    try { parseTuningBundleLibrary([value]); return true; } catch { return false; }
  });
  const [savedDeviceContent, setSavedDeviceContent] = useState<Record<string, string>>({});
  const [transformScope, setTransformScope] = useState<"layout" | "keys">("layout");
  const [showButtonNumbers, setShowButtonNumbers] = useState(false);
  const [bundles, setBundles] = useState<TuningBundle[]>(() => loadStoredBundles());
  const [hexboardBundles, setHexboardBundles] = useState<HexBoardGeometryBundleEntry[]>([]);
  const [hexboardRescueActive, setHexboardRescueActive] = useState(false);
  const [activeBundleId, setActiveBundleId] = useState(drafts.active);
  const [customFolders, setCustomFolders] = useState(loadStoredGeometryFolders);
  const [newFolder, setNewFolder] = useState("");
  const [folderFilters, setFolderFilters] = useState<Record<GeometryLibrarySpace, string | null>>({
    computer: null,
    hexboard: null
  });
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<GeometryWorkspaceTab>("tuning");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [selectedButton, setSelectedButton] = useState(65);
  const [selectedButtons, setSelectedButtons] = useState<number[]>([65]);
  const [selectedOffGridCoordinates, setSelectedOffGridCoordinates] = useState<TuningBundleGridOverride[]>([]);
  const [layoutGuideFocus, setLayoutGuideFocus] = useState<LayoutGuideFocus | null>(null);
  const [paintbrushMode, setPaintbrushMode] = useState(false);
  const [paintTool, setPaintTool] = useState<PaintTool>("brush");
  const [paintTarget, setPaintTarget] = useState<PaintTarget>("button");
  const [paintbrushColor, setPaintbrushColor] = useState<ScaleDegreeColor>(() => createDefaultDegreeColors(1)[0]);
  const [keyLabelsDraft, setKeyLabelsDraft] = useState("");
  const [keyLabelsError, setKeyLabelsError] = useState("");
  const [includedDegreesDraft, setIncludedDegreesDraft] = useState("");
  const [includedDegreesError, setIncludedDegreesError] = useState("");
  const [status, setStatus] = useState("Ready");
  const [syncBusy, setSyncBusy] = useState(false);
  const [transferProgress, setTransferProgress] = useState<TransferProgress | null>(null);
  const [liveSend, setLiveSend] = useState(false);
  const [bundleItemOrderDialog, setBundleItemOrderDialog] = useState<BundleItemOrderDialogState | null>(null);
  const [geometryOrganizationRequest, setGeometryOrganizationRequest] = useState<GeometryOrganizationRequest | null>(null);
  const [selectedGeometryIds, setSelectedGeometryIds] = useState<Record<GeometryLibrarySpace, string[]>>({
    computer: [],
    hexboard: []
  });
  const boardPreviewRef = useRef<HTMLDivElement>(null);
  const [boardPreviewSize, setBoardPreviewSize] = useState({ width: 580, height: 650 });
  const [boardPreviewHeight, setBoardPreviewHeight] = useState(360);
  useEffect(() => {
    const viewport = boardPreviewRef.current;
    if (!viewport) return;
    const measure = () => {
      const top = viewport.getBoundingClientRect().top + window.scrollY;
      setBoardPreviewHeight(Math.max(160, window.innerHeight - top - 16));
      setBoardPreviewSize({ width: viewport.clientWidth, height: viewport.clientHeight });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    if (viewport.parentElement) observer.observe(viewport.parentElement);
    const workspace = viewport.closest(".geometryStudio");
    if (workspace) observer.observe(workspace);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [activeWorkspaceTab]);
  const bundleInputRef = useRef<HTMLInputElement>(null);
  const scalaInputRef = useRef<HTMLInputElement>(null);
  const keyLabelsInputRef = useRef<HTMLTextAreaElement>(null);
  const includedDegreesInputRef = useRef<HTMLInputElement>(null);
  const paintStrokeActiveRef = useRef(false);
  const paintStrokeHistoryRef = useRef<PaintStrokeHistoryStart | null>(null);
  const lastPaintedTargetRef = useRef<string | null>(null);
  const skipNextLiveSendRef = useRef(true);
  const lastAutoSentGeometryKeyRef = useRef("");
  const undoLayoutHistoryRef = useRef<LayoutHistoryEntry[]>([]);
  const redoLayoutHistoryRef = useRef<LayoutHistoryEntry[]>([]);
  // The step a run of like edits is still adding to.
  const editRunRef = useRef<{ entry: LayoutHistoryEntry; label: string; at: number } | undefined>(undefined);
  const geometryOrderWriteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setLayoutHistoryRevision] = useState(0);

  const savedBundle = bundles.find((bundle) => bundle.objectIdHex === activeBundleId) ?? bundles[0] ?? createDefaultTuningBundle();
  const activeBundle = drafts.entries[savedBundle.objectIdHex]?.value ?? savedBundle;
  const hasDraft = !sameContent(activeBundle, savedBundle);
  const deviceSaved = connected && savedDeviceContent[activeBundle.objectIdHex] === JSON.stringify(activeBundle);
  useEffect(() => { setSavedDeviceContent({}); setLiveSend(false); }, [transport]);
  const activeBundleRef = useRef(activeBundle);
  activeBundleRef.current = activeBundle;
  const activeLayout = activeBundle.layouts.find((layout) => layout.objectIdHex === activeBundle.activeLayoutIdHex) ??
    activeBundle.layouts[0] ??
    createDefaultLayout(tuningCycleLength(activeBundle.tuning));
  const rotatedPreview = activeLayout.deviceRotationSteps % 2 !== 0;
  const previewWidth = rotatedPreview ? 650 : 580;
  const previewHeight = rotatedPreview ? 580 : 650;
  const boardPreviewScale = Math.min(1,
    Math.max(1, boardPreviewSize.width - 16) / previewWidth,
    Math.max(1, boardPreviewSize.height - 16) / previewHeight);
  const activeScale = activeBundle.scales.find((scale) => scale.objectIdHex === activeBundle.activeScaleIdHex) ??
    activeBundle.scales[0] ??
    createAllNotesScale(tuningCycleLength(activeBundle.tuning));
  const activeScaleIsAllNotes = isAllNotesScale(activeScale);
  const customColorModeActive = activeBundle.palette.defaultColorMode === ColorMode.Custom;
  const centsTableRuntimeSupported = Boolean(
    deviceHello?.capabilityFlags && (deviceHello.capabilityFlags & CapabilityFlag.CentsTableRuntimeTuning)
  );
  const geometryBundleFilesSupported = Boolean(
    deviceHello?.capabilityFlags && (deviceHello.capabilityFlags & CapabilityFlag.GeometryBundleFiles)
  );
  const dynamicJiSupported = Boolean(deviceHello && (deviceHello.capabilityFlags & CapabilityFlag.AdvancedContentLibrary));
  const runtimeSendSupported = Boolean(deviceHello && (deviceHello.capabilityFlags & CapabilityFlag.UserTuning)
    && (activeBundle.tuning.kind !== "scala" || centsTableRuntimeSupported));
  const client = useMemo(() => new PresetSyncClient(transport,deviceHello?.capabilityFlags), [transport,deviceHello?.capabilityFlags]);
  const geometryListGeneration=useRef(0);
  useEffect(()=>()=>{++geometryListGeneration.current;},[client]);

  function geometryMaintenance<T>(operation: () => Promise<T>): Promise<T> {
    return withAdvancedContentMaintenance(transport, deviceHello?.hardwareVersion === 0x20, operation);
  }

  useEffect(() => {
    if (connected) void refreshHexBoardGeometryLibrary();
    else { setHexboardBundles([]); setHexboardRescueActive(false); }
  }, [client, connected]);

  useEffect(() => () => {
    if (geometryOrderWriteTimerRef.current !== null) {
      clearTimeout(geometryOrderWriteTimerRef.current);
    }
  }, [client]);

  function selectOnlyButton(buttonIndex: number) {
    setSelectedButton(buttonIndex);
    setSelectedButtons([buttonIndex]);
    setSelectedOffGridCoordinates([]);
  }

  useEffect(() => {
    if (!runtimeSendSupported && liveSend) {
      setLiveSend(false);
    }
  }, [liveSend, runtimeSendSupported]);

  const allFolders = useMemo(() => Array.from(new Set([
    rootFolderPath,
    ...defaultGeometryFolders,
    ...customFolders,
    ...bundles.map((bundle) => normalizeDisplayFolderPath(bundle.folderPath)),
    ...hexboardBundles.map((bundle) => normalizeDisplayFolderPath(bundle.folderPath)),
    normalizeDisplayFolderPath(activeBundle.folderPath)
  ])).sort(compareFolderPaths), [activeBundle.folderPath, bundles, customFolders, hexboardBundles]);
  const computerFolders = useMemo(() => Array.from(new Set([
    rootFolderPath,
    ...customFolders,
    ...bundles.map((bundle) => normalizeDisplayFolderPath(bundle.folderPath))
  ])).sort(compareFolderPaths), [bundles, customFolders]);
  const hexboardFolders = useMemo(() => Array.from(new Set([
    rootFolderPath,
    ...hexboardBundles.map((bundle) => normalizeDisplayFolderPath(bundle.folderPath))
  ])).sort(compareFolderPaths), [hexboardBundles]);

  useEffect(() => {
    persistGeometryFolders(customFolders);
  }, [customFolders]);

  useEffect(() => {
    const cycleLength = tuningCycleLength(activeBundle.tuning);
    setIncludedDegreesDraft(formatIntegerList(
      activeScaleIsAllNotes ? createAllNotesScale(cycleLength).includedDegrees : activeScale.includedDegrees
    ));
    setIncludedDegreesError("");
  }, [activeScale.objectIdHex, activeScale.includedDegrees, activeScaleIsAllNotes, activeBundle.tuning]);

  useEffect(() => {
    setKeyLabelsDraft(formatLabelList(activeBundle.tuning.keyLabels));
    setKeyLabelsError("");
  }, [activeBundle.tuning]);

  useEffect(() => {
    if (!customColorModeActive && paintbrushMode) {
      endPaintStroke();
      setPaintbrushMode(false);
      setPaintTool("brush");
    }
  }, [customColorModeActive, paintbrushMode]);

  function clearLayoutHistory() {
    setSelectedOffGridCoordinates([]);
    if (undoLayoutHistoryRef.current.length === 0 && redoLayoutHistoryRef.current.length === 0) {
      return;
    }
    undoLayoutHistoryRef.current = [];
    redoLayoutHistoryRef.current = [];
    setLayoutHistoryRevision((current) => current + 1);
  }

  function setBundlesAndPersist(nextBundles: TuningBundle[]) {
    clearLayoutHistory();
    const ordered = orderedComputerBundles(nextBundles);
    persistBundles(ordered);
    setBundles(ordered);
  }

  // Every edit is a step to undo. One made through this door records itself; a run of changes to the
  // same part within a moment of each other (a number dragged or typed, a name) is one step.
  function updateActiveBundle(updater: (bundle: TuningBundle) => TuningBundle, preserveLayoutHistory = false) {
    if (!syncBusy) setStatus("Ready");
    const targetId = activeBundle.objectIdHex;
    const next = updater(activeBundle);
    if (!preserveLayoutHistory) {
      const label = bundleEditLabel(activeBundle, next);
      if (label) {
        const last = undoLayoutHistoryRef.current.at(-1), run = editRunRef.current, now = Date.now();
        if (last && run && run.entry === last && run.label === label && last.bundleId === targetId && now - run.at < editRunMs) {
          const joined = { ...last, after: next };
          undoLayoutHistoryRef.current = [...undoLayoutHistoryRef.current.slice(0, -1), joined];
          editRunRef.current = { entry: joined, label, at: now };
          redoLayoutHistoryRef.current = [];
          setLayoutHistoryRevision((current) => current + 1);
        } else {
          const entry: LayoutHistoryEntry = {
            label,
            bundleId: targetId,
            before: activeBundle,
            after: next,
            selectedBefore: selectedButtons,
            selectedAfter: selectedButtons,
            primaryBefore: selectedButton,
            primaryAfter: selectedButton,
            offGridSelectedBefore: selectedOffGridCoordinates,
            offGridSelectedAfter: []
          };
          pushLayoutHistoryEntry(entry);
          editRunRef.current = { entry, label, at: now };
        }
      }
      setSelectedOffGridCoordinates([]);
    }
    drafts.remember(targetId, next, savedBundle);
    setActiveBundleId(targetId);
  }

  function saveBrowserTuning() {
    const conflict = bundles.find(bundle => bundle.objectIdHex !== activeBundle.objectIdHex && geometrySaveKey(bundle.tuning.name, bundle.folderPath) === geometrySaveKey(activeBundle.tuning.name, activeBundle.folderPath));
    if (conflict && !window.confirm(`Replace “${conflict.tuning.name}” in Browser Library?`)) return;
    const next = bundles.filter(bundle => bundle.objectIdHex !== activeBundle.objectIdHex && bundle.objectIdHex !== conflict?.objectIdHex);
    try { setBundlesAndPersist([...next, activeBundle]); }
    catch { setStatus("Browser save failed. Export a file to keep your work."); return; }
    drafts.forget(activeBundle.objectIdHex);
    if (conflict) drafts.forget(conflict.objectIdHex);
    setStatus("Saved in browser");
  }
  function discardTuningDraft() {
    drafts.forget(activeBundle.objectIdHex);
    clearLayoutHistory();
    setStatus("Draft discarded");
  }

  function pushLayoutHistoryEntry(entry: LayoutHistoryEntry) {
    undoLayoutHistoryRef.current = [...undoLayoutHistoryRef.current.slice(-99), entry];
    redoLayoutHistoryRef.current = [];
    setLayoutHistoryRevision((current) => current + 1);
  }

  function commitLayoutHistory(
    label: string,
    after: TuningBundle,
    selectedAfter = selectedButtons,
    primaryAfter = selectedButton,
    offGridSelectedAfter = selectedOffGridCoordinates
  ) {
    const entry: LayoutHistoryEntry = {
      label,
      bundleId: activeBundle.objectIdHex,
      before: activeBundle,
      after: sanitizeEditorBundle(after),
      selectedBefore: selectedButtons,
      selectedAfter,
      primaryBefore: selectedButton,
      primaryAfter,
      offGridSelectedBefore: selectedOffGridCoordinates,
      offGridSelectedAfter
    };
    pushLayoutHistoryEntry(entry);
    updateActiveBundle(() => entry.after, true);
    setSelectedButtons(selectedAfter);
    setSelectedButton(primaryAfter);
    setSelectedOffGridCoordinates(offGridSelectedAfter);
  }

  function undoLayoutEdit() {
    const entry = undoLayoutHistoryRef.current.at(-1);
    if (!entry || entry.bundleId !== activeBundle.objectIdHex) {
      return;
    }
    undoLayoutHistoryRef.current = undoLayoutHistoryRef.current.slice(0, -1);
    redoLayoutHistoryRef.current = [...redoLayoutHistoryRef.current, entry];
    setLayoutHistoryRevision((current) => current + 1);
    updateActiveBundle(() => entry.before, true);
    setSelectedButtons(entry.selectedBefore);
    setSelectedButton(entry.primaryBefore);
    setSelectedOffGridCoordinates(entry.offGridSelectedBefore);
    setStatus(`Undid ${entry.label}`);
  }

  function redoLayoutEdit() {
    const entry = redoLayoutHistoryRef.current.at(-1);
    if (!entry || entry.bundleId !== activeBundle.objectIdHex) {
      return;
    }
    redoLayoutHistoryRef.current = redoLayoutHistoryRef.current.slice(0, -1);
    undoLayoutHistoryRef.current = [...undoLayoutHistoryRef.current, entry];
    setLayoutHistoryRevision((current) => current + 1);
    updateActiveBundle(() => entry.after, true);
    setSelectedButtons(entry.selectedAfter);
    setSelectedButton(entry.primaryAfter);
    setSelectedOffGridCoordinates(entry.offGridSelectedAfter);
    setStatus(`Redid ${entry.label}`);
  }

  function addNewBundle() {
    const next = createUntitledBundle();
    const nextBundles = [...bundles, next];
    setBundlesAndPersist(nextBundles);
    setActiveBundleId(next.objectIdHex);
    selectOnlyButton(next.layouts[0]?.centerButton ?? 65);
    setActiveWorkspaceTab("tuning");
    setLibraryOpen(false);
    setStatus("Created new tuning");
  }

  function reorderComputerLibrary(draggedId: string, targetId: string) {
    const next = reorderByObjectId(bundles, draggedId, targetId);
    if (next === bundles) return;
    setBundlesAndPersist(next);
    setStatus("Reordered Browser Library");
  }

  function scheduleHexBoardOrderWrite(entries: HexBoardGeometryBundleEntry[]) {
    if (geometryOrderWriteTimerRef.current !== null) {
      clearTimeout(geometryOrderWriteTimerRef.current);
    }
    setStatus(`HexBoard order queued; saving in ${geometryOrderWriteDebounceMs} ms`);
    geometryOrderWriteTimerRef.current = setTimeout(() => {
      geometryOrderWriteTimerRef.current = null;
      void saveHexBoardGeometryOrder(entries);
    }, geometryOrderWriteDebounceMs);
  }

  async function saveHexBoardGeometryOrder(entries: HexBoardGeometryBundleEntry[]) {
    if (!transport.connected || !geometryBundleFilesSupported) return;
    setSyncBusy(true);
    try {
      const orderFile = encodeGeometryCatalogOrder(
        entries.map((entry) => objectIdFromHex(entry.objectIdHex)),!!(deviceHello?.capabilityFlags&&deviceHello.capabilityFlags&CapabilityFlag.AdvancedContentLibrary)
      );
      setStatus("Saving HexBoard tuning order");
      await geometryMaintenance(() => client.sendGeometryOrderSaveConfirmed(orderFile));
      await refreshHexBoardGeometryLibrary("Saved HexBoard tuning order");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to save HexBoard tuning order");
    } finally {
      setSyncBusy(false);
    }
  }

  function reorderHexBoardLibrary(draggedId: string, targetId: string) {
    if (syncBusy) return;
    const reordered = reorderByObjectId(hexboardBundles, draggedId, targetId);
    if (reordered === hexboardBundles) return;
    const next = reordered.map((entry, catalogOrder) => ({ ...entry, catalogOrder }));
    setHexboardBundles(next);
    scheduleHexBoardOrderWrite(next);
  }

  function deleteActiveBundle() {
    if (bundles.length <= 1) {
      setStatus("Keep at least one tuning in the library");
      return;
    }
    deleteBundle(activeBundle);
  }

  function deleteBundle(bundleToDelete: TuningBundle) {
    if (bundles.length <= 1) {
      setStatus("Keep at least one tuning in the library");
      return;
    }
    if (!window.confirm(
      `Delete “${bundleToDelete.tuning.name}” from ${folderLabel(bundleToDelete.folderPath)} in the Browser Library? This cannot be undone.`
    )) {
      return;
    }
    drafts.forget(bundleToDelete.objectIdHex);
    const nextBundles = bundles.filter((bundle) => bundle.objectIdHex !== bundleToDelete.objectIdHex);
    setBundlesAndPersist(nextBundles);
    setActiveBundleId(nextBundles[0]?.objectIdHex ?? "");
    selectOnlyButton(nextBundles[0]?.layouts[0]?.centerButton ?? 65);
    setStatus(`Deleted ${bundleToDelete.tuning.name}`);
  }

  function openBundle(bundle: TuningBundle) {
    drafts.remember(bundle.objectIdHex, drafts.entries[bundle.objectIdHex]?.value ?? bundle, bundle);
    setActiveBundleId(bundle.objectIdHex);
    selectOnlyButton(noteButtonIndexOrFallback(
      bundle.layouts.find((layout) => layout.objectIdHex === bundle.activeLayoutIdHex)?.centerButton ?? bundle.layouts[0]?.centerButton ?? 65,
      65
    ));
    setLibraryOpen(false);
    setStatus(`Opened ${bundle.tuning.name}`);
  }

  function downloadBundleFile(bundle: TuningBundle) {
    const sanitized = sanitizeEditorBundle(bundle);
    downloadTextFile(`${sanitized.tuning.name}.hexboard-tuning.json`, serializeTuningBundle(sanitized));
  }

  function updateBundleFolder(folderPath: string) {
    const normalized = normalizeDisplayFolderPath(folderPath);
    setCustomFolders((current) => Array.from(new Set([...current, normalized])).sort());
    updateActiveBundle((bundle) => ({ ...bundle, folderPath: normalized }));
  }

  function updateTuningName(name: string) {
    updateActiveBundle((bundle) => ({
      ...bundle,
      tuning: {
        ...bundle.tuning,
        name: clampGeometryMenuText(name, "User Tuning")
      }
    }));
  }

  function addFolder() {
    const folder = normalizeDisplayFolderPath(newFolder);
    if (folder === rootFolderPath && newFolder.trim() === "") {
      setStatus("Enter a folder name first");
      return;
    }
    setCustomFolders((current) => Array.from(new Set([...current, folder])).sort());
    setNewFolder("");
    setStatus(`Created ${folderLabel(folder)} in Browser Library`);
  }

  function deleteFolder(folderPath: string) {
    const folder = normalizeDisplayFolderPath(folderPath);
    const bundleCount = bundles.filter((bundle) => normalizeDisplayFolderPath(bundle.folderPath) === folder).length;
    if (folder === rootFolderPath || bundleCount > 0) {
      setStatus(bundleCount > 0 ? `Move or delete the ${bundleCount} tuning${bundleCount === 1 ? "" : "s"} in ${folderLabel(folder)} first` : "Root cannot be deleted");
      return;
    }
    setCustomFolders((current) => current.filter((candidate) => candidate !== folder));
    setFolderFilters((current) => ({ ...current, computer: current.computer === folder ? null : current.computer }));
    setStatus(`Deleted ${folderLabel(folder)} from Browser Library`);
  }

  function geometrySaveKey(name: string, folderPath: string): string {
    return `${normalizeDisplayFolderPath(folderPath).toLocaleLowerCase()}\u0000${clampGeometryMenuText(name, "User Tuning").toLocaleLowerCase()}`;
  }

  function browserGeometryConflict(bundle: TuningBundle, name: string, folderPath: string): TuningBundle | undefined {
    const destinationKey = geometrySaveKey(name, folderPath);
    return bundles.find((candidate) =>
      candidate.objectIdHex !== bundle.objectIdHex
      && geometrySaveKey(candidate.tuning.name, candidate.folderPath) === destinationKey
    );
  }

  function hexBoardGeometryConflict(
    entry: HexBoardGeometryBundleEntry,
    name: string,
    folderPath: string
  ): HexBoardGeometryBundleEntry | undefined {
    const destinationKey = geometrySaveKey(name, folderPath);
    return hexboardBundles.find((candidate) =>
      candidate.objectIdHex !== entry.objectIdHex
      && geometrySaveKey(candidate.name, candidate.folderPath) === destinationKey
    );
  }

  function geometryOrganizationConflictSummary(
    request: GeometryOrganizationRequest,
    name: string,
    folderPath: string
  ): LibraryOrganizationConflict | null {
    if (request.space === "computer") {
      const conflict = browserGeometryConflict(request.bundle, name, folderPath);
      return conflict ? { name: conflict.tuning.name, folderPath: conflict.folderPath } : null;
    }
    const conflict = hexBoardGeometryConflict(request.entry, name, folderPath);
    return conflict ? { name: conflict.name, folderPath: conflict.folderPath } : null;
  }

  async function organizeGeometryInPlace(
    request: GeometryOrganizationRequest,
    name: string,
    folderPath: string
  ): Promise<boolean> {
    const normalizedName = clampGeometryMenuText(name, "User Tuning");
    const normalizedFolderPath = normalizeDisplayFolderPath(folderPath);
    if (request.space === "computer") {
      const conflict = browserGeometryConflict(request.bundle, normalizedName, normalizedFolderPath);
      const nextBundle = sanitizeEditorBundle({
        ...request.bundle,
        folderPath: normalizedFolderPath,
        tuning: { ...request.bundle.tuning, name: normalizedName }
      });
      const retained = bundles.filter((candidate) =>
        candidate.objectIdHex !== request.bundle.objectIdHex
        && candidate.objectIdHex !== conflict?.objectIdHex
      );
      setBundlesAndPersist([...retained, nextBundle]);
      setActiveBundleId(nextBundle.objectIdHex);
      setCustomFolders((current) => Array.from(new Set([...current, normalizedFolderPath])).sort(compareFolderPaths));
      setStatus(
        `${conflict ? "Replaced existing tuning and updated" : "Updated"} ${normalizedName} in Browser Library`
      );
      return true;
    }

    if (!transport.connected) {
      setStatus("Connect HexBoard before updating a stored tuning bundle.");
      return false;
    }
    if (!geometryBundleFilesSupported) {
      setStatus("Update HexBoard firmware before updating tuning bundles.");
      return false;
    }

    const conflict = hexBoardGeometryConflict(request.entry, normalizedName, normalizedFolderPath);
    setSyncBusy(true);
    setTransferProgress(null);
    try {
      setStatus(`Reading ${request.entry.name} from HexBoard`);
      const { bundle } = await readHexBoardGeometryBundle(request.entry);
      const organized = sanitizeEditorBundle({
        ...bundle,
        folderPath: normalizedFolderPath,
        tuning: { ...bundle.tuning, name: normalizedName }
      });
      const encoded = encodeTuningBundle(bundleForDeviceEncoding(organized));
      setStatus(`Saving ${normalizedName} in ${folderLabel(normalizedFolderPath)}`);
      await geometryMaintenance(() => client.sendGeometryBundleSaveConfirmed(encoded.bundleFile, setTransferProgress));
      if (conflict) {
        await geometryMaintenance(() => client.deleteTuningsById([conflict.objectIdHex]));
      }
      await refreshHexBoardGeometryLibrary(
        `${conflict ? "Replaced existing tuning and updated" : "Updated"} ${normalizedName} in HexBoard Library`
      );
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to update HexBoard tuning bundle");
      return false;
    } finally {
      setTransferProgress(null);
      setSyncBusy(false);
    }
  }

  function mergeGeometryBatch(
    target: TuningBundle[],
    incoming: TuningBundle[]
  ): { bundles: TuningBundle[]; conflicts: TuningBundle[] } {
    let next = target.map(sanitizeEditorBundle);
    const conflicts: TuningBundle[] = [];
    for (const source of incoming.map(sanitizeEditorBundle)) {
      const conflict = next.find((candidate) =>
        candidate.objectIdHex !== source.objectIdHex
        && geometrySaveKey(candidate.tuning.name, candidate.folderPath) === geometrySaveKey(source.tuning.name, source.folderPath)
      );
      if (conflict) conflicts.push(conflict);
      next = [
        ...next.filter((candidate) =>
          candidate.objectIdHex !== source.objectIdHex && candidate.objectIdHex !== conflict?.objectIdHex
        ),
        source
      ];
    }
    return {
      bundles: next,
      conflicts: Array.from(new Map(conflicts.map((bundle) => [bundle.objectIdHex, bundle])).values())
    };
  }

  function confirmGeometryBatchConflicts(action: string, conflicts: Array<{ name: string; folderPath: string }>): boolean {
    if (conflicts.length === 0) return true;
    const preview = conflicts.slice(0, 6)
      .map((conflict) => `• ${folderLabel(conflict.folderPath)} / ${conflict.name}`)
      .join("\n");
    const remainder = conflicts.length > 6 ? `\n• …and ${conflicts.length - 6} more` : "";
    return window.confirm(
      `${action} will overwrite ${conflicts.length} existing tuning bundle${conflicts.length === 1 ? "" : "s"}:\n\n${preview}${remainder}`
      + "\n\nExisting destination bundles are permanently deleted only after their replacements save successfully. Continue?"
    );
  }

  function setGeometrySelected(space: GeometryLibrarySpace, objectIdHex: string, selected: boolean) {
    setSelectedGeometryIds((current) => {
      const ids = new Set(current[space]);
      if (selected) ids.add(objectIdHex);
      else ids.delete(objectIdHex);
      return { ...current, [space]: [...ids] };
    });
  }

  function selectVisibleGeometry(space: GeometryLibrarySpace, objectIds: string[], selected: boolean) {
    setSelectedGeometryIds((current) => {
      const ids = new Set(current[space]);
      for (const objectIdHex of objectIds) {
        if (selected) ids.add(objectIdHex);
        else ids.delete(objectIdHex);
      }
      return { ...current, [space]: [...ids] };
    });
  }

  function clearGeometrySelection(space: GeometryLibrarySpace) {
    setSelectedGeometryIds((current) => ({ ...current, [space]: [] }));
  }

  function downloadGeometryLibraryFile(bundlesToExport: TuningBundle[]) {
    downloadTextFile(
      `hexboard-tunings-${bundlesToExport.length}.json`,
      JSON.stringify({
        format: geometryLibraryFileFormat,
        tuningBundles: bundlesToExport.map(sanitizeEditorBundle)
      }, null, 2)
    );
    setStatus(`Exported ${bundlesToExport.length} tuning bundles as one library file`);
  }

  async function exportSelectedGeometry(space: GeometryLibrarySpace) {
    const selected = new Set(selectedGeometryIds[space]);
    if (space === "computer") {
      const sources = bundles.filter((bundle) => selected.has(bundle.objectIdHex));
      if (sources.length > 0) downloadGeometryLibraryFile(sources);
      return;
    }
    const entries = hexboardBundles.filter((entry) => selected.has(entry.objectIdHex));
    if (entries.length === 0) return;
    setSyncBusy(true);
    setTransferProgress(null);
    try {
      const downloaded: TuningBundle[] = [];
      for (let index = 0; index < entries.length; index += 1) {
        setStatus(`Reading tuning ${index + 1}/${entries.length}: ${entries[index].name}`);
        downloaded.push((await readHexBoardGeometryBundle(entries[index])).bundle);
      }
      downloadGeometryLibraryFile(downloaded);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to export selected HexBoard tunings");
    } finally {
      setTransferProgress(null);
      setSyncBusy(false);
    }
  }

  /** Deletes the selected tunings; the player confirmed them by name. */
  async function deleteSelectedGeometry(space: GeometryLibrarySpace) {
    const selected = new Set(selectedGeometryIds[space]);
    if (space === "computer") {
      const doomed = bundles.filter((bundle) => selected.has(bundle.objectIdHex));
      const kept = bundles.filter((bundle) => !selected.has(bundle.objectIdHex));
      if (doomed.length === 0) return;
      if (kept.length === 0) {
        setStatus("Keep at least one tuning in the library");
        return;
      }
      for (const bundle of doomed) drafts.forget(bundle.objectIdHex);
      setBundlesAndPersist(kept);
      if (selected.has(activeBundle.objectIdHex)) {
        setActiveBundleId(kept[0].objectIdHex);
        selectOnlyButton(kept[0].layouts[0]?.centerButton ?? 65);
      }
      clearGeometrySelection(space);
      setStatus(`Deleted ${doomed.length === 1 ? doomed[0].tuning.name : `${doomed.length} tunings`} from Browser Library`);
      return;
    }
    const entries = hexboardBundles.filter((entry) => selected.has(entry.objectIdHex));
    if (entries.length === 0) return;
    setSyncBusy(true);
    let deleted = 0;
    try {
      await geometryMaintenance(async () => {
        setStatus(`Deleting ${entries.length === 1 ? entries[0].name : `${entries.length} tunings`}`);
        await client.deleteTuningsById(entries.map((entry) => entry.objectIdHex), () => {
          deleted += 1;
          setStatus(`Deleted ${deleted} of ${entries.length}`);
        });
      });
      clearGeometrySelection(space);
    } catch (error) {
      setStatus(`Deleted ${deleted} of ${entries.length}. ${error instanceof Error ? error.message : "Failed to delete HexBoard tunings"}`);
      if (deleted) await refreshHexBoardGeometryLibrary(`Deleted ${deleted} of ${entries.length} selected tunings from HexBoard`).catch(() => {});
      return;
    } finally {
      setSyncBusy(false);
    }
    await refreshHexBoardGeometryLibrary(`Deleted ${deleted === 1 ? entries[0].name : `${deleted} tunings`} from HexBoard`);
  }

  async function transferSelectedGeometry(space: GeometryLibrarySpace) {
    const selected = new Set(selectedGeometryIds[space]);
    if (space === "hexboard") {
      const entries = hexboardBundles.filter((entry) => selected.has(entry.objectIdHex));
      if (entries.length === 0) return;
      setSyncBusy(true);
      setTransferProgress(null);
      try {
        const downloaded: TuningBundle[] = [];
        for (let index = 0; index < entries.length; index += 1) {
          setStatus(`Copying tuning ${index + 1}/${entries.length}: ${entries[index].name}`);
          downloaded.push((await readHexBoardGeometryBundle(entries[index])).bundle);
        }
        const merged = mergeGeometryBatch(bundles, downloaded);
        const conflicts = merged.conflicts.map((bundle) => ({ name: bundle.tuning.name, folderPath: bundle.folderPath }));
        if (!confirmGeometryBatchConflicts("Copying these tunings to Browser Library", conflicts)) {
          setStatus("Bulk copy canceled");
          return;
        }
        setBundlesAndPersist(merged.bundles);
        setCustomFolders((current) => Array.from(new Set([
          ...current,
          ...downloaded.map((bundle) => bundle.folderPath)
        ])).sort(compareFolderPaths));
        clearGeometrySelection(space);
        setStatus(`Copied ${downloaded.length} tuning bundles to Browser Library`);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Failed to copy selected HexBoard tunings");
      } finally {
        setTransferProgress(null);
        setSyncBusy(false);
      }
      return;
    }

    const sources = bundles.filter((bundle) => selected.has(bundle.objectIdHex));
    if (sources.length === 0) return;
    const conflicts = Array.from(new Map(sources.flatMap((source) => {
      const encoded = encodeTuningBundle(bundleForDeviceEncoding(source));
      const tuningObjectIdHex = objectIdToHex(encoded.tuning.objectId);
      const conflict = hexboardBundles.find((entry) =>
        entry.objectIdHex !== tuningObjectIdHex
        && geometrySaveKey(entry.name, entry.folderPath) === geometrySaveKey(source.tuning.name, source.folderPath)
      );
      return conflict ? [[conflict.objectIdHex, conflict] as const] : [];
    })).values());
    if (!confirmGeometryBatchConflicts("Copying these tunings to HexBoard", conflicts)) {
      setStatus("Bulk copy canceled");
      return;
    }

    setSyncBusy(true);
    let completed = 0;
    try {
      for (const source of sources) {
        setStatus(`Copying tuning ${completed + 1}/${sources.length}: ${source.tuning.name}`);
        const saved = await saveBundleToHexBoard(source, "Copied", {
          confirmOverwrite: false,
          refresh: false,
          apply: false,
          updateActive: false
        });
        if (!saved) break;
        completed += 1;
      }
      await refreshHexBoardGeometryLibrary(`Copied ${completed}/${sources.length} selected tuning bundles to HexBoard`);
      if (completed === sources.length) clearGeometrySelection(space);
    } finally {
      setSyncBusy(false);
    }
  }

  function selectFolderFilter(space: GeometryLibrarySpace, folderPath: string | null) {
    setFolderFilters((current) => ({
      ...current,
      [space]: folderPath
    }));
  }

  function updateActiveLayout(updater: (layout: TuningBundleLayout) => TuningBundleLayout) {
    updateActiveBundle((bundle) => ({
      ...bundle,
      layouts: bundle.layouts.map((layout) => layout.objectIdHex === bundle.activeLayoutIdHex ? updater(layout) : layout)
    }));
  }

  function updateLayout(patch: Partial<TuningBundleLayout>) {
    updateActiveLayout((layout) => ({
      ...layout,
      ...patch,
      name: patch.name !== undefined ? clampGeometryMenuText(patch.name, "User Layout") : layout.name
    }));
  }

  function addNewLayout() {
    if (activeBundle.layouts.length >= GeometryLayoutScaleMaxCount) {
      setStatus(`A tuning can contain at most ${GeometryLayoutScaleMaxCount} layouts`);
      return;
    }
    const layout = {
      ...activeLayout,
      objectIdHex: objectIdToHex(deterministicObjectId(`${activeBundle.objectIdHex}:layout:${Date.now()}`)),
      name: "New Layout",
      buttonOverrides: []
    };
    updateActiveBundle((bundle) => ({
      ...bundle,
      layouts: [...bundle.layouts, layout],
      activeLayoutIdHex: layout.objectIdHex
    }));
    selectOnlyButton(layout.centerButton);
  }

  function deleteActiveLayout() {
    if (activeBundle.layouts.length <= 1) {
      setStatus("Keep at least one layout in the tuning bundle");
      return;
    }
    updateActiveBundle((bundle) => {
      const layouts = bundle.layouts.filter((layout) => layout.objectIdHex !== activeLayout.objectIdHex);
      return {
        ...bundle,
        layouts,
        activeLayoutIdHex: layouts[0].objectIdHex
      };
    });
  }

  function setActiveLayoutId(layoutId: string) {
    const layout = activeBundle.layouts.find((candidate) => candidate.objectIdHex === layoutId);
    updateActiveBundle((bundle) => ({
      ...bundle,
      activeLayoutIdHex: layoutId
    }));
    if (layout) {
      selectOnlyButton(layout.centerButton);
    }
  }

  function openBundleItemOrderDialog(kind: BundleItemOrderKind) {
    const items = kind === "layout" ? activeBundle.layouts : activeBundle.scales;
    setBundleItemOrderDialog({ kind, objectIds: items.map((item) => item.objectIdHex) });
  }

  function reorderBundleItemDraft(draggedId: string, targetId: string) {
    setBundleItemOrderDialog((current) => {
      if (!current) return current;
      const items = current.objectIds.map((objectIdHex) => ({ objectIdHex }));
      const reordered = reorderByObjectId(items, draggedId, targetId);
      return { ...current, objectIds: reordered.map((item) => item.objectIdHex) };
    });
  }

  function moveBundleItemDraft(objectIdHex: string, offset: -1 | 1) {
    setBundleItemOrderDialog((current) => {
      if (!current) return current;
      const fromIndex = current.objectIds.indexOf(objectIdHex);
      const targetIndex = fromIndex + offset;
      if (fromIndex < 0 || targetIndex < 0 || targetIndex >= current.objectIds.length) return current;
      const objectIds = [...current.objectIds];
      [objectIds[fromIndex], objectIds[targetIndex]] = [objectIds[targetIndex], objectIds[fromIndex]];
      return { ...current, objectIds };
    });
  }

  function saveBundleItemOrder() {
    if (!bundleItemOrderDialog) return;
    const { kind, objectIds } = bundleItemOrderDialog;
    updateActiveBundle((bundle) => {
      const source = kind === "layout" ? bundle.layouts : bundle.scales;
      const byId = new Map(source.map((item) => [item.objectIdHex, item]));
      const ordered = objectIds.flatMap((objectIdHex) => {
        const item = byId.get(objectIdHex);
        return item ? [item] : [];
      });
      return kind === "layout" ? { ...bundle, layouts: ordered as TuningBundleLayout[] } : { ...bundle, scales: ordered as TuningBundleScale[] };
    });
    setBundleItemOrderDialog(null);
    setStatus(`Reordered ${kind}s`);
  }

  function updateActiveScale(updater: (scale: TuningBundleScale) => TuningBundleScale) {
    if (activeScaleIsAllNotes) {
      setStatus("All Notes is always included and cannot be edited.");
      return;
    }
    updateActiveBundle((bundle) => ({
      ...bundle,
      scales: bundle.scales.map((scale) => scale.objectIdHex === bundle.activeScaleIdHex ? updater(scale) : scale)
    }));
  }

  function addNewScale() {
    if (activeBundle.scales.length >= GeometryLayoutScaleMaxCount) {
      setStatus(`A tuning can contain at most ${GeometryLayoutScaleMaxCount} scales`);
      return;
    }
    const scale = {
      ...createAllNotesScale(tuningCycleLength(activeBundle.tuning)),
      objectIdHex: objectIdToHex(deterministicObjectId(`${activeBundle.objectIdHex}:scale:${Date.now()}`)),
      name: "New Scale"
    };
    updateActiveBundle((bundle) => ({
      ...bundle,
      scales: [...bundle.scales, scale],
      activeScaleIdHex: scale.objectIdHex
    }));
  }

  function deleteActiveScale() {
    if (activeScaleIsAllNotes) {
      setStatus("All Notes is always included and cannot be deleted.");
      return;
    }
    if (activeBundle.scales.length <= 1) {
      setStatus("Keep at least one scale in the tuning bundle");
      return;
    }
    updateActiveBundle((bundle) => {
      const scales = bundle.scales.filter((scale) => scale.objectIdHex !== activeScale.objectIdHex);
      return {
        ...bundle,
        scales,
        activeScaleIdHex: scales[0].objectIdHex
      };
    });
  }

  function commitIncludedDegrees(text: string) {
    if (activeScaleIsAllNotes) {
      setIncludedDegreesDraft(formatIntegerList(createAllNotesScale(tuningCycleLength(activeBundle.tuning)).includedDegrees));
      setIncludedDegreesError("");
      return;
    }
    const cycleLength = tuningCycleLength(activeBundle.tuning);
    const result = validateIncludedDegreesInput(text, cycleLength);
    if ("error" in result) {
      setIncludedDegreesError(result.error);
      setStatus(result.error);
      return;
    }
    setIncludedDegreesError("");
    setIncludedDegreesDraft(formatIntegerList(result.degrees));
    updateActiveScale((scale) => ({
      ...scale,
      includedDegrees: result.degrees
    }));
  }

  function commitKeyLabels(text: string) {
    const cycleLength = tuningCycleLength(activeBundle.tuning);
    const result = validateKeyLabelsInput(text, cycleLength);
    if ("error" in result) {
      setKeyLabelsError(result.error);
      setStatus(result.error);
      return;
    }
    setKeyLabelsError("");
    setKeyLabelsDraft(formatLabelList(result.labels));
    if (activeBundle.tuning.kind === "edo") {
      updateEdoTuning({ keyLabels: result.labels });
    } else if (activeBundle.tuning.kind === "equal-step") {
      updateEqualStepTuning({ keyLabels: result.labels });
    } else {
      updateScalaTuning({ keyLabels: result.labels });
    }
  }

  function commitIncludedDegreesIfLeaving(target: EventTarget | null) {
    const labelsInput = keyLabelsInputRef.current;
    if (labelsInput && typeof document !== "undefined" && document.activeElement === labelsInput && target !== labelsInput) {
      commitKeyLabels(labelsInput.value);
    }

    const input = includedDegreesInputRef.current;
    if (!input || typeof document === "undefined" || document.activeElement !== input || target === input) {
      return;
    }
    commitIncludedDegrees(input.value);
  }

  function commitIncludedDegreesOnKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === "Tab") {
      commitIncludedDegrees(event.currentTarget.value);
    }
  }

  function updateEdoTuning(patch: Partial<Extract<TuningBundleTuning, { kind: "edo" }>>) {
    updateActiveBundle((bundle) => {
      const current = bundle.tuning.kind === "edo" ? bundle.tuning : {
        kind: "edo" as const,
        name: bundle.tuning.name,
        edoDivisions: tuningCycleLength(bundle.tuning),
        periodCents: tuningPeriodCents(bundle.tuning),
        cycleLength: tuningCycleLength(bundle.tuning),
        referenceDegree: bundle.tuning.referenceDegree,
        defaultKeyDegree: bundle.tuning.defaultKeyDegree,
        referenceMidiNote: bundle.tuning.referenceMidiNote,
        referenceHz: bundle.tuning.referenceHz,
        keyLabels: bundle.tuning.keyLabels
      };
      const tuning = {
        ...current,
        ...patch
      };
      tuning.name = clampGeometryMenuText(tuning.name, "User Tuning");
      tuning.edoDivisions = clampInteger(tuning.edoDivisions, 1, MaxTuningDivisions);
      tuning.cycleLength = tuning.edoDivisions;
      tuning.referenceDegree = clampInteger(tuning.referenceDegree, 0, tuning.cycleLength - 1);
      tuning.defaultKeyDegree = clampInteger(tuning.defaultKeyDegree, 0, tuning.cycleLength - 1);
      tuning.keyLabels = normalizeKeyLabels(tuning.keyLabels, tuning.cycleLength);
      tuning.referenceMidiNote = clampInteger(tuning.referenceMidiNote, 0, 127);
      tuning.referenceHz = Number.isFinite(tuning.referenceHz) && tuning.referenceHz > 0 ? tuning.referenceHz : 440;
      return withCycleColors({ ...bundle, tuning }, tuning.cycleLength);
    });
  }

  function updateEqualStepTuning(patch: Partial<Extract<TuningBundleTuning, { kind: "equal-step" }>>) {
    updateActiveBundle((bundle) => {
      const current = bundle.tuning.kind === "equal-step" ? bundle.tuning : {
        kind: "equal-step" as const,
        name: bundle.tuning.name,
        stepCents: bundle.tuning.kind === "edo"
          ? bundle.tuning.periodCents / bundle.tuning.edoDivisions
          : tuningPeriodCents(bundle.tuning) / tuningCycleLength(bundle.tuning),
        cycleLength: tuningCycleLength(bundle.tuning),
        referenceDegree: bundle.tuning.referenceDegree,
        defaultKeyDegree: bundle.tuning.defaultKeyDegree,
        referenceMidiNote: bundle.tuning.referenceMidiNote,
        referenceHz: bundle.tuning.referenceHz,
        keyLabels: bundle.tuning.keyLabels
      };
      const tuning = {
        ...current,
        ...patch
      };
      tuning.name = clampGeometryMenuText(tuning.name, "User Tuning");
      tuning.cycleLength = clampInteger(tuning.cycleLength, 1, MaxTuningDivisions);
      tuning.referenceDegree = clampInteger(tuning.referenceDegree, 0, tuning.cycleLength - 1);
      tuning.defaultKeyDegree = clampInteger(tuning.defaultKeyDegree, 0, tuning.cycleLength - 1);
      tuning.keyLabels = normalizeKeyLabels(tuning.keyLabels, tuning.cycleLength);
      tuning.referenceMidiNote = clampInteger(tuning.referenceMidiNote, 0, 127);
      tuning.referenceHz = Number.isFinite(tuning.referenceHz) && tuning.referenceHz > 0 ? tuning.referenceHz : 440;
      return withCycleColors({ ...bundle, tuning }, tuning.cycleLength);
    });
  }

  function updateScalaTuning(patch: Partial<Extract<TuningBundleTuning, { kind: "scala" }>>) {
    updateActiveBundle((bundle) => {
      const current = bundle.tuning.kind === "scala" ? bundle.tuning : {
        kind: "scala" as const,
        name: bundle.tuning.name,
        description: bundle.tuning.name,
        cents: [1200],
        periodCents: 1200,
        cycleLength: 1,
        referenceDegree: 0,
        defaultKeyDegree: 0,
        referenceMidiNote: bundle.tuning.referenceMidiNote,
        referenceHz: bundle.tuning.referenceHz,
        keyLabels: defaultKeyLabels(1)
      };
      const tuning = {
        ...current,
        ...patch
      };
      tuning.name = clampGeometryMenuText(tuning.name, "User Tuning");
      tuning.description = clampGeometryMenuText(tuning.description, tuning.name);
      tuning.periodCents = tuning.cents[tuning.cents.length - 1] ?? 1200;
      tuning.cycleLength = clampInteger(tuning.cents.length, 1, MaxTuningDivisions);
      tuning.referenceDegree = clampInteger(tuning.referenceDegree, 0, tuning.cycleLength - 1);
      tuning.defaultKeyDegree = clampInteger(tuning.defaultKeyDegree, 0, tuning.cycleLength - 1);
      tuning.referenceMidiNote = clampInteger(tuning.referenceMidiNote, 0, 127);
      tuning.referenceHz = Number.isFinite(tuning.referenceHz) && tuning.referenceHz > 0 ? tuning.referenceHz : midiNoteToFrequency(tuning.referenceMidiNote);
      tuning.keyLabels = normalizeKeyLabels(tuning.keyLabels, tuning.cycleLength);
      return withCycleColors({ ...bundle, tuning }, tuning.cycleLength);
    });
  }

  function setTuningKind(kind: TuningBundleTuning["kind"]) {
    if (kind === "edo") {
      updateEdoTuning({});
    } else if (kind === "equal-step") {
      updateEqualStepTuning({});
    } else {
      updateScalaTuning({});
    }
  }

  function updateDegreeColor(degree: number, patch: Partial<ScaleDegreeColor>) {
    updateActiveBundle((bundle) => ({
      ...bundle,
      palette: {
        ...bundle.palette,
        degreeColors: normalizeScaleDegreeColors(bundle.palette.degreeColors, tuningCycleLength(bundle.tuning)).map((color) =>
          color.degree === degree ? clampScaleDegreeColor({ ...color, ...patch }) : color
        )
      }
    }));
  }

  function paintDegreeColor(degree: number, color: ScaleDegreeColor) {
    const degreeByButtonIndex = new Map(previewKeys.map((item) => [item.key.index, item.degree] as const));
    updateActiveBundle((bundle) => ({
      ...bundle,
      palette: {
        ...bundle.palette,
        degreeColors: paintScaleDegreeColor(
          bundle.palette.degreeColors,
          tuningCycleLength(bundle.tuning),
          degree,
          color
        )
      },
      layouts: bundle.layouts.map((layout) => layout.objectIdHex === bundle.activeLayoutIdHex
        ? {
            ...layout,
            buttonOverrides: clearColorOverridesForScaleDegree(layout.buttonOverrides, degreeByButtonIndex, degree)
          }
        : layout)
    }), true);
  }

  function updateDefaultColorMode(defaultColorMode: ColorModeValue) {
    updateActiveBundle((bundle) => ({
      ...bundle,
      palette: {
        ...bundle.palette,
        defaultColorMode
      }
    }));
  }

  function updateButtonOverride(
    buttonIndex: number,
    patch: Partial<TuningBundleButtonOverride>,
    preserveLayoutHistory = false
  ) {
    updateActiveBundle((bundle) => ({
      ...bundle,
      layouts: bundle.layouts.map((layout) => layout.objectIdHex === bundle.activeLayoutIdHex
        ? {
            ...layout,
            buttonOverrides: upsertOverride(layout.buttonOverrides, buttonIndex, patch)
          }
        : layout)
    }), preserveLayoutHistory);
  }

  function paintPreviewKey(buttonIndex: number) {
    if (!customColorModeActive) {
      return;
    }
    const preview = previewKeys.find((item) => item.key.index === buttonIndex);
    if (!preview) {
      return;
    }
    const paintKey = paintTarget === "degree" ? `degree:${preview.degree}` : `button:${buttonIndex}`;
    if (lastPaintedTargetRef.current === paintKey) {
      return;
    }
    lastPaintedTargetRef.current = paintKey;
    if (paintTarget === "degree") {
      paintDegreeColor(preview.degree, paintbrushColor);
      setStatus(`Painted scale degree ${preview.degree}`);
    } else {
      updateButtonOverride(buttonIndex, {
        hueTenthDegrees: paintbrushColor.hueTenthDegrees,
        saturation: paintbrushColor.saturation,
        value: paintbrushColor.value
      }, true);
      setStatus(`Painted button ${buttonIndex}`);
    }
  }

  function pickBrushColor(buttonIndex: number) {
    if (!customColorModeActive) {
      return;
    }
    const preview = previewKeys.find((item) => item.key.index === buttonIndex);
    if (!preview) {
      return;
    }
    if (paintTarget === "degree") {
      const degreeColor = normalizeScaleDegreeColors(activeBundle.palette.degreeColors, tuningCycleLength(activeBundle.tuning))
        .find((color) => color.degree === preview.degree) ?? preview.color;
      setPaintbrushColor(degreeColor);
      setStatus(`Picked scale degree ${preview.degree} color`);
    } else {
      setPaintbrushColor(preview.color);
      setStatus(`Picked color from button ${buttonIndex}`);
    }
    selectOnlyButton(buttonIndex);
    setPaintTool("brush");
  }

  function previewButtonIndexFromPointer(event: PointerEvent<HTMLElement>): number | undefined {
    if (typeof document === "undefined") {
      return undefined;
    }
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const button = target?.closest("[data-preview-button-index]") as HTMLElement | null;
    const buttonIndex = Number(button?.dataset.previewButtonIndex);
    return Number.isInteger(buttonIndex) ? buttonIndex : undefined;
  }

  function beginPaintStroke(event: PointerEvent<HTMLDivElement>) {
    if (!paintbrushMode || !customColorModeActive) {
      return;
    }
    const buttonIndex = previewButtonIndexFromPointer(event);
    if (buttonIndex === undefined) {
      return;
    }
    event.preventDefault();
    if (paintTool === "eyedropper") {
      pickBrushColor(buttonIndex);
      return;
    }
    paintStrokeHistoryRef.current = {
      label: paintTarget === "degree" ? "scale-degree color painting" : "button color painting",
      bundleId: activeBundle.objectIdHex,
      before: activeBundle,
      selectedButtons: [...selectedButtons],
      primaryButton: selectedButton,
      offGridSelected: [...selectedOffGridCoordinates]
    };
    paintStrokeActiveRef.current = true;
    lastPaintedTargetRef.current = null;
    paintPreviewKey(buttonIndex);
  }

  function continuePaintStroke(event: PointerEvent<HTMLDivElement>) {
    if (!paintbrushMode || paintTool === "eyedropper" || !paintStrokeActiveRef.current) {
      return;
    }
    const buttonIndex = previewButtonIndexFromPointer(event);
    if (buttonIndex !== undefined) {
      paintPreviewKey(buttonIndex);
    }
  }

  function endPaintStroke() {
    const historyStart = paintStrokeHistoryRef.current;
    paintStrokeHistoryRef.current = null;
    paintStrokeActiveRef.current = false;
    lastPaintedTargetRef.current = null;
    if (!historyStart) {
      return;
    }
    const after = activeBundleRef.current;
    if (after.objectIdHex !== historyStart.bundleId || JSON.stringify(after) === JSON.stringify(historyStart.before)) {
      return;
    }
    pushLayoutHistoryEntry({
      label: historyStart.label,
      bundleId: historyStart.bundleId,
      before: historyStart.before,
      after,
      selectedBefore: historyStart.selectedButtons,
      selectedAfter: historyStart.selectedButtons,
      primaryBefore: historyStart.primaryButton,
      primaryAfter: historyStart.primaryButton,
      offGridSelectedBefore: historyStart.offGridSelected,
      offGridSelectedAfter: historyStart.offGridSelected
    });
  }

  function resetButtonOverride(buttonIndex: number) {
    updateActiveLayout((layout) => ({
      ...layout,
      buttonOverrides: layout.buttonOverrides.filter((override) => override.buttonIndex !== buttonIndex)
    }));
  }

  function clearButtonColor(buttonIndex: number) {
    updateActiveLayout((layout) => {
      const override = layout.buttonOverrides.find((candidate) => candidate.buttonIndex === buttonIndex);
      if (!override) {
        return layout;
      }
      const withoutColor = removeOverrideColor(override);
      const shouldRemove = !overrideHasCustomBehavior(withoutColor);
      return {
        ...layout,
        buttonOverrides: shouldRemove
          ? layout.buttonOverrides.filter((candidate) => candidate.buttonIndex !== buttonIndex)
          : layout.buttonOverrides.map((candidate) => candidate.buttonIndex === buttonIndex ? withoutColor : candidate)
      };
    });
  }

  function resetAllButtonColors() {
    const colorOverrideCount = activeLayout.buttonOverrides.filter(overrideHasColor).length;
    if (colorOverrideCount === 0) {
      setStatus("No button color overrides to reset");
      return;
    }
    if (typeof window !== "undefined" && !window.confirm("Reset all keys to scale degree colors? This clears per-button color overrides for the active layout.")) {
      return;
    }
    const nextLayout = {
      ...activeLayout,
      buttonOverrides: resetOverridesToScaleDegreeColors(activeLayout.buttonOverrides)
    };
    commitLayoutHistory("button color reset", bundleWithActiveLayout(nextLayout));
    setPaintTool("brush");
    setStatus(`Reset ${colorOverrideCount} button color ${colorOverrideCount === 1 ? "override" : "overrides"}`);
  }

  function clearButtonNote(buttonIndex: number) {
    updateActiveLayout((layout) => {
      const override = layout.buttonOverrides.find((candidate) => candidate.buttonIndex === buttonIndex);
      if (!override) {
        return layout;
      }
      const { stepsFromC, ...withoutNote } = override;
      void stepsFromC;
      const shouldRemove = !overrideHasCustomBehavior(withoutNote);
      return {
        ...layout,
        buttonOverrides: shouldRemove
          ? layout.buttonOverrides.filter((candidate) => candidate.buttonIndex !== buttonIndex)
          : layout.buttonOverrides.map((candidate) => candidate.buttonIndex === buttonIndex ? withoutNote : candidate)
      };
    });
  }

  async function importBundleFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    if (files.length === 0) {
      return;
    }
    try {
      const imported = (await Promise.all(files.map(async (file) =>
        tuningBundlesFromUnknown(JSON.parse(await file.text()))
      ))).flat().map(sanitizeEditorBundle);
      const merged = mergeGeometryBatch(bundles, imported);
      const conflicts = merged.conflicts.map((bundle) => ({ name: bundle.tuning.name, folderPath: bundle.folderPath }));
      if (!confirmGeometryBatchConflicts("Importing these files", conflicts)) {
        setStatus("Import canceled");
        return;
      }
      const lastImported = imported.at(-1);
      setBundlesAndPersist(merged.bundles);
      setCustomFolders((current) => Array.from(new Set([
        ...current,
        ...imported.map((bundle) => bundle.folderPath)
      ])).sort(compareFolderPaths));
      setActiveBundleId(lastImported?.objectIdHex ?? activeBundle.objectIdHex);
      selectOnlyButton(noteButtonIndexOrFallback(
        lastImported?.layouts.find((layout) => layout.objectIdHex === lastImported.activeLayoutIdHex)?.centerButton
          ?? lastImported?.layouts[0]?.centerButton
          ?? 65,
        65
      ));
      setLibraryOpen(false);
      setStatus(`Imported ${imported.length} tuning bundle${imported.length === 1 ? "" : "s"}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to import tuning bundle");
    } finally {
      input.value = "";
    }
  }

  async function importScalaFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const parsed = parseScalaScale(await file.text());
      const currentScalaReference = activeBundle.tuning.kind === "scala";
      const referenceDegree = currentScalaReference ? activeBundle.tuning.referenceDegree : 0;
      const defaultKeyDegree = currentScalaReference ? activeBundle.tuning.defaultKeyDegree : 0;
      const referenceMidiNote = currentScalaReference ? activeBundle.tuning.referenceMidiNote : defaultScalaReferenceMidiNote;
      const referenceHz = currentScalaReference ? activeBundle.tuning.referenceHz : midiNoteToFrequency(referenceMidiNote);
      const importedLabels = keyLabelsFromScalaIntervalLabels(parsed.count, parsed.intervalLabels, referenceDegree);
      updateActiveBundle((bundle) => withCycleColors({
        ...bundle,
        tuning: {
          kind: "scala",
          name: fileBaseName(file.name),
          description: parsed.description,
          cents: parsed.cents,
          periodCents: parsed.periodCents,
          cycleLength: parsed.count,
          referenceDegree: clampInteger(referenceDegree, 0, parsed.count - 1),
          defaultKeyDegree: clampInteger(defaultKeyDegree, 0, parsed.count - 1),
          referenceMidiNote,
          referenceHz,
          keyLabels: importedLabels
        }
      }, parsed.count));
      setStatus(`Imported Scala tuning ${file.name}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to import Scala tuning");
    } finally {
      event.target.value = "";
    }
  }

  const previewKeys = useMemo<PreviewKey[]>(() => {
    const cycleLength = tuningCycleLength(activeBundle.tuning);
    const scaleDegrees = new Set(normalizeScaleDegrees(activeScale.includedDegrees, cycleLength));
    return hexBoardGeometry.filter((key) => key.role === "note").map((key) => {
      const { override, generatedStepsFromC, stepsFromC } = resolveLayoutKey(key, activeLayout);
      const role = override?.role === "unused" ? "unused" : "note";
      const resolvedColor = resolveTuningBundleButtonColor({
        degreeColors: activeBundle.palette.degreeColors,
        defaultColorMode: activeBundle.palette.defaultColorMode,
        cycleLength,
        periodCents: tuningPeriodCents(activeBundle.tuning),
        stepsFromC,
        keyDegree: activeBundle.tuning.defaultKeyDegree,
        override
      });
      return {
        key,
        role,
        generatedStepsFromC,
        stepsFromC,
        degree: resolvedColor.degree,
        inScale: role !== "note" || scaleDegrees.has(resolvedColor.degree),
        color: resolvedColor.color,
        colorSource: resolvedColor.colorSource,
        noteSource: override?.stepsFromC === undefined ? "generated" : "button",
        override
      };
    });
  }, [activeBundle, activeLayout, activeScale]);

  useEffect(() => {
    publishTuningTargets(previewKeys.filter(p => p.role === "note" && !p.override?.action).map(p => ({
      name: `${activeBundle.tuning.name} · key ${p.key.index + 1}`,
      hz: 440 * 2 ** ((tuningPitch(activeBundle.tuning, p.stepsFromC + activeBundle.tuning.defaultKeyDegree) - 69) / 12),
    })));
  }, [previewKeys, activeBundle.tuning]);

  const selectedButtonSet = useMemo(() => new Set(selectedButtons), [selectedButtons]);
  const selectedTransformCount = selectedButtons.length + selectedOffGridCoordinates.length;
  const canTransformSelection = selectedTransformCount > 0;
  const wholeLayoutSelection = transformScope === "layout";
  const canUndoLayoutEdit = undoLayoutHistoryRef.current.length > 0 &&
    undoLayoutHistoryRef.current.at(-1)?.bundleId === activeBundle.objectIdHex;
  const canRedoLayoutEdit = redoLayoutHistoryRef.current.length > 0 &&
    redoLayoutHistoryRef.current.at(-1)?.bundleId === activeBundle.objectIdHex;

  function selectPreviewButton(buttonIndex: number, event: MouseEvent<HTMLButtonElement>) {
    if (event.shiftKey) {
      const playableIndices = previewKeys.map((item) => item.key.index);
      const start = playableIndices.indexOf(selectedButton);
      const end = playableIndices.indexOf(buttonIndex);
      if (start >= 0 && end >= 0) {
        const [low, high] = start <= end ? [start, end] : [end, start];
        setSelectedButtons(playableIndices.slice(low, high + 1));
        setSelectedOffGridCoordinates([]);
        setSelectedButton(buttonIndex);
        return;
      }
    }
    if (event.metaKey || event.ctrlKey) {
      setSelectedButtons((current) => {
        const next = new Set(current);
        if (next.has(buttonIndex) && next.size > 1) {
          next.delete(buttonIndex);
        } else {
          next.add(buttonIndex);
        }
        return [...next].sort((left, right) => left - right);
      });
      setSelectedButton(buttonIndex);
      return;
    }
    selectOnlyButton(buttonIndex);
  }

  function transposeSelectedButtons(delta: number) {
    if (!Number.isFinite(delta) || delta === 0) {
      return;
    }
    const stepDelta = Math.round(delta);
    const effectiveSteps = new Map(previewKeys.map((item) => [item.key.index, item.stepsFromC] as const));
    updateActiveLayout((layout) => ({
      ...layout,
      buttonOverrides: selectedButtons.reduce((overrides, buttonIndex) => upsertOverride(overrides, buttonIndex, {
        stepsFromC: (effectiveSteps.get(buttonIndex) ?? 0) + stepDelta
      }), layout.buttonOverrides)
    }));
    setStatus(`Transposed ${selectedButtons.length} selected ${selectedButtons.length === 1 ? "key" : "keys"} by ${formatSignedInteger(stepDelta)} steps`);
  }

  function resetSelectedButtonOverrides() {
    const selected = new Set(selectedButtons);
    updateActiveLayout((layout) => ({
      ...layout,
      buttonOverrides: layout.buttonOverrides.filter((override) => !selected.has(override.buttonIndex))
    }));
    setStatus(`Reset overrides on ${selectedButtons.length} selected ${selectedButtons.length === 1 ? "key" : "keys"}`);
  }

  function bundleWithActiveLayout(nextLayout: TuningBundleLayout): TuningBundle {
    return {
      ...activeBundle,
      layouts: activeBundle.layouts.map((layout) => layout.objectIdHex === activeLayout.objectIdHex ? nextLayout : layout)
    };
  }

  function transposeFromLayoutToolbar(delta: number) {
    if (!canTransformSelection || !Number.isFinite(delta) || delta === 0) {
      return;
    }
    const stepDelta = Math.round(delta);
    const label = `${Math.abs(stepDelta)}-step transpose ${stepDelta < 0 ? "down" : "up"}`;
    if (wholeLayoutSelection) {
      const shiftPitch = <T extends TuningBundleButtonOverride | TuningBundleGridOverride>(override: T): T => ({
        ...override,
        stepsFromC: override.stepsFromC === undefined ? undefined : override.stepsFromC + stepDelta
      });
      const nextLayout = {
        ...activeLayout,
        centerStepsFromC: activeLayout.centerStepsFromC + stepDelta,
        buttonOverrides: activeLayout.buttonOverrides.map(shiftPitch),
        offGridOverrides: activeLayout.offGridOverrides.map(shiftPitch)
      };
      commitLayoutHistory(label, bundleWithActiveLayout(nextLayout));
      setStatus(`Transposed the full layout by ${formatSignedInteger(stepDelta)} steps around button ${selectedButton}`);
      return;
    }
    const effectiveSteps = new Map(previewKeys.map((item) => [item.key.index, item.stepsFromC] as const));
    const selectedOffGridKeys = new Set(selectedOffGridCoordinates.map(coordinateOverrideKey));
    const nextOffGridOverrides = activeLayout.offGridOverrides.map((override) => selectedOffGridKeys.has(coordinateOverrideKey(override))
      ? { ...override, stepsFromC: (override.stepsFromC ?? 0) + stepDelta }
      : override);
    const nextLayout = {
      ...activeLayout,
      buttonOverrides: selectedButtons.reduce((overrides, buttonIndex) => upsertOverride(overrides, buttonIndex, {
        stepsFromC: (effectiveSteps.get(buttonIndex) ?? 0) + stepDelta
      }), activeLayout.buttonOverrides),
      offGridOverrides: nextOffGridOverrides
    };
    const offGridSelectedAfter = nextOffGridOverrides.filter((override) => selectedOffGridKeys.has(coordinateOverrideKey(override)));
    commitLayoutHistory(label, bundleWithActiveLayout(nextLayout), selectedButtons, selectedButton, offGridSelectedAfter);
    setStatus(`Transposed ${selectedTransformCount} selected keys by ${formatSignedInteger(stepDelta)} steps as overrides`);
  }

  function applyLayoutSpatialTransform(transform: HexSpatialTransform, label: string) {
    if (!canTransformSelection) {
      return;
    }
    const pivotItem = previewKeys.find((item) => item.key.index === selectedButton) ?? previewKeys[0];
    if (!pivotItem) {
      return;
    }
    const pivot = hexKeyAxialCoordinate(pivotItem.key);
    if (wholeLayoutSelection) {
      const generatedLayout = transformGeneratedLayoutAroundKey(activeLayout, pivotItem.key, transform);
      const transformedOverrides = layoutCoordinateOverrides(activeLayout)
        .map((override) => transformCoordinateOverride(override, pivot, transform));
      const nextLayout = {
        ...generatedLayout,
        ...partitionCoordinateOverrides(transformedOverrides)
      };
      commitLayoutHistory(label, bundleWithActiveLayout(nextLayout));
      setStatus(`Applied ${label} to the full layout around button ${selectedButton}`);
      return;
    }

    const selectedItems = previewKeys.filter((item) => selectedButtonSet.has(item.key.index));
    const visibleMovingOverrides = selectedItems.map((item): TuningBundleGridOverride => ({
      coordCol: item.key.coordCol,
      coordRow: item.key.coordRow,
      role: item.role,
      stepsFromC: item.stepsFromC,
      hueTenthDegrees: item.override?.hueTenthDegrees,
      saturation: item.override?.saturation,
      value: item.override?.value,
      action: item.override?.action
    }));
    const selectedOffGridKeys = new Set(selectedOffGridCoordinates.map(coordinateOverrideKey));
    const offGridMovingOverrides = activeLayout.offGridOverrides
      .filter((override) => selectedOffGridKeys.has(coordinateOverrideKey(override)));
    const movingOverrides = [...visibleMovingOverrides, ...offGridMovingOverrides];
    const transformedOverrides = movingOverrides.map((override) => transformCoordinateOverride(override, pivot, transform));
    const replacedCoordinates = new Set([
      ...movingOverrides.map(coordinateOverrideKey),
      ...transformedOverrides.map(coordinateOverrideKey)
    ]);
    const retainedOverrides = layoutCoordinateOverrides(activeLayout)
      .filter((override) => !replacedCoordinates.has(coordinateOverrideKey(override)));
    const nextLayout = {
      ...activeLayout,
      ...partitionCoordinateOverrides([...retainedOverrides, ...transformedOverrides])
    };
    const selectedAfter = transformedOverrides.flatMap((override) => {
      const key = editableHexKeyByCoordinate.get(coordinateOverrideKey(override));
      return key ? [key.index] : [];
    });
    const uniqueSelectedAfter = [...new Set(selectedAfter)].sort((left, right) => left - right);
    const offGridSelectedAfter = transformedOverrides.filter((override) => !editableHexKeyByCoordinate.has(coordinateOverrideKey(override)));
    commitLayoutHistory(
      label,
      bundleWithActiveLayout(nextLayout),
      uniqueSelectedAfter,
      pivotItem.key.index,
      offGridSelectedAfter
    );
    const outsideCount = offGridSelectedAfter.length;
    setStatus(
      `Applied ${label} to ${movingOverrides.length} keys as overrides` +
      (outsideCount > 0 ? `; retained ${outsideCount} outside the visible board` : "")
    );
  }

  const selectedPreview = previewKeys.find((item) => item.key.index === selectedButton) ?? previewKeys[0];
  const activeCycleLength = tuningCycleLength(activeBundle.tuning);
  const selectedStepsFromReference = selectedPreview.stepsFromC - activeBundle.tuning.referenceDegree;
  const selectedPitchCents = tuningStepsToCentsFromReference(activeBundle.tuning, selectedStepsFromReference);
  const selectedFrequencyHz = Math.fround(
    Math.fround(activeBundle.tuning.referenceHz)
      * (2 ** Math.fround(selectedPitchCents / 1200))
  );
  const selectedKeyLabels = normalizeKeyLabels(activeBundle.tuning.keyLabels, activeCycleLength);
  const selectedPitchLabel = selectedKeyLabels[((selectedPreview.stepsFromC % activeCycleLength) + activeCycleLength) % activeCycleLength] ?? selectedKeyLabels[0] ?? "0";
  const selectedDegreeColor = normalizeScaleDegreeColors(activeBundle.palette.degreeColors, tuningCycleLength(activeBundle.tuning))
    .find((color) => color.degree === selectedPreview.degree) ?? createDefaultDegreeColors(1)[0];
  const selectedEditableColor = selectedPreview.colorSource === "button" ? selectedPreview.color : selectedDegreeColor;
  const selectedAction = selectedPreview.override?.action;
  const selectedOutputMode = keyOutputMode(selectedPreview.role, selectedAction);
  const selectedChordAction = selectedAction?.kind === "chord"
    ? activeLayout.chordActions.find((action) => action.id === selectedAction.chordActionId)
    : undefined;
  const selectedNearestMidiNote = clampInteger(Math.round(69 + (12 * Math.log2(selectedFrequencyHz / 440))), 0, 127);
  const activeColorModeLabel = colorModeOptions.find((option) => option.value === activeBundle.palette.defaultColorMode)?.label ?? "Default";
  const axisLabels = layoutAxisLabels(activeLayout.deviceRotationSteps);
  const centerGuideKey = hexBoardGeometry.find((key) => key.index === activeLayout.centerButton);
  const guideTargetIndex = (() => {
    if (!layoutGuideFocus || !centerGuideKey) {
      return undefined;
    }
    if (layoutGuideFocus === "center") {
      return centerGuideKey.index;
    }
    if (layoutGuideFocus === "across") {
      return hexBoardKeyAtCoord(centerGuideKey.coordRow, centerGuideKey.coordCol + 2)?.index;
    }
    return hexBoardKeyAtCoord(centerGuideKey.coordRow - 1, centerGuideKey.coordCol + 1)?.index;
  })();
  const guideOriginIndex = layoutGuideFocus === "across" || layoutGuideFocus === "upRight"
    ? centerGuideKey?.index
    : undefined;
  const guideHalos = useMemo<GuideHalo[]>(() => {
    const halos: GuideHalo[] = [];
    if (guideTargetIndex !== undefined) {
      const target = hexBoardGeometry.find((key) => key.index === guideTargetIndex && key.role === "note");
      if (target) {
        halos.push({ key: target, tone: "green" });
      }
    }
    if (guideOriginIndex !== undefined) {
      const origin = hexBoardGeometry.find((key) => key.index === guideOriginIndex && key.role === "note");
      if (origin) {
        halos.push({ key: origin, tone: "red" });
      }
    }
    return halos;
  }, [guideOriginIndex, guideTargetIndex]);
  function layoutGuideProps(field: LayoutGuideFocus) {
    return {
      onFocus: () => setLayoutGuideFocus(field),
      onBlur: () => setLayoutGuideFocus((current) => current === field ? null : current)
    };
  }
  function setSelectedColorSource(colorSource: PreviewKey["colorSource"]) {
    if (colorSource === "degree") {
      clearButtonColor(selectedPreview.key.index);
      return;
    }
    if (!customColorModeActive) {
      return;
    }
    updateButtonOverride(selectedPreview.key.index, {
      hueTenthDegrees: selectedPreview.color.hueTenthDegrees,
      saturation: selectedPreview.color.saturation,
      value: selectedPreview.color.value
    });
  }
  function setSelectedNoteSource(noteSource: PreviewKey["noteSource"]) {
    if (noteSource === "generated") {
      clearButtonNote(selectedPreview.key.index);
      return;
    }
    updateButtonOverride(selectedPreview.key.index, {
      stepsFromC: selectedPreview.stepsFromC
    });
  }
  function setSelectedAction(action: TuningBundleButtonAction) {
    updateButtonOverride(selectedPreview.key.index, { action });
  }
  function setSelectedOutputMode(outputMode: KeyOutputMode) {
    if (outputMode === "off") {
      updateButtonOverride(selectedPreview.key.index, { role: "unused" });
      return;
    }
    if (outputMode === "tuned") {
      updateButtonOverride(selectedPreview.key.index, { role: "note", action: undefined });
      return;
    }
    if (outputMode === "direct-midi") {
      updateButtonOverride(selectedPreview.key.index, { role: "note", action: {
        kind: "direct-midi",
        midiNote: selectedAction?.kind === "direct-midi" ? selectedAction.midiNote : selectedNearestMidiNote,
        midiChannel: selectedAction?.kind === "direct-midi" ? selectedAction.midiChannel : 1
      } });
      return;
    }
    updateActiveLayout((layout) => {
      const retainedAction = selectedAction?.kind === "chord"
        ? layout.chordActions.find((action) => action.id === selectedAction.chordActionId)
        : undefined;
      const existingAction = retainedAction ?? layout.chordActions[0];
      const chordAction = existingAction ?? { ...defaultChordShape, id: nextChordActionId(layout.chordActions) };
      const rootMidiNote = chordAction.pitchMode === "midi-semitones"
        ? selectedAction?.kind === "chord" ? selectedAction.rootMidiNote ?? selectedNearestMidiNote : selectedNearestMidiNote
        : undefined;
      return {
        ...layout,
        chordActions: existingAction ? layout.chordActions : [...layout.chordActions, chordAction],
        buttonOverrides: upsertOverride(layout.buttonOverrides, selectedPreview.key.index, {
          role: "note",
          action: {
            kind: "chord",
            chordActionId: chordAction.id,
            rootMidiNote
          }
        })
      };
    });
  }
  function assignSelectedChordAction(chordActionId: number) {
    const chordAction = activeLayout.chordActions.find((action) => action.id === chordActionId);
    if (!chordAction) {
      return;
    }
    setSelectedAction({
      kind: "chord",
      chordActionId,
      rootMidiNote: chordAction.pitchMode === "midi-semitones"
        ? selectedAction?.kind === "chord" && selectedAction.rootMidiNote !== undefined
          ? selectedAction.rootMidiNote
          : selectedNearestMidiNote
        : undefined
    });
  }
  function createAndAssignChordAction() {
    if (activeLayout.chordActions.length >= 16) {
      setStatus("A layout can contain up to 16 chord shapes");
      return;
    }
    updateActiveLayout((layout) => {
      const id = nextChordActionId(layout.chordActions);
      const chordAction = { ...defaultChordShape, id, name: `Chord ${layout.chordActions.length + 1}` };
      return {
        ...layout,
        chordActions: [...layout.chordActions, chordAction],
        buttonOverrides: upsertOverride(layout.buttonOverrides, selectedPreview.key.index, {
          action: { kind: "chord", chordActionId: id, rootMidiNote: selectedNearestMidiNote }
        })
      };
    });
  }
  function updateSelectedChordAction(patch: Partial<TuningBundleChordAction>) {
    if (!selectedChordAction) {
      return;
    }
    updateActiveLayout((layout) => ({
      ...layout,
      chordActions: layout.chordActions.map((action) => action.id === selectedChordAction.id ? { ...action, ...patch } : action)
    }));
  }
  function updateSelectedColorFromHex(value: string) {
    const nextColor = hexToScaleDegreeColor(value, selectedEditableColor);
    if (selectedPreview.colorSource === "button") {
      updateButtonOverride(selectedPreview.key.index, {
        hueTenthDegrees: nextColor.hueTenthDegrees,
        saturation: nextColor.saturation,
        value: nextColor.value
      });
      return;
    }
    updateDegreeColor(selectedPreview.degree, nextColor);
  }
  const encodedBundle = useMemo(() => {
    return encodeTuningBundle(bundleForDeviceEncoding(activeBundle));
  }, [activeBundle]);
  const activeApplyObjects = useMemo(() => {
    return activeEncodedGeometryObjects(encodedBundle, activeBundle);
  }, [activeBundle, encodedBundle]);
  const liveSendKey = useMemo(() => activeApplyObjects
    .map((object) => `${object.objectType}:${objectIdToHex(object.objectId)}:${crc32(object.body).toString(16)}`)
    .join("|"), [activeApplyObjects]);
  const encodedPreview = encodedBundle.objects
    .map((object) => `${object.name}: ${formatByteLength(object.body)} CRC ${crc32(object.body).toString(16).toUpperCase()}`)
    .join("\n");

  async function findDeviceGeometryObject(object: EncodedCatalogObject) {
    const records = await client.listGeometryObjects(object.objectType, 4);
    const objectIdHex = objectIdToHex(object.objectId);
    return records.find((record) => objectIdToHex(record.objectId) === objectIdHex);
  }

  async function readHexBoardGeometryBundle(entry: HexBoardGeometryBundleEntry): Promise<{
    bundle: TuningBundle;
    objects: DeviceGeometryObject[];
  }> {
    const file = await client.readGeometryBundle(entry.deviceHandle, setTransferProgress);
    const decoded = decodeDeviceGeometryBundle(entry, file);
    return { ...decoded, bundle: sanitizeEditorBundle(decoded.bundle) };
  }

  function openDeviceBundleInEditor(bundle: TuningBundle, statusText: string) {
    setSavedDeviceContent(current => ({ ...current, [bundle.objectIdHex]: JSON.stringify(bundle) }));
    const nextBundles = [...bundles.filter((candidate) => candidate.objectIdHex !== bundle.objectIdHex), bundle];
    setBundlesAndPersist(nextBundles);
    setActiveBundleId(bundle.objectIdHex);
    selectOnlyButton(noteButtonIndexOrFallback(bundle.layouts.find((layout) => layout.objectIdHex === bundle.activeLayoutIdHex)?.centerButton ?? bundle.layouts[0]?.centerButton ?? 65, 65));
    setCustomFolders((current) => Array.from(new Set([...current, bundle.folderPath])).sort());
    setStatus(statusText);
  }

  async function openHexBoardGeometryBundle(entry: HexBoardGeometryBundleEntry) {
    setSyncBusy(true);
    setTransferProgress(null);
    try {
      const { bundle } = await readHexBoardGeometryBundle(entry);
      openDeviceBundleInEditor(bundle, `Opened ${bundle.tuning.name} from HexBoard`);
      setLibraryOpen(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to open HexBoard tuning bundle");
    } finally {
      setTransferProgress(null);
      setSyncBusy(false);
    }
  }

  async function downloadHexBoardGeometryBundle(entry: HexBoardGeometryBundleEntry) {
    setSyncBusy(true);
    setTransferProgress(null);
    try {
      const { bundle } = await readHexBoardGeometryBundle(entry);
      openDeviceBundleInEditor(bundle, `Copied ${bundle.tuning.name} to Browser Library`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to copy HexBoard tuning bundle");
    } finally {
      setTransferProgress(null);
      setSyncBusy(false);
    }
  }

  async function exportHexBoardGeometryBundle(entry: HexBoardGeometryBundleEntry) {
    setSyncBusy(true);
    setTransferProgress(null);
    try {
      const { bundle } = await readHexBoardGeometryBundle(entry);
      downloadBundleFile(bundle);
      setStatus(`Exported ${bundle.tuning.name} file`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to export tuning file");
    } finally {
      setTransferProgress(null);
      setSyncBusy(false);
    }
  }

  async function eraseHexBoardGeometryBundle(entry: HexBoardGeometryBundleEntry) {
    setSyncBusy(true);
    try {
      if (!window.confirm(
        `Delete “${entry.name}” from ${folderLabel(entry.folderPath)} on HexBoard? This cannot be undone.`
      )) {
        return;
      }
      await geometryMaintenance(() => client.deleteTuningsById([entry.objectIdHex]));
      await refreshHexBoardGeometryLibrary(`Deleted ${entry.name} from HexBoard`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to delete HexBoard tuning bundle");
    } finally {
      setSyncBusy(false);
    }
  }

  async function refreshHexBoardGeometryLibrary(successStatus = "Refreshed HexBoard Tuning Library") {
    if (!transport.connected) {
      setStatus("Connect HexBoard before refreshing the tuning library.");
      return;
    }
    const generation=++geometryListGeneration.current;setSyncBusy(true);
    try {
      setStatus("Requesting HexBoard Tuning Library...");
      const records = await client.listGeometryObjects(ObjectType.UserTuning, 8,undefined,rows=>{
        if(generation!==geometryListGeneration.current)return;const {entries,rescueActive}=partitionHexBoardGeometryRecords(rows);setHexboardBundles(entries);setHexboardRescueActive(rescueActive);
      });
      if(generation!==geometryListGeneration.current)return;
      const { entries, rescueActive } = partitionHexBoardGeometryRecords(records);
      setHexboardBundles(entries);
      setHexboardRescueActive(rescueActive);
      setStatus(successStatus);
    } catch (error) {
      if(generation!==geometryListGeneration.current)return;setStatus(error instanceof Error ? error.message : "Failed to refresh HexBoard Tuning Library");
    } finally {
      if(generation===geometryListGeneration.current)setSyncBusy(false);
    }
  }

  async function saveBundleToHexBoard(
    bundle: TuningBundle,
    prefix = "Saved",
    options: { confirmOverwrite?: boolean; refresh?: boolean; apply?: boolean; updateActive?: boolean } = {}
  ): Promise<boolean> {
    if (!transport.connected) {
      setStatus("Connect HexBoard before saving a tuning bundle.");
      return false;
    }
    if (!geometryBundleFilesSupported) {
      setStatus("Update HexBoard firmware before saving tuning bundles.");
      return false;
    }
    let sanitizedBundle = sanitizeEditorBundle(bundle);
    let encoded = encodeTuningBundle(bundleForDeviceEncoding(sanitizedBundle));
    const tuningObjectIdHex = objectIdToHex(encoded.tuning.objectId);
    const currentEntry = hexboardBundles.find((entry) => entry.objectIdHex === tuningObjectIdHex);
    const destinationKey = geometrySaveKey(sanitizedBundle.tuning.name, sanitizedBundle.folderPath);
    const conflict = hexboardBundles.find((entry) =>
      entry.objectIdHex !== tuningObjectIdHex && geometrySaveKey(entry.name, entry.folderPath) === destinationKey
    );
    if (conflict && (options.confirmOverwrite ?? true)) {
      const deletionWarning = currentEntry
        ? " The existing destination bundle will be permanently deleted after this bundle is saved."
        : " This permanently replaces the existing destination bundle.";
      if (!window.confirm(
        `Overwrite “${conflict.name}” in ${folderLabel(conflict.folderPath)} on HexBoard?${deletionWarning}`
      )) {
        setStatus("Save canceled");
        return false;
      }
    }
    if (conflict && !currentEntry) {
      sanitizedBundle = { ...sanitizedBundle, tuningObjectIdHex: conflict.objectIdHex };
      encoded = encodeTuningBundle(bundleForDeviceEncoding(sanitizedBundle));
    }
    if ((options.updateActive ?? true) && sanitizedBundle.objectIdHex !== activeBundle.objectIdHex) {
      setActiveBundleId(sanitizedBundle.objectIdHex);
    }
    const applyObjects = activeEncodedGeometryObjects(encoded, sanitizedBundle);
    const applySupported = (options.apply ?? true)
      && (sanitizedBundle.tuning.kind !== "scala" || centsTableRuntimeSupported);
    setSyncBusy(true);
    setTransferProgress(null);
    try {
      setStatus(`Saving ${sanitizedBundle.tuning.name}`);
      await geometryMaintenance(() => client.sendGeometryBundleSaveConfirmed(encoded.bundleFile, setTransferProgress));
      if (conflict && currentEntry) {
        await geometryMaintenance(() => client.deleteTuningsById([conflict.objectIdHex]));
      }
      if (applySupported) {
        setStatus(`Applying ${sanitizedBundle.tuning.name}`);
        await client.sendGeometryPreviewConfirmed(applyObjects,
          Boolean(deviceHello && (deviceHello.capabilityFlags & CapabilityFlag.AtomicGeometryPreview)));
        if (sanitizedBundle.objectIdHex === activeBundle.objectIdHex) {
          lastAutoSentGeometryKeyRef.current = liveSendKey;
        }
      }
      if (options.refresh ?? true) {
        await refreshHexBoardGeometryLibrary(`${prefix} ${sanitizedBundle.tuning.name} to HexBoard in ${folderLabel(sanitizedBundle.folderPath)}`);
      }
      setSavedDeviceContent(current => ({ ...current, [bundle.objectIdHex]: JSON.stringify(bundle) }));
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to save tuning bundle");
      return false;
    } finally {
      setTransferProgress(null);
      setSyncBusy(false);
    }
  }

  async function saveActiveBundleToHexBoard() {
    await saveBundleToHexBoard(activeBundle);
  }

  async function sendActiveBundlePreview(prefix = "Sent") {
    if (!transport.connected) {
      setStatus("Connect HexBoard before sending a tuning preview.");
      return;
    }
    if (!runtimeSendSupported) {
      setStatus("Connected firmware does not advertise cents-table runtime tuning.");
      return;
    }
    lastAutoSentGeometryKeyRef.current = liveSendKey;
    setSyncBusy(true);
    try {
      setStatus(`${prefix} ${activeBundle.tuning.name}…`);
      await client.sendGeometryPreviewConfirmed(activeApplyObjects,
        Boolean(deviceHello && (deviceHello.capabilityFlags & CapabilityFlag.AtomicGeometryPreview)));
      setStatus("Previewing on HexBoard · not saved");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to send tuning preview");
    } finally {
      setSyncBusy(false);
    }
  }

  useEffect(() => {
    if (!liveSend || syncBusy || !transport.connected || !runtimeSendSupported) {
      return;
    }
    if (lastAutoSentGeometryKeyRef.current === liveSendKey) {
      return;
    }
    if (skipNextLiveSendRef.current) {
      skipNextLiveSendRef.current = false;
      lastAutoSentGeometryKeyRef.current = liveSendKey;
      return;
    }
    const timeout = window.setTimeout(() => {
      lastAutoSentGeometryKeyRef.current = liveSendKey;
      void sendActiveBundlePreview("Auto-sent");
    }, 450);
    return () => window.clearTimeout(timeout);
  }, [liveSend, liveSendKey, runtimeSendSupported, syncBusy, transport]);

  async function verifyActiveBundleOnHexBoard() {
    if (!transport.connected) {
      setStatus("Connect HexBoard before verifying a tuning bundle.");
      return;
    }
    setSyncBusy(true);
    try {
      for (let index = 0; index < encodedBundle.objects.length; index += 1) {
        const object = encodedBundle.objects[index];
        setStatus(`Verifying ${object.name} (${index + 1}/${encodedBundle.objects.length})`);
        const record = await findDeviceGeometryObject(object);
        if (!record) {
          throw new Error(`Missing ${object.name} on HexBoard`);
        }
        const body = await client.readGeometryObject(object.objectType, record.handle);
        if (!bytesEqual(body, object.body)) {
          throw new Error(`HexBoard copy of ${object.name} does not match`);
        }
      }
      setStatus(`Verified ${activeBundle.tuning.name} on HexBoard`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to verify tuning bundle");
    } finally {
      setSyncBusy(false);
    }
  }

  return (
    <section
      className="geometryStudio layoutEditorWorkspace editorMode"
      onPointerDownCapture={(event) => commitIncludedDegreesIfLeaving(event.target)}
    >
      <EditorBar
        itemLabel="Tuning"
        library={{ open: libraryOpen, onOpen: () => setLibraryOpen(true) }}
        identity={<>
          <EditorBarField label="Name" grow>
            <NameInput fallback="User Tuning" value={activeBundle.tuning.name} onCommit={updateTuningName} />
          </EditorBarField>
          <EditorBarField label="Folder">
            <select
              value={creatingFolder ? newFolderOption : normalizeDisplayFolderPath(activeBundle.folderPath)}
              onChange={(event) => {
                setCreatingFolder(event.target.value === newFolderOption);
                if (event.target.value !== newFolderOption) updateBundleFolder(event.target.value);
              }}
            >
              {allFolders.map((folder) => (
                <option key={folder} value={folder}>{folderLabel(folder)}</option>
              ))}
              <option value={newFolderOption}>New folder…</option>
            </select>
          </EditorBarField>
        </>}
        status={<>
          <SaveState browser={hasDraft ? "draft" : "saved"} device={connected ? deviceSaved ? "saved" : "unsaved" : "offline"} error={drafts.error || undefined} />
          <span role="status">{status !== "Ready" ? status : ""}</span>
          {transferProgress ? (
            <span className="geometryTransferProgress">
              <progress
                aria-label={`${transferProgress.direction === "upload" ? "Uploading" : "Downloading"} tuning bundle`}
                max={transferProgress.totalBytes}
                value={transferProgress.transferredBytes}
              />
              <span> {Math.floor((transferProgress.transferredBytes * 100) / Math.max(1, transferProgress.totalBytes))}%</span>
            </span>
          ) : null}
        </>}
        tools={<>
          {connected ? <>
            <label className="checkField liveSendControl">
              <input
                checked={liveSend}
                disabled={!runtimeSendSupported}
                type="checkbox"
                onChange={(event) => {
                  skipNextLiveSendRef.current = true;
                  setLiveSend(event.target.checked);
                }}
              />
              <span>Live preview</span>
            </label>
            <button disabled={syncBusy || !runtimeSendSupported} type="button" onClick={() => void sendActiveBundlePreview("Sent")}>Preview on HexBoard</button>
          </> : null}
          <div className="editorBarGroup" role="group" aria-label="History">
            <button
              aria-label="Undo edit"
              disabled={!canUndoLayoutEdit}
              title={canUndoLayoutEdit ? `Undo ${undoLayoutHistoryRef.current.at(-1)?.label}` : "Nothing to undo"}
              type="button"
              onClick={undoLayoutEdit}
            >
              <LayoutToolbarIcon kind="undo" />
            </button>
            <button
              aria-label="Redo edit"
              disabled={!canRedoLayoutEdit}
              title={canRedoLayoutEdit ? `Redo ${redoLayoutHistoryRef.current.at(-1)?.label}` : "Nothing to redo"}
              type="button"
              onClick={redoLayoutEdit}
            >
              <LayoutToolbarIcon kind="redo" />
            </button>
          </div>
        </>}
        saveBrowser={{ onClick: saveBrowserTuning, disabled: !hasDraft, title: hasDraft ? undefined : "No changes to save" }}
        saveHexBoard={{ onClick: () => void saveActiveBundleToHexBoard(), disabled: !connected || syncBusy, title: connected ? undefined : "Connect a HexBoard to save on it" }}
        menu={<>
          <button type="button" onClick={() => downloadBundleFile(activeBundle)}>Export file</button>
          <button disabled={!hasDraft} type="button" onClick={discardTuningDraft}>Discard draft</button>
        </>}
      />
      {creatingFolder ? (
        <NewFolderForm
          maxLength={GeometryMenuTextMaxLength}
          onCancel={() => setCreatingFolder(false)}
          onCreate={(name) => {
            if (!name.trim()) return false;
            updateBundleFolder(name);
            return true;
          }}
        />
      ) : null}


      <aside className="panel stack layoutEditorSidebar">
        <input ref={scalaInputRef} className="hiddenFileInput" type="file" accept=".scl,text/plain" onChange={(event) => void importScalaFile(event)} />

        <input ref={bundleInputRef} className="hiddenFileInput" type="file" accept="application/json,.json" multiple onChange={(event) => void importBundleFile(event)} />
        <nav className="segmentedTabs" aria-label="Tuning editing workflow">
          {geometryWorkspaceTabs.map((tab) => (
            <button
              aria-current={activeWorkspaceTab === tab.key ? "step" : undefined}
              key={tab.key}
              onClick={() => setActiveWorkspaceTab(tab.key)}
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <h3 className="visuallyHidden">{geometryWorkspaceCopy[activeWorkspaceTab].title} settings</h3>

        {activeWorkspaceTab === "tuning" ? (
          <section className="editorSection">
            <h3>Pitch system</h3>
            <label className="field">
              <span>Type</span>
              <select value={activeBundle.tuning.kind} onChange={(event) => setTuningKind(event.target.value as TuningBundleTuning["kind"])}>
                <option value="edo">Equal divisions of a period (EDO)</option>
                <option value="equal-step">Fixed cents per step</option>
                <option value="scala">Scala .scl</option>
              </select>
            </label>
            <TuningControls
              tuning={activeBundle.tuning}
              onEdoChange={updateEdoTuning}
              onEqualStepChange={updateEqualStepTuning}
              onScalaChange={updateScalaTuning}
              onImportScala={() => scalaInputRef.current?.click()}
              keyLabelsDraft={keyLabelsDraft}
              keyLabelsError={keyLabelsError}
              keyLabelsInputRef={keyLabelsInputRef}
              onKeyLabelsBlur={commitKeyLabels}
              onKeyLabelsChange={(text) => {
                setKeyLabelsDraft(text);
                setKeyLabelsError("");
              }}
            />
            {dynamicJiSupported || activeBundle.ratios ? <TuningRatiosControls key={activeBundle.objectIdHex} ratios={activeBundle.ratios} periodCents={tuningPeriodCents(activeBundle.tuning)}
              onChange={(ratios) => updateActiveBundle(({ ratios: _, ...bundle }) => ratios ? { ...bundle, ratios } : bundle)} /> : null}
          </section>
        ) : null}

        {activeWorkspaceTab === "layout" ? (
          <section className="editorSection">
            <h3>Key mapping</h3>
            <div className="fieldGrid">
              <label className="field">
                <span>Active layout</span>
                <select value={activeLayout.objectIdHex} onChange={(event) => setActiveLayoutId(event.target.value)}>
                  {activeBundle.layouts.map((layout) => (
                    <option value={layout.objectIdHex} key={layout.objectIdHex}>{layout.name}</option>
                  ))}
                </select>
              </label>
              <div className="itemActionRow">
                <button
                  disabled={activeBundle.layouts.length >= GeometryLayoutScaleMaxCount}
                  title={`Up to ${GeometryLayoutScaleMaxCount} layouts per tuning`}
                  type="button"
                  onClick={addNewLayout}
                  aria-label="New layout"
                >New</button>
                <button aria-label="Reorder layouts" type="button" onClick={() => openBundleItemOrderDialog("layout")}>Reorder</button>
                <button aria-label="Delete layout" className="warning" type="button" onClick={deleteActiveLayout}>Delete</button>
              </div>
              <label className="field">
                <span>Layout name</span>
                <NameInput fallback="User Layout" value={activeLayout.name} onCommit={(name) => updateLayout({ name })} />
              </label>
              <label className="field">
                <span>Center key</span>
                <div className="fieldControlRow">
                  <DeferredNumberInput
                    integer
                    min={0}
                    max={139}
                    value={activeLayout.centerButton}
                    onCommit={(value) => {
                      const centerButton = noteButtonIndexOrFallback(value, activeLayout.centerButton);
                      updateLayout({ centerButton });
                      return centerButton;
                    }}
                    {...layoutGuideProps("center")}
                  />
                  <button type="button" onClick={() => updateLayout({ centerButton: selectedButton })}>Use selected</button>
                </div>
              </label>
              <label className="field">
                <span>{axisLabels.across}</span>
                <DeferredNumberInput
                  integer
                  value={activeLayout.acrossSteps}
                  onCommit={(value) => updateLayout({ acrossSteps: value })}
                  {...layoutGuideProps("across")}
                />
              </label>
              <label className="field">
                <span>{axisLabels.upRight}</span>
                <DeferredNumberInput
                  integer
                  value={activeLayout.upRightSteps}
                  onCommit={(value) => updateLayout({ upRightSteps: value })}
                  {...layoutGuideProps("upRight")}
                />
              </label>
              <label className="field">
                <span>Device rotation</span>
                <select value={activeLayout.deviceRotationSteps} onChange={(event) => updateLayout({ deviceRotationSteps: Number(event.target.value) })}>
                  <option value={0}>0°</option>
                  <option value={1}>90°</option>
                  <option value={2}>180°</option>
                  <option value={3}>270°</option>
                </select>
                <small className="muted">Changes the physical/display orientation, not the musical axes.</small>
              </label>
            </div>
          </section>
        ) : null}

        {activeWorkspaceTab === "scale" ? (
          <section className="editorSection">
            <h3>Scale degrees</h3>
            <div className="fieldGrid">
              <label className="field">
                <span>Active scale</span>
                <select
                  value={activeScale.objectIdHex}
                  onChange={(event) => updateActiveBundle((bundle) => ({ ...bundle, activeScaleIdHex: event.target.value }))}
                >
                  {activeBundle.scales.map((scale) => (
                    <option value={scale.objectIdHex} key={scale.objectIdHex}>{scale.name}</option>
                  ))}
                </select>
              </label>
              <div className="itemActionRow">
                <button
                  disabled={activeBundle.scales.length >= GeometryLayoutScaleMaxCount}
                  title={`Up to ${GeometryLayoutScaleMaxCount} scales per tuning`}
                  type="button"
                  onClick={addNewScale}
                  aria-label="New scale"
                >New</button>
                <button aria-label="Reorder scales" type="button" onClick={() => openBundleItemOrderDialog("scale")}>Reorder</button>
                <button aria-label="Delete scale" className="warning" disabled={activeScaleIsAllNotes} type="button" onClick={deleteActiveScale}>Delete</button>
              </div>
              <label className="field">
                <span>Scale name</span>
                <NameInput
                  disabled={activeScaleIsAllNotes}
                  fallback="User Scale"
                  value={activeScale.name}
                  onCommit={(name) => updateActiveScale((scale) => ({ ...scale, name: clampGeometryMenuText(name, "User Scale") }))}
                />
              </label>
              <div className="degreePicker" role="group" aria-label="Scale notes">
                {Array.from({ length: tuningCycleLength(activeBundle.tuning) }, (_, degree) => {
                  const included = activeScaleIsAllNotes || activeScale.includedDegrees.includes(degree);
                  return <button key={degree} type="button" aria-label={`Include ${activeBundle.tuning.keyLabels[degree] ?? degree}, degree ${degree}`} aria-pressed={included}
                    disabled={activeScaleIsAllNotes || (included && activeScale.includedDegrees.length === 1)}
                    style={{ "--degree-color": colorToCss(activeBundle.palette.degreeColors[degree] ?? createDefaultDegreeColors(tuningCycleLength(activeBundle.tuning))[degree]) } as CSSProperties}
                    onClick={() => updateActiveScale(scale => ({ ...scale, includedDegrees: included ? scale.includedDegrees.filter(value => value !== degree) : [...scale.includedDegrees, degree].sort((a,b) => a-b) }))}>
                    {activeBundle.tuning.keyLabels[degree] ?? degree}
                  </button>;
                })}
              </div>
              {activeScaleIsAllNotes ? <small className="muted">All Notes includes every degree. Create a scale to choose notes.</small> : null}
              <details className="compactDisclosure"><summary>Edit degrees as text</summary>
              <label className={includedDegreesError ? "field invalidField" : "field"}>
                <span>Included degrees</span>
                <input
                  aria-invalid={includedDegreesError ? "true" : "false"}
                  disabled={activeScaleIsAllNotes}
                  onBlurCapture={(event) => commitIncludedDegrees(event.target.value)}
                  onChange={(event) => {
                    setIncludedDegreesDraft(event.target.value);
                    setIncludedDegreesError("");
                  }}
                  onKeyDown={commitIncludedDegreesOnKey}
                  ref={includedDegreesInputRef}
                  value={includedDegreesDraft}
                />
                {includedDegreesError ? <small className="fieldError">{includedDegreesError}</small> : null}
              </label>
              </details>
            </div>
          </section>
        ) : null}

      </aside>

      <div className="layoutEditorMainColumn">
        <section className="panel stack boardPanel">
          <div className="boardPanelHeading">
            <div>
              <span className="eyebrow">Live preview</span>
              <h3>HexBoard key map</h3>
            </div>
            <div className="previewContext">
              <span>{activeLayout.name}</span>
              <span>{activeScale.name}</span>
            </div>
          </div>
          <div className="brushToolbar">
            <div className="paintToolGroup boardModeSelector" role="group" aria-label="Board interaction mode">
              <button type="button" title="Select keys to edit their notes or settings" aria-pressed={!paintbrushMode} onClick={() => { endPaintStroke(); setPaintbrushMode(false); }}>Select</button>
              <button type="button" title="Click or drag to apply the chosen color" aria-pressed={paintbrushMode && paintTool === "brush"} onClick={() => { endPaintStroke(); if (!customColorModeActive) updateDefaultColorMode(ColorMode.Custom); setPaintbrushMode(true); setPaintTool("brush"); }}>Paint</button>
              <button type="button" title="Copy a key’s color, then return to Paint" aria-pressed={paintbrushMode && paintTool === "eyedropper"} onClick={() => { endPaintStroke(); if (!customColorModeActive) updateDefaultColorMode(ColorMode.Custom); setPaintbrushMode(true); setPaintTool("eyedropper"); }}>Pick color</button>
            </div>
            <label className="toolbarSelectField">
              <span>Color mode</span>
              <select
                value={activeBundle.palette.defaultColorMode}
                onChange={(event) => updateDefaultColorMode(Number(event.target.value) as ColorModeValue)}
              >
                {colorModeOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            {paintbrushMode ? <>
            <label className="toolbarSelectField">
              <span>Target</span>
              <select
                disabled={!customColorModeActive}
                value={paintTarget}
                onChange={(event) => {
                  endPaintStroke();
                  setPaintTarget(event.target.value as PaintTarget);
                }}
              >
                <option value="button">Button overrides</option>
                <option value="degree">Scale degrees</option>
              </select>
            </label>
            <label className="brushColorField">
              <span>Color</span>
              <input
                aria-label="Brush color"
                disabled={!customColorModeActive}
                type="color"
                value={scaleDegreeColorToHex(paintbrushColor)}
                onChange={(event) => setPaintbrushColor((current) => hexToScaleDegreeColor(event.target.value, current))}
              />
            </label>
            <button
              disabled={!customColorModeActive}
              type="button"
              onClick={() => {
                endPaintStroke();
                resetAllButtonColors();
              }}
            >
              Reset colors
            </button>
            </> : null}
            <label className="checkField"><input type="checkbox" checked={showButtonNumbers} onChange={event => setShowButtonNumbers(event.target.checked)} />Key numbers</label>
          </div>
          <div className="layoutTransformToolbar" role="toolbar" aria-label="Layout editing">
            <label className="toolbarSelectField"><span>Transform</span><select aria-label="Transform scope" value={transformScope} onChange={event => setTransformScope(event.target.value as "layout" | "keys")}><option value="layout">Whole layout</option><option value="keys">Selected keys</option></select></label>
            <div className="layoutToolbarGroup" aria-label="Transpose">
              <button aria-label="Transpose down one step" disabled={!canTransformSelection} title="Transpose down one tuning step" type="button" onClick={() => transposeFromLayoutToolbar(-1)}>
                <span aria-hidden="true" className="layoutToolbarTextIcon">−1</span>
              </button>
              <button aria-label="Transpose up one step" disabled={!canTransformSelection} title="Transpose up one tuning step" type="button" onClick={() => transposeFromLayoutToolbar(1)}>
                <span aria-hidden="true" className="layoutToolbarTextIcon">+1</span>
              </button>
            </div>
            <span aria-hidden="true" className="layoutToolbarDivider" />
            <div className="layoutToolbarGroup" aria-label="Rotate">
              <button aria-label="Rotate counterclockwise" disabled={!canTransformSelection} title="Rotate 60° counterclockwise around the primary key" type="button" onClick={() => applyLayoutSpatialTransform("rotate-counterclockwise", "counterclockwise rotation")}>
                <LayoutToolbarIcon kind="rotate-counterclockwise" />
              </button>
              <button aria-label="Rotate clockwise" disabled={!canTransformSelection} title="Rotate 60° clockwise around the primary key" type="button" onClick={() => applyLayoutSpatialTransform("rotate-clockwise", "clockwise rotation")}>
                <LayoutToolbarIcon kind="rotate-clockwise" />
              </button>
            </div>
            <span aria-hidden="true" className="layoutToolbarDivider" />
            <div className="layoutToolbarGroup" aria-label="Mirror">
              <button aria-label="Mirror horizontally" disabled={!canTransformSelection} title="Mirror left/right for the current device rotation" type="button" onClick={() => applyLayoutSpatialTransform(deviceRelativeMirrorTransform(activeLayout.deviceRotationSteps, "horizontal"), "horizontal mirror")}>
                <LayoutToolbarIcon kind="mirror-horizontal" />
              </button>
              <button aria-label="Mirror vertically" disabled={!canTransformSelection} title="Mirror up/down for the current device rotation" type="button" onClick={() => applyLayoutSpatialTransform(deviceRelativeMirrorTransform(activeLayout.deviceRotationSteps, "vertical"), "vertical mirror")}>
                <LayoutToolbarIcon kind="mirror-vertical" />
              </button>
            </div>
            <span className="selectionStatus layoutSelectionStatus" aria-live="polite">
              <span className="selectionStatusItem">
                {selectedTransformCount > 0 ? <span aria-hidden="true" className="selectionStatusSwatch" /> : null}
                {selectedTransformCount} selected
                {selectedOffGridCoordinates.length > 0 ? ` · ${selectedOffGridCoordinates.length} outside board` : ""}
              </span>
              {selectedTransformCount > 0 ? (
                <span className="selectionStatusItem">
                  <span aria-hidden="true" className="selectionStatusSwatch primary" />
                  Pivot: key {selectedButton}
                </span>
              ) : null}
              {selectedTransformCount > 0 ? (
                <span className="layoutTransformMode">
                  {wholeLayoutSelection ? "" : "Key overrides"}
                </span>
              ) : null}
            </span>
            {selectedTransformCount > 0 ? (
              <button
                className="layoutDeselectButton"
                type="button"
                onClick={() => {
                  setSelectedButtons([]);
                  setSelectedOffGridCoordinates([]);
                }}
              >
                Deselect All
              </button>
            ) : null}
          </div>
          <div className="hexBoardScroll" ref={boardPreviewRef} style={{ height: boardPreviewHeight }} aria-label="Key map preview">
            <div className="hexBoardFrame" style={{ width: previewWidth * boardPreviewScale, height: previewHeight * boardPreviewScale }}>
            <div
              className={[
                "hexBoardSurface",
                paintbrushMode ? "paintbrushSurface" : "",
                paintbrushMode && paintTool === "eyedropper" ? "eyedropperSurface" : ""
              ].filter(Boolean).join(" ")}
              aria-label="HexBoard key layout preview"
              onPointerCancel={endPaintStroke}
              onPointerDown={beginPaintStroke}
              onPointerLeave={endPaintStroke}
              onPointerMove={continuePaintStroke}
              onPointerUp={endPaintStroke}
              style={{ transform: `translate(-50%, -50%) scale(${boardPreviewScale}) rotate(${activeLayout.deviceRotationSteps * 90}deg)` }}
            >
              {guideHalos.map((halo) => (
                <div
                  aria-hidden="true"
                  className={`hexGuideHalo ${halo.tone === "red" ? "redGuideHalo" : "greenGuideHalo"}`}
                  key={`${halo.tone}-${halo.key.index}`}
                  style={{
                    left: `${previewHexInset + (halo.key.coordCol * previewHexHalfStepX)}px`,
                    top: `${previewHexInset + (halo.key.row * previewHexRowStepY)}px`
                  }}
                />
              ))}
              {previewKeys.filter((item) => selectedButtonSet.has(item.key.index)).map((item) => (
                <div
                  aria-hidden="true"
                  className={`hexSelectionHalo ${item.key.index === selectedButton ? "primarySelectionHalo" : ""}`}
                  key={`selection-${item.key.index}`}
                  style={{
                    left: `${previewHexInset + (item.key.coordCol * previewHexHalfStepX)}px`,
                    top: `${previewHexInset + (item.key.row * previewHexRowStepY)}px`
                  }}
                />
              ))}
              {previewKeys.map((item) => (
                <button
                  aria-label={`Button ${item.key.index}, ${item.role}, step ${item.stepsFromC}`}
                  aria-pressed={selectedButtonSet.has(item.key.index)}
                  className={[
                    "hexKey",
                    selectedTransformCount > 0 && item.key.index === selectedButton ? "pivotKey" : "",
                    item.role === "unused" ? "unusedKey" : "",
                    !item.inScale ? "outOfScaleKey" : "",
                    item.colorSource === "button" ? "manualColorKey" : "",
                    item.noteSource === "button" ? "manualNoteKey" : "",
                    selectedButtonSet.has(item.key.index) ? "selectedKey" : "",
                    item.key.index === activeLayout.centerButton ? "centerKey" : "",
                    item.key.index === guideOriginIndex ? "guideOriginKey" : "",
                    item.key.index === guideTargetIndex ? "guideTargetKey" : ""
                  ].filter(Boolean).join(" ")}
                  data-preview-button-index={item.key.index}
                  key={item.key.index}
                  onClick={(event) => {
                    if (!paintbrushMode) {
                      selectPreviewButton(item.key.index, event);
                    }
                  }}
                  style={{
                    left: `${previewHexInset + 2 + (item.key.coordCol * previewHexHalfStepX)}px`,
                    top: `${previewHexInset + 2 + (item.key.row * previewHexRowStepY)}px`,
                    backgroundColor: colorToCss(item.color)
                  }}
                  type="button"
                >
                  <span className="hexKeyLabel" style={{ transform: `rotate(${-activeLayout.deviceRotationSteps * 90}deg)` }}>
                    <span>{item.role !== "note" ? "off" : item.override?.action?.kind === "direct-midi" ? `M${item.override.action.midiNote}` : item.override?.action?.kind === "chord" ? "chord" : activeBundle.tuning.keyLabels[item.degree] ?? item.degree}</span>
                    {showButtonNumbers ? <small>{item.key.index}</small> : null}
                  </span>
                </button>
              ))}
            </div>
            </div>
          </div>
        </section>

        <details className="panel selectedKeyPanel">
          <summary className="selectedKeyHeading">
            <div>
              <span className="eyebrow">Key inspector</span>
              <strong>{selectedButtons.length > 1 ? `${selectedButtons.length} keys selected` : `Button ${selectedPreview.key.index}`}</strong>
              <span>{selectedButtons.length > 1 ? `Primary button ${selectedPreview.key.index}` : `row ${selectedPreview.key.row} · column ${selectedPreview.key.column}`}</span>
            </div>
            <div className="keySummaryBadges">
              {selectedPreview.role === "note" ? (
                <>
                  <span className="metaBadge">{selectedPitchLabel} · {formatHertz(selectedFrequencyHz)}</span>
                  <span className={selectedPreview.inScale ? "keyStateBadge inScale" : "keyStateBadge outOfScale"}>
                    {selectedPreview.inScale ? "In scale" : "Out of scale"}
                  </span>
                </>
              ) : (
                <span className="keyStateBadge off">Off</span>
              )}
            </div>
          </summary>
          <div className="selectedKeyContent stack">
            {selectedButtons.length > 1 ? (
              <section className="keyInspectorSection bulkKeySection">
                <h3>Bulk pitch</h3>
                <p className="muted">Shift-click selects a range. Ctrl-click or Command-click toggles individual keys.</p>
                <div className="row">
                  <button type="button" onClick={() => transposeSelectedButtons(-1)}>−1 step</button>
                  <button type="button" onClick={() => transposeSelectedButtons(1)}>+1 step</button>
                  <button type="button" onClick={() => transposeSelectedButtons(-activeCycleLength)}>−1 period</button>
                  <button type="button" onClick={() => transposeSelectedButtons(activeCycleLength)}>+1 period</button>
                  <button className="warning" type="button" onClick={resetSelectedButtonOverrides}>Reset selected</button>
                </div>
              </section>
            ) : null}
            {selectedPreview.role === "note" ? (
              <section className="keyInspectorSection">
                <h3>Pitch</h3>
                <div className="keyFacts">
                  <div>
                    <span>Layout step</span>
                    <strong>{selectedPreview.generatedStepsFromC}</strong>
                  </div>
                  <div>
                    <span>Scale degree</span>
                    <strong>{selectedPreview.degree}</strong>
                  </div>
                </div>
                <label className="checkField keyOverrideToggle">
                  <input
                    checked={selectedPreview.noteSource === "button"}
                    type="checkbox"
                    onChange={(event) => setSelectedNoteSource(event.target.checked ? "button" : "generated")}
                  />
                  <span>Override pitch</span>
                </label>
                {selectedPreview.noteSource === "button" ? (
                  <label className="field">
                    <span>Step from C</span>
                    <div className="fieldControlRow">
                      <DeferredNumberInput
                        integer
                        value={selectedPreview.stepsFromC}
                        onCommit={(value) => updateButtonOverride(selectedPreview.key.index, { stepsFromC: value })}
                      />
                      <button type="button" onClick={() => setSelectedNoteSource("generated")}>Use layout</button>
                    </div>
                  </label>
                ) : null}
                <details className="keyAdvancedDetails">
                  <summary>Advanced pitch details</summary>
                  <div>
                    <span>From reference</span>
                    <strong>{formatSignedInteger(selectedStepsFromReference)} steps · {formatCents(selectedPitchCents)}</strong>
                  </div>
                </details>
              </section>
            ) : null}

            <section className="keyInspectorSection keyOutputSection">
              <h3>Output</h3>
              <div className="stack compactStack">
                  <p className="muted">Choose the normal tuned note, a fixed MIDI note, a chord, or turn this key off.</p>
                  {selectedButtons.length > 1 ? <small className="muted">These settings apply to primary button {selectedPreview.key.index} only.</small> : null}
                  <label className="field">
                    <span>Key output</span>
                    <select value={selectedOutputMode} onChange={(event) => setSelectedOutputMode(event.target.value as KeyOutputMode)}>
                      <option value="tuned">Tuned note</option>
                      <option value="direct-midi">Direct MIDI note</option>
                      <option value="chord">Chord</option>
                      <option value="off">Off</option>
                    </select>
                  </label>

                  {selectedOutputMode === "direct-midi" && selectedAction?.kind === "direct-midi" ? (
                    <div className="keyOutputGrid">
                      <label className="field">
                        <span>MIDI note</span>
                        <DeferredNumberInput
                          integer
                          max={127}
                          min={0}
                          value={selectedAction.midiNote}
                          onCommit={(value) => setSelectedAction({ ...selectedAction, midiNote: value })}
                        />
                      </label>
                      <label className="field">
                        <span>MIDI channel</span>
                        <DeferredNumberInput
                          integer
                          max={16}
                          min={1}
                          value={selectedAction.midiChannel}
                          onCommit={(value) => setSelectedAction({ ...selectedAction, midiChannel: value })}
                        />
                      </label>
                    </div>
                  ) : null}

                  {selectedOutputMode === "chord" && selectedAction?.kind === "chord" && selectedChordAction ? (
                    <>
                      <div className="fieldControlRow">
                        <label className="field growField">
                          <span>Chord shape</span>
                          <select value={selectedChordAction.id} onChange={(event) => assignSelectedChordAction(Number(event.target.value))}>
                            {activeLayout.chordActions.map((action) => <option key={action.id} value={action.id}>{action.name}</option>)}
                          </select>
                        </label>
                        <button type="button" onClick={createAndAssignChordAction}>New shape</button>
                      </div>
                      <label className="field">
                        <span>Shape name</span>
                        <NameInput fallback={`Chord ${selectedChordAction.id}`} value={selectedChordAction.name} onCommit={(name) => updateSelectedChordAction({ name })} />
                      </label>
                      <label className="field">
                        <span>Interval units</span>
                        <select
                          value={selectedChordAction.pitchMode}
                          onChange={(event) => {
                            const pitchMode = event.target.value as TuningBundleChordAction["pitchMode"];
                            updateSelectedChordAction({ pitchMode });
                            setSelectedAction({
                              ...selectedAction,
                              rootMidiNote: pitchMode === "midi-semitones" ? selectedAction.rootMidiNote ?? selectedNearestMidiNote : undefined
                            });
                          }}
                        >
                          <option value="tuning-steps">Current tuning steps</option>
                          <option value="midi-semitones">MIDI semitones</option>
                        </select>
                      </label>
                      <label className="field">
                        <span>{selectedChordAction.pitchMode === "tuning-steps" ? "Tuning-step intervals" : "Semitone intervals"}</span>
                        <ChordIntervalsInput value={selectedChordAction.intervals} onCommit={(intervals) => updateSelectedChordAction({ intervals })} />
                        <small>Up to four tones, relative to the key. Example: 0, 4, 7.</small>
                      </label>
                      {selectedChordAction.pitchMode === "midi-semitones" ? (
                        <div className="keyOutputGrid">
                          <label className="field">
                            <span>Root MIDI note</span>
                            <DeferredNumberInput
                              integer
                              max={127}
                              min={0}
                              value={selectedAction.rootMidiNote ?? selectedNearestMidiNote}
                              onCommit={(value) => setSelectedAction({ ...selectedAction, rootMidiNote: value })}
                            />
                          </label>
                          <label className="field">
                            <span>MIDI channel</span>
                            <DeferredNumberInput
                              integer
                              max={16}
                              min={1}
                              value={selectedChordAction.midiChannel}
                              onCommit={(value) => updateSelectedChordAction({ midiChannel: value })}
                            />
                          </label>
                        </div>
                      ) : (
                        <small className="muted">Tuning-step chords follow the active tuning and MIDI/MPE routing settings.</small>
                      )}
                    </>
                  ) : null}
              </div>
            </section>

            <section className="keyInspectorSection">
              <h3>Color</h3>
              <div className="keyColorSummary">
                <span
                  aria-hidden="true"
                  className="keyColorSwatch"
                  style={{ backgroundColor: colorToCss(customColorModeActive ? selectedEditableColor : selectedPreview.color) }}
                />
                <div>
                  <strong>{selectedPreview.colorSource === "button" ? "This key" : `Degree ${selectedPreview.degree}`}</strong>
                  <span>{selectedPreview.colorSource === "button" ? "Key override" : `${activeColorModeLabel} color`}</span>
                </div>
              </div>
              {customColorModeActive ? (
                <>
                  <div className="keyColorControls">
                    <label className="keyColorPicker">
                      <span>Color</span>
                      <input
                        aria-label="Selected key color"
                        type="color"
                        value={scaleDegreeColorToHex(selectedEditableColor)}
                        onChange={(event) => updateSelectedColorFromHex(event.target.value)}
                      />
                    </label>
                    {selectedPreview.colorSource === "button" ? (
                      <button type="button" onClick={() => setSelectedColorSource("degree")}>Use degree color</button>
                    ) : (
                      <button type="button" onClick={() => setSelectedColorSource("button")}>Override this key</button>
                    )}
                  </div>
                  <small className="muted">
                    {selectedPreview.colorSource === "button"
                      ? "This color applies only to the selected key."
                      : `Changing this color updates every key using degree ${selectedPreview.degree}.`}
                  </small>
                </>
              ) : (
                <div className="keyColorInactive">
                  <span>Colors currently follow {activeColorModeLabel} mode.</span>
                  <button type="button" onClick={() => updateDefaultColorMode(ColorMode.Custom)}>Switch to Custom</button>
                </div>
              )}
            </section>

            <div className="keyResetRow">
              <span>{selectedPreview.override ? "This key has custom settings." : "This key follows the layout defaults."}</span>
              <button
                className="warning"
                disabled={!selectedPreview.override}
                type="button"
                onClick={() => resetButtonOverride(selectedPreview.key.index)}
              >
                Reset all key overrides
              </button>
            </div>
          </div>
        </details>
        <details className="panel protocolDebugPanel editorProtocolDebugPanel">
          <summary>
            <span>Developer details</span>
          </summary>
          <button disabled={!connected || syncBusy} type="button" onClick={() => void verifyActiveBundleOnHexBoard()}>Verify tuning</button>
          <p className="muted">Values are saved at firmware-native 32-bit precision.</p>
          <pre className="dataPreview">{encodedPreview}</pre>
        </details>
      </div>

      {libraryOpen ? (
        <LibraryDialog
          title="Tuning library"
          onClose={() => setLibraryOpen(false)}
          actions={<>
            <button className="primary" type="button" onClick={addNewBundle}>New tuning</button>
            <button type="button" onClick={() => bundleInputRef.current?.click()}>Import files</button>
            <FolderControls
                folderLabel={folderLabel}
                folders={customFolders.filter((folder) => folder !== rootFolderPath)}
                itemCount={(folder) => bundles.filter((bundle) => normalizeDisplayFolderPath(bundle.folderPath) === folder).length}
                itemLabel="tuning"
                maxLength={GeometryMenuTextMaxLength}
                newFolder={newFolder}
                onCreate={addFolder}
                onDelete={deleteFolder}
                onNewFolderChange={(value) => setNewFolder(value.slice(0, GeometryMenuTextMaxLength))}
              />
          </>}
          hint="Click a tuning to open it. Drag rows to set the menu order."
          status={status === "Ready" ? undefined : status}
          overlays={geometryOrganizationRequest ? (
          <OrganizeLibraryItemDialog
            itemLabel="tuning bundle"
            libraryLabel={geometryOrganizationRequest.space === "computer" ? "Browser Library" : "HexBoard Library"}
            name={geometryOrganizationRequest.space === "computer"
              ? geometryOrganizationRequest.bundle.tuning.name
              : geometryOrganizationRequest.entry.name}
            folderPath={geometryOrganizationRequest.space === "computer"
              ? geometryOrganizationRequest.bundle.folderPath
              : geometryOrganizationRequest.entry.folderPath}
            folders={geometryOrganizationRequest.space === "computer" ? computerFolders : hexboardFolders}
            maxNameLength={GeometryMenuTextMaxLength}
            maxFolderLength={GeometryMenuTextMaxLength}
            normalizeName={(value) => clampGeometryMenuText(value, "User Tuning")}
            normalizeFolderPath={normalizeDisplayFolderPath}
            folderLabel={folderLabel}
            findConflict={(name, folderPath) => geometryOrganizationConflictSummary(
              geometryOrganizationRequest,
              name,
              folderPath
            )}
            onCancel={() => setGeometryOrganizationRequest(null)}
            onSave={(name, folderPath) => organizeGeometryInPlace(geometryOrganizationRequest, name, folderPath)}
          />
        ) : null}
        >
              <GeometryLibrarySpacePanel
                title="Browser Library"
                subtitle="Saved in this browser"
                space="computer"
                bundles={bundles}
                folders={computerFolders}
                selectedFolder={folderFilters.computer}
                selectedIds={selectedGeometryIds.computer}
                bulkBusy={syncBusy}
                connected={connected}
                draftIds={Object.keys(drafts.entries).filter(id => !sameContent(drafts.entries[id].value, drafts.entries[id].base))}
                activeBundleId={activeBundle.objectIdHex}
                onFolderSelect={selectFolderFilter}
                onOpen={openBundle}
                onOrganize={(bundle) => setGeometryOrganizationRequest({ space: "computer", bundle })}
                onSelectionChange={setGeometrySelected}
                onSelectVisible={selectVisibleGeometry}
                onClearSelection={clearGeometrySelection}
                onBulkTransfer={(space) => void transferSelectedGeometry(space)}
                onBulkExport={(space) => void exportSelectedGeometry(space)}
                onBulkDelete={(space) => void deleteSelectedGeometry(space)}
                onUpload={(bundle) => void saveBundleToHexBoard(bundle)}
                onExport={downloadBundleFile}
                onErase={deleteBundle}
                onReorder={reorderComputerLibrary}
              />
              <HexBoardGeometryLibraryPanel
                connected={connected}
                entries={hexboardBundles}
                rescueActive={hexboardRescueActive}
                folders={hexboardFolders}
                selectedFolder={folderFilters.hexboard}
                selectedIds={selectedGeometryIds.hexboard}
                onFolderSelect={selectFolderFilter}
                onOpen={(entry) => void openHexBoardGeometryBundle(entry)}
                onOrganize={(entry) => setGeometryOrganizationRequest({ space: "hexboard", entry })}
                onSelectionChange={setGeometrySelected}
                onSelectVisible={selectVisibleGeometry}
                onClearSelection={clearGeometrySelection}
                onBulkTransfer={(space) => void transferSelectedGeometry(space)}
                onBulkExport={(space) => void exportSelectedGeometry(space)}
                onBulkDelete={(space) => void deleteSelectedGeometry(space)}
                onDownload={(entry) => void downloadHexBoardGeometryBundle(entry)}
                onExport={(entry) => void exportHexBoardGeometryBundle(entry)}
                onErase={(entry) => void eraseHexBoardGeometryBundle(entry)}
                onReorder={reorderHexBoardLibrary}
                onRefresh={() => void refreshHexBoardGeometryLibrary()}
                reorderDisabled={syncBusy}
              />
        </LibraryDialog>
      ) : null}

      {bundleItemOrderDialog ? (
        <div className="modalOverlay" role="presentation" onMouseDown={() => setBundleItemOrderDialog(null)}>
          <div
            aria-labelledby="bundleItemOrderTitle"
            aria-modal="true"
            className="modalPanel stack bundleItemOrderDialog"
            role="dialog"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div>
              <span className="eyebrow">Menu order</span>
              <h3 id="bundleItemOrderTitle">Reorder {bundleItemOrderDialog.kind}s</h3>
              <p className="muted">
                Drag items into place. The first item becomes the default when this tuning is loaded.
              </p>
            </div>
            <ol className="bundleItemOrderList">
              {bundleItemOrderDialog.objectIds.map((objectIdHex, index) => {
                const source = bundleItemOrderDialog.kind === "layout" ? activeBundle.layouts : activeBundle.scales;
                const item = source.find((candidate) => candidate.objectIdHex === objectIdHex);
                if (!item) return null;
                return (
                  <li
                    className="bundleItemOrderRow"
                    draggable
                    key={objectIdHex}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                    }}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData(bundleItemOrderDragMime, objectIdHex);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const draggedId = event.dataTransfer.getData(bundleItemOrderDragMime);
                      if (draggedId) reorderBundleItemDraft(draggedId, objectIdHex);
                    }}
                  >
                    <span aria-hidden="true" className="bundleItemDragHandle">⋮⋮</span>
                    <span className="bundleItemOrderPosition">{index + 1}</span>
                    <strong>{item.name}</strong>
                    <span className="bundleItemOrderButtons">
                      <button aria-label={`Move ${item.name} up`} disabled={index === 0} type="button" onClick={() => moveBundleItemDraft(objectIdHex, -1)}>↑</button>
                      <button aria-label={`Move ${item.name} down`} disabled={index === bundleItemOrderDialog.objectIds.length - 1} type="button" onClick={() => moveBundleItemDraft(objectIdHex, 1)}>↓</button>
                    </span>
                  </li>
                );
              })}
            </ol>
            <div className="row bundleItemOrderActions">
              <button type="button" onClick={() => setBundleItemOrderDialog(null)}>Cancel</button>
              <button className="primary" type="button" onClick={saveBundleItemOrder}>Save order</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
