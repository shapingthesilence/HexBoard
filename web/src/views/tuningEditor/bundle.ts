// Reading, checking and changing a tuning bundle: a tuning with its layouts, scales,
// colors and button maps. Nothing here draws anything.
import { objectReferenceIdHex } from "../../catalogs/deviceGeometry.ts";
import {
  clampGeometryMenuText,
  clampNoteLabelText,
  createAllNotesScale,
  createDefaultTuningBundle,
  deterministicObjectId,
  type EncodedCatalogObject,
  encodeTuningBundle,
  ExplicitButtonMapTlv,
  hexAxialToCoordinate,
  hexBoardGeometry,
  type HexBoardKey,
  hexKeyAxialCoordinate,
  type HexSpatialTransform,
  isHexBoardCommandIndex,
  normalizeKeyLabels,
  normalizeScaleDegrees,
  NoteLabelTextMaxLength,
  objectIdToHex,
  type ScaleDegreeColor,
  transformHexCoordinate,
  type TuningBundle,
  type TuningBundleButtonAction,
  type TuningBundleButtonOverride,
  type TuningBundleChordAction,
  type TuningBundleGridOverride,
  type TuningBundleLayout,
  type TuningBundleScale,
  type TuningBundleTuning
} from "../../catalogs/index.ts";
import { encodeDeviceFolderPath, normalizeDisplayFolderPath, rootFolderPath } from "./folders.ts";

export const previewHexHalfStepX = 25;
export const previewHexRowStepY = 42;
export const previewHexInset = 25;
export const defaultScalaReferenceMidiNote = 60;

export type LayoutGuideFocus = "center" | "across" | "upRight";
export type GeometryWorkspaceTab = "tuning" | "layout" | "scale";
export type BundleItemOrderKind = "layout" | "scale";

export interface BundleItemOrderDialogState {
  kind: BundleItemOrderKind;
  objectIds: string[];
}

// Edits to the same part this close together are one step to undo.
export const editRunMs = 1200;
const bundleEditParts: [keyof TuningBundle, string][] = [
  ["tuning", "tuning change"], ["ratios", "ratios change"], ["layouts", "layout change"], ["activeLayoutIdHex", "layout choice"],
  ["scales", "scale change"], ["activeScaleIdHex", "scale choice"], ["palette", "color change"], ["folderPath", "folder change"]
];
/** What an edit changed, for the Undo button to name; nothing when it changed nothing. */
export function bundleEditLabel(before: TuningBundle, after: TuningBundle): string | undefined {
  if (before === after) return undefined;
  if (before.tuning.name !== after.tuning.name) return "rename";
  for (const [part, label] of bundleEditParts)
    if (before[part] !== after[part] && JSON.stringify(before[part]) !== JSON.stringify(after[part])) return label;
  return JSON.stringify(before) === JSON.stringify(after) ? undefined : "change";
}

export interface LayoutHistoryEntry {
  label: string;
  bundleId: string;
  before: TuningBundle;
  after: TuningBundle;
  selectedBefore: number[];
  selectedAfter: number[];
  primaryBefore: number;
  primaryAfter: number;
  offGridSelectedBefore: TuningBundleGridOverride[];
  offGridSelectedAfter: TuningBundleGridOverride[];
}

export interface PaintStrokeHistoryStart {
  label: string;
  bundleId: string;
  before: TuningBundle;
  selectedButtons: number[];
  primaryButton: number;
  offGridSelected: TuningBundleGridOverride[];
}

export const editableHexKeyByCoordinate = new Map<string, HexBoardKey>(
  hexBoardGeometry
    .filter((key) => key.role === "note")
    .map((key) => [`${key.coordCol}:${key.coordRow}`, key] as const)
);

export function coordinateOverrideKey(override: Pick<TuningBundleGridOverride, "coordCol" | "coordRow">): string {
  return `${override.coordCol}:${override.coordRow}`;
}

