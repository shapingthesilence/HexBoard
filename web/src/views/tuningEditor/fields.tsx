// The tuning editor's input fields.
import { DragField } from "../../components/DragField.tsx";
import {
  type FocusEvent,
  type InputHTMLAttributes,
  type RefObject,
  useEffect,
  useRef,
  useState
} from "react";
import {
  clampGeometryMenuText,
  GeometryMenuTextMaxLength,
  MaxTuningDivisions,
  normalizeKeyLabels,
  type TuningBundleTuning
} from "../../catalogs/index.ts";
import { clampInteger, formatLabelList, midiNoteName, midiNoteOptions, tuningCycleLength } from "./bundle.ts";

export function normalizeCommittedNumber(
  draft: string,
  fallback: number,
  min?: number,
  max?: number,
  integer = false
): number {
  if (draft.trim() === "") {
    return fallback;
  }
  const parsed = Number(draft);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  const rounded = integer ? Math.round(parsed) : parsed;
  return Math.max(min ?? -Infinity, Math.min(max ?? Infinity, rounded));
}

export function validLiveNumber(
  draft: string,
  min?: number,
  max?: number,
  integer = false
): number | undefined {
  if (draft.trim() === "") {
    return undefined;
  }
  const parsed = Number(draft);
  if (!Number.isFinite(parsed) || (integer && !Number.isInteger(parsed))) {
    return undefined;
  }
  if (parsed < (min ?? -Infinity) || parsed > (max ?? Infinity)) {
    return undefined;
  }
  return parsed;
}

interface NameInputProps {
  fallback: string;
  value: string;
  onCommit: (value: string) => void;
  disabled?: boolean;
}

export function NameInput({ fallback, value, onCommit, disabled = false }: NameInputProps) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  function commit() {
    const normalized = clampGeometryMenuText(draft, fallback);
    setDraft(normalized);
    onCommit(normalized);
  }
  return (
    <input
      disabled={disabled}
      maxLength={GeometryMenuTextMaxLength}
      value={draft}
      onBlur={commit}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

interface DeferredNumberInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "max" | "min" | "onBlur" | "onChange" | "type" | "value"> {
  integer?: boolean;
  max?: number;
  min?: number;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  onCommit: (value: number) => number | void;
  value: number;
}

export function DeferredNumberInput({ integer = false, max, min, onBlur, onCommit, value, ...inputProps }: DeferredNumberInputProps) {
  const formattedValue = String(value);
  const [draft, setDraft] = useState(formattedValue);
  const cancelCommitRef = useRef(false);
  const focusedRef = useRef(false);
  const focusStartValueRef = useRef(value);
  const lastValidValueRef = useRef(value);
  useEffect(() => {
    if (!focusedRef.current) {
      lastValidValueRef.current = value;
      setDraft(formattedValue);
    }
  }, [formattedValue, value]);

  function commit() {
    const normalized = normalizeCommittedNumber(draft, lastValidValueRef.current, min, max, integer);
    const committedValue = onCommit(normalized);
    const displayedValue = typeof committedValue === "number" ? committedValue : normalized;
    lastValidValueRef.current = displayedValue;
    setDraft(String(displayedValue));
  }

  const field = (
    <input
      {...inputProps}
      max={max}
      min={min}
      type="number"
      value={draft}
      onBlur={(event) => {
        focusedRef.current = false;
        if (cancelCommitRef.current) {
          cancelCommitRef.current = false;
          setDraft(String(focusStartValueRef.current));
        } else {
          commit();
        }
        onBlur?.(event);
      }}
      onChange={(event) => {
        const nextDraft = event.target.value;
        setDraft(nextDraft);
        const liveValue = validLiveNumber(nextDraft, min, max, integer);
        if (liveValue !== undefined) {
          const committedValue = onCommit(liveValue);
          lastValidValueRef.current = typeof committedValue === "number" ? committedValue : liveValue;
        }
      }}
      onFocus={(event) => {
        focusedRef.current = true;
        focusStartValueRef.current = value;
        lastValidValueRef.current = value;
        inputProps.onFocus?.(event);
      }}
      onKeyDown={(event) => {
        inputProps.onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          cancelCommitRef.current = true;
          lastValidValueRef.current = focusStartValueRef.current;
          setDraft(String(focusStartValueRef.current));
          onCommit(focusStartValueRef.current);
          event.currentTarget.blur();
        }
      }}
    />
  );
  // A whole number is quick to find by dragging; one with decimals is a figure to type.
  if (!integer) return field;
  return (
    <DragField
      value={value}
      min={min}
      max={max}
      // A range far wider than the values in use (a tuning's divisions) moves a step every few pixels.
      per={min === undefined || max === undefined || max - min > 300 ? 0.25 : undefined}
      disabled={inputProps.disabled}
      onDrag={(next) => {
        const committedValue = onCommit(next);
        const displayedValue = typeof committedValue === "number" ? committedValue : next;
        lastValidValueRef.current = displayedValue;
        setDraft(String(displayedValue));
      }}
    >
      {field}
    </DragField>
  );
}


