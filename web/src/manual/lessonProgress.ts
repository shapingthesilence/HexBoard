// How far a player is through a lesson. A step is done when the menu moves
// (on the simulator or the board) and then shows what the step asks for; the
// lesson check in the firmware repository plays every step this way, so each
// one can be coached.
import type { ManualLesson } from "./manualData.ts";
import { matches, sameWhere, type MenuWhere } from "./where.ts";

export interface LessonProgress { step: number; base: MenuWhere | null; justDone: number }

export const startProgress = (): LessonProgress => ({ step: 0, base: null, justDone: -1 });

export function advance(progress: LessonProgress, lesson: ManualLesson, where: MenuWhere, onBoard = false): LessonProgress {
  if (!progress.base) return { ...progress, base: where };
  if (progress.step >= lesson.steps.length || sameWhere(progress.base, where)) return progress;
  const step = lesson.steps[progress.step];
  if (matches(step.until, where, onBoard)) return { step: progress.step + 1, base: where, justDone: progress.step };
  return { ...progress, base: where };
}

export const finished = (progress: LessonProgress, lesson: ManualLesson) => progress.step >= lesson.steps.length;

const doneKey = "hexboard-sync-manual-done";
export function loadDone(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): Set<string> {
  try { return new Set(JSON.parse(storage?.getItem(doneKey) ?? "[]") as string[]); } catch { return new Set(); }
}
export function saveDone(done: Set<string>, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(doneKey, JSON.stringify([...done])); } catch { /* Progress is a convenience. */ }
}
