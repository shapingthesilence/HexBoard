// Keeps one opened file and converts its sounds one at a time. ClassicConverter decides the order.
import { convert, type ConvertOptions } from "./convert.mjs";
import { openFiles, type OpenedFiles, type SourceFile } from "./openFiles.ts";

export type WorkerRequest =
  | { operation: "open"; files: SourceFile[] }
  | { operation: "convert"; id: number; options: ConvertOptions };
/** ready: the script has loaded, which is said once. */
export type WorkerReply = { ready: true } | { result: unknown } | { error: string };

let opened: OpenedFiles | undefined;

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  const reply = (message: WorkerReply, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
  try {
    if (data.operation === "open") {
      opened = undefined; // releases the last bank before the next one is read
      opened = await openFiles(data.files);
      reply({ result: { name: opened.name, sounds: opened.sounds } });
    } else {
      const result = await convert(await opened!.load(data.id), data.options);
      const recordings = result.patch.assets.flatMap((recording) => recording.channels);
      reply({ result }, [result.bytes, ...recordings].map((data) => data.buffer as ArrayBuffer));
    }
  } catch (error) {
    // Our own errors say what to do. Anything else is a fault in reading the sound, which means nothing to a musician.
    const ours = error instanceof Error && error.constructor === Error;
    if (!ours) console.error(error);
    reply({ error: ours ? error.message : "Sync could not read this sound. Try another one from the same file." });
  }
};
self.postMessage({ ready: true } satisfies WorkerReply);
