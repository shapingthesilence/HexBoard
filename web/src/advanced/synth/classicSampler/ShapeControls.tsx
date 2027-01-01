import { useId, useRef, type ReactNode } from "react";
import type { Patch } from "../sampler/prepare.mjs";
import type { Change } from "../sampler/classic/convert.mjs";
import { neutral, ranges, ringMs, type ShapeSettings } from "../sampler/classic/shape.mjs";
import type { SynthPresetValues } from "../../../catalogs/synthPresets.ts";
import { MAIN_NOTES, type Edit, type Fit } from "./edits.ts";
import { SteadyButton } from "./SteadyButton.tsx";
import { envelopeControls, envelopeText, readout, type EnvelopeControl } from "./words.ts";

function Slider({ label, value, neutral, min, max, step = 1, text, ends, note, disabled, onChange }: {
  label: string; value: number; neutral: number; min: number; max: number; step?: number; text: string;
  ends?: [low: string, high: string]; note?: ReactNode; disabled?: boolean; onChange(value: number): void;
}) {
  const id = useId();
  const slider = useRef<HTMLInputElement>(null);
  return <div className="cs-control" data-changed={value !== neutral || undefined}>
    <div className="cs-control-head"><label htmlFor={id}>{label}</label>{/* The slider itself reads it out. */}<span aria-hidden="true">{text}</span>
      {value !== neutral && !disabled && <button type="button" className="cs-reset" aria-label={`Reset ${label}`} onClick={() => { onChange(neutral); slider.current?.focus(); }}>Reset</button>}</div>
    <input ref={slider} id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))}/>
    {ends && <div className="cs-ends" aria-hidden="true"><span>{ends[0]}</span><span>{ends[1]}</span></div>}
    {note && <p className="panel-note">{note}</p>}
  </div>;
}

interface Option<Value> { value: Value; label: string; disabled?: boolean }
function Choices<Value extends string>({ label, value, neutral, options, note, children, onChange }: {
  label: string; value: Value; neutral: Value; options: Option<Value>[]; note?: ReactNode; children?: ReactNode; onChange(value: Value): void;
}) {
  const name = useId();
  return <fieldset className="cs-control cs-choices" data-changed={value !== neutral || undefined}>
    <legend>{label}</legend>
    <div className="cs-options">{options.map((option) => <label key={option.value} data-chosen={option.value === value || undefined} data-disabled={option.disabled || undefined}>
      <input type="radio" name={name} checked={option.value === value} disabled={option.disabled} onChange={() => onChange(option.value)}/>{option.label}</label>)}</div>
    {children}
    {note && <p className="panel-note">{note}</p>}
  </fieldset>;
}

// The slider for the fade time moves in even ratios: 0.2 s at its start, 20 s at its end.
const SHORTEST_FADE = 0.2;
const fadeAt = (position: number) => Math.round(SHORTEST_FADE * 100 ** (position / 100) * 10) / 10;
const fadePosition = (seconds: number) => Math.round((100 * Math.log(seconds / SHORTEST_FADE)) / Math.log(100));

type MainNotes = keyof typeof MAIN_NOTES;
const mainNotesOf = ({ keys }: Fit): MainNotes =>
  !keys ? "all" : keys[0] === MAIN_NOTES.middle[0] && keys[1] === MAIN_NOTES.middle[1] ? "middle" : "wide";
type Held = "recorded" | "sounding" | "fading";

interface ShapeControlsProps {
  edit: Edit;
  base: Patch;
  changes: readonly Change[];
  kit: boolean;
  /** The conversion can run again. */
  refit: boolean;
  /** Settings saved with the sound on the HexBoard. */
  values?: SynthPresetValues;
  onChange(change: Partial<Edit>, tag: string): void;
  onReset(): void;
}

