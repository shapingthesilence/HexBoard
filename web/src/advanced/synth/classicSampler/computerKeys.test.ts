import { describe, expect, it } from "vitest";
import { playComputerKeys, type ComputerKeys } from "./computerKeys.ts";

function start() {
  const window = new EventTarget();
  const log: string[] = [];
  const screen = (name: string, lowest: number): ComputerKeys => ({
    keyAt: (index) => lowest + index, onPress: (_, key) => log.push(`${name} on ${key}`),
    onRelease: () => log.push(`${name} off`), onStop: () => log.push(`${name} stop`),
  });
  let now = screen("first", 48);
  const end = playComputerKeys(window as unknown as Window, () => now);
  const press = (type: string, key = "a", more = {}) => window.dispatchEvent(Object.assign(new Event(type), { key, code: key, ...more }));
  return { log, press, end, draw: () => { now = screen("second", 60); } };
}

describe("playing from the computer's keys", () => {
  it("holds a note while the screen is drawn again, until the key is let go", () => {
    const { log, press, draw } = start();
    press("keydown");
    draw();
    press("keydown", "a", { repeat: true });
    expect(log).toEqual(["first on 48"]);
    press("keyup");
    press("keydown", "s");
    expect(log.slice(1)).toEqual(["second off", "second on 62"]);
  });
  it("leaves no note behind when the page loses the keyboard or the screen closes", () => {
    const { log, press, end } = start();
    press("keydown");
    press("blur");
    press("keyup");
    expect(log).toEqual(["first on 48", "first stop"]);
    press("keydown");
    end();
    press("keydown", "s");
    expect(log.slice(2)).toEqual(["first on 48", "first off"]);
  });
  it("leaves shortcuts alone", () => {
    const { log, press } = start();
    press("keydown", "a", { ctrlKey: true });
    press("keydown", "q");
    expect(log).toEqual([]);
  });
});
