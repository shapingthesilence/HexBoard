// The Manual's content, generated from the HexBoard Advanced firmware by its
// tools/manual/build_manual.py: lessons and reference text written beside the
// firmware, and the outline of every menu page the real menu code reaches.
import data from "./generated/manual.json";

import type { ManualChapter, ManualLesson, ManualPage, ManualReference, ManualTopic } from "./kit.ts";

export type { ManualChapter, ManualLesson, ManualPage, ManualReference, ManualStep, ManualTopic } from "./kit.ts";
export interface ManualData {
  format: number; firmware: string; sectors: string[]; parts: string[]; pages: string[];
  chapters: ManualChapter[]; reference: ManualReference[]; topics: ManualTopic[]; outline: ManualPage[];
}

export const manual = data as unknown as ManualData;

// Lesson figures (generated/figures, exported with the lessons), by file name.
const figureUrls = import.meta.glob<string>("./generated/figures/*.svg", { eager: true, query: "?url", import: "default" });
export const manualFigures: Record<string, string> =
  Object.fromEntries(Object.entries(figureUrls).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1), url]));

export function findLesson(id: string): { chapter: ManualChapter; lesson: ManualLesson } | undefined {
  for (const chapter of manual.chapters) {
    const lesson = chapter.lessons.find(candidate => candidate.id === id);
    if (lesson) return { chapter, lesson };
  }
  return undefined;
}

export function findTopic(id: string): ManualTopic | undefined { return manual.topics.find(topic => topic.id === id); }

// Reference entries in the order a player meets them: the instrument's menus, then the sound editor.
export function referenceTitle(key: string): string {
  const page = manual.outline.find(entry => entry.key === key);
  const name = key.startsWith("Sound editor: ") ? key.slice(14) : page?.title || key;
  return name === "Hex" ? "Sound editor" : key === "Performance" ? "Performance" : name === "Quick" || key === "Quick" ? "Quick menu" : name;
}