/** What can be done to the whole sound. */
export function ShapeControls({ edit, base, changes, kit, refit, values = {}, onChange, onReset }: ShapeControlsProps) {
  const { settings, fit, envelopeOverride } = edit;
  const set = (change: Partial<ShapeSettings>) => onChange({ settings: { ...settings, ...change } }, Object.keys(change)[0]);
  const refitted = Boolean(fit.keys || fit.sustain || fit.drums);
  const changed = refitted || edit.fixes.length > 0 || (Object.keys(neutral) as (keyof ShapeSettings)[]).some((name) => settings[name] !== neutral[name]);

  /** The sound's Amp envelope on the HexBoard is in charge of a control: say so, and offer to change that. */
  const envelope = (control: EnvelopeControl) => {
    const text = envelopeText(control, envelopeOverride, values);
    return text && <span className="cs-envelope">{text} <button type="button" onClick={() => onChange({ envelopeOverride: envelopeOverride & ~envelopeControls[control] }, "envelope")}>Use this control instead</button></span>;
  };
  const inCharge = (control: EnvelopeControl) => Boolean(envelopeOverride & envelopeControls[control]);

  const endsByItself = changes.some(({ code }) => code === "endsOnItsOwn");
  const held: Held = fit.sustain ? "sounding" : settings.fade ? "fading" : "recorded";
  const setHeld = (next: Held) => onChange({
    settings: { ...settings, fade: next === "fading" ? 2 : 0 }, fit: { ...fit, sustain: next === "sounding" ? true : undefined },
  }, "held");
  const longestRelease = Math.max(...(base.zones ?? []).map(({ release = 0 }) => release));

  return <fieldset className="cs-panel"><legend>Shape the whole sound</legend>
    <div className="cs-controls">
      <Slider label="Volume" value={settings.volume} neutral={0} min={ranges.volume[0]} max={ranges.volume[1]} text={readout.volume(settings.volume)} onChange={(volume) => set({ volume })}/>
      <Slider label="Tone" value={settings.tone} neutral={0} min={-100} max={100} step={5} text={readout.tone(settings.tone)} ends={["Darker", "Brighter"]} onChange={(tone) => set({ tone })}/>
      <Slider label="Fade in" value={settings.attack} neutral={0} min={0} max={100} text={inCharge("attack") ? "" : readout.attack(settings.attack)} disabled={inCharge("attack")} note={envelope("attack")} onChange={(attack) => set({ attack })}/>
      <Slider label="Ring after release" value={settings.release} neutral={0} min={-100} max={100} step={5} disabled={inCharge("release")}
        text={inCharge("release") ? "" : readout.release(settings.release, kit ? undefined : ringMs(longestRelease, settings.release))} ends={["Shorter", "Longer"]}
        note={envelope("release") ?? (endsByItself && settings.release > 0 && "This recording ends on its own, so it can't ring longer than that.")} onChange={(release) => set({ release })}/>
      {!kit && <Slider label="Fine tune" value={settings.cents} neutral={0} min={-50} max={50} text={readout.cents(settings.cents)} ends={["Lower", "Higher"]} onChange={(cents) => set({ cents })}/>}
      {!kit && <Slider label="Octave" value={settings.octave} neutral={0} min={-2} max={2} text={readout.octave(settings.octave)} ends={["Lower", "Higher"]} onChange={(octave) => set({ octave })}/>}
    </div>
    <div className="cs-controls cs-wide">
      <Choices label="While a key is held" value={held} neutral="recorded" onChange={setHeld} note={envelope("held")}
        options={[{ value: "recorded", label: "As recorded" }, ...(kit ? [] : [{ value: "sounding" as const, label: "Keep sounding", disabled: !refit }]), { value: "fading", label: "Fade away" }]}>
        {held === "fading" && <Slider label="Fade time" value={fadePosition(settings.fade)} neutral={fadePosition(2)} min={0} max={100} text={readout.fade(settings.fade)} disabled={inCharge("held")} onChange={(position) => set({ fade: fadeAt(position) })}/>}
      </Choices>
      {!kit && refit && <Choices label="Main notes" value={mainNotesOf(fit)} neutral="all"
        options={[{ value: "all", label: "Whole keyboard" }, { value: "wide", label: "C2 to C6" }, { value: "middle", label: "C3 to C5" }]}
        note={fit.keys ? "These notes get the most memory. The others still play, less faithfully." : "Choose where you play most, and those notes come closer to the original."}
        onChange={(notes) => { const keys = MAIN_NOTES[notes]; onChange({ fit: { ...fit, keys: keys && [...keys] } }, "main notes"); }}/>}
    </div>
    <SteadyButton className="cs-reset-all" off={!changed} onClick={onReset}>Reset all</SteadyButton>
  </fieldset>;
}