export function layoutCoordinateOverrides(layout: TuningBundleLayout): TuningBundleGridOverride[] {
  const visible = layout.buttonOverrides.flatMap((override) => {
    const key = hexBoardGeometry.find((candidate) => candidate.index === override.buttonIndex);
    if (!key || key.role !== "note") {
      return [];
    }
    const { buttonIndex, ...fields } = override;
    void buttonIndex;
    return [{ ...fields, coordCol: key.coordCol, coordRow: key.coordRow }];
  });
  return [...visible, ...layout.offGridOverrides];
}

export function partitionCoordinateOverrides(overrides: TuningBundleGridOverride[]): Pick<TuningBundleLayout, "buttonOverrides" | "offGridOverrides"> {
  const byCoordinate = new Map(overrides.map((override) => [coordinateOverrideKey(override), override]));
  const buttonOverrides: TuningBundleButtonOverride[] = [];
  const offGridOverrides: TuningBundleGridOverride[] = [];
  for (const override of byCoordinate.values()) {
    const key = editableHexKeyByCoordinate.get(coordinateOverrideKey(override));
    if (key) {
      const { coordCol, coordRow, ...fields } = override;
      void coordCol;
      void coordRow;
      buttonOverrides.push({ ...fields, buttonIndex: key.index });
    } else {
      offGridOverrides.push(override);
    }
  }
  return {
    buttonOverrides: buttonOverrides.sort((left, right) => left.buttonIndex - right.buttonIndex),
    offGridOverrides: offGridOverrides.sort((left, right) => left.coordRow - right.coordRow || left.coordCol - right.coordCol)
  };
}

export function transformCoordinateOverride(
  override: TuningBundleGridOverride,
  pivot: ReturnType<typeof hexKeyAxialCoordinate>,
  transform: HexSpatialTransform
): TuningBundleGridOverride {
  const source = { q: (override.coordCol + override.coordRow) / 2, r: override.coordRow };
  const target = hexAxialToCoordinate(transformHexCoordinate(source, pivot, transform));
  return { ...override, ...target };
}

export function deviceRelativeMirrorTransform(
  deviceRotationSteps: number,
  direction: "horizontal" | "vertical"
): HexSpatialTransform {
  const deviceAxesAreSwapped = Math.abs(Math.round(deviceRotationSteps)) % 2 === 1;
  if (direction === "horizontal") {
    return deviceAxesAreSwapped ? "mirror-up-down" : "mirror-left-right";
  }
  return deviceAxesAreSwapped ? "mirror-left-right" : "mirror-up-down";
}
export type PaintTool = "brush" | "eyedropper";
export type PaintTarget = "button" | "degree";
export type KeyOutputMode = "tuned" | "direct-midi" | "chord" | "off";

export function keyOutputMode(
  role: TuningBundleButtonOverride["role"],
  action: TuningBundleButtonAction | undefined
): KeyOutputMode {
  if (role === "unused") {
    return "off";
  }
  return action?.kind ?? "tuned";
}

export const defaultChordShape: Omit<TuningBundleChordAction, "id"> = {
  name: "Major triad",
  pitchMode: "midi-semitones",
  intervals: [0, 4, 7],
  midiChannel: 1
};

export const newFolderOption = "\u0000new-folder";
export const geometryWorkspaceTabs: Array<{
  key: GeometryWorkspaceTab;
  label: string;
  description: string;
}> = [
  { key: "tuning", label: "Tuning", description: "Define the pitches" },
  { key: "layout", label: "Layout", description: "Map the key grid" },
  { key: "scale", label: "Scale & color", description: "Shape the palette" }
];

export const geometryWorkspaceCopy: Record<GeometryWorkspaceTab, { eyebrow: string; title: string }> = {
  tuning: {
    eyebrow: "",
    title: "Tuning"
  },
  layout: {
    eyebrow: "",
    title: "Layout"
  },
  scale: {
    eyebrow: "",
    title: "Scale & color"
  }
};

