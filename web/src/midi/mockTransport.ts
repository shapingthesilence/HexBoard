import type { MidiMessageListener, MidiTransport } from "./types.ts";

/** Stands in while no HexBoard is connected, and in tests: it keeps what it is sent. */
export class MockMidiTransport implements MidiTransport {
  readonly connected: boolean = false;
  readonly label = "Mock device";
  readonly sentMessages: Uint8Array[] = [];
  private readonly listeners = new Set<MidiMessageListener>();

  async send(bytes: ArrayLike<number>): Promise<void> {
    this.sentMessages.push(Uint8Array.from(Array.from(bytes)));
  }

  subscribe(listener: MidiMessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(bytes: ArrayLike<number>): void {
    const message = Uint8Array.from(Array.from(bytes));
    for (const listener of this.listeners) {
      listener(message);
    }
  }

  clear(): void {
    this.sentMessages.length = 0;
  }
}

