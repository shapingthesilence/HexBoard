import { useMemo, useRef, useState } from "react";
import { KnobValue } from "../synth/SynthControls.tsx";
import { CurvePlot, type PlotPoint, type PlotRules } from "./CurvePlot.tsx";
import { addPoint, bendPoint, curveVelocity, denseCurve, movePoint, removePoint, respacePoints, type CurvePoint, type Strike } from "./model.ts";
import { parseSpeed, speedAt, speedPosition, speedRange, speedText, speedTicks, timeText, travelTime } from "./speedAxis.ts";

const velocityTicks = [1, 32, 64, 96, 127].map(v => ({ value: v, label: String(v) }));
const toPlot = (points: CurvePoint[]): PlotPoint[] => points.map(p => ({ x: p.speed, y: p.velocity, ...(p.bend === undefined ? {} : { bend: p.bend }) }));
const fromPlot = (points: PlotPoint[]): CurvePoint[] => points.map(p => ({ speed: p.x, velocity: p.y, ...(p.bend === undefined ? {} : { bend: p.bend }) }));
const via = (edit: (points: CurvePoint[]) => CurvePoint[]) => (points: PlotPoint[]) => toPlot(edit(fromPlot(points)));
const rules: PlotRules = {
  max: 8,
  move: (points, i, x, y) => via(p => movePoint(p, i, x, y))(points),
  add: (points, x, y) => via(p => addPoint(p, x, y))(points),
  remove: (points, i) => via(p => removePoint(p, i))(points),
  bend: (points, i, bend) => via(p => bendPoint(p, i, bend))(points),
  nudge: (p, key, fine) => {
    const ratio = key === "ArrowRight" ? (fine ? 1.01 : 1.05) : key === "ArrowLeft" ? 1 / (fine ? 1.01 : 1.05) : 1;
    const step = key === "ArrowUp" ? (fine ? 1 : 4) : key === "ArrowDown" ? -(fine ? 1 : 4) : 0;
    return ratio === 1 && !step ? undefined : { x: p.x * ratio, y: p.y + step };
  }
};

/** The velocity curve on a logarithmic speed axis, in the editor the pressure
 * curve shares. Stretches between points are straight on this axis, or bent
 * with the diamond between them; the board plays them as up to 32 short
 * straight pieces, drawn here. Recent strikes show as dots so points can go
 * where the playing is. */
export function VelocityCurve({ points, played, onChange, strikes, distance16, interval, disabled }: {
  points: CurvePoint[]; onChange: (points: CurvePoint[]) => void;
  /** What the board plays for this curve now, when it differs from the drawn one. */
  played: CurvePoint[];
  /** Recent strikes of this curve's kind, oldest first. */
  strikes: Strike[];
  /** Travel measured for this curve, 0…65535 = 0…4 mm, to show speeds as times. */
  distance16: number; interval: string; disabled?: boolean;
}) {
  const frozen = useRef<[number, number] | null>(null), [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState(0);
  const measured = strikes.filter(s => s.speed);
  const latest = measured.at(-1);
  const live = speedRange([...points.map(p => p.speed), ...measured.map(s => s.speed!)]);
  // The axis holds still under a dragged point or diamond and refits when it is let go.
  const range = dragging && frozen.current ? frozen.current : live;
  const drawn = useMemo(() => denseCurve(points), [points]);
  const differs = JSON.stringify(played) !== JSON.stringify(drawn);
  const index = Math.min(selected, points.length - 1), point = points[index];
  const set = (next: CurvePoint[]) => { if (!disabled) onChange(next); };
  const time = (speed: number) => timeText(travelTime(speed, distance16));
  return <div className="velocity-curve">
    <div className="curve-presets">
      <span className="velocity-curve-count">{points.length}/8 points</span>
      <button type="button" disabled={disabled} title="Keep the softest and hardest points and spread the rest evenly between them" onClick={() => set(respacePoints(points, points.length))}>Even spacing</button>
      <button type="button" disabled={disabled || points.every(p => !p.bend)} title="Make every stretch straight on this scale" onClick={() => set(points.map(p => ({ ...p, bend: 0 })))}>Straighten</button>
    </div>
    <CurvePlot points={toPlot(points)} played={toPlot(drawn)} playing={differs ? toPlot(played) : undefined} rules={rules} disabled={disabled}
      scale={{ across: s => speedPosition(s, range), at: share => speedAt(share, range), up: v => (v - 1) / 126, level: share => 1 + share * 126 }}
      look={{ xTicks: speedTicks(range).map(s => ({ value: s, label: String(s / 1000) })), yTicks: velocityTicks,
        caption: "Key speed (mm/s) · softer ← → harder", label: "Velocity curve · drag points and diamonds",
        describe: p => `${Math.round(p.y)} · ${speedText(Math.round(p.x))} · ${time(p.x)}`, pointText: p => `Velocity ${p.y} at ${speedText(p.x)}` }}
      selected={index} onSelect={setSelected} onChange={next => set(fromPlot(next))}
      onDragging={on => { frozen.current = on ? range : null; setDragging(on); }}
      under={({ xOf, yOf }) => measured.map((s, i) => i === measured.length - 1 ? null :
        <circle key={i} className="velocity-strike" cx={xOf(s.speed!)} cy={yOf(Math.max(1, s.velocity))} r="3" style={{ opacity: .2 + .55 * i / Math.max(1, measured.length - 1) }}/>)}
      over={({ xOf, yOf }) => latest && <g className="velocity-latest">
        <line x1={xOf(latest.speed!)} x2={xOf(latest.speed!)} y1={yOf(127)} y2={yOf(1)}/>
        <circle cx={xOf(latest.speed!)} cy={yOf(Math.max(1, latest.velocity))} r="4.5"/>
        {curveVelocity(played, latest.speed!) !== latest.velocity && <circle className="velocity-predicted" cx={xOf(latest.speed!)} cy={yOf(curveVelocity(played, latest.speed!))} r="8"><title>This strike with your edits: velocity {curveVelocity(played, latest.speed!)}</title></circle>}
      </g>}/>
    {point && <div className="velocity-point" aria-label="Selected point">
      <strong>Point {index + 1}<small> of {points.length}</small></strong>
      <label><span>Velocity</span><KnobValue label={`Point ${index + 1} velocity`} text={String(point.velocity)} disabled={disabled}
        parse={input => { const n = Number(input.trim()); return Number.isFinite(n) && n >= 1 && n <= 127 ? Math.round(n) : undefined; }}
        onCommit={v => set(movePoint(points, index, point.speed, v))}/></label>
      <label><span>Speed</span><KnobValue label={`Point ${index + 1} speed`} text={speedText(point.speed)} disabled={disabled} title="Type mm/s, or a time such as 12 ms"
        parse={input => parseSpeed(input, distance16)} onCommit={v => set(movePoint(points, index, v, point.velocity))}/></label>
      <label><span>{interval}</span><output>{time(point.speed)}</output></label>
      <button type="button" disabled={disabled || !latest} title={latest ? `Move this point to your last strike, ${speedText(latest.speed!)}` : "Play a strike first"}
        onClick={() => latest && set(movePoint(points, index, latest.speed!, point.velocity))}>Use last strike{latest ? ` · ${speedText(latest.speed!)}` : ""}</button>
    </div>}
  </div>;
}
