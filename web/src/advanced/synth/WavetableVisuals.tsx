import {EffectPower} from './FxRackEditor.tsx';
import {bodyLines,defaultTuning,type TuningGrid} from './wavetableIntervals.ts';
import type {WavetablePatch} from './wavetableSchema.ts';
import {useLayoutEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent, type ReactNode} from 'react';
import {animationEase} from '../../animation.ts';
import {filterResponse} from './FilterResponse.tsx';
import {levelBits,levelCount} from './wavetable/prepare.mjs';
import {Warp, cutoffHz, filterGain, driveCurve, driveGain, driveMakeup, warpCurved, warpShape} from './wavetableSchema.ts';
import {usePreviewAnimation} from './SynthVisualPreview.tsx';
import {CanvasPlot, plotDot, plotPoint, strokeWave, wavePath} from './CanvasPlot.tsx';
// UI-only previews of the board's wavetable model. They follow the firmware's
// Basic Shapes spectrum and phase-warp formulas; they never feed DSP.
const frames = 16, harmonics = 48;
function shapeHarmonic(anchor: number, h: number) {
  if (anchor === 0) return h === 1 ? 1 : 0;
  if (anchor === 1) return h & 1 ? 8 / (Math.PI * Math.PI) * ((h >> 1) & 1 ? -1 : 1) / (h * h) : 0;
  if (anchor === 2) return 2 / Math.PI * (h & 1 ? 1 : -1) / h;
  return h & 1 ? 4 / (Math.PI * h) : 0;
}
/** Harmonic amplitudes at a fractional frame (0..15), with Brightness as a harmonic count. */
export function frameSpectrum(frame: number, brightness = 1) {
  const x = 3 * Math.max(0, Math.min(15, frame)) / (frames - 1), a = Math.min(2, Math.floor(x)), t = x - a;
  // Firmware Brightness: 2^(8b) harmonics, half-octave taper, fundamental kept.
  const top = 2 ** (8 * brightness), start = Math.max(1, top / 2);
  return Array.from({length: harmonics}, (_, i) => {
    const h = i + 1, cut = h > top ? 0 : h <= start ? 1 : .5 + .5 * Math.cos(Math.PI * Math.log2(h / (top / 2)));
    return (shapeHarmonic(a, h) + t * (shapeHarmonic(a + 1, h) - shapeHarmonic(a, h))) * cut;
  });
}
/** Unit-phase warp with the firmware's shapes: the curve warps (Bend, Mirror and
 * the drawn curve) move the phase toward their curve by `amount`; PWM and Sync
 * have their own maps. Returns [phase, window]. */
