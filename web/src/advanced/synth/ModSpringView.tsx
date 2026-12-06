import {useCallback, useMemo} from 'react';
import {CanvasPlot, type PlotColors} from './CanvasPlot.tsx';
import {PreviewSource} from './SynthVisualPreview.tsx';
import {springDirectionNames, springInputNames, springResponse, type SpringSettings} from './modSpring.ts';

// Plot geometry in viewBox units: the spring's lane above the gesture that causes it.
const width = 600, height = 104, left = 8, plotWidth = 560, top = 8, lane = 64, mid = top + lane / 2, gestureTop = 78, gestureHeight = 14;
/** Displacement shown at the lane edge; Bounce overshoots past one. */
const range = (peak: number) => Math.max(1.15, peak * 1.08);
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value * 100).toFixed(0)}%`;

/** How the spring answers a standard gesture, with the displayed note's live value beside it (`live` is its preview source). */
export function ModSpringView({settings, live}: {settings: SpringSettings; live?: number}) {
  const key = [settings.input, settings.return, settings.bounce, settings.weight, settings.direction].join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const response = useMemo(() => springResponse(settings), [key]);
  const scale = range(response.peak);
  const paint = useCallback((ctx: CanvasRenderingContext2D, c: PlotColors) => {
    const {bend, gesture, marks} = response, unit = lane / 2 / scale, x = (i: number, n: number) => left + i * plotWidth / (n - 1);
    ctx.lineCap = ctx.lineJoin = 'round'; ctx.font = `9px ${c.font}`;
    // Rest line and the full-scale guides the curve is measured against.
    ctx.strokeStyle = c.border; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(left, mid); ctx.lineTo(left + plotWidth, mid); ctx.stroke();
    ctx.strokeStyle = c.text; ctx.globalAlpha = .3; ctx.setLineDash([2, 4]); ctx.beginPath();
    for (const y of [mid - unit, mid + unit]) { ctx.moveTo(left, y); ctx.lineTo(left + plotWidth, y); }
    ctx.stroke(); ctx.setLineDash([]);
    // The gesture: pressure, the board's angle for Rock, or the push for Shake.
    ctx.fillStyle = c.text; ctx.globalAlpha = .2; ctx.beginPath(); ctx.moveTo(left, gestureTop + gestureHeight);
    for (let i = 0; i < gesture.length; ++i) ctx.lineTo(x(i, gesture.length), gestureTop + gestureHeight - gesture[i] * gestureHeight);
    ctx.lineTo(left + plotWidth, gestureTop + gestureHeight); ctx.closePath(); ctx.fill();
    // Stage markers tie each lobe to what the hand did.
    ctx.globalAlpha = .45; ctx.strokeStyle = c.text; ctx.setLineDash([2, 3]); ctx.beginPath();
    for (const mark of marks) if (mark.at > 0) { const at = left + mark.at * plotWidth; ctx.moveTo(at, top); ctx.lineTo(at, gestureTop + gestureHeight); }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = .85; ctx.fillStyle = c.text;
    for (const mark of marks) ctx.fillText(mark.label, left + mark.at * plotWidth + 4, gestureTop + gestureHeight + 9);
    ctx.fillText('+100%', left + 2, mid - unit - 3); ctx.fillText('−100%', left + 2, mid + unit + 10);
    ctx.textAlign = 'right'; ctx.fillText(laneNames[settings.input] ?? '', left + plotWidth - 14, gestureTop + 8); ctx.textAlign = 'left';
    const gradient = ctx.createLinearGradient(left, 0, left + plotWidth, 0); gradient.addColorStop(0, c.trace); gradient.addColorStop(1, c.accent);
    ctx.globalAlpha = 1; ctx.strokeStyle = gradient; ctx.lineWidth = 2.2; ctx.beginPath();
    for (let i = 0; i < bend.length; ++i) { const y = mid - bend[i] * unit; if (i) ctx.lineTo(x(i, bend.length), y); else ctx.moveTo(x(i, bend.length), y); }
    ctx.stroke();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, scale]);
  const label = `Mod Spring response to ${springInputNames[settings.input]}, ${springDirectionNames[settings.direction].toLowerCase()}`;
  return <div className="pitch-spring-view">
    <CanvasPlot className="pitch-spring-plot" width={width} height={height} role="img" aria-label={label} paint={paint}/>
    {live !== undefined && <PreviewSource id={live}>{value => <div className="pitch-spring-meter" title="Approximation for the displayed note" role="meter" aria-label="Mod Spring preview" aria-valuemin={-175} aria-valuemax={175} aria-valuenow={Math.round(value * 100)} aria-valuetext={signed(value)}>
      <i style={{top: `${top / height * 100}%`, height: `${lane / height * 100}%`}}/>
      <span style={{top: `${(mid - Math.max(-1, Math.min(1, value / scale)) * lane / 2) / height * 100}%`}}/>
      <output>{signed(value)}</output>
    </div>}</PreviewSource>}
  </div>;
}

const laneNames = ['pressure', 'board angle', 'push'];
/** Button glyphs: which side of rest the spring may reach. */
export const directionGlyphs = ['M1 7 C4 7 4 2 7 2 S10 7 12 7 S15 12 17 12 S21 7 23 7', 'M1 10 C6 10 7 3 12 3 S18 10 23 10', 'M1 4 C6 4 7 11 12 11 S18 4 23 4'];
/** Pressure: a press onto the key; Rock: a rocking arc; Shake: up and down. */
export const springInputGlyphs = ['M12 1 V8 M8.5 5 L12 8.5 L15.5 5 M4 12.5 H20', 'M3 10 Q12 1 21 10 M3 10 L3.5 6 M3 10 L7 10.5 M21 10 L20.5 6 M21 10 L17 10.5', 'M12 1 V13 M8.5 4.5 L12 1 L15.5 4.5 M8.5 9.5 L12 13 L15.5 9.5'];
export const springInputHelp = [
  'Pressure on each key: pressing in swings the spring, holding lets it settle, easing off swings it back. One spring per note; the FX rack does not follow it',
  'Rocking the board kicks every sounding note and the rack; Return sets how long the kick lingers. Holding it tilted does nothing',
  'Shaking the board up and down kicks every sounding note and the rack; Return sets how long the kick lingers'];