const layoutAxisDirectionLabels = [
  { across: "Right", upRight: "Up-right" },
  { across: "Down", upRight: "Down-right" },
  { across: "Left", upRight: "Down-left" },
  { across: "Up", upRight: "Up-left" }
] as const;

export interface PreviewKey {
  key: HexBoardKey;
  role: "note" | "unused";
  generatedStepsFromC: number;
  stepsFromC: number;
  degree: number;
  inScale: boolean;
  color: ScaleDegreeColor;
  colorSource: "button" | "degree";
  noteSource: "button" | "generated";
  override?: TuningBundleButtonOverride;
}

export interface GuideHalo {
  key: HexBoardKey;
  tone: "green" | "red";
}

export function createUntitledBundle(): TuningBundle {
  const base = createDefaultTuningBundle();
  const objectIdHex = objectIdToHex(deterministicObjectId(`layout-bundle:${Date.now()}`));
  const layoutIdHex = objectIdToHex(deterministicObjectId(`${objectIdHex}:layout:default`));
  const scaleIdHex = objectIdToHex(deterministicObjectId(`${objectIdHex}:scale:all-notes`));
  return {
    ...base,
    objectIdHex,
    folderPath: rootFolderPath,
    tuning: {
      ...base.tuning,
      name: "Untitled Tuning"
    },
    palette: base.palette,
    layouts: base.layouts.map((layout) => ({ ...layout, objectIdHex: layoutIdHex, name: "Untitled Layout" })),
    activeLayoutIdHex: layoutIdHex,
    scales: base.scales.map((scale) => ({ ...scale, objectIdHex: scaleIdHex })),
    activeScaleIdHex: scaleIdHex
  };
}

export function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function tuningCycleLength(tuning: TuningBundleTuning): number {
  return Math.max(1, Math.round(tuning.cycleLength));
}

export function tuningPeriodCents(tuning: TuningBundleTuning): number {
  if (tuning.kind === "equal-step") {
    return Math.fround(Math.fround(tuning.stepCents) * tuningCycleLength(tuning));
  }
  return Math.fround(tuning.periodCents);
}

function tuningStepCents(tuning: TuningBundleTuning): number {
  if (tuning.kind === "equal-step") {
    return Math.fround(tuning.stepCents);
  }
  return Math.fround(tuningPeriodCents(tuning) / tuningCycleLength(tuning));
}

export function tuningStepsToCentsFromReference(tuning: TuningBundleTuning, stepsFromReference: number): number {
  if (tuning.kind === "edo") {
    const scaledPeriod = Math.fround(Math.fround(stepsFromReference) * Math.fround(tuning.periodCents));
    return Math.fround(scaledPeriod / tuningCycleLength(tuning));
  }
  if (tuning.kind === "equal-step") {
    return Math.fround(Math.fround(stepsFromReference) * Math.fround(tuning.stepCents));
  }
  const cycleLength = tuningCycleLength(tuning);
  const periodOffset = Math.floor(stepsFromReference / cycleLength);
  const degree = ((stepsFromReference % cycleLength) + cycleLength) % cycleLength;
  const periodCents = Math.fround(Math.fround(periodOffset) * Math.fround(tuning.periodCents));
  return degree > 0
    ? Math.fround(periodCents + Math.fround(tuning.cents[degree - 1] ?? 0))
    : periodCents;
}

export function formatSignedInteger(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function formatCents(value: number): string {
  return `${value.toFixed(2)} cents`;
}

export function formatHertz(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "0 Hz";
  }
  return `${value.toFixed(value >= 100 ? 2 : 3)} Hz`;
}

export function isAllNotesScale(scale: Pick<TuningBundleScale, "name">): boolean {
  return scale.name.trim().toLocaleLowerCase() === "all notes";
}

