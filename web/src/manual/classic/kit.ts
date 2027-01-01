// The HexBoard's manual: content generated from its firmware by
// tools/manual/build_manual.py (generated/), its simulator and the picture of
// the board.
import { watchBoard } from "../boardWatch.ts";
import type { ManualContent, ManualKit } from "../kit.ts";
import { ClassicBoard } from "./ClassicBoard.tsx";
import data from "./generated/manual.json";
import { ClassicSimulator } from "./simulator.ts";
import { decodeClassicWhere, describeClassicPath, describeClassicWhere, matchesClassic, type ClassicWhere } from "./where.ts";

export const classicManual = data as unknown as ManualContent;

// Lesson figures (generated/figures, exported with the lessons), by file name.
const figureUrls = import.meta.glob<string>("./generated/figures/*.svg", { eager: true, query: "?url", import: "default" });
export const classicFigures: Record<string, string> =
  Object.fromEntries(Object.entries(figureUrls).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1), url]));

const isList = (key: string) => key.startsWith("List: ");
export function classicReferenceTitle(key: string): string {
  return key === "HexBoard" ? "Main menu" : isList(key) ? key.slice(6) : key;
}

export const classicKit: ManualKit<ClassicWhere, ClassicSimulator> = {
  id: "hexboard",
  product: "HexBoard",
  content: classicManual,
  figures: classicFigures,
  firstReference: "HexBoard",
  createSimulator: () => ClassicSimulator.create(),
  Board: ClassicBoard,
  matches: matchesClassic,
  describeWhere: describeClassicWhere,
  describePath: describeClassicPath,
  referenceTitle: classicReferenceTitle,
  referenceGroup: key => isList(key) ? "Lists" : "Menu",
  showPause: "wait 300",
  watchBoard: (transport, onWhere, onError) => watchBoard(transport, decodeClassicWhere, onWhere, onError),
};
