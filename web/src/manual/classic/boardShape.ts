// The HexBoard from above, as the Manual draws it. The keys are in rows of
// nine and ten. Left of them, top to bottom: the screen, the knob below it,
// and the seven command buttons, which continue the keys' stagger beside rows
// seven to thirteen, half a key clear of them. The screen is drawn larger than
// life so the menu can be read; the manual's figures
// (tools/manual/board_figure.py) show the board in proportion.
import { HEXBOARD_COMMAND_INDICES, hexBoardGeometry } from "../../catalogs/hexBoardGeometry.ts";

export const HEX_POINTS = "0,-26 23,-13 23,13 0,26 -23,13 -23,-13";
const KEY = { dx: 25, dy: 42 };          // Half a key across, one row down.
const GUTTER = 205;                      // Room left of the keys for the screen, knob and command buttons.
const FIRST_COMMAND_ROW = 6;
const keyX = (coordCol: number) => GUTTER + 26 + (coordCol - 1) * KEY.dx;
const keyY = (row: number) => 30 + row * KEY.dy;
// Where a row's first key sits, in half keys: rows of ten start half a key further left.
const firstCoordCol = (row: number) => row & 1 ? 1 : 2;

export const BOARD_BOX = { width: GUTTER + 19 * KEY.dx + 2 * 26, height: 13 * KEY.dy + 2 * 30 };
export const SCREEN_BOX = { x: 10, y: 6, size: 184 };
// The knob sits over the command buttons, between their two columns.
export const KNOB = { x: keyX(firstCoordCol(FIRST_COMMAND_ROW) - 3) - KEY.dx / 2, y: 226, radius: 24 };

export interface BoardKey { index: number; x: number; y: number; command: boolean }

// Every lit button by its index in the firmware (and its LED). A command
// button sits a key and a half left of its row's first key.
export const boardKeys: BoardKey[] = hexBoardGeometry.map(key => {
  const command = HEXBOARD_COMMAND_INDICES.indexOf(key.index as (typeof HEXBOARD_COMMAND_INDICES)[number]);
  if (command < 0) return { index: key.index, x: keyX(key.coordCol), y: keyY(key.row), command: false };
  const row = FIRST_COMMAND_ROW + command;
  return { index: key.index, x: keyX(firstCoordCol(row) - 3), y: keyY(row), command: true };
});
