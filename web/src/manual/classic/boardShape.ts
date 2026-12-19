// The HexBoard from above, as the Manual draws it: the screen at the top left,
// the knob below it, the seven command buttons below that, and the 133 keys in
// rows of nine and ten. The screen and knob are drawn larger than life so the
// menu can be read; the manual's figures (tools/manual/board_figure.py) show
// the same arrangement.
import { HEXBOARD_COMMAND_INDICES, hexBoardGeometry } from "../../catalogs/hexBoardGeometry.ts";

export const HEX_POINTS = "0,-26 23,-13 23,13 0,26 -23,13 -23,-13";
export const KNOB_RADIUS = 30;
const COMMAND_STEP = 46;
const KEY = { dx: 25, dy: 42 };
// Drawing boxes (SVG viewBox) for the command column and the keys.
export const COMMAND_BOX = { width: 56, height: 6 * COMMAND_STEP + 60 };
export const KEYS_BOX = { width: 19 * KEY.dx + 2 * 26, height: 13 * KEY.dy + 2 * 30 };

export interface BoardKey { index: number; x: number; y: number; command: boolean }

// Every lit button by its index in the firmware (and its LED), each in its own
// box: the command buttons top to bottom, the keys where the scan matrix puts them.
export const boardKeys: BoardKey[] = hexBoardGeometry.map(key => {
  const command = HEXBOARD_COMMAND_INDICES.indexOf(key.index as (typeof HEXBOARD_COMMAND_INDICES)[number]);
  return command >= 0
    ? { index: key.index, x: COMMAND_BOX.width / 2, y: 30 + command * COMMAND_STEP, command: true }
    : { index: key.index, x: 26 + (key.coordCol - 1) * KEY.dx, y: 30 + key.row * KEY.dy, command: false };
});
