// The Manual's HexBoard: the firmware itself, compiled to WebAssembly
// (generated/simulator.mjs) against a simulated board. It plays no sound.
// Time only moves when step() is called.
import type { KitSimulator } from "../kit.ts";
import type { SimulatorModule } from "./generated/simulator.mjs";
import { decodeClassicWhere, type ClassicWhere } from "./where.ts";

export const CLASSIC_KEYS = 140;

export class ClassicSimulator implements KitSimulator {
  private constructor(private readonly m: SimulatorModule) {}

  static async create(): Promise<ClassicSimulator> {
    const { default: createSimulator } = await import("./generated/simulator.mjs");
    const sim = new ClassicSimulator(await createSimulator());
    sim.m._sim_begin();
    sim.step(1500);
    return sim;
  }

  step(ms: number): void { this.m._sim_step(Math.max(0, Math.round(ms))); }
  // The hand on the knob, cancelling a demonstration: detents (clockwise positive), and the switch.
  turn(detents: number): void { this.m._sim_turn(Math.round(detents)); }
  press(pressed: boolean): void { this.m._sim_press(pressed ? 1 : 0); }
  key(key: number, down: boolean): void { this.m._sim_key(key, down ? 1 : 0); }
  // Queues a gesture script (cw, ccw, click, hold, wait, key) to play in real time.
  play(script: string): boolean {
    const bytes = this.m.lengthBytesUTF8(script) + 1, at = this.m._malloc(bytes);
    try { this.m.stringToUTF8(script, at, bytes); return this.m._sim_play(at) === 1; }
    finally { this.m._free(at); }
  }
  get busy(): boolean { return this.m._sim_busy() !== 0; }
  // Plays a script to its end at once, as a lesson's starting point. A list
  // plays the row it rests on after a moment, so time runs on a little.
  fastForward(script: string): boolean {
    if (!script) return true;
    const ok = this.play(script);
    for (let guard = 0; this.busy && guard < 60000; guard++) this.step(10);
    this.step(350);
    return ok;
  }
  get frameSerial(): number { return this.m._sim_frame_serial(); }
  // The knob as it stands, demonstrations included.
  get knobTurns(): number { return this.m._sim_knob_turns(); }
  get knobPressed(): boolean { return this.m._sim_knob_pressed() !== 0; }
  get keyDown(): number { return this.m._sim_key_down(); }
  // Quarter turns the board is held at (Device Rot).
  get rotation(): number { return this.m._sim_rotation(); }
  // The 140 LEDs as the board drives them: red, green, blue per key in linear 16-bit light.
  leds(): Uint16Array { const at = this.m._sim_leds() >> 1; return this.m.HEAPU16.subarray(at, at + CLASSIC_KEYS * 3); }
  where(): ClassicWhere {
    const at = this.m._sim_where();
    return decodeClassicWhere(this.m.HEAPU8.subarray(at, at + this.m._sim_where_bytes()));
  }
  // The 128×128 one-colour panel as RGBA.
  draw(into: ImageData): void {
    const at = this.m._sim_frame(), pixels = this.m.HEAPU8.subarray(at, at + 128 * 128), out = into.data;
    for (let i = 0; i < pixels.length; i++) {
      const lit = pixels[i] ? 255 : 0;
      out[i * 4] = lit; out[i * 4 + 1] = lit; out[i * 4 + 2] = lit; out[i * 4 + 3] = 255;
    }
  }
}
