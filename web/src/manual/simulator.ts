// The Manual's HexBoard: the Advanced firmware's own menu, sound editor and
// screen renderer, compiled to WebAssembly (generated/simulator.mjs). It plays
// no sound. Time only moves when step() is called.
import type { SimulatorModule } from "./generated/simulator.mjs";
import { decodeWhere, type MenuWhere } from "./where.ts";

export const STICK_FULL = 1900;

export class HexBoardSimulator {
  private constructor(private readonly m: SimulatorModule) {}

  static async create(): Promise<HexBoardSimulator> {
    const { default: createSimulator } = await import("./generated/simulator.mjs");
    const sim = new HexBoardSimulator(await createSimulator());
    sim.m._sim_begin();
    sim.step(1500);
    return sim;
  }

  step(ms: number): void { this.m._sim_step(Math.max(0, Math.round(ms))); }
  // Holds the stick (±2047 around the centre, down and right positive), cancelling a demonstration.
  stick(x: number, y: number, pressed: boolean): void { this.m._sim_stick(Math.round(x), Math.round(y), pressed ? 1 : 0); }
  key(key: number, down: boolean): void { this.m._sim_key(key, down ? 1 : 0); }
  // Queues a gesture script (flick, push, hold, click, lean, wait, key, stick) to play in real time.
  play(script: string): boolean {
    const bytes = this.m.lengthBytesUTF8(script) + 1, at = this.m._malloc(bytes);
    try { this.m.stringToUTF8(script, at, bytes); return this.m._sim_play(at) === 1; }
    finally { this.m._free(at); }
  }
  get busy(): boolean { return this.m._sim_busy() !== 0; }
  // Plays a script to its end at once, as a lesson's starting point.
  fastForward(script: string): boolean {
    if (!script) return true;
    const ok = this.play(script);
    for (let guard = 0; this.busy && guard < 6000; guard++) this.step(10);
    this.step(150);
    return ok;
  }
  get frameSerial(): number { return this.m._sim_frame_serial(); }
  // The stick as the board feels it now, demonstrations included.
  stickState(): { x: number; y: number; pressed: boolean } { return { x: this.m._sim_stick_x(), y: this.m._sim_stick_y(), pressed: this.m._sim_stick_pressed() !== 0 }; }
  get keyDown(): number { return this.m._sim_key_down(); }
  // The 133 key LEDs as the board drives them: red, green, blue per key in linear 16-bit light.
  leds(): Uint16Array { const at = this.m._sim_leds() >> 1; return this.m.HEAPU16.subarray(at, at + 133 * 3); }
  where(): MenuWhere {
    const at = this.m._sim_where();
    return decodeWhere(this.m.HEAPU8.subarray(at, at + 200));
  }
  // The 128×128 panel as RGBA.
  draw(into: ImageData): void {
    const at = this.m._sim_frame() >> 1, pixels = this.m.HEAPU16.subarray(at, at + 128 * 128), out = into.data;
    for (let i = 0; i < pixels.length; i++) {
      const c = pixels[i];
      out[i * 4] = (c >> 11) * 255 / 31; out[i * 4 + 1] = ((c >> 5) & 63) * 255 / 63; out[i * 4 + 2] = (c & 31) * 255 / 31; out[i * 4 + 3] = 255;
    }
  }
}
