// Follows the connected HexBoard's menu for the Manual's coaching: asks where
// the menu is (0x5a) a few times a second and reports the answer (0x5b). The
// board only answers; it sends nothing unless asked. Each model has its own
// report, so the caller says how to read the reply.
import type { MidiTransport } from "../midi/types.ts";
import { MessageType, decodePresetSyncFrame, encodeDefaultPresetSyncFrame } from "../protocol/index.ts";

export const WATCH_INTERVAL_MS = 150;
let nextTransaction = 1;

export function askWhere<Where>(transport: MidiTransport, decode: (payload: ArrayLike<number>) => Where, timeoutMs = 1000): Promise<Where> {
  const transaction = nextTransaction++ % 16383 + 1;
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    const timer = setTimeout(() => { unsubscribe(); reject(new Error("The HexBoard did not answer.")); }, timeoutMs);
    const finish = (error?: Error, where?: Where) => { clearTimeout(timer); unsubscribe(); if (error) reject(error); else resolve(where!); };
    unsubscribe = transport.subscribe(bytes => {
      if (bytes[0] !== 0xf0 || bytes[1] !== 0x7d || bytes[2] !== 0x10) return;
      let frame;
      try { frame = decodePresetSyncFrame(bytes); } catch { return; }
      if (frame.transactionId !== transaction) return;
      if (frame.message === MessageType.Nack) finish(new Error("This HexBoard's firmware does not report its menu yet. Update it, then try again."));
      else if (frame.message === MessageType.MenuWhereResponse) {
        try { finish(undefined, decode(frame.payload)); } catch (error) { finish(error as Error); }
      }
    });
    transport.send(encodeDefaultPresetSyncFrame(MessageType.MenuWhereRequest, transaction, [])).catch(error => finish(error as Error));
  });
}

// Polls until stop() is called. onWhere receives each answer; onError the first failure of a run of them.
export function watchBoard<Where>(transport: MidiTransport, decode: (payload: ArrayLike<number>) => Where,
  onWhere: (where: Where) => void, onError: (message: string | null) => void): () => void {
  let stopped = false, failures = 0;
  const loop = async () => {
    while (!stopped) {
      const started = Date.now();
      try {
        const where = await askWhere(transport, decode);
        if (stopped) return;
        if (failures) onError(null);
        failures = 0;
        onWhere(where);
      } catch (error) {
        if (stopped) return;
        if (failures++ === 1) onError((error as Error).message);
      }
      await new Promise(resolve => setTimeout(resolve, Math.max(0, WATCH_INTERVAL_MS - (Date.now() - started))));
    }
  };
  void loop();
  return () => { stopped = true; };
}
