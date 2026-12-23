import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { advancedNoteSurface } from "../midi/boardContext.ts";
import { HexBoardSimulator, STICK_FULL } from "./simulator.ts";
import type { MenuWhere } from "./where.ts";

// LED light is linear; the screen expects sRGB.
function screen(linear16: number): number {
  const v = linear16 / 65535;
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
}

// Pointer capture keeps a drag or a held press while the pointer wanders; it is optional.
function capture(event: PointerEvent) { try { (event.currentTarget as Element).setPointerCapture(event.pointerId); } catch { /* Not an active pointer. */ } }
function release(event: PointerEvent) { try { (event.currentTarget as Element).releasePointerCapture(event.pointerId); } catch { /* Already released. */ } }

// The Manual's HexBoard: the firmware's own screen, a stick to drag (or arrow
// keys and Space) and keys to press. Silent.
export function SimulatedHexBoard({ sim, onWhere, dimmed = false }: { sim: HexBoardSimulator | null; onWhere: (where: MenuWhere) => void; dimmed?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const input = useRef({ x: 0, y: 0, pressed: false, active: false });
  const drag = useRef<{ pointer: number; left: number; top: number; radius: number } | null>(null);
  const arrows = useRef(new Set<string>());
  const [held, setHeld] = useState(-1);
  const keys = useRef<Array<SVGPolygonElement | null>>([]);
  const callback = useRef(onWhere);
  callback.current = onWhere;

  useEffect(() => {
    if (!sim) return;
    const context = canvas.current?.getContext("2d");
    const image = context?.createImageData(128, 128);
    let frame = 0, last = performance.now(), serial = -1, lastWhere = "";
    const tick = (now: number) => {
      sim.step(Math.min(50, now - last));
      last = now;
      if (context && image && sim.frameSerial !== serial) { serial = sim.frameSerial; sim.draw(image); context.putImageData(image, 0, 0); }
      const where = sim.where(), text = JSON.stringify(where);
      if (text !== lastWhere) { lastWhere = text; callback.current(where); }
      const stick = sim.stickState();
      if (knob.current) {
        knob.current.style.transform = `translate(${stick.x / 2047 * 34}px, ${stick.y / 2047 * 34}px) scale(${stick.pressed ? 0.9 : 1})`;
        knob.current.dataset.pressed = String(stick.pressed);
      }
      setHeld(sim.keyDown);
      // The keys light as the board's LEDs would: content colours, animation, brightness and power.
      const leds = sim.leds();
      for (let i = 0; i < keys.current.length; i++) {
        const key = keys.current[i];
        if (!key) continue;
        const fill = `rgb(${screen(leds[i * 3])},${screen(leds[i * 3 + 1])},${screen(leds[i * 3 + 2])})`;
        if (key.dataset.fill !== fill) { key.dataset.fill = fill; key.style.fill = fill; }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [sim]);

  const send = () => { const s = input.current; sim?.stick(s.x, s.y, s.pressed); };
  const fromPointer = (event: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    let x = (event.clientX - d.left) / d.radius, y = (event.clientY - d.top) / d.radius;
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    input.current.x = x * 2047; input.current.y = y * 2047;
    send();
  };
  const arrowStick = () => {
    const a = arrows.current;
    input.current.x = (a.has("ArrowRight") ? STICK_FULL : 0) - (a.has("ArrowLeft") ? STICK_FULL : 0);
    input.current.y = (a.has("ArrowDown") ? STICK_FULL : 0) - (a.has("ArrowUp") ? STICK_FULL : 0);
    send();
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.key.startsWith("Arrow")) { event.preventDefault(); if (!event.repeat) { arrows.current.add(event.key); arrowStick(); } }
    else if (event.key === " " || event.key === "Enter") { event.preventDefault(); if (!event.repeat) { input.current.pressed = true; send(); } }
  };
  const keyUp = (event: KeyboardEvent) => {
    // Letting go of any arrow lets go of the stick: two arrows reach the diagonals, and
    // releasing them a moment apart cannot slide the choice to a neighbour.
    if (event.key.startsWith("Arrow")) { arrows.current.clear(); arrowStick(); }
    else if (event.key === " " || event.key === "Enter") { input.current.pressed = false; send(); }
  };
  const press = (pressed: boolean) => { input.current.pressed = pressed; send(); };

  return <div className={`manualBoard${dimmed ? " dimmed" : ""}`} tabIndex={0} onKeyDown={keyDown} onKeyUp={keyUp}
    aria-label="Simulated HexBoard. Drag the stick or use the arrow keys; Space presses the stick button.">
    <div className="manualBoardTop">
      <div className="manualScreen"><canvas ref={canvas} width={128} height={128} aria-label="HexBoard screen" role="img" /></div>
      <div className="manualStickColumn">
        <div className="manualStickWell"
          onPointerDown={event => {
            if (!sim || event.button !== 0) return;
            const box = event.currentTarget.getBoundingClientRect();
            drag.current = { pointer: event.pointerId, left: box.left + box.width / 2, top: box.top + box.height / 2, radius: box.width / 2 - 8 };
            capture(event);
            fromPointer(event);
          }}
          onPointerMove={fromPointer}
          onPointerUp={event => { drag.current = null; release(event); input.current.x = input.current.y = 0; send(); }}
          onPointerCancel={() => { drag.current = null; input.current.x = input.current.y = 0; send(); }}>
          <span ref={knob} className="manualStickKnob" />
        </div>
        <button type="button" className="manualStickButton" disabled={!sim}
          onPointerDown={event => { event.preventDefault(); capture(event); press(true); }}
          onPointerUp={() => press(false)} onPointerCancel={() => press(false)}>
          Press stick
        </button>
        <p className="manualStickHint">Drag the stick, or use the arrow keys (two together for a diagonal). Press the button (or Space) to click; keep it down to hold.</p>
      </div>
    </div>
    <svg className="manualKeys" viewBox="0 0 500 590" aria-label="Keys">
      {advancedNoteSurface.map(k => <polygon key={k.hallKey} transform={`translate(${25 + k.coordCol * 25} ${24 + k.row * 42})`}
        points="0,-26 23,-13 23,13 0,26 -23,13 -23,-13" data-held={held === k.hallKey}
        ref={element => { keys.current[k.hallKey] = element; }}
        onPointerDown={event => { if (!sim) return; capture(event); sim.key(k.hallKey, true); }}
        onPointerUp={() => sim?.key(k.hallKey, false)} onPointerCancel={() => sim?.key(k.hallKey, false)} />)}
    </svg>
  </div>;
}
