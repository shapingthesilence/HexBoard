// The audio thread's side of BoardPreview.
import { BoardEngine, BoardResampler, boardRate } from "./board.mjs";
import type { BoardMessage } from "./BoardPreview.ts";

// The audio thread's globals, which the browser page's types do not include.
declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class BoardProcessor extends AudioWorkletProcessor {
  private engine = new BoardEngine();
  private source = sampleRate === boardRate ? this.engine : new BoardResampler(this.engine, sampleRate);

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<BoardMessage>) => {
      switch (data.type) {
        case "load": this.engine.load(data.instrument); break;
        case "noteOn": this.engine.noteOn(data.key); break;
        case "noteOff": this.engine.noteOff(data.key); break;
        case "allNotesOff": this.engine.allNotesOff(); break;
      }
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    this.source.render(outputs[0][0]);
    return true;
  }
}
registerProcessor("hexboard-classic-sampler", BoardProcessor);
