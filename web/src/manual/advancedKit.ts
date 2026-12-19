// The HexBoard Advanced's manual: content generated from its firmware
// (generated/), its simulator and the picture of the board.
import { watchBoard } from "./boardWatch.ts";
import type { ManualKit } from "./kit.ts";
import { manual, manualFigures, referenceTitle } from "./manualData.ts";
import { SimulatedHexBoard } from "./SimulatedHexBoard.tsx";
import { HexBoardSimulator } from "./simulator.ts";
import { decodeWhere, describeWhere, matches, type MenuWhere } from "./where.ts";

// "hold; push synth; flick down; flick right" → "Hold the stick button, push toward Synth, flick down, flick right."
export function describePath(path: string): string {
  const words = path.split(";").map(step => step.trim()).filter(Boolean).map(step => {
    const [verb, arg] = step.split(/\s+/);
    const name = (arg ?? "").replace(/^\w/, c => c.toUpperCase()).replace(/^Fx$/, "FX");
    if (verb === "hold") return "hold the stick button";
    if (verb === "click") return "click the stick";
    if (verb === "push") return `push toward ${name}`;
    if (verb === "flick") return `flick ${arg}`;
    return step;
  });
  return sentence(words);
}

// "a, a, b" → "A ×2, b."
export function sentence(words: string[]): string {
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

export const advancedKit: ManualKit<MenuWhere, HexBoardSimulator> = {
  id: "advanced",
  product: "HexBoard Advanced",
  content: manual,
  figures: manualFigures,
  firstReference: "Performance",
  createSimulator: () => HexBoardSimulator.create(),
  Board: SimulatedHexBoard,
  matches,
  describeWhere,
  describePath,
  referenceTitle,
  referenceGroup: key => key.startsWith("Sound editor") ? "Sound editor" : "Menu",
  showPause: "wait 300",
  watchBoard: (transport, onWhere, onError) => watchBoard(transport, decodeWhere, onWhere, onError),
};
