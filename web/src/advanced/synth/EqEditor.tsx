import {useEffect, useMemo, useRef, useState} from 'react';
import {eqBell, eqCells, eqDefaults, eqDefaults2, eqDefaults3, eqGainDb, eqGainWord, eqHigh, eqLow, eqQ, eqShelfQ, eqShelfQDefault, hzText, type FxRack} from './schema.ts';
import {eqBands, eqResponseDb} from './eqResponse.ts';
import {Knob, KnobValue} from './SynthControls.tsx';
import {readoutParser} from './valueEntry.ts';
import {SynthPopover} from './SynthPopover.tsx';

type Cell = readonly [number, number];
// Every band has a Q: a bell's is its width, a shelf's how sharply it turns
// (above 0.71 it overshoots at the corner).
interface Band {name: string; short: string; gain: Cell; hz: Cell; q: Cell; qMap: typeof eqQ; qDefault: number; shelf?: true; map: typeof eqBell; color: string}
const bands: Band[] = [
  {name: 'Low shelf', short: 'L', gain: eqCells.lowGain, hz: eqCells.lowHz, q: eqCells.lowQ, qMap: eqShelfQ, qDefault: eqShelfQDefault, shelf: true, map: eqLow, color: '#efb86b'},
  {name: 'Bell 1', short: '1', gain: eqCells.bell1Gain, hz: eqCells.bell1Hz, q: eqCells.bell1Q, qMap: eqQ, qDefault: eqDefaults2()[2], map: eqBell, color: '#5cdac6'},
  {name: 'Bell 2', short: '2', gain: eqCells.bell2Gain, hz: eqCells.bell2Hz, q: eqCells.bell2Q, qMap: eqQ, qDefault: eqDefaults3()[1], map: eqBell, color: '#b29aff'},
  {name: 'High shelf', short: 'H', gain: eqCells.highGain, hz: eqCells.highHz, q: eqCells.highQ, qMap: eqShelfQ, qDefault: eqShelfQDefault, shelf: true, map: eqHigh, color: '#ef8eb8'},
];
const dbRange = 15, gainLimit = 12.0412;
const dbText = (db: number) => `${db > .05 ? '+' : db < -.05 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;
const gainText = (word: number) => dbText(eqGainDb(word));
const qText = (band: Band) => (word: number) => `Q ${band.qMap.value(word).toFixed(2)}`;
const clampWord = (v: number) => Math.round(Math.max(0, Math.min(65535, v)));

/** The curve with a handle per band: across is frequency, up is gain. Option- or Shift-drag
 * or the wheel on a band changes its Q; a double-click flattens the band. */
function EqPlot({rack, width, height, busy, onCells}: {rack: FxRack; width: number; height: number; busy: boolean; onCells: (cells: [Cell, number][]) => void}) {
  const svg = useRef<SVGSVGElement>(null), drag = useRef<{band: number; y: number; q: number} | undefined>(undefined), latest = useRef({rack, onCells, busy});
  latest.current = {rack, onCells, busy};
  const pad = 10, plotW = width - 2 * pad, mid = height / 2, plotH = mid - pad;
  const xOf = (hz: number) => pad + Math.log(hz / 20) / Math.log(1000) * plotW, yOf = (db: number) => mid - Math.max(-dbRange, Math.min(dbRange, db)) / dbRange * plotH;
  const word = (cell: Cell) => rack.values[cell[0]][cell[1]];
  const settings = eqBands(rack.values);
  const path = useMemo(() => `M${Array.from({length: 121}, (_, i) => { const hz = 20 * 1000 ** (i / 120); return `${xOf(hz).toFixed(1)} ${yOf(eqResponseDb(settings, hz)).toFixed(1)}`; }).join('L')}`, [JSON.stringify(settings), width, height]);
  const at = (e: {clientX: number; clientY: number}) => { const r = svg.current!.getBoundingClientRect(); return {x: (e.clientX - r.left) / r.width * width, y: (e.clientY - r.top) / r.height * height}; };
  // The wheel must not scroll the page while it widens a bell, which a React
  // (passive) wheel handler cannot stop.
  useEffect(() => {
    const node = svg.current!;
    const wheel = (e: WheelEvent) => {
      const index = Number((e.target as Element).closest<SVGElement>('[data-band]')?.dataset.band ?? -1), band = bands[index];
      if (!band || latest.current.busy) return;
      e.preventDefault();
      const values = latest.current.rack.values;
      latest.current.onCells([[band.q, clampWord(values[band.q[0]][band.q[1]] - Math.sign(e.deltaY) * 2200)]]);
    };
    node.addEventListener('wheel', wheel, {passive: false});
    return () => node.removeEventListener('wheel', wheel);
  }, []);
  return <svg ref={svg} className="eq-plot" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="EQ response · drag a band">
    <path className="eq-grid" d={`${[100, 1000, 10000].map(hz => `M${xOf(hz).toFixed(1)} ${pad}V${height - pad}`).join('')}M${pad} ${yOf(gainLimit).toFixed(1)}H${width - pad}M${pad} ${yOf(-gainLimit).toFixed(1)}H${width - pad}`}/>
    <path className="eq-zero" d={`M${pad} ${mid}H${width - pad}`}/>
    <path className="eq-fill" d={`${path}L${width - pad} ${mid}L${pad} ${mid}Z`}/>
    <path className="eq-curve" d={path}/>
    <text className="eq-axis" x={pad} y={height - 1}>20 Hz</text><text className="eq-axis" x={xOf(1000)} y={height - 1} textAnchor="middle">1 kHz</text><text className="eq-axis" x={width - pad} y={height - 1} textAnchor="end">20 kHz</text>
    {bands.map((band, i) => {
      const hz = band.map.value(word(band.hz)), db = eqGainDb(word(band.gain)), label = `${band.name}: ${hzText(hz)}, ${dbText(db)}, ${qText(band)(word(band.q))}`;
      return <g key={band.name} className="eq-handle" data-band={i} role="slider" tabIndex={busy ? -1 : 0} aria-label={`${band.name} gain`} aria-valuemin={-12} aria-valuemax={12} aria-valuenow={Math.round(db * 10) / 10} aria-valuetext={label} aria-disabled={busy} style={{color: band.color}}
        onPointerDown={e => { if (busy || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = {band: i, y: e.clientY, q: word(band.q)}; }}
        onPointerMove={e => {
          const d = drag.current; if (!d || d.band !== i) return;
          if (e.shiftKey || e.altKey) { onCells([[band.q, clampWord(d.q + (d.y - e.clientY) * 400)]]); return; }
          const p = at(e), nextHz = 20 * 1000 ** Math.max(0, Math.min(1, (p.x - pad) / plotW)), nextDb = Math.max(-gainLimit, Math.min(gainLimit, (mid - p.y) / plotH * dbRange));
          onCells([[band.hz, band.map.word(nextHz)], [band.gain, Math.abs(nextDb) < .4 ? 32768 : eqGainWord(nextDb)]]);
        }}
        onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }}
        onDoubleClick={() => { if (!busy) onCells([[band.gain, 32768]]); }}
        onKeyDown={e => {
          if (busy || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
          e.preventDefault(); const step = e.shiftKey ? 328 : 1638;
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') onCells([[band.gain, clampWord(word(band.gain) + (e.key === 'ArrowUp' ? step : -step))]]);
          else onCells([[band.hz, clampWord(word(band.hz) + (e.key === 'ArrowRight' ? step : -step))]]);
        }}>
        <title>{label}</title>
        <circle cx={xOf(hz).toFixed(1)} cy={yOf(db).toFixed(1)} r={Math.min(9, height / 13)}/>
        <text x={xOf(hz).toFixed(1)} y={(yOf(db) + 3).toFixed(1)} textAnchor="middle">{band.short}</text>
      </g>;
    })}
  </svg>;
}

/** The rack's EQ: the response to drag in the card, and a larger window with
 * every band's frequency, gain and width. */
export function EqEditor({rack, busy, onChange}: {rack: FxRack; busy: boolean; onChange: (rack: FxRack) => void}) {
  const [open, setOpen] = useState(false);
  const setCells = (cells: [Cell, number][]) => { const values = rack.values.map(row => [...row]); for (const [[row, column], value] of cells) values[row][column] = value; onChange({...rack, values}); };
  const reset = () => setCells([...eqDefaults().map((v, i): [Cell, number] => [[7, i], v]), ...eqDefaults2().map((v, i): [Cell, number] => [[10, i], v]), ...eqDefaults3().slice(0, 2).map((v, i): [Cell, number] => [[11, i], v]), [eqCells.lowQ, eqShelfQDefault], [eqCells.highQ, eqShelfQDefault]]);
  const knob = (label: string, cell: Cell, describe: (word: number) => string, neutral: number | undefined, full: string) => {
    const value = rack.values[cell[0]][cell[1]];
    return <div className="physical-control"><strong>{label}</strong><div className="knob-wrap"><Knob label={full} value={value} neutral={neutral} disabled={busy} valueText={describe(value)} onChange={v => setCells([[cell, Math.round(v)]])}/></div>
      <KnobValue label={full} text={describe(value)} disabled={busy} parse={readoutParser(describe)} onCommit={v => setCells([[cell, v]])}/></div>;
  };
  return <div className="eq-editor">
    <EqPlot rack={rack} width={240} height={104} busy={busy} onCells={setCells}/>
    <button type="button" className="eq-open" disabled={busy} onClick={() => setOpen(true)}>Edit bands…</button>
    {open && <SynthPopover title="EQ" className="eq-popover" onClose={() => setOpen(false)} actions={<button type="button" className="eq-flat" disabled={busy} title="Every band flat, at its starting frequency and Q" onClick={reset}>Reset</button>}>
      <EqPlot rack={rack} width={640} height={260} busy={busy} onCells={setCells}/>
      <div className="eq-bands">{bands.map(band => <fieldset key={band.name} style={{borderColor: band.color}}><legend><span className="source-dot" style={{background: band.color}}/>{band.name}</legend><div className="knob-bank">
        {knob('Freq', band.hz, w => hzText(band.map.value(w)), band === bands[0] ? eqDefaults2()[0] : band === bands[3] ? eqDefaults2()[1] : band === bands[1] ? eqDefaults()[2] : eqDefaults3()[0], `${band.name} frequency`)}
        {knob('Gain', band.gain, gainText, 32768, `${band.name} gain`)}
        {knob(band.shelf ? 'Q' : 'Width', band.q, qText(band), band.qDefault, `${band.name} ${band.shelf ? 'Q' : 'width'}`)}
      </div></fieldset>)}</div>
      <p className="panel-note">Drag a band across for frequency and up or down for gain. Option-drag, Shift-drag or scroll on a band changes a bell's width or a shelf's Q; double-click flattens a band.</p>
    </SynthPopover>}
  </div>;
}