export function warp(p: number, mode: number, amount: number, drawn?: number[]): [number, number] {
  if (warpCurved(mode)) return [p + Math.max(-.999, Math.min(.999, warpShape(mode, p, drawn) - p)) * amount, 1];
  if (mode === Warp.Pwm) {
    const w = 1 / 16, ramp = p < .5 - w / 2 ? (p < w / 2 ? (p + w / 2) * 16 : 1) : p < .5 + w / 2 ? (.5 + w / 2 - p) * 16 : p > 1 - w / 2 ? (p - 1 + w / 2) * 16 : 0;
    return [p + amount * 127 / 512 * (2 * ramp - 1), 1];
  }
  if (mode === Warp.Sync) { const q = 4 * p * (1 - p); return [p * (1 + 7 * amount), q * q]; }
  return [p, 1];
}
export function waveform(spectrum: number[], mode = 0, amount = 0, n = 160, drawn?: number[]) {
  const out = Array.from({length: n}, (_, i) => {
    const [q, window] = warp(i / n, mode, amount, drawn);
    let v = 0; for (let h = 0; h < spectrum.length; ++h) if (spectrum[h]) v += spectrum[h] * Math.sin(2 * Math.PI * (h + 1) * q);
    return v * window;
  });
  return out;
}
/** The viewer reads the same prepared cycles the device plays. */
function assetWave(table:Uint8Array,frame:number,brightness=1,mode=0,amount=0,n=160,drawn?:number[]){
 const view=new DataView(table.buffer,table.byteOffset,table.byteLength),level=(levelCount-1)*(1-Math.max(0,Math.min(1,brightness))),lo=Math.floor(level),hi=Math.min(levelCount-1,lo+1),blend=level-lo;
 const a=Math.max(0,Math.min(15,Math.floor(frame))),b=Math.min(15,a+1),m=Math.max(0,Math.min(1,frame-a));
 function tap(l:number,f:number,p:number){let offset=32;for(let i=0;i<l;i++)offset+=16*((1<<levelBits[i])+1)*2;const size=1<<levelBits[l],x=(p-Math.floor(p))*size,i=Math.floor(x),t=x-i;offset+=f*(size+1)*2;const v=view.getInt16(offset+i*2,true);return (v+t*(view.getInt16(offset+(i+1)*2,true)-v))/32768;}
 return Array.from({length:n},(_,i)=>{const [p,w]=warp(i/n,mode,amount,drawn),x=tap(lo,a,p)*(1-m)+tap(lo,b,p)*m,y=tap(hi,a,p)*(1-m)+tap(hi,b,p)*m;return (x+(y-x)*blend)*w;});
}
export function fanCenter(frame:number,spread:number,copies:number){return copies===1?frame:Math.max(spread,Math.min(15-spread,frame));}
const peakOf = (all: number[][]) => {
  let peak = 1e-6;
  for (const wave of all) for (const value of wave) peak = Math.max(peak, Math.abs(value));
  return peak;
};
const keyStep = (e: KeyboardEvent, value: number, set: (v: number) => void, up = ['ArrowUp', 'ArrowRight'], down = ['ArrowDown', 'ArrowLeft']) => {
  if (![...up, ...down, 'Home', 'End'].includes(e.key)) return;
  e.preventDefault(); const step = e.shiftKey ? 655 : 2048;
  set(e.key === 'Home' ? 0 : e.key === 'End' ? 65535 : Math.max(0, Math.min(65535, value + (up.includes(e.key) ? step : -step))));
};

/** Sixteen frames as a receding stack; reuse one pixel surface for moving traces. */
/** `reach` is the modulation being looked at on Frame: a line in the source's
 * color runs along the frame axis from the frame's dot as far as that source
 * can move it (both ways for a source that swings both ways). */