export function withProtectedAllNotesScale(bundle: TuningBundle, cycleLength = tuningCycleLength(bundle.tuning)): TuningBundle {
  const protectedScale = createAllNotesScale(cycleLength);
  const previousAllNotesIndex = bundle.scales.findIndex(isAllNotesScale);
  const activeWasAllNotes = bundle.scales.some((scale) => (isAllNotesScale(scale) || scale.name.trim().toLowerCase() === "none") && scale.objectIdHex === bundle.activeScaleIdHex);
  const userScales = bundle.scales
    .filter((scale) => !isAllNotesScale(scale) && scale.name.trim().toLowerCase() !== "none")
    .map((scale) => ({
      ...scale,
      includedDegrees: normalizeScaleDegrees(scale.includedDegrees, cycleLength)
    }));
  const protectedScaleIndex = previousAllNotesIndex < 0
    ? 0
    : Math.min(previousAllNotesIndex, userScales.length);
  const scales = [...userScales];
  scales.splice(protectedScaleIndex, 0, protectedScale);
  const activeScaleIdHex = activeWasAllNotes
    ? protectedScale.objectIdHex
    : scales.find((scale) => scale.objectIdHex === bundle.activeScaleIdHex)?.objectIdHex ?? protectedScale.objectIdHex;

  return {
    ...bundle,
    scales,
    activeScaleIdHex
  };
}

export function layoutAxisLabels(rotationSteps: number): typeof layoutAxisDirectionLabels[number] {
  const index = ((Math.round(rotationSteps) % 4) + 4) % 4;
  return layoutAxisDirectionLabels[index];
}

export function upsertOverride(
  overrides: TuningBundleButtonOverride[],
  buttonIndex: number,
  patch: Partial<TuningBundleButtonOverride>
): TuningBundleButtonOverride[] {
  if (isHexBoardCommandIndex(buttonIndex)) {
    return overrides.filter((override) => override.buttonIndex !== buttonIndex);
  }
  const existing = overrides.find((override) => override.buttonIndex === buttonIndex);
  const next = {
    buttonIndex,
    ...existing,
    ...patch,
    role: (patch.role ?? existing?.role) === "unused" ? "unused" : "note"
  } satisfies TuningBundleButtonOverride;
  if (!overrideHasCustomBehavior(next)) {
    return overrides.filter((override) => override.buttonIndex !== buttonIndex);
  }
  return [...overrides.filter((override) => override.buttonIndex !== buttonIndex), next]
    .sort((left, right) => left.buttonIndex - right.buttonIndex);
}

export function removeOverrideColor(override: TuningBundleButtonOverride): TuningBundleButtonOverride {
  const { hueTenthDegrees, saturation, value, ...rest } = override;
  void hueTenthDegrees;
  void saturation;
  void value;
  return rest;
}

export function overrideHasColor(override: Pick<TuningBundleButtonOverride, "hueTenthDegrees" | "saturation" | "value">): boolean {
  return override.hueTenthDegrees !== undefined || override.saturation !== undefined || override.value !== undefined;
}

export function overrideHasCustomBehavior(override: TuningBundleButtonOverride): boolean {
  return !isRoleDefault(override.buttonIndex, override.role) ||
    override.stepsFromC !== undefined ||
    overrideHasColor(override) ||
    override.action !== undefined;
}

function gridOverrideHasCustomBehavior(override: TuningBundleGridOverride): boolean {
  return override.role !== "note" ||
    override.stepsFromC !== undefined ||
    overrideHasColor(override) ||
    override.action !== undefined;
}

function sanitizeButtonAction(action: TuningBundleButtonAction | undefined): TuningBundleButtonAction | undefined {
  if (action?.kind === "direct-midi") {
    return {
      kind: "direct-midi",
      midiNote: clampInteger(action.midiNote, 0, 127),
      midiChannel: clampInteger(action.midiChannel, 1, 16)
    };
  }
  if (action?.kind === "chord") {
    return {
      kind: "chord",
      chordActionId: clampInteger(action.chordActionId, 1, 255),
      rootMidiNote: action.rootMidiNote === undefined ? undefined : clampInteger(action.rootMidiNote, 0, 127)
    };
  }
  return undefined;
}

