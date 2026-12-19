import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { COMMAND_BOX, HEX_POINTS, KEYS_BOX, KNOB_RADIUS, boardKeys, type BoardKey } from "./boardShape.ts";
import { ClassicSimulator } from "./simulator.ts";
import type { ClassicWhere } from "./where.ts";

// LED light is linear; the screen expects sRGB. A monitor cannot reach an
// LED's brightness, so the light is lifted before it is shown.
const LIFT = 4;
function screen(linear16: number): number {
  const v = Math.min(1, linear16 / 65535 * LIFT);
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
}
const DETENT_DEGREES = 15;

// Pointer capture keeps a drag or a held press while the pointer wanders; it is optional.
function capture(event: PointerEvent) { try { (event.currentTarget as Element).setPointerCapture(event.pointerId); } catch { /* Not an active pointer. */ } }
function release(event: PointerEvent) { try { (event.currentTarget as Element).releasePointerCapture(event.pointerId); } catch { /* Already released. */ } }

// The Manual's HexBoard: the firmware's own screen, a knob to turn (drag round
// it, scroll over it, or the arrow keys) and press (click it, or Space), and
// keys and command buttons to press. Silent.
export function ClassicBoard({ sim, onWhere, dimmed = false }: { sim: ClassicSimulator | null; onWhere: (where: ClassicWhere) => void; dimmed?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const knob = useRef<SVGGElement>(null);
  const keys = useRef<Array<SVGPolygonElement | null>>([]);
  const drag = useRef<{ x: number; y: number; angle: number; carried: number; moved: boolean } | null>(null);
  const wheel = useRef(0);
  const [held, setHeld] = useState(-1);
  const callback = useRef(onWhere);
  callback.current = onWhere;

  useEffect(() => {
    if (!sim) return;
    const context = canvas.current?.getContext("2d");
    const image = context?.createImageData(128, 128);
    let frame = 0, last = performance.now(), serial = -1;
    // Where the menu is before any time passes: a demonstration's first turn
    // lands on the very next step, and the lesson needs to have seen the start.
    const start = sim.where();
    let lastWhere = JSON.stringify(start);
    callback.current(start);
    const tick = (now: number) => {
      sim.step(Math.min(50, now - last));
      last = now;
      if (context && image && sim.frameSerial !== serial) { serial = sim.frameSerial; sim.draw(image); context.putImageData(image, 0, 0); }
      const where = sim.where(), text = JSON.stringify(where);
      if (text !== lastWhere) { lastWhere = text; callback.current(where); }
      if (knob.current) {
        knob.current.setAttribute("transform", `rotate(${sim.knobTurns * DETENT_DEGREES}) scale(${sim.knobPressed ? 0.93 : 1})`);
        knob.current.dataset.pressed = String(sim.knobPressed);
      }
      setHeld(sim.keyDown);
      // The buttons light as the board's LEDs would: colour mode, animation, brightness and the current limit.
      const leds = sim.leds();
      for (const key of boardKeys) {
        const element = keys.current[key.index];
        if (!element) continue;
        const at = key.index * 3;
        const fill = `rgb(${screen(leds[at])},${screen(leds[at + 1])},${screen(leds[at + 2])})`;
        if (element.dataset.fill !== fill) { element.dataset.fill = fill; element.style.fill = fill; }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [sim]);

  // Dragging round the knob turns it a detent for every fifteen degrees.
  const angleOf = (event: PointerEvent, d: { x: number; y: number }) => Math.atan2(event.clientY - d.y, event.clientX - d.x) * 180 / Math.PI;
  const knobDown = (event: PointerEvent) => {
    if (!sim || event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    drag.current = { ...centre, angle: angleOf(event, centre), carried: 0, moved: false };
    capture(event);
  };
  const knobMove = (event: PointerEvent) => {
    const d = drag.current;
    if (!d || !sim) return;
    const angle = angleOf(event, d);
    let change = angle - d.angle;
    if (change > 180) change -= 360; else if (change < -180) change += 360;
    d.angle = angle;
    d.carried += change;
    const detents = Math.trunc(d.carried / DETENT_DEGREES);
    if (detents) { d.carried -= detents * DETENT_DEGREES; d.moved = true; sim.turn(detents); }
  };
  const knobUp = (event: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    release(event);
    // A press without a turn is a click of the knob's switch.
    if (d && !d.moved && sim) { sim.press(true); window.setTimeout(() => sim.press(false), 90); }
  };
  const knobWheel = (event: WheelEvent) => {
    if (!sim) return;
    wheel.current += event.deltaY;
    const detents = Math.trunc(wheel.current / 40);
    if (detents) { wheel.current -= detents * 40; sim.turn(detents); }
  };
  const keyDown = (event: KeyboardEvent) => {
    if (!sim) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") { event.preventDefault(); sim.turn(1); }
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") { event.preventDefault(); sim.turn(-1); }
    else if (event.key === " " || event.key === "Enter") { event.preventDefault(); if (!event.repeat) sim.press(true); }
  };
  const keyUp = (event: KeyboardEvent) => { if (event.key === " " || event.key === "Enter") sim?.press(false); };

  const button = (key: BoardKey) => <polygon key={key.index} transform={`translate(${key.x} ${key.y})`} points={HEX_POINTS}
    data-held={held === key.index}
    ref={element => { keys.current[key.index] = element; }}
    onPointerDown={event => { if (!sim) return; capture(event); sim.key(key.index, true); }}
    onPointerUp={() => sim?.key(key.index, false)} onPointerCancel={() => sim?.key(key.index, false)} />;
  const well = KNOB_RADIUS + 8;

  return <div className={`manualBoard manualClassic${dimmed ? " dimmed" : ""}`} tabIndex={0} onKeyDown={keyDown} onKeyUp={keyUp}
    aria-label="Simulated HexBoard. The arrow keys turn the knob; Space presses it.">
    <div className="manualClassicBody">
      <div className="manualClassicPanel">
        <div className="manualScreen"><canvas ref={canvas} width={128} height={128} aria-label="HexBoard screen" role="img" /></div>
        <svg className="manualKnobBox" viewBox={`${-well} ${-well} ${2 * well} ${2 * well}`} aria-label="Knob">
          <circle r={well - 1} className="manualKnobWell"
            onPointerDown={knobDown} onPointerMove={knobMove} onPointerUp={knobUp} onPointerCancel={() => { drag.current = null; }} onWheel={knobWheel} />
          <g ref={knob} className="manualKnob">
            <circle r={KNOB_RADIUS} />
            <circle cy={-KNOB_RADIUS + 9} r={4} className="manualKnobMark" />
          </g>
        </svg>
        <svg className="manualClassicKeys manualCommandBox" viewBox={`0 0 ${COMMAND_BOX.width} ${COMMAND_BOX.height}`} aria-label="Command buttons">
          {boardKeys.filter(key => key.command).map(button)}
        </svg>
      </div>
      <svg className="manualClassicKeys manualKeyBox" viewBox={`0 0 ${KEYS_BOX.width} ${KEYS_BOX.height}`} aria-label="Keys">
        {boardKeys.filter(key => !key.command).map(button)}
      </svg>
    </div>
    <p className="manualStickHint">Turn the knob by dragging round it, scrolling over it, or with the arrow keys. Click it (or press Space) to press; keep Space down to hold.</p>
  </div>;
}
