import type { Converted, ConvertOptions } from "./convert.mjs";
import type { SourceFile, SourceSound } from "./openFiles.ts";
import type { WorkerReply, WorkerRequest } from "./classic.worker.ts";

/** "open" is the sound on screen. "ticked" sounds wait behind it. */
export type Priority = "open" | "ticked";
export interface OpenedSource { name: string; sounds: SourceSound[] }

/** A conversion that is no longer wanted: another file was opened, or it was cancelled. Not worth showing. */
export class Cancelled extends Error {
  constructor(message = "This conversion was cancelled.") { super(message); this.name = "Cancelled"; }
}
/** A newer request for the same sound, with other options, took the place of this one. */
export class Replaced extends Cancelled {}

interface Caller { resolve(result: Converted): void; reject(error: Error): void }
export interface Job { id: number; options: ConvertOptions; priority: Priority; callers: Caller[] }

/** The waiting jobs, in order, after one more arrives. The sound on screen comes first and there is only one, so an
 *  earlier one joins the rest. A job for a sound that already waits takes its place. */
export function enqueue(waiting: Job[], job: Job): Job[] {
  const earlier = waiting.find((other) => other.id === job.id);
  const priority = earlier?.priority === "open" ? "open" : job.priority;
  const placed = { ...job, priority };
  if (earlier?.priority === priority) return waiting.map((other) => (other === earlier ? placed : other));
  const others = waiting.filter((other) => other !== earlier);
  if (priority === "open") return [placed, ...others.map((other) => ({ ...other, priority: "ticked" as const }))];
  return [...others, placed];
}

/** One question to a worker, and its answer. loaded: the worker's script is known to run. */
function ask<Result>(worker: Worker, request: WorkerRequest, loaded = true): Promise<Result> {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if ("ready" in data) loaded = true;
      else if ("error" in data) reject(Error(data.error));
      else resolve(data.result as Result);
    };
    worker.onerror = () => reject(loaded ? new WorkerStopped() : Error("Sync could not load the part that reads sound files. Check your internet connection and reload the page."));
    worker.postMessage(request);
  });
}
/** The worker itself failed, usually because the browser ran out of memory. The file has to be opened again. */
export class WorkerStopped extends Error {
  constructor() { super("Sync stopped while reading this file. Close other tabs and open the file again."); }
}

const startWorker = () => new Worker(new URL("./classic.worker.ts", import.meta.url), { type: "module" });

/** Opens sound files and converts their sounds for a Classic HexBoard, away from the page and one at a time. */
export class ClassicConverter {
  private worker?: Worker;
  /** The file now being read. */
  private opening?: { worker: Worker; cancel(): void };
  private running?: Job;
  private waiting: Job[] = [];
  constructor(private readonly start: () => Worker = startWorker) {}

  /** The file that is open stays usable until this one has been read, so a bad file costs nothing. */
  async open(files: readonly SourceFile[]): Promise<OpenedSource> {
    this.opening?.cancel();
    const worker = this.start();
    const cancelled = new Promise<never>((_, reject) => {
      this.opening = { worker, cancel: () => reject(new Cancelled()) };
    });
    try {
      const opened = await Promise.race([ask<OpenedSource>(worker, { operation: "open", files: [...files] }, false), cancelled]);
      this.close();
      this.worker = worker;
      return opened;
    } catch (error) {
      worker.terminate();
      throw error;
    } finally {
      if (this.opening?.worker === worker) this.opening = undefined;
    }
  }

  /** Converts a sound of the open file. Asking again with other options while the sound still waits replaces the first
   *  request, which fails with Replaced: a result always belongs to the options it was asked for. */
  convert(id: number, options: ConvertOptions, { priority = "ticked" }: { priority?: Priority } = {}): Promise<Converted> {
    if (!this.worker) return Promise.reject(Error("Open a sound file first."));
    return new Promise((resolve, reject) => {
      const caller = { resolve, reject };
      const { running } = this;
      const asksTheSame = (job?: Job) => job?.id === id && JSON.stringify(job.options) === JSON.stringify(options);
      if (asksTheSame(running)) running!.callers.push(caller);
      else {
        const earlier = this.waiting.find((job) => job.id === id);
        const callers = asksTheSame(earlier) ? [...earlier!.callers, caller] : [caller];
        this.waiting = enqueue(this.waiting, { id, options, priority, callers });
        if (earlier && !asksTheSame(earlier)) rejectAll(earlier, new Replaced());
      }
      void this.runNext();
    });
  }

  /** Drops a sound that still waits, for example when it is unticked. */
  cancel(id: number) {
    const dropped = this.waiting.filter((job) => job.id === id);
    this.waiting = this.waiting.filter((job) => job.id !== id);
    for (const job of dropped) rejectAll(job, new Cancelled());
  }

  dispose() {
    this.opening?.cancel();
    this.close();
  }

  private async runNext() {
    const { worker } = this;
    const job = this.waiting[0];
    if (this.running || !job || !worker) return;
    this.waiting = this.waiting.slice(1);
    this.running = job;
    try {
      const result = await ask<Converted>(worker, { operation: "convert", id: job.id, options: job.options });
      for (const caller of job.callers) caller.resolve(result);
    } catch (error) {
      rejectAll(job, error as Error);
      if (error instanceof WorkerStopped && worker === this.worker) this.close(error);
    }
    if (this.running === job) {
      this.running = undefined;
      void this.runNext();
    }
  }

  /** Ends the open file's worker, which also frees its memory. */
  private close(reason: Error = new Cancelled()) {
    this.worker?.terminate();
    this.worker = undefined;
    const jobs = [...(this.running ? [this.running] : []), ...this.waiting];
    this.running = undefined;
    this.waiting = [];
    for (const job of jobs) rejectAll(job, reason);
  }
}
const rejectAll = (job: Job, error: Error) => { for (const caller of job.callers) caller.reject(error); };
