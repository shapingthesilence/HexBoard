import type {ControllerState, PhysicalExpression} from './client.ts';
import {SourcePreview} from './sourcePreview.ts';
import {ModSpringPreview,springSettings,type SpringSettings} from './modSpring.ts';

/** Fixed-size live data shared by synth views, separate from editable/history state. */
export abstract class VisualPreview {
  readonly parameters: number[];
  readonly sources: number[];
  /** Each LFO's delay and fade so far, 0..1 (LfoState.level). */
  readonly levels: number[];
  expression?: PhysicalExpression;
  protected controller?: ControllerState;
  protected connected = false;
  protected pressure = 0;
  private banks: SourcePreview[];
  private listeners = new Set<() => void>();
  private frames = new Set<(now: number) => void>();
  private spring = new ModSpringPreview();
  private springSettings?: SpringSettings;
  /**
   * Sources: velocity, pressure, release, tilt X/Y, an envelope and LFO per
   * bank, joystick and expression, then Mod Spring at `springIndex` (directly
   * after them unless the engine numbers it elsewhere).
   */
  constructor(parameters: number, banks: number, readonly origin = performance.now(), readonly springIndex = 7 + banks * 2, private readonly sourceOrder?:readonly number[]) {
    this.parameters = Array(parameters).fill(0);
    this.sources = Array(Math.max(7 + banks * 2, springIndex) + 1).fill(0);
    this.levels = Array(banks).fill(1);
    this.banks = Array.from({length: banks}, () => new SourcePreview(origin));
  }
  /** Mod Spring follows the settings in the sound's rack. */
  setSpring = (rack?: {values: number[][]}) => { this.springSettings = rack ? springSettings(rack) : undefined; };
  setExpression = (expression?: PhysicalExpression) => {
    const old = this.expression;
    if (old && expression && (Object.keys(expression) as (keyof PhysicalExpression)[]).every(key => old[key] === expression[key])) return;
    this.expression = expression;
  };
  setController = (controller?: ControllerState) => { this.controller = controller; };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  subscribeFrame = (paint: (now: number) => void) => { this.frames.add(paint); return () => { this.frames.delete(paint); }; };
  protected sampleSources(settings: readonly number[][], now: number, expressionDefault = 1) {
    const e = this.expression, s = this.sources;
    s[0] = this.connected ? (e?.velocity ?? 0) / 127 : .8;
    s[1] = this.connected ? (e?.pressure ?? 0) / 65535 : this.pressure / 65535;
    s[2] = this.connected ? (e?.release ?? 0) / 127 : 0;
    s[3] = e?.tiltX ?? 0; s[4] = e?.tiltY ?? 0;
    for (let i = 0; i < this.banks.length; ++i) {
      const values = this.banks[i].advance(settings[i], e, now);
      this.levels[i] = this.banks[i].level;
      s[this.sourceOrder?.[2*i] ?? 5+i*2] = values[0];
      s[this.sourceOrder?.[2*i+1] ?? 6+i*2] = values[1];
    }
    s[this.sourceOrder?.[this.banks.length*2] ?? 5+this.banks.length*2] = this.controller?.modulation ?? 0;
    s[this.sourceOrder?.[this.banks.length*2+1] ?? 6+this.banks.length*2] = this.controller?.expression ?? expressionDefault;
    // The displayed note's spring; `rock` is the board's Rock or Shake, whichever the spring follows.
    s[this.springIndex] = this.springSettings ? this.spring.advance(this.springSettings, s[1], now, e?.key, e?.held ?? true, e?.rock ?? 0) : 0;
  }
  protected abstract sample(now: number): void;
  advance = (now: number) => {
    this.sample(now);
    // React may mount/unmount subscribers while publishing. A frame visits
    // only its starting subscribers, so additions cannot extend it forever.
    const listeners = [...this.listeners], frames = [...this.frames];
    for (const listener of listeners) if (this.listeners.has(listener)) listener();
    for (const paint of frames) if (this.frames.has(paint)) paint(now);
  };
}
