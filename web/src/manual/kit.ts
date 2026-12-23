// What the Manual tab needs from one HexBoard model: its lessons and
// reference, a simulator of its firmware, a picture of the board to play them
// on, and how to read where its menu is. ManualView shows any kit; each model
// has its own (advancedKit.ts, classic/kit.ts), loaded only when it is shown.
import type { ComponentType } from "react";
import type { MidiTransport } from "../midi/types.ts";

export type Condition = Record<string, string>;
export interface ManualStep { do: string; show: string; until: Condition; hint: string; then: string }
// more: the id of a topic the lesson offers for further reading, or "".
export interface ManualLesson { id: string; title: string; start: string; begin: string; more: string; text: string; steps: ManualStep[] }
export interface ManualChapter { id: string; title: string; summary: string; lessons: ManualLesson[] }
export interface ManualReference { keys: string[]; text: string; rows: Record<string, string>; more: string }
// Reading for a player who wants to know more, opened over the page.
export interface ManualTopic { id: string; title: string; text: string }
export interface ManualRow { label: string; value: string; opens?: string; kind?: string }
export interface ManualPage { key: string; title: string; path: string; kind: string; rows: ManualRow[]; moves?: Array<{ gesture: string; opens: string }> }
export interface ManualContent { firmware: string; chapters: ManualChapter[]; reference: ManualReference[]; topics: ManualTopic[]; outline: ManualPage[] }

export type ManualKitId = "hexboard" | "advanced";

export interface KitSimulator {
  // Queues a gesture script to play in real time; false for a word it does not know.
  play(script: string): boolean;
  // Plays a script to its end at once, as a lesson's starting point.
  fastForward(script: string): boolean;
}

export interface ManualKit<Where = unknown, Simulator extends KitSimulator = KitSimulator> {
  id: ManualKitId;
  product: string;                       // "HexBoard", "HexBoard Advanced"
  content: ManualContent;
  figures: Record<string, string>;       // Lesson figures by file name.
  firstReference: string;                // The reference page shown first.
  createSimulator(): Promise<Simulator>;
  Board: ComponentType<{ sim: Simulator | null; onWhere: (where: Where) => void; dimmed?: boolean }>;
  // A lesson step's condition against a menu report. onBoard leaves out the
  // terms that name the demo board's own content or settings (~name).
  matches(condition: Condition, where: Where, onBoard: boolean): boolean;
  describeWhere(where: Where): string;   // "Synth › Amp Env › Attack 500 ms"
  describePath(path: string): string;    // A gesture script, read aloud.
  referenceTitle(key: string): string;
  referenceGroup(key: string): string;   // The index heading a page belongs under.
  showPause: string;                     // The script Show me plays for the first page.
  // Follows the connected board's menu: calls back with each report until the returned stop().
  watchBoard(transport: MidiTransport, onWhere: (where: Where) => void, onError: (message: string | null) => void): () => void;
}

export function findLesson(content: ManualContent, id: string): { chapter: ManualChapter; lesson: ManualLesson } | undefined {
  for (const chapter of content.chapters) {
    const lesson = chapter.lessons.find(candidate => candidate.id === id);
    if (lesson) return { chapter, lesson };
  }
  return undefined;
}

export const kitLoaders: Record<ManualKitId, () => Promise<ManualKit<any, any>>> = {
  hexboard: () => import("./classic/kit.ts").then(module => module.classicKit),
  advanced: () => import("./advancedKit.ts").then(module => module.advancedKit),
};
export const kitProducts: Record<ManualKitId, string> = { hexboard: "HexBoard", advanced: "HexBoard Advanced" };