function isRoleDefault(buttonIndex: number, role: TuningBundleButtonOverride["role"]): boolean {
  return isHexBoardCommandIndex(buttonIndex) || role === "note";
}

export function hexBoardKeyAtCoord(coordRow: number, coordCol: number): HexBoardKey | undefined {
  return hexBoardGeometry.find((key) => key.coordRow === coordRow && key.coordCol === coordCol);
}

function isEditableButtonIndex(buttonIndex: number): boolean {
  return Number.isInteger(buttonIndex) && buttonIndex >= 0 && buttonIndex < 140 && !isHexBoardCommandIndex(buttonIndex);
}

export function nextChordActionId(actions: TuningBundleChordAction[]): number {
  const used = new Set(actions.map((action) => action.id));
  for (let id = 1; id <= 255; id += 1) {
    if (!used.has(id)) {
      return id;
    }
  }
  return 1;
}

export function noteButtonIndexOrFallback(buttonIndex: number, fallback: number): number {
  if (isEditableButtonIndex(buttonIndex)) {
    return buttonIndex;
  }
  return isEditableButtonIndex(fallback) ? fallback : 65;
}

export function sanitizeEditorBundle(bundle: TuningBundle): TuningBundle {
  const cycleLength = tuningCycleLength(bundle.tuning);
  return withProtectedAllNotesScale({
    ...bundle,
    folderPath: normalizeDisplayFolderPath(bundle.folderPath),
    tuning: {
      ...bundle.tuning,
      name: clampGeometryMenuText(bundle.tuning.name, "User Tuning"),
      referenceDegree: clampInteger(bundle.tuning.referenceDegree, 0, cycleLength - 1),
      defaultKeyDegree: clampInteger(bundle.tuning.defaultKeyDegree, 0, cycleLength - 1),
      keyLabels: normalizeKeyLabels(bundle.tuning.keyLabels, cycleLength)
    } as TuningBundleTuning,
    layouts: bundle.layouts.map((layout) => ({
      ...layout,
      name: clampGeometryMenuText(layout.name, "User Layout"),
      centerButton: noteButtonIndexOrFallback(layout.centerButton, 65),
      centerStepsFromC: Math.round(layout.centerStepsFromC),
      deviceRotationSteps: clampInteger(layout.deviceRotationSteps, 0, 3),
      layoutRotationSteps: clampInteger(layout.layoutRotationSteps, 0, 5),
      mirrorLeftRight: Boolean(layout.mirrorLeftRight),
      mirrorUpDown: Boolean(layout.mirrorUpDown),
      buttonOverrides: layout.buttonOverrides
        .filter((override) => isEditableButtonIndex(override.buttonIndex))
        .map((override): TuningBundleButtonOverride => ({
          ...override,
          role: override.role === "unused" ? "unused" : "note",
          action: sanitizeButtonAction(override.action)
        }))
        .filter(overrideHasCustomBehavior),
      offGridOverrides: layout.offGridOverrides
        .filter((override) => Number.isFinite(override.coordCol) && Number.isFinite(override.coordRow))
        .map((override): TuningBundleGridOverride => ({
          ...override,
          coordCol: Math.round(override.coordCol),
          coordRow: Math.round(override.coordRow),
          role: override.role === "unused" || override.role === "command" ? override.role : "note",
          action: sanitizeButtonAction(override.action)
        }))
        .filter(gridOverrideHasCustomBehavior),
      chordActions: layout.chordActions.slice(0, 16).map((action, index) => ({
        ...action,
        id: clampInteger(action.id, 1, 255),
        name: clampGeometryMenuText(action.name, `Chord ${index + 1}`),
        intervals: action.intervals.length > 0
          ? action.intervals.slice(0, 4).map((interval) => clampInteger(interval, -32768, 32767))
          : [0],
        midiChannel: clampInteger(action.midiChannel, action.pitchMode === "midi-semitones" ? 1 : 0, 16)
      }))
    })),
    scales: bundle.scales.map((scale, index) => ({
      ...scale,
      name: clampGeometryMenuText(scale.name, `Scale ${index + 1}`)
    }))
  }, cycleLength);
}