interface ChordIntervalsInputProps {
  value: number[];
  onCommit: (value: number[]) => void;
}

export function ChordIntervalsInput({ value, onCommit }: ChordIntervalsInputProps) {
  const formattedValue = value.join(", ");
  const [draft, setDraft] = useState(formattedValue);
  useEffect(() => setDraft(formattedValue), [formattedValue]);
  function commit() {
    const parts = draft.split(/[\s,]+/).filter(Boolean);
    if (parts.length < 1 || parts.length > 4 || parts.some((part) => !/^-?\d+$/.test(part))) {
      setDraft(formattedValue);
      return;
    }
    onCommit(parts.map((part) => clampInteger(Number(part), -32768, 32767)));
  }
  return (
    <input
      aria-label="Chord intervals"
      inputMode="numeric"
      title="Enter one to four whole-number intervals separated by commas or spaces"
      value={draft}
      onBlur={commit}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

interface TuningControlsProps {
  tuning: TuningBundleTuning;
  onEdoChange: (patch: Partial<Extract<TuningBundleTuning, { kind: "edo" }>>) => void;
  onEqualStepChange: (patch: Partial<Extract<TuningBundleTuning, { kind: "equal-step" }>>) => void;
  onScalaChange: (patch: Partial<Extract<TuningBundleTuning, { kind: "scala" }>>) => void;
  onImportScala: () => void;
  keyLabelsDraft: string;
  keyLabelsError: string;
  keyLabelsInputRef: RefObject<HTMLTextAreaElement | null>;
  onKeyLabelsBlur: (text: string) => void;
  onKeyLabelsChange: (text: string) => void;
}

interface TuningDegreeOption {
  degree: number;
  label: string;
}

interface PitchAnchorPatch {
  referenceDegree?: number;
  referenceMidiNote?: number;
  referenceHz?: number;
}

function PitchAnchorControls({
  tuning,
  degreeOptions,
  onChange
}: {
  tuning: TuningBundleTuning;
  degreeOptions: TuningDegreeOption[];
  onChange: (patch: PitchAnchorPatch) => void;
}) {
  const anchoredLabel = degreeOptions[tuning.referenceDegree]?.label ?? `degree ${tuning.referenceDegree}`;
  return (
    <fieldset className="tuningControlGroup">
      <legend>Pitch anchor</legend>
      <div className="pitchAnchorSummary">
        {midiNoteName(tuning.referenceMidiNote)} = {tuning.referenceHz} Hz · {anchoredLabel} (degree {tuning.referenceDegree})
      </div>
      <div className="pitchAnchorStatement">
        <label className="field">
          <span>Anchored tuning degree</span>
          <select value={tuning.referenceDegree} onChange={(event) => onChange({ referenceDegree: Number(event.target.value) })}>
            {degreeOptions.map((option) => <option key={option.degree} value={option.degree}>{option.label} — degree {option.degree}</option>)}
          </select>
        </label>
        <label className="field pitchAnchorFrequency">
          <span>Frequency</span>
          <DeferredNumberInput min={0.01} step="any" value={tuning.referenceHz} onCommit={(referenceHz) => onChange({ referenceHz })} />
        </label>
        <label className="field">
          <span>MIDI key</span>
          <select value={tuning.referenceMidiNote} onChange={(event) => onChange({ referenceMidiNote: Number(event.target.value) })}>
            {midiNoteOptions.map((option) => <option key={option.midiNote} value={option.midiNote}>{option.label}</option>)}
          </select>
        </label>
      </div>

    </fieldset>
  );
}

function ScaleDefaultsControls({
  tuning,
  degreeOptions,
  onChange
}: {
  tuning: TuningBundleTuning;
  degreeOptions: TuningDegreeOption[];
  onChange: (defaultKeyDegree: number) => void;
}) {
  return (
    <fieldset className="tuningControlGroup">
      <legend>Scale defaults</legend>
      <label className="field">
        <span>Default key</span>
        <select value={tuning.defaultKeyDegree} onChange={(event) => onChange(Number(event.target.value))}>
          {degreeOptions.map((option) => <option key={option.degree} value={option.degree}>{option.label} — degree {option.degree}</option>)}
        </select>
        <small className="muted">Selected when this tuning is first loaded. It does not change the pitch anchor.</small>
      </label>
    </fieldset>
  );
}

export function TuningControls({
  tuning,
  onEdoChange,
  onEqualStepChange,
  onScalaChange,
  onImportScala,
  keyLabelsDraft,
  keyLabelsError,
  keyLabelsInputRef,
  onKeyLabelsBlur,
  onKeyLabelsChange
}: TuningControlsProps) {
  const cycleLength = tuningCycleLength(tuning);
  const normalizedLabels = normalizeKeyLabels(tuning.keyLabels, cycleLength);
  const defaultKeyOptions = Array.from({ length: cycleLength }, (_, degree) => ({
    degree,
    label: normalizedLabels[degree] ?? String(degree)
  }));

  if (tuning.kind === "edo") {
    const stepCents = Math.fround(Math.fround(tuning.periodCents) / Math.max(1, tuning.edoDivisions));
    return (
      <div className="fieldGrid">
        <label className="field">
          <span>Divisions</span>
          <DeferredNumberInput integer min={1} max={MaxTuningDivisions} value={tuning.edoDivisions} onCommit={(edoDivisions) => onEdoChange({ edoDivisions })} />
        </label>
        <label className="field">
          <span>Period cents</span>
          <DeferredNumberInput step="any" value={tuning.periodCents} onCommit={(periodCents) => onEdoChange({ periodCents })} />
          <small className="muted">{Number(stepCents.toFixed(3))} cents per step</small>
        </label>
        <PitchAnchorControls tuning={tuning} degreeOptions={defaultKeyOptions} onChange={onEdoChange} />
        <ScaleDefaultsControls tuning={tuning} degreeOptions={defaultKeyOptions} onChange={(defaultKeyDegree) => onEdoChange({ defaultKeyDegree })} />
        <NoteLabelEditor labels={normalizedLabels} error={keyLabelsError} draft={keyLabelsDraft} inputRef={keyLabelsInputRef} onDraft={onKeyLabelsChange} onCommit={onKeyLabelsBlur} />
      </div>
    );
  }

  if (tuning.kind === "equal-step") {
    const computedPeriod = Math.fround(Math.fround(tuning.stepCents) * tuning.cycleLength);
    const octaveDelta = computedPeriod - 1200;
    return (
      <div className="fieldGrid">
        <label className="field">
          <span>Step cents</span>
          <DeferredNumberInput step="any" value={tuning.stepCents} onCommit={(stepCents) => onEqualStepChange({ stepCents })} />
        </label>
        <label className="field">
          <span>Cycle length</span>
          <DeferredNumberInput integer min={1} max={MaxTuningDivisions} value={tuning.cycleLength} onCommit={(cycleLength) => onEqualStepChange({ cycleLength })} />
          <small className={Math.abs(octaveDelta) > 0.0005 ? "fieldError" : "muted"}>
            Cycle period: {computedPeriod.toFixed(3)} cents{Math.abs(octaveDelta) > 0.0005 ? ` (${octaveDelta > 0 ? "+" : ""}${octaveDelta.toFixed(3)} from an octave)` : ""}
          </small>
        </label>
        <PitchAnchorControls tuning={tuning} degreeOptions={defaultKeyOptions} onChange={onEqualStepChange} />
        <ScaleDefaultsControls tuning={tuning} degreeOptions={defaultKeyOptions} onChange={(defaultKeyDegree) => onEqualStepChange({ defaultKeyDegree })} />
        <NoteLabelEditor labels={normalizedLabels} error={keyLabelsError} draft={keyLabelsDraft} inputRef={keyLabelsInputRef} onDraft={onKeyLabelsChange} onCommit={onKeyLabelsBlur} />
      </div>
    );
  }

  return (
    <div className="fieldGrid">
      <div className="row">
        <button type="button" onClick={onImportScala}>Import .scl</button>
        <span className="muted">{tuning.cents.length} intervals</span>
      </div>
      <label className="field">
        <span>Description</span>
        <NameInput fallback={tuning.name} value={tuning.description} onCommit={(description) => onScalaChange({ description })} />
      </label>
      <PitchAnchorControls tuning={tuning} degreeOptions={defaultKeyOptions} onChange={onScalaChange} />
      <ScaleDefaultsControls tuning={tuning} degreeOptions={defaultKeyOptions} onChange={(defaultKeyDegree) => onScalaChange({ defaultKeyDegree })} />
      <NoteLabelEditor labels={normalizedLabels} error={keyLabelsError} draft={keyLabelsDraft} inputRef={keyLabelsInputRef} onDraft={onKeyLabelsChange} onCommit={onKeyLabelsBlur} />
    </div>
  );
}

function NoteLabelEditor({ labels, error, draft, inputRef, onDraft, onCommit }: {
  labels: string[]; error: string; draft: string; inputRef: RefObject<HTMLTextAreaElement | null>;
  onDraft: (text: string) => void; onCommit: (text: string) => void;
}) {
  return <section className="noteLabelEditor">
    <h3>Note labels</h3>
    <div className="degreePicker noteLabelGrid">
      {labels.map((label, degree) => <label key={degree}><span>{degree}</span><NameInput fallback={String(degree)} value={label} onCommit={value => onCommit(formatLabelList(labels.map((current, index) => index === degree ? value : current)))} /></label>)}
    </div>
    <details className="compactDisclosure"><summary>Edit labels as text</summary>
      <label className="field"><span>Labels in degree order</span><textarea ref={inputRef} value={draft} aria-invalid={!!error} onChange={event => onDraft(event.target.value)} onBlur={event => onCommit(event.target.value)} /></label>
    </details>
    {error ? <small className="fieldError" role="alert">{error}</small> : null}
  </section>;
}
