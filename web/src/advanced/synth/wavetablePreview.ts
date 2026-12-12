import {VisualPreview} from './visualPreview.ts';
import {S, effectiveWavetable, parameterCount, type WavetablePreset} from './wavetableSchema.ts';

/** One bounded visual snapshot; MIDI and animation never enter editor/history state. */
export class WavetablePreview extends VisualPreview {
  constructor(private preset: WavetablePreset, origin = performance.now()) {
    super(parameterCount, 2, origin, S.Spring);this.setSpring(preset.effects);
    this.advance(origin);
  }
  configure(preset: WavetablePreset, connected: boolean, pressure: number) {
    this.preset = preset; this.connected = connected; this.pressure = pressure; this.setSpring(preset.effects);
  }
  protected sample(now: number) {
    this.sampleSources(this.preset.mod, now, 0);
    const s = this.sources;
    s[S.KeyTracking] = this.expression?.keyTracking ?? 0;
    const values = effectiveWavetable(this.preset, s, this.levels);
    for (let i = 0; i < values.length; ++i) this.parameters[i] = values[i];
  }
}
