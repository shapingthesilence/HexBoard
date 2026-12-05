import {useEffect, useRef} from 'react';
import {startVisibleAnimation} from '../../animation.ts';
import {advanceMeter, idleMeter, meterFloorDb, meterReading} from './outputMeter.ts';

/** The level leaving the HexBoard, so a sound can be set loud enough without
 * leaning on the limiter. It reads the board, not the browser: it follows the
 * speaker and headphone signal before the volume control. */
export function OutputMeter() {
  const root = useRef<HTMLDivElement>(null), bar = useRef<HTMLSpanElement>(null), hold = useRef<HTMLSpanElement>(null), text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let display = idleMeter(), last = performance.now(), shown = '';
    return startVisibleAnimation(root.current!, time => {
      display = advanceMeter(display, meterReading(), Date.now(), Math.min(250, time - last)); last = time;
      const el = root.current; if (!el || !bar.current || !hold.current || !text.current) return;
      bar.current.style.transform = `scaleX(${display.level.toFixed(3)})`;
      hold.current.style.left = `${(display.hold * 100).toFixed(1)}%`;
      hold.current.style.opacity = display.hold > .005 ? '1' : '0';
      el.dataset.limiting = display.limiting ? 'true' : 'false';
      const label = display.limiting ? 'Limiting' : display.hold <= .005 ? '' : `${Math.round(meterFloorDb - display.hold * meterFloorDb)} dB`;
      if (label !== shown) { shown = label; text.current.textContent = label; }
    });
  }, []);
  return <div ref={root} className="output-meter" role="img" aria-label="HexBoard output level" data-limiting="false"
    title="Output level on the HexBoard, before its volume control. Red means the limiter is turning the sound down: lower the sound’s Output level for a cleaner result.">
    <span className="output-meter-name">Level</span>
    <span className="output-meter-track"><span ref={bar} className="output-meter-bar"/><span ref={hold} className="output-meter-hold"/></span>
    <span ref={text} className="output-meter-value" aria-hidden="true"/>
  </div>;
}