export function TableTerrain({frame, live, osc2Position, spread, copies, warpMode, warpAmount, warpCurve, brightness, table, reach, disabled, onFrame}: {table?:Uint8Array;frame: number; live: number; osc2Position?: number; spread: number; copies: number; warpMode: number; warpAmount: number; warpCurve?: number[]; brightness: number; reach?: {color: string; depth: number; bipolar: boolean}; disabled?: boolean; onFrame: (value: number) => void}) {
  const stack = useMemo(() => Array.from({length: frames}, (_, f) => table?assetWave(table,f,1,0,0,96):waveform(frameSpectrum(f), 0, 0, 96)), [table]);
  const scale = useMemo(() => peakOf(stack), [stack]);
  const paths = useRef<{stack:number[][];items:{line:Path2D;fill:Path2D}[]} | undefined>(undefined);
  const position = live * 15, spreadFrames = spread * 4;
  const previewWave = (f: number, mode: number, amount: number) => table
    ? assetWave(table, f, brightness, mode, amount, 192, warpCurve)
    : waveform(frameSpectrum(f, brightness), mode, amount, 192, warpCurve);
  const current = useMemo(() => previewWave(position, warpMode, warpAmount), [table, position, brightness, warpMode, warpAmount, warpCurve?.join()]);
  const second = useMemo(() => osc2Position === undefined ? undefined : previewWave(osc2Position * 15, 0, 0), [table, osc2Position, brightness]);
  const currentScale = Math.max(scale, peakOf(second ? [current, second] : [current]));
  const set = (e: PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height * 240; onFrame(Math.round(Math.max(0, Math.min(1, (196 - y) / 10.5 / 15)) * 65535)); };
  return <CanvasPlot className="wt-terrain" width={600} height={240} role="slider" tabIndex={disabled ? -1 : 0} aria-label="Wavetable frame · drag up and down" aria-description={osc2Position === undefined ? undefined : `Osc 2 position: frame ${(1 + 15 * osc2Position).toFixed(1)} of 16`} aria-valuemin={1} aria-valuemax={16} aria-valuenow={Math.round(frame * 15) + 1} aria-disabled={disabled}
    onPointerDown={e => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
    onPointerMove={e => { if (!disabled && e.currentTarget.hasPointerCapture(e.pointerId)) set(e); }}
    onKeyDown={e => { if (!disabled) keyStep(e, Math.round(frame * 65535), onFrame); }}
    paint={(ctx, c) => {
      if(paths.current?.stack!==stack)paths.current={stack,items:stack.map((_, i) => {
        const f = frames - 1 - i, wave = stack[f], x = 36 + f * 12, y = 196 - f * 10.5;
        const line = wavePath(wave, x, y, 380, 26, scale), fill = new Path2D(line);
        fill.lineTo(x + 380, y + 30); fill.lineTo(x, y + 30); fill.closePath();
        return {line, fill};
      })};
      for (let i = 0; i < stack.length; ++i) {
        const f = frames - 1 - i, near = Math.abs(f - fanCenter(position,spreadFrames,copies)) <= spreadFrames + .5;
        ctx.fillStyle = c.scope; ctx.globalAlpha = .92; ctx.fill(paths.current.items[i].fill);
        ctx.strokeStyle = near ? c.spread : c.frame; ctx.lineWidth = 1; ctx.globalAlpha = near ? 1 : .7; ctx.stroke(paths.current.items[i].line);
      }
      ctx.globalAlpha = 1; ctx.strokeStyle = c.edge; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(18, 196); ctx.lineTo(198, 38.5); ctx.stroke();
      if (reach && reach.depth) {
        // How far the modulation can carry the frame from where the knob sets it.
        const base = frame * 15, swing = reach.depth / 65536 * 15, ends = [Math.max(0, Math.min(15, base + swing)), reach.bipolar ? Math.max(0, Math.min(15, base - swing)) : base];
        ctx.strokeStyle = reach.color; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(18 + ends[0] * 12, 196 - ends[0] * 10.5); ctx.lineTo(18 + ends[1] * 12, 196 - ends[1] * 10.5); ctx.stroke();
        ctx.lineWidth = 2;
        for (const f of ends) if (f !== base) { ctx.beginPath(); ctx.moveTo(18 + f * 12 - 5.3, 196 - f * 10.5 - 6); ctx.lineTo(18 + f * 12 + 5.3, 196 - f * 10.5 + 6); ctx.stroke(); }
        ctx.strokeStyle = c.edge;
      }
      ctx.fillStyle = c.accent;
      for (let i = 0; i < copies; ++i) {
        const f = fanCenter(position,spreadFrames,copies) + (copies === 1 ? 0 : 2 * i / (copies - 1) - 1) * spreadFrames;
        plotDot(ctx, 18 + f * 12, 196 - f * 10.5, 3);
      }
      ctx.fillStyle = c.brand; plotDot(ctx, 18 + frame * 15 * 12, 196 - frame * 15 * 10.5, 6);
      ctx.strokeStyle = c.scope; ctx.stroke();
      const left = 36 + position * 12;
      strokeWave(ctx, current, left, 196 - position * 10.5, 380, 34, currentScale);
      ctx.lineCap = 'butt'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.4; ctx.strokeStyle = c.trace;
      // Reserve pink for the dashed second oscillator when both are visible.
      if (osc2Position === undefined || !second) {
        const trace = ctx.createLinearGradient(left, 0, left + 380, 0);
        trace.addColorStop(0.5, c.trace);
        trace.addColorStop(1, c.accent);
        ctx.strokeStyle = trace;
      }
      ctx.shadowColor = c.trace; ctx.shadowBlur = 6 * ctx.getTransform().a; ctx.stroke(); ctx.shadowBlur = 0;
      if (osc2Position !== undefined && second) {
        const f = osc2Position * 15, y = 196 - f * 10.5;
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([7, 4]);
        strokeWave(ctx, second, 36 + f * 12, y, 380, 34, currentScale);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(18 + f * 12, y, 8.5, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.fillStyle = c.text; ctx.font = `10px ${c.font}`; ctx.fillText('1', 422, 200); ctx.fillText('16', 602, 42.5);
    }}/>;
}

/** Phase map (input → played phase) beside the single cycle it produces. */
export function WarpScope({mode, amount, frame, brightness,table,curve}: {table?:Uint8Array;mode: number; amount: number; frame: number; brightness: number; curve?: number[]}) {
  const map = useMemo(() => Array.from({length: 97}, (_, i) => warp(i / 96, mode, amount, curve)[0]), [mode, amount, curve?.join()]);
  const top = Math.max(1, ...map);
  const wave = useMemo(() => table?assetWave(table,frame*15,brightness,mode,amount,160,curve):waveform(frameSpectrum(frame * 15, brightness), mode, amount, 160, curve), [table,frame, brightness, mode, amount, curve?.join()]);
  const scale = peakOf([wave]);
  return <CanvasPlot className="wt-warp-scope" width={300} height={110} role="img" aria-label="Phase warp preview" paint={(ctx, c) => {
    ctx.fillStyle = c.raised; ctx.strokeStyle = c.border; ctx.beginPath(); ctx.roundRect(4, 6, 96, 96, 6); ctx.fill(); ctx.stroke();
    ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(4, 102); ctx.lineTo(100, 6); ctx.moveTo(112, 54); ctx.lineTo(296, 54); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath();
    map.forEach((q, i) => {
      const unit = q - Math.floor(q), y = Math.round((102 - (unit === 0 && q > 0 ? 1 : unit) * 96) * 10) / 10;
      if (i) ctx.lineTo(4 + i, y); else ctx.moveTo(4, y);
    });
    ctx.strokeStyle = c.accent; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = c.text; ctx.font = `10px ${c.font}`; ctx.fillText(top > 1.01 ? `×${top.toFixed(1)}` : 'phase', 8, 18);
    strokeWave(ctx, wave, 112, 54, 184, 44, scale); ctx.strokeStyle = c.trace; ctx.lineWidth = 2; ctx.stroke();
  }}/>;
}

/** Drive: the shaping curve (input → output) beside the cycle it produces, over the clean cycle. */
export function DriveScope({mode, amount, frame, brightness, warpMode, warpAmount, warpCurve, drawn, table}: {table?:Uint8Array;mode: number; amount: number; frame: number; brightness: number; warpMode: number; warpAmount: number; warpCurve?: number[]; drawn?: number[]}) {
  const clean = useMemo(() => { const wave = table?assetWave(table,frame*15,brightness,warpMode,warpAmount,160,warpCurve):waveform(frameSpectrum(frame * 15, brightness), warpMode, warpAmount, 160, warpCurve), peak = peakOf([wave]); return wave.map(v => v / peak); }, [table, frame, brightness, warpMode, warpAmount, warpCurve?.join()]);
  const pre = driveGain(amount), post = driveMakeup(amount);
  const driven = useMemo(() => clean.map(v => post * driveCurve(mode, pre * v, drawn)), [clean, mode, pre, post, drawn?.join()]);
  const curve = useMemo(() => Array.from({length: 97}, (_, i) => post * driveCurve(mode, pre * (i / 48 - 1), drawn)), [mode, pre, post, drawn?.join()]);
  return <CanvasPlot className="wt-drive-scope" width={300} height={110} role="img" aria-label={mode ? `Drive preview · +${(24.08 * amount).toFixed(0)} dB into the shaper` : 'Drive preview · off'} paint={(ctx, c) => {
    ctx.fillStyle = c.raised; ctx.strokeStyle = c.border; ctx.beginPath(); ctx.roundRect(4, 6, 96, 96, 6); ctx.fill(); ctx.stroke();
    ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(4, 102); ctx.lineTo(100, 6); ctx.moveTo(4, 54); ctx.lineTo(100, 54); ctx.moveTo(52, 6); ctx.lineTo(52, 102); ctx.moveTo(112, 54); ctx.lineTo(296, 54); ctx.stroke(); ctx.setLineDash([]);
    ctx.save(); ctx.beginPath(); ctx.rect(4, 6, 96, 96); ctx.clip(); ctx.beginPath();
    curve.forEach((y, i) => { const py = Math.round((54 - y * 48) * 10) / 10; if (i) ctx.lineTo(4 + i, py); else ctx.moveTo(4, py); });
    ctx.strokeStyle = c.accent; ctx.lineWidth = 1.8; ctx.stroke(); ctx.restore();
    ctx.fillStyle = c.text; ctx.font = `10px ${c.font}`; ctx.fillText(mode ? `×${pre.toFixed(pre < 10 ? 1 : 0)} in` : 'clean', 8, 18);
    if (mode) { strokeWave(ctx, clean, 112, 54, 184, 44, 1); ctx.setLineDash([4, 3]); ctx.strokeStyle = c.frame; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]); }
    strokeWave(ctx, driven, 112, 54, 184, 44, 1); ctx.strokeStyle = c.trace; ctx.lineWidth = 2; ctx.stroke();
  }}/>;
}

/** How fast a copy's dot pulses for a beat rate: slow beats pulse at their own
 * rate and fast ones level off near 2 Hz, so wide detune never strobes. */
export function unisonPulseHz(beatHz: number) { return beatHz < .05 ? 0 : Math.max(.125, beatHz / (1 + beatHz / 2)); }
/** Copies placed by stereo position (across) and pitch offset (up), low to high;
 * the middle copy of an odd count plays the note. Faster shimmer means faster beating. */
export function UnisonField({copies, width, spread, blend = 1, pitches}: {pitches: {base: number; frequencies: number[]}; blend?: number; copies: number; width: number; spread: number}) {
  const root = useRef<SVGSVGElement>(null);
  const dots = useRef<SVGCircleElement[]>([]);
  useLayoutEffect(() => { dots.current = Array.from(root.current!.querySelectorAll('.wt-unison-dot')); }, [copies]);
  usePreviewAnimation(root, (_node, elapsed, reduced) => {
    for (const dot of dots.current) {
      const duration = Number(dot.dataset.period), time = duration ? (elapsed % (2 * duration)) / duration : 0;
      const ease = animationEase(time <= 1 ? time : 2 - time);
      const weight=Number(dot.dataset.weight??1);const opacity=((reduced||!duration ? .9 : .45+.55*ease)*(.15+.85*weight)).toFixed(3);
      const transform = reduced || !duration ? 'none' : `scale(${(.85 + .25 * ease).toFixed(4)})`;
      if (dot.style.opacity !== opacity) dot.style.opacity = opacity;
      if (dot.style.transform !== transform) dot.style.transform = transform;
    }
  });
  const offsets = pitches.frequencies.map(hz => 1200 * Math.log2(hz / pitches.base));
  const widest = Math.max(0, ...offsets.map(Math.abs)), range = Math.max(50, widest);
  // Low copies sit lower left and high ones upper right, leaving the top-left corner for the label.
  return <svg ref={root} className="wt-unison" viewBox="0 0 260 110" role="img" aria-label={`${copies} unison ${copies === 1 ? 'voice' : 'voices'}, ±${widest.toFixed(0)} cents`}>
    <path className="wt-scope-grid" d="M20 55H240M130 8V102"/>
    <text className="wt-axis" x="8" y="59">L</text><text className="wt-axis" x="252" y="59" textAnchor="end">R</text><text className="wt-axis" x="20" y="18">±{widest.toFixed(0)}¢</text>
    {Array.from({length: copies}, (_, c) => {
      const pos = copies === 1 ? 0 : 2 * c / (copies - 1) - 1, x = 130 + 105 * pos * width, y = 55 - 36 * offsets[c] / range;
      const pulse = unisonPulseHz(Math.abs(pitches.frequencies[c] - pitches.base));
      return <g key={c}>
        <line className="wt-unison-stem" x1={130} y1={55} x2={x} y2={y}/>
        <circle className="wt-unison-dot" cx={x} cy={y} r={5 + 3 * (1 - Math.abs(pos)) + 2 * spread} data-weight={copies===2?1:1-(1-blend)*Math.abs(pos)} data-period={pulse ? Math.round(Math.min(4000, 500 / pulse)) : 0}/>
      </g>;
    })}
  </svg>;
}

const modalRatios: Record<number, number[]> = {1: [1, 2.756, 5.404, 8.933], 2: [1, 3.984, 10.67, 20]};
const modalDecays: Record<number, number[]> = {1: [1, .65, .4, .25], 2: [1, .3, .1, .05]};
/** Resonant partials over a log frequency axis: tune moves them, decay lengthens them. */
export function ResonatorPartials({mode, tune, decay, mix,patch,grid=defaultTuning}: {mode: number; tune: number; decay: number; mix: number;patch?:WavetablePatch;grid?:TuningGrid}) {
  const ratio = 2 ** (3 * tune), x = (r: number) => Math.round((14 + Math.log2(r) / Math.log2(64) * 232) * 10) / 10;
  const partials = patch?bodyLines({...patch,parameters:patch.parameters.map((v,i)=>i===26?Math.round(tune*65535):v)},grid).map(p=>[p.ratio,p.level]):(modalRatios[mode]??[]).map((r,i)=>[r*ratio,modalDecays[mode][i]]);
  return <svg className="wt-partials" viewBox="0 0 260 90" role="img" aria-label="Resonator partials">
    <path className="wt-scope-grid" d="M14 78H246"/>
    {mode === 0 ? <text className="wt-axis" x="130" y="48" textAnchor="middle">Off · the oscillator passes straight through</text> :
      partials.filter(([r]) => r < 64).map(([r, g], i) => <line key={i} className="wt-partial" x1={x(r)} x2={x(r)} y1={78} y2={Math.round((78 - 64 * g * (.35 + .65 * decay)) * 10) / 10} style={{opacity: (.35 + .65 * mix).toFixed(3)}}/>)}
    <text className="wt-axis" x="14" y="88">×1</text><text className="wt-axis" x="246" y="88" textAnchor="end">×64</text>
  </svg>;
}

/** Drag across for cutoff. Up and down is resonance, or for a bell or shelf
 * (`amount` given) its boost or cut, with Option or Shift held for resonance.
 * The point follows the pointer across and in gain; resonance moves by how far
 * the pointer travels, so grabbing the graph anywhere never jumps it. */
/** `stereo` is the live stereo offset, -1..1: the right cutoff sits that many octaves above the centre and the left as far below. */
/** `gain` is the bell's or shelf's live amount as a linear gain (1 for the other modes); `amount` its stored word. */
export interface FilterEdit {cutoff?: number; resonance?: number; amount?: number}
export const filterAmountRange = 20 * Math.log10(4);
/** The amount word for a boost or cut in dB; within 0.4 dB of flat it snaps to flat. */
export const filterAmountWord = (db: number) => Math.abs(db) < .4 ? 32768 : Math.round(Math.max(0, Math.min(65535, (db / filterAmountRange + 1) / 2 * 65535)));
export function FilterCurve({cutoff, resonance, mode, gain = 1, amount, live, stereo = 0, disabled, onChange}: {cutoff: number; resonance: number; mode: number; gain?: number; amount?: number; live: number; stereo?: number; disabled?: boolean; onChange: (edit: FilterEdit) => void}) {
  const dbOf = (a: number) => Math.max(-42, Math.min(18, 20 * Math.log10(Math.max(1e-5, a)))), dbY = (a: number) => 10 + (18 - dbOf(a)) / 60 * 72;
  const curve = (c: number) => Array.from({length: 97}, (_, i) => Math.round(dbY(filterResponse(c, resonance, 1, mode, 20 * 1000 ** (i / 96), gain)) * 10) / 10);
  const side = Math.abs(stereo) < .005 ? 0 : stereo / 9.813781, clamp = (c: number) => Math.max(0, Math.min(1, c));
  const liveCurve = useMemo(() => curve(clamp(live - side)), [live, side, resonance, mode, gain]);
  const rightCurve = useMemo(() => side ? curve(clamp(live + side)) : undefined, [live, side, resonance, mode, gain]);
  const baseCurve = useMemo(() => curve(cutoff), [cutoff, resonance, mode, gain]);
  const span = 9.813781 * Math.LN2 / Math.log(1000) * 240, xOf = (c: number) => 8 + c * span;
  const hasAmount = amount !== undefined, drag = useRef<{y: number; resonance: number; alt: boolean} | undefined>(undefined);
  const point = (e: PointerEvent<HTMLCanvasElement>) => plotPoint(e, 256, 94);
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current; if (!d) return;
    const p = point(e), alt = e.altKey || e.shiftKey, edit: FilterEdit = {cutoff: Math.round(clamp((p.x - 8) / span) * 65535)};
    // Holding or letting go of Option mid-drag carries on from where things are.
    if (alt !== d.alt) Object.assign(d, {y: p.y, resonance, alt});
    if (hasAmount && !alt) edit.amount = filterAmountWord(18 - (p.y - 10) / 72 * 60);
    else edit.resonance = Math.round(clamp(d.resonance + (d.y - p.y) / 72) * 65535);
    onChange(edit);
  };
  const end = () => { drag.current = undefined; };
  const ups = ['ArrowUp'], downs = ['ArrowDown'];
  return <CanvasPlot className="wt-filter" width={256} height={94} role="slider" tabIndex={disabled ? -1 : 0}
    aria-label={hasAmount ? 'Filter cutoff and amount · drag across and up or down · Option-drag for resonance' : 'Filter cutoff and resonance · drag across and up or down'}
    aria-valuemin={0} aria-valuemax={65535} aria-valuenow={Math.round(cutoff * 65535)} aria-disabled={disabled}
    onPointerDown={e => { if (disabled || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = {y: point(e).y, resonance, alt: e.altKey || e.shiftKey}; move(e); }}
    onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    onKeyDown={e => {
      if (disabled) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (amount !== undefined && !e.altKey) keyStep(e, amount, v => onChange({amount: v}), ups, downs);
        else keyStep(e, Math.round(resonance * 65535), v => onChange({resonance: v}), ups, downs);
      } else keyStep(e, Math.round(cutoff * 65535), v => onChange({cutoff: v}), ['ArrowRight'], ['ArrowLeft']);
    }}
    paint={(ctx, c) => {
      const line = (values: number[]) => { ctx.beginPath(); values.forEach((y, i) => { if (i) ctx.lineTo(8 + i * 2.5, y); else ctx.moveTo(8, y); }); };
      ctx.strokeStyle = c.border; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(8, 34); ctx.lineTo(248, 34); ctx.moveTo(8, 58); ctx.lineTo(248, 58); ctx.stroke(); ctx.setLineDash([]);
      line(liveCurve); ctx.lineTo(248, 90); ctx.lineTo(8, 90); ctx.closePath(); ctx.fillStyle = c.trace; ctx.globalAlpha = .14; ctx.fill(); ctx.globalAlpha = 1;
      line(baseCurve); ctx.setLineDash([4, 3]); ctx.strokeStyle = c.frame; ctx.stroke(); ctx.setLineDash([]);
      line(liveCurve); ctx.strokeStyle = c.trace; ctx.lineWidth = 2; ctx.stroke();
      if (rightCurve) {
        // Left keeps the trace color; right is drawn in the accent, each tagged at its cutoff.
        line(rightCurve); ctx.lineTo(248, 90); ctx.lineTo(8, 90); ctx.closePath(); ctx.fillStyle = c.accent; ctx.globalAlpha = .14; ctx.fill(); ctx.globalAlpha = 1;
        line(rightCurve); ctx.strokeStyle = c.accent; ctx.stroke();
        ctx.font = `600 9px ${c.font}`; ctx.textAlign = 'center';
        const tag = (text: string, at: number, color: string) => { ctx.fillStyle = color; ctx.fillText(text, Math.max(13, Math.min(243, xOf(at))), 88); };
        tag('L', clamp(live - side), c.trace); tag('R', clamp(live + side), c.accent);
      }
      // A bell's or shelf's point sits at its full boost or cut, where dragging puts it.
      ctx.fillStyle = c.brand; plotDot(ctx, xOf(cutoff), dbY(amount !== undefined ? filterGain(amount) : filterResponse(cutoff, resonance, 1, mode, cutoffHz(cutoff), gain)), 6); ctx.strokeStyle = c.scope; ctx.stroke();
    }}/>;
}

