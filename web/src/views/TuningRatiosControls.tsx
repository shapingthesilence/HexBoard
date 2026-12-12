import { useEffect, useState } from "react";
import {
  defaultPrimeLimit,
  parseRatios,
  primeLimits,
  ratioCents,
  ratioLimits,
  ratioTableChoice,
  ratioTableName,
  ratioText,
  validateTuningRatios,
  type RatioTable,
  type TuningRatios
} from "../catalogs/jiRatios.ts";

const tritaveCents = 1200 * Math.log2(3);
/** A first table to change: the plain consonances, or Bohlen–Pierce's in a tuning without octaves. */
function newTable(index: number, periodCents: number): RatioTable {
  return Math.abs(periodCents - tritaveCents) < 20
    ? { name: `Table ${index + 1}`, repeat: 3, ratios: [[5, 3], [7, 5], [9, 7]] }
    : { name: `Table ${index + 1}`, repeat: 2, ratios: [[3, 2], [5, 4], [6, 5]] };
}

/** The ratios Dynamic JI may use in this tuning: a prime limit or one of its own tables. */
export function TuningRatiosControls({ ratios, periodCents, onChange }: {
  ratios?: TuningRatios;
  periodCents: number;
  onChange: (ratios: TuningRatios | undefined) => void;
}) {
  const { choice, tables } = ratios ?? { choice: defaultPrimeLimit, tables: [] };
  const [error, setError] = useState("");
  const change = (next: TuningRatios) => {
    try { onChange(validateTuningRatios(next)); setError(""); return true; }
    catch (problem) { setError(problem instanceof Error ? problem.message : String(problem)); return false; }
  };
  const replace = (index: number, table: RatioTable) => change({ choice, tables: tables.map((old, i) => i === index ? table : old) });
  const remove = (index: number) => {
    const own = choice - ratioTableChoice;
    change({ choice: own < 0 || own < index ? choice : own === index ? defaultPrimeLimit : choice - 1, tables: tables.filter((_, i) => i !== index) });
  };
  return (
    <fieldset className="tuningControlGroup">
      <legend>Dynamic JI</legend>
      <label className="field">
        <span>Ratios</span>
        <select value={choice} onChange={(event) => change({ choice: Number(event.target.value), tables })}>
          <optgroup label="Prime limits">{primeLimits.map((limit) => <option key={limit} value={limit}>{limit}-limit</option>)}</optgroup>
          {tables.length > 0 && <optgroup label="This tuning’s tables">{tables.map((table, index) => <option key={index} value={ratioTableChoice + index}>{table.name}</option>)}</optgroup>}
        </select>
        <small className="muted">The pure intervals chords may use in this tuning while Dynamic JI is on. 5-limit has pure thirds and fifths; 7-limit adds the harmonic seventh. You can pick another on the HexBoard, which remembers it until you save this tuning there again.</small>
      </label>
      {tables.map((table, index) => <RatioTableControls key={index} table={table} onChange={(next) => replace(index, next)} onRemove={() => remove(index)} />)}
      <div className="row">
        <button type="button" disabled={tables.length >= ratioLimits.tables} title={`Up to ${ratioLimits.tables} tables per tuning`}
          onClick={() => change({ choice: ratioTableChoice + tables.length, tables: [...tables, newTable(tables.length, periodCents)] })}>Add a table of your own</button>
      </div>
      {error ? <small className="fieldError" role="alert">{error}</small> : null}
    </fieldset>
  );
}

function RatioTableControls({ table, onChange, onRemove }: { table: RatioTable; onChange: (table: RatioTable) => boolean; onRemove: () => void }) {
  const stored = table.ratios.map(ratioText).join(", ");
  const [name, setName] = useState(table.name), [draft, setDraft] = useState(stored), [error, setError] = useState("");
  useEffect(() => setName(table.name), [table.name]);
  useEffect(() => { setDraft(stored); setError(""); }, [stored]);
  const commit = () => {
    if (draft === stored) { setError(""); return; }
    try {
      const ratios = parseRatios(draft);
      setError("");
      if (ratios.map(ratioText).join(", ") === stored) setDraft(stored);
      else onChange({ ...table, ratios });
    } catch (problem) { setError(problem instanceof Error ? problem.message : String(problem)); }
  };
  return (
    <section className="ratioTable" aria-label={`Ratio table ${table.name}`}>
      <div className="fieldGrid">
        <label className="field">
          <span>Table name</span>
          <input maxLength={ratioLimits.name} value={name} onChange={(event) => setName(event.target.value)}
            onBlur={() => { const next = ratioTableName(name) || table.name; setName(next); if (next !== table.name) onChange({ ...table, name: next }); }} />
        </label>
        <label className="field">
          <span>Repeats at</span>
          <select value={table.repeat} onChange={(event) => onChange({ ...table, repeat: event.target.value === "3" ? 3 : 2 })}>
            <option value={2}>The octave (2/1)</option>
            <option value={3}>3/1, for tunings without octaves</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>Ratios</span>
        <textarea aria-invalid={!!error} rows={2} spellCheck={false} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} />
      </label>
      {error ? <small className="fieldError" role="alert">{error}</small>
        : <small className="muted">{table.ratios.map((ratio) => `${ratioText(ratio)} = ${ratioCents(ratio).toFixed(1)}¢`).join(" · ")}</small>}
      <small className="muted">Only these are tuned pure, between any two notes you hold. Each one also covers its inversion, so 3/2 allows 4/3, and the same interval any number of {table.repeat === 3 ? "3/1s" : "octaves"} wider.</small>
      <div className="row"><button type="button" onClick={onRemove}>Remove table</button></div>
    </section>
  );
}
