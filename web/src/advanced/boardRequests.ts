import type { MidiTransport } from "../midi/types.ts";
import { MessageType, decodeNackPayload, decodePresetSyncFrame, encodeDefaultPresetSyncFrame, type MessageTypeValue } from "../protocol/index.ts";

let nextTransaction = 9000;
/** A board feature with a request and an answer message of its own. One request
 * at a time; each answer starts with the request's operation. */
export class BoardRequests {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly transport: MidiTransport, private readonly asks: MessageTypeValue, private readonly answers: MessageTypeValue,
    private readonly refusal: (code: number) => Error) {}

  request(payload: number[], timeoutMs = 4000): Promise<number[]> {
    const run = () => this.exchange(payload, timeoutMs);
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private exchange(payload: number[], timeoutMs: number): Promise<number[]> {
    const transaction = nextTransaction++ % 16383 + 1;
    return new Promise((resolve, reject) => {
      let unsubscribe = () => {};
      const timer = setTimeout(() => { unsubscribe(); reject(new Error("The HexBoard did not answer. Check the connection and try again.")); }, timeoutMs);
      const finish = (error?: Error, value?: number[]) => { clearTimeout(timer); unsubscribe(); if (error) reject(error); else resolve(value ?? []); };
      unsubscribe = this.transport.subscribe(bytes => {
        if (bytes[0] !== 0xf0 || bytes[1] !== 0x7d || bytes[2] !== 0x10) return;
        let frame;
        try { frame = decodePresetSyncFrame(bytes); } catch { return; }
        if (frame.transactionId !== transaction) return;
        if (frame.message === MessageType.Nack) {
          const nack = decodeNackPayload(frame.payload);
          if (nack.message === this.asks) finish(this.refusal(nack.errorCode));
        } else if (frame.message === this.answers && frame.payload[0] === payload[0]) finish(undefined, frame.payload);
      });
      this.transport.send(encodeDefaultPresetSyncFrame(this.asks, transaction, payload)).catch(error => finish(error as Error));
    });
  }
}
