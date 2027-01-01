// Where the on-device menu is, as the HexBoard Advanced reports it (reply 0x5b)
// and as the Manual's simulator reports it: the same bytes from the same
// firmware code (src/app/menu_where.h in the Advanced firmware).
import { menuPages, quickSectors } from "./generated/menu.ts";
import type { Condition } from "./kit.ts";

export interface MenuWhere {
  page: string;      // The firmware's menu page name, such as "Synth" or "SoundEdit".
  flags: number;
  sector: number;    // Quick-menu sector being pushed, clockwise from up; -1 none.
  selected: number;  // Highlighted screen line; -1 none.
  row: number;
  title: string;
  label: string;     // The highlighted row.
  value: string;     // Its value.
  editor: string;    // The sound editor page, while the editor is on screen.
}

export const WhereFlag = { editing: 1, "editor-open": 2, pad: 4, comparing: 8, holding: 16, card: 32, chosen: 64 } as const;

// The screen font is CP437, with symbols in 1-31 as well as above 127.
const low = " ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼";
const high = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";
export function screenCharacter(code: number): string {
  if (code > 0 && code < 32) return low[code];
  if (code >= 128) return high[code - 128] ?? "?";
  return String.fromCharCode(code);
}

export function decodeWhere(bytes: ArrayLike<number>): MenuWhere {
  let at = 6;
  const text = () => {
    let out = "";
    while (at < bytes.length && bytes[at] !== 0) {
      const code = bytes[at++];
      out += code === 127 && at < bytes.length ? screenCharacter(128 | bytes[at++]) : screenCharacter(code);
    }
    at++;
    return out;
  };
  if (bytes.length < 10) throw new Error("Short menu report");
  const pageId = bytes[0], flags = bytes[1];
  const page: string = menuPages[pageId] ?? String(pageId);
  const title = text(), label = text(), value = text(), editor = text();
  return { page, flags, sector: bytes[2] - 1, selected: bytes[3] - 1, row: bytes[4] | bytes[5] << 7, title, label, value,
    editor: page === "SoundEdit" && flags & WhereFlag["editor-open"] ? editor : "" };
}

export type { Condition } from "./kit.ts";
const yes = (value: string) => value === "yes" || value === "true" || value === "on";

// The lesson check's rule (tools/manual/build_manual.py, matches()), on either report.
// Terms written ~name name the demo instrument's own content or settings (a
// tuning called 19-EDO, Brightness 136): a real board has its own, so they are
// left out when coaching on a board.
export function matches(condition: Condition, where: MenuWhere, onBoard = false): boolean {
  return Object.entries(condition).every(([key, value]) => {
    if (key.startsWith("~") && onBoard) return true;
    const name = key.replace(/^~/, "");
    if (name in WhereFlag) return Boolean(where.flags & WhereFlag[name as keyof typeof WhereFlag]) === yes(value);
    if (name === "sector") return where.sector === (quickSectors as readonly string[]).indexOf(value);
    if (name === "row") return String(where.row) === value;
    return (where as unknown as Record<string, unknown>)[name] === value;
  });
}

export function sameWhere(a: MenuWhere | null, b: MenuWhere | null): boolean {
  return Boolean(a && b) && JSON.stringify(a) === JSON.stringify(b);
}

// A short, readable place: "Synth › Edit sound", "Sound editor › Filter › Cutoff 1.4kHz".
export function describeWhere(where: MenuWhere): string {
  const quick = ["Synth", "Tuning", "Layout", "Scale", "Setup", "Colors"];
  if (where.page === "Performance") return where.flags & WhereFlag.card ? "Performance, a kept idea" : "Performance";
  if (where.page === "Quick") return where.sector >= 0 ? `Quick menu, pushing toward ${quick[where.sector]}` : "Quick menu";
  const place = where.page === "SoundEdit" ? ["Sound editor", where.editor === "Hex" ? "" : where.editor] : [where.title || where.page];
  const row = where.label ? `${where.label}${where.value ? ` ${where.value}` : ""}` : "";
  return [...place, row].filter(Boolean).join(" › ") + (where.flags & WhereFlag.pad ? " (pad)" : where.flags & WhereFlag.editing ? " (editing)" : "");
}
