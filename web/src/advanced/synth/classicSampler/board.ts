import { decodeDeviceFolderPath } from "../../../catalogs/deviceFolder.ts";
import { objectIdToHex } from "../../../catalogs/objectId.ts";
import { PresetSyncClient } from "../../../midi/presetSyncClient.ts";
import type { MidiTransport } from "../../../midi/types.ts";
import { ClassicSamplerClient } from "../sampler/classicClient.ts";
import type { BoardSound } from "./sendPlan.ts";

/** The connected HexBoard as the sampler needs it. It answers one question at a time, so they wait for each other. */
export class SamplerBoard {
  private readonly client: PresetSyncClient;
  private readonly sampler: ClassicSamplerClient;
  private last: Promise<unknown> = Promise.resolve();
  constructor(transport: MidiTransport) {
    this.client = new PresetSyncClient(transport);
    this.sampler = new ClassicSamplerClient(transport, this.client);
  }
  private inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
    const result = this.last.then(work, work);
    this.last = result.catch(() => {});
    return result;
  }

  /** Sample bytes one sound can use. */
  pool(): Promise<number> { return this.inTurn(() => this.sampler.samplePool()); }
  /** All sounds in the HexBoard's library, whatever their kind. */
  async library(): Promise<BoardSound[]> {
    const records = await this.inTurn(() => this.client.listSynthPresets());
    return records.map(({ objectId, name, folderPath, handle }) =>
      ({ objectIdHex: objectIdToHex(objectId), name, folder: decodeDeviceFolderPath(folderPath), handle }));
  }
  /** The settings saved around a sound's samples, as they are now. */
  settings(handle: number): Promise<Uint8Array> { return this.inTurn(() => this.client.readSynthPreset(handle)); }
  send(sound: Uint8Array, options: { play: boolean; progress(part: number): void }): Promise<void> {
    return this.inTurn(() => this.sampler.sendSound(sound, { play: options.play, progress: (sent, total) => options.progress(sent / total) }));
  }
}