export interface FlowPower {on:boolean; toggle:()=>void; disabled?:boolean}
export interface FlowStage {id: string; label: string; active: boolean; cost: number; note?: string; power?: FlowPower}
/** One row, in playing order. The layers that do not run through the whole chain sit where they are mixed in,
 * as "+" chips in a dashed tray: Osc 2 and Attack & noise after Osc 1's warp and unison, the clean Sub after the FX rack. */
export function SignalFlow({stages, subActive, osc2Active, layersActive, osc2Power, layersPower, subPower, playing, disabled, onSelect}: {stages: FlowStage[]; subActive: boolean; osc2Active: boolean; layersActive: boolean; osc2Power?: FlowPower; layersPower?: FlowPower; subPower?: FlowPower; playing: boolean; disabled?: boolean; onSelect: (id: string) => void}): ReactNode {
  const power = (name: string, p?: FlowPower) => p && <EffectPower name={name} on={p.on} disabled={disabled || p.disabled} onToggle={p.toggle}/>;
  const source = (label: string, id: string, active: boolean, p: FlowPower | undefined, title: string) =>
    <div key={label} className="wt-flow-box wt-flow-source" data-source={label} data-active={active || undefined} title={title}>
      {power(label, p)}
      <button className="wt-flow-select" type="button" onClick={() => onSelect(id)}><span className="wt-flow-name">{label}</span></button>
    </div>;
  const mix = (key: string, label: string, active: boolean, chips: ReactNode[]) =>
    <li key={key} className="wt-flow-mix" data-active={active || undefined} aria-label={label}>{chips}</li>;
  const root = useRef<HTMLElement>(null);
  usePreviewAnimation(root, (node, elapsed, reduced) => {
    if (!playing) return;
    (node as HTMLElement).style.setProperty('--wt-flow-position', `${reduced ? 100 : (100 - 200 * (elapsed % 900) / 900).toFixed(1)}%`);
  });
  const items: ReactNode[] = [];
  for (const s of stages) {
    if (s.id === 'output') items.push(mix('mix-sub', 'Mixed in after the FX rack', subActive, [
      source('Sub', 'sub', subActive, subPower, 'Clean sub: skips the resonator, filter and FX rack')]));
    items.push(<li key={s.id} data-active={s.active || undefined}>
      <div className="wt-flow-box">
        {power(s.label, s.power)}
        <button className="wt-flow-select" type="button" onClick={() => onSelect(s.id)} title={s.note}><span className="wt-flow-name">{s.label}</span><span className="wt-flow-cost" title={s.cost > 0 ? `${s.label} uses ${s.cost}% of the DSP budget` : undefined}>{s.cost > 0 ? `${s.cost}%` : ''}</span></button>
      </div>
    </li>);
    if (s.id === 'unison') items.push(mix('mix-layers', 'Mixed in after Osc 1\u2019s warp and unison', osc2Active || layersActive, [
      source('Osc 2', 'osc2', osc2Active, osc2Power, 'Osc 2 is mixed in after Osc 1\u2019s warp and unison'),
      source('Attack & noise', 'layers', layersActive, layersPower, 'The attack and noise layers are mixed in after Osc 1\u2019s warp and unison')]));
  }
  return <nav ref={root} className="wt-flow" aria-label="Signal flow" data-playing={playing || undefined}><ol>{items}</ol></nav>;
}
