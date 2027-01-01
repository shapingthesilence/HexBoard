// Where the HexBoard's on-device menu is, as the board reports it (reply 0x5b)
// and as the Manual's simulator reports it: the same bytes from the same
// firmware code (src/firmware/menu/MenuWhere.h).
import type { Condition } from "../kit.ts";

export interface ClassicWhere {
  page: string;    // The page or list title, such as "Synth" or "Tuning".
  label: string;   // The highlighted row; "Back" on the Back row.
  value: string;   // Its value as shown; while editing, the value being tried.
  flags: number;
  row: number;     // The highlighted row, counting a Back row.
  rows: number;
}

export const ClassicFlag = { editing: 1, list: 2, back: 4, asleep: 8, busy: 16 } as const;

export function decodeClassicWhere(bytes: ArrayLike<number>): ClassicWhere {
  if (bytes.length < 8) throw new Error("Short menu report");
  let at = 5;
  const text = () => {
    let out = "";
    while (at < bytes.length && bytes[at] !== 0) out += String.fromCharCode(bytes[at++]);
    at++;
    return out;
  };
  const page = text(), label = text(), value = text();
  return { page, label, value, flags: bytes[0], row: bytes[1] | bytes[2] << 7, rows: bytes[3] | bytes[4] << 7 };
}

const yes = (value: string) => value === "yes" || value === "true" || value === "on";

// The lesson check's rule (tools/manual/build_manual.py, matches()), on either
// report. Terms written ~name name the demo board's own library or settings (a
// tuning called 19 EDO, Brightness Dim): a real board has its own, so they are
// left out when coaching on a board.
export function matchesClassic(condition: Condition, where: ClassicWhere, onBoard = false): boolean {
  return Object.entries(condition).every(([key, value]) => {
    if (key.startsWith("~") && onBoard) return true;
    const name = key.replace(/^~/, "");
    if (name in ClassicFlag) return Boolean(where.flags & ClassicFlag[name as keyof typeof ClassicFlag]) === yes(value);
    if (name === "row") return String(where.row) === value;
    return (where as unknown as Record<string, unknown>)[name] === value;
  });
}

// A short, readable place: "Synth › Amp Env 500 ms (editing)".
export function describeClassicWhere(where: ClassicWhere): string {
  if (where.flags & ClassicFlag.busy) return "busy (saving or receiving)";
  const page = where.page === "HexBoard" ? "Main menu" : where.page;
  const row = where.label ? `${where.label}${where.value ? ` ${where.value.trim()}` : ""}` : "";
  return [page, row].filter(Boolean).join(" › ") + (where.flags & ClassicFlag.editing ? " (editing)" : "") + (where.flags & ClassicFlag.asleep ? " (screen asleep)" : "");
}

// "cw 5; click" → "Turn clockwise ×5, press the knob."
export function describeClassicPath(path: string): string {
  const words: string[] = [];
  for (const step of path.split(";").map(part => part.trim()).filter(Boolean)) {
    const [verb, arg] = step.split(/\s+/);
    const times = Math.max(1, Number(arg) || 1);
    if (verb === "cw" || verb === "ccw") for (let i = 0; i < times; i++) words.push(verb === "cw" ? "turn clockwise" : "turn counterclockwise");
    else if (verb === "click") words.push("press the knob");
    else if (verb === "hold") words.push("hold the knob for two seconds");
    else if (verb !== "wait" && verb !== "key") words.push(step);
  }
  const merged: string[] = [];
  for (const word of words) {
    const last = merged[merged.length - 1], repeat = last?.match(/^(.*) ×(\d+)$/);
    if (repeat && repeat[1] === word) merged[merged.length - 1] = `${word} ×${Number(repeat[2]) + 1}`;
    else if (last === word) merged[merged.length - 1] = `${word} ×2`;
    else merged.push(word);
  }
  const text = merged.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) + "." : "";
}
