import { describe, expect, it } from "vitest";
import { Cancelled, ClassicConverter, enqueue, Replaced, type Job, type Priority } from "./classicConverter.ts";
import type { WorkerReply, WorkerRequest } from "./classic.worker.ts";

const job = (id: number, priority: Priority, pool = 1): Job => ({ id, priority, options: { pool }, callers: [] });
const order = (jobs: Job[]) => jobs.reduce(enqueue, [] as Job[]).map(({ id, options }) => `${id}:${options.pool}`);

/** A worker whose answers the test gives. */
class FakeWorker {
  onmessage?: (event: { data: WorkerReply }) => void;
  onerror?: () => void;
  requests: WorkerRequest[] = [];
  stopped = false;
  postMessage(request: WorkerRequest) { this.requests.push(request); }
  terminate() { this.stopped = true; }
  answer(data: WorkerReply) { this.onmessage?.({ data }); }
  get asked() { return this.requests.flatMap((request) => (request.operation === "convert" ? [request.id] : [])); }
}
const file = (name: string) => ({ path: name, file: new File([], name) });
const settle = () => new Promise((resolve) => setTimeout(resolve));
async function opened() {
  const workers: FakeWorker[] = [];
  const converter = new ClassicConverter(() => { const worker = new FakeWorker(); workers.push(worker); return worker as unknown as Worker; });
  const opening = converter.open([file("Bank.sf2")]);
  workers[0].answer({ result: { name: "Bank", sounds: [] } });
  await opening;
  return { converter, workers, worker: workers[0] };
}

describe("Order of conversions", () => {
  it("takes the sound on screen first, then ticked sounds as they came", () => {
    expect(order([job(1, "ticked"), job(2, "ticked"), job(3, "open")])).toEqual(["3:1", "1:1", "2:1"]);
    // Only the newest sound is on screen.
    expect(order([job(1, "open"), job(2, "ticked"), job(3, "open"), job(4, "ticked")])).toEqual(["3:1", "1:1", "2:1", "4:1"]);
  });
  it("replaces a waiting request with a newer one for the same sound", () => {
    expect(order([job(1, "ticked"), job(2, "ticked"), job(1, "ticked", 9)])).toEqual(["1:9", "2:1"]);
    expect(order([job(1, "ticked"), job(2, "ticked"), job(2, "open", 9)])).toEqual(["2:9", "1:1"]);
    // Ticking the sound on screen does not send it back.
    expect(order([job(1, "open"), job(2, "ticked"), job(1, "ticked", 9)])).toEqual(["1:9", "2:1"]);
  });
});

describe("ClassicConverter", () => {
  it("converts one sound at a time, and goes on after a failure", async () => {
    const { converter, worker } = await opened();
    const results = [1, 2].map((id) => converter.convert(id, { pool: 1 }));
    const shown = converter.convert(3, { pool: 1 }, { priority: "open" });
    expect(worker.asked).toEqual([1]);
    worker.answer({ error: "This sound has no notes to play." });
    await expect(results[0]).rejects.toThrow("no notes");
    await settle();
    expect(worker.asked).toEqual([1, 3]);
    worker.answer({ result: "three" });
    expect(await shown).toBe("three");
    await settle();
    worker.answer({ result: "two" });
    expect(await results[1]).toBe("two");
  });

  it("answers every request with what it asked for, and converts nothing twice", async () => {
    const { converter, worker } = await opened();
    const running = [converter.convert(1, { pool: 1 }), converter.convert(1, { pool: 1 })];
    const replaced = [converter.convert(1, { pool: 2 }), converter.convert(1, { pool: 2 })];
    const newest = [converter.convert(1, { pool: 3 }), converter.convert(1, { pool: 3 })];
    for (const request of replaced) await expect(request).rejects.toBeInstanceOf(Replaced);
    worker.answer({ result: "first" });
    expect(await Promise.all(running)).toEqual(["first", "first"]);
    await settle();
    expect(worker.requests.at(-1)).toEqual({ operation: "convert", id: 1, options: { pool: 3 } });
    worker.answer({ result: "newest" });
    expect(await Promise.all(newest)).toEqual(["newest", "newest"]);
    expect(worker.asked).toEqual([1, 1]);
  });

  it("keeps the open file until another one has been read", async () => {
    const { converter, workers } = await opened();
    const bad = converter.open([file("Bad.sf2")]);
    workers[1].answer({ error: "“Bad.sf2” could not be read." });
    await expect(bad).rejects.toThrow("Bad.sf2");
    expect([workers[0].stopped, workers[1].stopped]).toEqual([false, true]);

    const waiting = [converter.convert(1, { pool: 1 }), converter.convert(2, { pool: 1 })];
    const dropped = converter.open([file("Dropped.sf2")]);
    const next = converter.open([{ path: "Set/Next.sfz", file: new File([], "Next.sfz") }]);
    await expect(dropped).rejects.toBeInstanceOf(Cancelled);
    expect(workers[3].requests[0]).toMatchObject({ files: [{ path: "Set/Next.sfz" }] });
    workers[3].answer({ result: { name: "Next", sounds: [] } });
    expect(await next).toEqual({ name: "Next", sounds: [] });
    for (const conversion of waiting) await expect(conversion).rejects.toBeInstanceOf(Cancelled);
    expect(workers.map((worker) => worker.stopped)).toEqual([true, true, true, false]);
  });

  it("drops a waiting sound on request, and everything when disposed", async () => {
    const { converter, worker } = await opened();
    const [first, second, third] = [1, 2, 3].map((id) => converter.convert(id, { pool: 1 }));
    converter.cancel(2);
    await expect(second).rejects.toBeInstanceOf(Cancelled);
    converter.dispose();
    for (const conversion of [first, third]) await expect(conversion).rejects.toBeInstanceOf(Cancelled);
    expect(worker.stopped).toBe(true);
    await expect(converter.convert(1, { pool: 1 })).rejects.toThrow("Open a sound file first.");
  });

  it("explains when the browser stops the worker", async () => {
    const { converter, worker } = await opened();
    const conversions = [1, 2].map((id) => converter.convert(id, { pool: 1 }));
    worker.onerror?.();
    for (const conversion of conversions) await expect(conversion).rejects.toThrow("open the file again");
  });

  it("tells a part of Sync that did not load from a file that was too much", async () => {
    for (const [loaded, text] of [[false, "internet connection"], [true, "open the file again"]] as const) {
      const worker = new FakeWorker();
      const opening = new ClassicConverter(() => worker as unknown as Worker).open([file("Bank.sf2")]);
      if (loaded) worker.answer({ ready: true });
      worker.onerror?.();
      await expect(opening).rejects.toThrow(text);
    }
  });
});
