import {modulationRate,modulationSeconds} from './schema.ts';
import {lfoRandomGlide,lfoStart,lfoWave} from './ModSourceEditor.tsx';
import {tempoLfoHz} from './performanceSchema.ts';
import {curveBend,envelopeCurve} from './envelopeCurve.ts';
import type {PhysicalExpression} from './client.ts';
// Last-key visualization only; the instrument generates independent sources.
export function envelopePreview(settings:number[],age:number){
  const [a,d,s,,delay,hold]=settings;let t=age-modulationSeconds(delay);if(t<0)return 0;
  const attack=modulationSeconds(a),decay=modulationSeconds(d),held=modulationSeconds(hold);
  // 18-word Modulators layout: per-segment curves (attack 6, decay 16). The
  // shorter 16-word layout keeps one older quadratic curve for every stage.
  const curved=settings.length>=18,curve=2*settings[6]/65535-1;
  const shape=(x:number,word:number)=>curved?envelopeCurve(x,curveBend(word)):curve>=0?x+curve*(x*x-x):x-curve*((1-(1-x)*(1-x))-x);
  if(settings[7] && t>=attack+held+decay && attack+held+decay>0){const period=attack+held+decay;t%=period;}
  if(t<attack)return shape(t/attack,settings[6]);t-=attack;if(t<held)return 1;t-=held;
  return t<decay?1+(s/65535-1)*shape(t/decay,settings[16]):s/65535;
}

const releaseLeft=(s:number[],seconds:number)=>{const x=Math.min(1,seconds/Math.max(.001,modulationSeconds(s[3])));return 1-(s.length>=18?envelopeCurve(x,curveBend(s[17])):x);};
/** Fixed-size visual state. Smoothing keeps its 50 ms response at any frame rate. */
export class SourcePreview {
  readonly values: [number, number] = [0, 0];
  /** The LFO's delay and fade so far, smoothed as it is: what its unipolar reading rises with. */
  level = 0;
  private started: number;
  private off = 0;
  private releaseFrom = 0;
  private held = false;
  private key: number | null = null;
  private last: number;
  /** Notes so far: each draws its own random values, as on the board. */
  private notes = 0;
  constructor(private origin: number) { this.started = this.last = origin; }
  advance(s: number[], e: PhysicalExpression | undefined, now: number) {
    const held = !!e?.held;
    if (held && (!this.held || e!.key !== this.key)) { this.started = now; this.off = 0; ++this.notes; }
    if (!held && this.held) { this.off = now; this.releaseFrom = this.values[0]; }
    this.held = held; this.key = e?.key ?? null;
    const age = (now - this.started) / 1000;
    this.values[0] = held ? envelopePreview(s, age) : this.off ? this.releaseFrom * releaseLeft(s, (now - this.off) / 1000) : 0;
    const shape = Math.round(s[9] / 13107), random = shape === 5;
    const phase = (now - (s[10] ? this.started : this.origin)) / 1000 * (tempoLfoHz() ?? modulationRate(s[8])) + s[11] / 65535 + lfoStart(shape, !!s[14]);
    const wave = random ? lfoRandomGlide(phase + (s[10] ? 4099 * this.notes : 0), (s[15] ?? 0) / 65535) : lfoWave(shape, phase), delay = modulationSeconds(s[12]), fade = modulationSeconds(s[13]);
    const amount = age < delay ? 0 : fade > 0 ? Math.min(1, (age - delay) / fade) : 1;
    const target = (s[14] ? (wave + 1) / 2 : wave) * amount, smoothing = random ? 0 : .5 * s[15] / 65535;
    const elapsed = Math.max(0, now - this.last) / 1000;
    const follow = smoothing ? 1 - (smoothing / (.05 + smoothing)) ** (elapsed / .05) : 1;
    this.values[1] += (target - this.values[1]) * follow; this.level += (amount - this.level) * follow;
    this.last = now;
    return this.values;
  }
}
