// How far a player is through a lesson. A step is done when the menu moves
// (on the simulator or the board) and then shows what the step asks for; the
// lesson check in the firmware repository plays every step this way, so each
// one can be coached.
import type { Condition, ManualLesson } from "./kit.ts";

export interface LessonProgress<Where = unknown> { step: number; base: Where | null; justDone: number }
export type Matches<Where> = (condition: Condition, where: Where, onBoard: boolean) => boolean;

export const startProgress = <Where = unknown>(): LessonProgress<Where> => ({ step: 0, base: null, justDone: -1 });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function advance<Where>(progress: LessonProgress<Where>, lesson: ManualLesson, where: Where, matches: Matches<Where>, onBoard = false): LessonProgress<Where> {
  if (!progress.base) return { ...progress, base: where };
  if (progress.step >= lesson.steps.length || same(progress.base, where)) return progress;
  const step = lesson.steps[progress.step];
  if (matches(step.until, where, onBoard)) return { step: progress.step + 1, base: where, justDone: progress.step };
  return { ...progress, base: where };
}

export const finished = (progress: LessonProgress<any>, lesson: ManualLesson) => progress.step >= lesson.steps.length;

// The Advanced manual came first and keeps the plain key.
const doneKey = (kit: string) => kit === "advanced" ? "hexboard-sync-manual-done" : `hexboard-sync-manual-done-${kit}`;
export function loadDone(kit = "advanced", storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): Set<string> {
  try { return new Set(JSON.parse(storage?.getItem(doneKey(kit)) ?? "[]") as string[]); } catch { return new Set(); }
}
export function saveDone(done: Set<string>, kit = "advanced", storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(doneKey(kit), JSON.stringify([...done])); } catch { /* Progress is a convenience. */ }
}