export function bundleForDeviceEncoding(bundle: TuningBundle): TuningBundle {
  const sanitized = sanitizeEditorBundle(bundle);
  return {
    ...sanitized,
    folderPath: encodeDeviceFolderPath(sanitized.folderPath)
  };
}

export function activeEncodedGeometryObjects(
  encoded: ReturnType<typeof encodeTuningBundle>,
  bundle: TuningBundle
): EncodedCatalogObject[] {
  const activeLayoutObject = encoded.layouts.find((object) =>
    objectIdToHex(object.objectId) === bundle.activeLayoutIdHex
  );
  const activeScaleObject = encoded.scales.find((object) =>
    objectIdToHex(object.objectId) === bundle.activeScaleIdHex
  );
  const explicitMaps = encoded.explicitButtonMaps.filter((object) =>
    object.records.some((record) =>
      record.tag === ExplicitButtonMapTlv.LayoutRef
      && objectReferenceIdHex(record.value) === bundle.activeLayoutIdHex
    )
  );
  return [
    encoded.tuning,
    activeLayoutObject,
    activeScaleObject,
    encoded.scaleColorMap,
    ...explicitMaps
  ].filter((object): object is EncodedCatalogObject => Boolean(object));
}

export function formatIntegerList(values: number[]): string {
  return values.join(", ");
}

export function formatLabelList(labels: string[]): string {
  return labels.join(", ");
}

const midiNoteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

export function midiNoteName(midiNote: number): string {
  const safeMidiNote = clampInteger(midiNote, 0, 127);
  return `${midiNoteNames[safeMidiNote % 12]}${Math.floor(safeMidiNote / 12) - 1}`;
}

export const midiNoteOptions = Array.from({ length: 128 }, (_, midiNote) => ({
  midiNote,
  label: `${midiNoteName(midiNote)} (MIDI ${midiNote})`
}));

function parseLabelList(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function validateKeyLabelsInput(text: string, cycleLength: number): { labels: string[] } | { error: string } {
  const safeCycleLength = Math.max(1, Math.round(cycleLength));
  const labels = parseLabelList(text);
  if (labels.length !== safeCycleLength) {
    return { error: `Note labels must include exactly ${safeCycleLength} labels.` };
  }
  const invalidLabel = labels.find((label) => label.length > NoteLabelTextMaxLength || !/^[A-Za-z0-9+#b/_\\.'-]+$/.test(label));
  if (invalidLabel) {
    return { error: `Invalid note label "${invalidLabel}". Use ${NoteLabelTextMaxLength} or fewer letters, numbers, +, #, b, /, _, \\, ., or -.` };
  }
  return { labels: labels.map((label, index) => clampNoteLabelText(label, String(index))) };
}

export function validateIncludedDegreesInput(text: string, cycleLength: number): { degrees: number[] } | { error: string } {
  const safeCycleLength = Math.max(1, Math.round(cycleLength));
  const trimmed = text.trim();
  if (!trimmed) {
    return { error: "Included degrees needs at least one degree." };
  }

  const parts = trimmed.split(/[\s,]+/).filter(Boolean);
  const degrees: number[] = [];
  for (const part of parts) {
    if (!/^-?\d+$/.test(part)) {
      return { error: `Invalid included degree "${part}". Use whole numbers separated by commas or spaces.` };
    }
    const degree = Number.parseInt(part, 10);
    if (degree < 0 || degree >= safeCycleLength) {
      return { error: `Included degrees must be between 0 and ${safeCycleLength - 1}.` };
    }
    degrees.push(degree);
  }

  return { degrees: normalizeScaleDegrees(degrees, safeCycleLength) };
}

export function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}
