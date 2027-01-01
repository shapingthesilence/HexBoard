import {
  CapabilityFlag,
  ErrorCode,
  HEXBOARD_MANUFACTURER_ID,
  MessageType,
  NEW_OBJECT_HANDLE,
  ObjectType,
  PRESET_SYNC_FAMILY,
  SYSEX_START,
  SynthWavetableSelector,
  WriteFlag,
  crc32,
  decodeDataChunkPayload,
  decodeNackPayload,
  decodeHelloResponsePayload,
  decodeObjectListResponsePayload,
  decodePresetSyncFrame,
  decodeReadBeginPayload,
  decodeTransferEndPayload,
  decodeAckPayload,
  encodeDataChunkPayload,
  encodeDeleteRequestPayload,
  encodeAckFrame,
  encodeDefaultPresetSyncFrame,
  encodeHelloRequestPayload,
  encodeObjectListRequestPayload,
  encodeReadRequestPayload,
  encodeU14,
  encodeU21,
  encodeTransferAbortPayload,
  encodeTransferEndPayload,
  encodeWriteBeginPayload,
  encodeWriteCommitPayload,
  type ObjectListRecord,
  type HelloResponsePayload,
  type PresetSyncFrame
} from "../protocol/index.ts";
import { objectIdToHex } from "../catalogs/objectId.ts";
import type { EncodedCatalogObject } from "../catalogs/types.ts";
import type { MidiTransport } from "./types.ts";

const DEFAULT_RAW_CHUNK_SIZE = 64;
const DEFAULT_RESPONSE_TIMEOUT_MS = 5000;
const READ_OBJECT_INACTIVITY_TIMEOUT_MS = 15000;
const FLASH_WRITE_RESPONSE_TIMEOUT_MS = 15000;
// More than the frames of one live sound; older answers no longer matter.
const MAX_LIVE_TRANSACTIONS = 256;
const TRANSFER_ABORT_REASON_TIMEOUT = 0x01;
const TRANSFER_ABORT_REASON_CLIENT_ERROR = 0x02;

export interface TransferProgress {
  direction: "upload" | "download";
  objectType: number;
  transferredBytes: number;
  totalBytes: number;
}

export type TransferProgressCallback = (progress: TransferProgress) => void;

const presetSyncErrorNames = new Map<number, string>(
  Object.entries(ErrorCode).map(([name, value]) => [value, name])
);

function decodeIncomingPresetSyncFrame(bytes: ArrayLike<number>): PresetSyncFrame | null {
  if (
    bytes.length < 3
    || bytes[0] !== SYSEX_START
    || bytes[1] !== HEXBOARD_MANUFACTURER_ID
    || bytes[2] !== PRESET_SYNC_FAMILY
  ) {
    return null;
  }
  return decodePresetSyncFrame(bytes);
}

/** The board answered with a NACK, so nothing is left running. */
export class PresetSyncRefusal extends Error {
  readonly errorCode: number;
  constructor(message: string, errorCode: number) { super(message); this.errorCode = errorCode; }
}

function describeNack(frame: PresetSyncFrame): Error {
  const nack = decodeNackPayload(frame.payload);
  const errorName = presetSyncErrorNames.get(nack.errorCode) ?? `Error ${nack.errorCode}`;
  return new PresetSyncRefusal(`HexBoard rejected ${messageName(nack.message)}: ${errorName}`, nack.errorCode);
}

function messageName(message: number): string {
  return Object.entries(MessageType).find(([, value]) => value === message)?.[0] ?? `message ${message}`;
}

export class PresetSyncClient {
  private transactionId = 1;
  private transferId = 1;
  // Transaction to the live preview it belongs to, oldest first.
  private readonly liveTransactions = new Map<number, object>();
  private readonly transport: MidiTransport;

  private wideGeometry=false;
  constructor(transport: MidiTransport,capabilities=0) {
    this.transport = transport;this.wideGeometry=!!(capabilities&CapabilityFlag.AdvancedContentLibrary);
  }

  async compactSampler(operation: number): Promise<number[]> {
    const frame = await this.requestFrame(MessageType.CompactSamplerRequest, [operation],
      candidate => candidate.message === MessageType.CompactSamplerResponse, 10000);
    if (frame.payload[0] !== operation) throw Error("Invalid sampler response");
    return frame.payload;
  }
  /** A Classic sampler sound with its instrument (`.hexsound`), by preset handle. */
  async readSamplerSound(handle: number) { return this.readObject(ObjectType.CompactSampler, handle); }

  /** Built-in and installed apps, with the app interface and limits of this firmware. */
  async readAppCatalog(): Promise<Uint8Array> { return this.readObject(ObjectType.App, NEW_OBJECT_HANDLE); }
  async deleteApp(handle: number): Promise<void> { await this.deleteObject(ObjectType.App, handle); }
  async sendAppInstall(body: Uint8Array, onProgress?: TransferProgressCallback): Promise<number[][]> {
    return this.sendObjectWriteConfirmed({ objectType: ObjectType.App, body, writeFlags: WriteFlag.SaveToFlash, onProgress });
  }

  async calibration(command: 0 | 1 | 2 = 0): Promise<{ state: number; validKeys: number; totalKeys: number }> {
    const frame = await this.requestFrame(MessageType.CalibrationRequest, [command], candidate => candidate.message === MessageType.CalibrationResponse);
    if (frame.payload.length !== 5) throw new Error("Invalid Hall calibration response");
    return { state: frame.payload[0], validKeys: (frame.payload[1] << 7) | frame.payload[2], totalKeys: (frame.payload[3] << 7) | frame.payload[4] };
  }

  async sendHello(hostMaxPackedChunk = 128): Promise<number[]> {
    return this.send(MessageType.HelloRequest, encodeHelloRequestPayload(hostMaxPackedChunk));
  }

  async requestHello(hostMaxPackedChunk = 128, timeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS): Promise<HelloResponsePayload> {
    const frame = await this.requestFrame(
      MessageType.HelloRequest,
      encodeHelloRequestPayload(hostMaxPackedChunk),
      (candidate) => candidate.message === MessageType.HelloResponse,
      timeoutMs
    );
    const hello=decodeHelloResponsePayload(frame.payload);this.wideGeometry=!!(hello.capabilityFlags&CapabilityFlag.AdvancedContentLibrary);return hello;
  }

  /** The version the board runs, or null for firmware from before it could say (Advanced 1.0.5, original 2.0.0 and earlier). */
  async readFirmwareVersion(timeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS): Promise<string | null> {
    const answer = await this.askIfKnown(MessageType.FirmwareVersionRequest, [], MessageType.FirmwareVersionResponse, timeoutMs);
    return answer && String.fromCharCode(...answer);
  }

  /** The newest set of factory sounds a HexBoard Advanced was given or turned down (0: never asked), after
   * setting it when `set` is given. Null for firmware that does not keep it (1.0.6 and earlier). */
  async factorySoundSet(set?: number, timeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS): Promise<number | null> {
    const answer = await this.askIfKnown(MessageType.FactorySoundsRequest, set === undefined ? [] : [set], MessageType.FactorySoundsResponse, timeoutMs);
    return answer && answer.length === 1 ? answer[0] : null;
  }

  /** The answer's payload, or null from firmware that does not know the request. */
  private async askIfKnown(request: number, payload: number[], response: number, timeoutMs: number): Promise<number[] | null> {
    try {
      return (await this.requestFrame(request, payload, candidate => candidate.message === response, timeoutMs)).payload;
    } catch (error) {
      if (error instanceof PresetSyncRefusal && error.errorCode === ErrorCode.UnknownMessage) return null;
      throw error;
    }
  }

  async sendReadRequest(objectType: number, handle: number, readFlags = 0): Promise<number[]> {
    return this.send(MessageType.ReadRequest, encodeReadRequestPayload(objectType, handle, readFlags));
  }

  async listSynthPresets(pageSize = 1): Promise<ObjectListRecord[]> {
    return this.listObjects(ObjectType.SynthPreset, pageSize);
  }

  async listSynthWavetables(pageSize = 1): Promise<ObjectListRecord[]> {
    return this.listObjects(ObjectType.SynthWavetable, pageSize);
  }

  async listGeometryObjects(objectType: number, pageSize = 1, scope?: { tuningHandle: number; layoutHandle?: number },onPage?:(rows:ObjectListRecord[])=>void): Promise<ObjectListRecord[]> {
    if (!this.isGeometryObjectType(objectType)) {
      throw new Error("Unsupported geometry object type");
    }
    return this.listObjects(objectType, pageSize, scope,onPage);
  }

  private async listObjects(objectType: number, pageSize = 1, scope?: { tuningHandle: number; layoutHandle?: number },onPage?:(rows:ObjectListRecord[])=>void): Promise<ObjectListRecord[]> {
    const wide=this.wideGeometry&&this.isGeometryObjectType(objectType);
    const records: ObjectListRecord[] = [];
    let pageIndex = 0;
    let pageCount = 1;

    do {
      const frame = await this.requestFrame(
        wide?MessageType.AdvancedObjectListRequest:MessageType.ObjectListRequest,
        encodeObjectListRequestPayload(objectType, pageIndex, wide?Math.min(4,pageSize):pageSize, "", scope,wide),
        (candidate) => candidate.message === (wide?MessageType.AdvancedObjectListResponse:MessageType.ObjectListResponse)
      );
      const page = decodeObjectListResponsePayload(frame.payload,wide);
      records.push(...page.records);onPage?.(records.slice());
      pageCount = page.pageCount;
      pageIndex += 1;
    } while (pageIndex < pageCount);

    return records;
  }

  async readSynthPreset(handle: number): Promise<Uint8Array> {
    return this.readObject(ObjectType.SynthPreset, handle);
  }

  async readSynthWavetable(handle: number): Promise<Uint8Array> {
    return this.readObject(ObjectType.SynthWavetable, handle);
  }

  async readGeometryObject(objectType: number, handle: number, onProgress?: TransferProgressCallback): Promise<Uint8Array> {
    if (!this.isGeometryObjectType(objectType)) {
      throw new Error("Unsupported geometry object type");
    }
    return this.readObject(objectType, handle, READ_OBJECT_INACTIVITY_TIMEOUT_MS, onProgress);
  }

  async readGeometryBundle(handle: number, onProgress?: TransferProgressCallback): Promise<Uint8Array> {
    return this.readObject(ObjectType.GeometryBundle, handle, READ_OBJECT_INACTIVITY_TIMEOUT_MS, onProgress);
  }

  async readCurrentSynthPreset(): Promise<Uint8Array> {
    return this.readSynthPreset(NEW_OBJECT_HANDLE);
  }

  /** Deletes presets by object id. onDelete hears of each once it is gone. */
  async deleteSynthPresetsById(objectIdsHex: readonly string[], onDelete?: (objectIdHex: string) => void): Promise<void> {
    await this.deleteById(ObjectType.SynthPreset, await this.listSynthPresets(), objectIdsHex, onDelete);
  }

  /** Deletes tunings with their layouts by object id. onDelete hears of each once it is gone. */
  async deleteTuningsById(objectIdsHex: readonly string[], onDelete?: (objectIdHex: string) => void): Promise<void> {
    await this.deleteById(ObjectType.UserTuning, await this.listGeometryObjects(ObjectType.UserTuning, 8), objectIdsHex, onDelete);
  }

  /**
   * A handle is a place in the library: deleting one moves those behind it, and the board can change its library by
   * itself. So the handles are read first, and used from the last to the first. Objects that were not there any more
   * count as deleted.
   */
  private async deleteById(objectType: number, library: readonly ObjectListRecord[], objectIdsHex: readonly string[], onDelete: (objectIdHex: string) => void = () => {}): Promise<void> {
    const handles = new Map(library.map(({ objectId, handle }) => [objectIdToHex(objectId), handle]));
    const ordered = [...new Set(objectIdsHex)].sort((a, b) => (handles.get(b) ?? -1) - (handles.get(a) ?? -1));
    for (const objectIdHex of ordered) {
      const handle = handles.get(objectIdHex);
      if (handle !== undefined) await this.deleteObject(objectType, handle);
      onDelete(objectIdHex);
    }
  }

  async deleteSynthWavetable(handle: number): Promise<void> {
    await this.deleteObject(ObjectType.SynthWavetable, handle);
  }

  private async deleteObject(objectType: number, handle: number): Promise<void> {
    const wide=this.wideGeometry&&this.isGeometryObjectType(objectType),message=wide?MessageType.AdvancedDeleteRequest:MessageType.DeleteRequest;
    await this.requestFrame(
      message,
      wide?[objectType,...encodeU21(handle),0]:encodeDeleteRequestPayload(objectType, handle),
      (candidate) => {
        if (candidate.message !== MessageType.Ack) {
          return false;
        }
        return decodeAckPayload(candidate.payload).message === message;
      }
    );
  }

  async sendObjectWrite(input: {
    objectType: number;
    body: Uint8Array;
    handle?: number;
    schemaMajor?: number;
    schemaMinor?: number;
    writeFlags?: number;
    rawChunkSize?: number;
    onProgress?: TransferProgressCallback;
    /** Report a refusal to watchLiveRefusals. */
    live?: boolean;
  }): Promise<number[][]> {
    const handle = input.handle ?? NEW_OBJECT_HANDLE;
    const schemaMajor = input.schemaMajor ?? 1;
    const schemaMinor = input.schemaMinor ?? 0;
    const writeFlags = input.writeFlags ?? WriteFlag.ApplyToRuntime;
    const rawChunkSize = input.rawChunkSize ?? DEFAULT_RAW_CHUNK_SIZE;
    const objectCrc32 = crc32(input.body);
    const transferId = this.nextTransfer();
    const frames: number[][] = [];
    const live = input.live ? {} : undefined;
    input.onProgress?.({ direction: "upload", objectType: input.objectType, transferredBytes: 0, totalBytes: input.body.length });

    frames.push(await this.send(
      MessageType.WriteBegin,
      encodeWriteBeginPayload({
        objectType: input.objectType,
        handle,
        transferId,
        schemaMajor,
        schemaMinor,
        rawByteLength: input.body.length,
        objectCrc32,
        rawChunkSize,
        writeFlags
      }),
      live
    ));

    let chunkIndex = 0;
    for (let offset = 0; offset < input.body.length; offset += rawChunkSize) {
      const rawData = input.body.slice(offset, offset + rawChunkSize);
      frames.push(await this.send(
        MessageType.DataChunk,
        encodeDataChunkPayload({
          transferId,
          chunkIndex,
          rawOffset: offset,
          rawData
        }),
        live
      ));
      input.onProgress?.({
        direction: "upload",
        objectType: input.objectType,
        transferredBytes: offset + rawData.length,
        totalBytes: input.body.length
      });
      chunkIndex += 1;
    }

    frames.push(await this.send(MessageType.TransferEnd, encodeTransferEndPayload(transferId, chunkIndex), live));
    frames.push(await this.send(
      MessageType.WriteCommit,
      encodeWriteCommitPayload({
        transferId,
        rawByteLength: input.body.length,
        objectCrc32,
        commitFlags: writeFlags
      }),
      live
    ));

    return frames;
  }

  async sendObjectWriteConfirmed(input: {
    objectType: number;
    body: Uint8Array;
    handle?: number;
    schemaMajor?: number;
    schemaMinor?: number;
    writeFlags?: number;
    rawChunkSize?: number;
    onProgress?: TransferProgressCallback;
  }): Promise<number[][]> {
    const handle = input.handle ?? NEW_OBJECT_HANDLE;
    const schemaMajor = input.schemaMajor ?? 1;
    const schemaMinor = input.schemaMinor ?? 0;
    const writeFlags = input.writeFlags ?? WriteFlag.ApplyToRuntime;
    const rawChunkSize = input.rawChunkSize ?? DEFAULT_RAW_CHUNK_SIZE;
    const objectCrc32 = crc32(input.body);
    const transferId = this.nextTransfer();
    const frames: number[][] = [];
    input.onProgress?.({ direction: "upload", objectType: input.objectType, transferredBytes: 0, totalBytes: input.body.length });

    try {
    frames.push(await this.sendAndWaitForAck(
      MessageType.WriteBegin,
      encodeWriteBeginPayload({
        objectType: input.objectType,
        handle,
        transferId,
        schemaMajor,
        schemaMinor,
        rawByteLength: input.body.length,
        objectCrc32,
        rawChunkSize,
        writeFlags
      })
    ));

    let chunkIndex = 0;
    for (let offset = 0; offset < input.body.length; offset += rawChunkSize) {
      const rawData = input.body.slice(offset, offset + rawChunkSize);
      frames.push(await this.sendAndWaitForAck(
        MessageType.DataChunk,
        encodeDataChunkPayload({
          transferId,
          chunkIndex,
          rawOffset: offset,
          rawData
        }),
        (ack) => ack.nextChunkIndex === chunkIndex + 1
      ));
      input.onProgress?.({
        direction: "upload",
        objectType: input.objectType,
        transferredBytes: offset + rawData.length,
        totalBytes: input.body.length
      });
      chunkIndex += 1;
    }

    frames.push(await this.sendAndWaitForAck(
      MessageType.TransferEnd,
      encodeTransferEndPayload(transferId, chunkIndex)
    ));
    frames.push(await this.sendAndWaitForAck(
      MessageType.WriteCommit,
      encodeWriteCommitPayload({
        transferId,
        rawByteLength: input.body.length,
        objectCrc32,
        commitFlags: writeFlags
      }),
      undefined,
      FLASH_WRITE_RESPONSE_TIMEOUT_MS
    ));

    return frames;
    } catch (error) {
      try { await this.sendAndWaitForAck(MessageType.TransferAbort, encodeTransferAbortPayload({transferId, reasonCode: 1})); }
      catch { /* The board may already have rejected and cleaned up this write. */ }
      throw error;
    }
  }

  /** Live previews do not wait for an answer. This reports the ones the board
   *  refuses, for example while an app is running on it, with the first reason:
   *  the rest of a refused sound fails only because its start did. */
  watchLiveRefusals(listener: (error: Error) => void): () => void {
    const reported = new WeakSet<object>();
    return this.transport.subscribe((bytes) => {
      let frame: PresetSyncFrame | null = null;
      try { frame = decodeIncomingPresetSyncFrame(bytes); }
      catch { return; /* Another reader reports damaged frames. */ }
      const preview = frame?.message === MessageType.Nack ? this.liveTransactions.get(frame.transactionId) : undefined;
      if (!frame || !preview || reported.has(preview)) return;
      reported.add(preview);
      listener(describeNack(frame));
    });
  }

  async sendSynthPresetPreview(preset: EncodedCatalogObject): Promise<number[][]> {
    return this.sendObjectWrite({
      objectType: ObjectType.SynthPreset,
      body: preset.body,
      handle: NEW_OBJECT_HANDLE,
      schemaMajor: preset.schemaMajor,
      schemaMinor: preset.schemaMinor,
      writeFlags: WriteFlag.ApplyToRuntime,
      live: true
    });
  }

  async sendSynthParameterPreview(settingKey: number, value: number): Promise<number[]> {
    if (!Number.isInteger(settingKey) || settingKey < 0 || settingKey > 0x7f) {
      throw new RangeError("settingKey must be a 7-bit integer");
    }
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new RangeError("value must be a byte");
    }
    return this.send(MessageType.SynthParamSet, [1, settingKey, value & 0x7f, (value >> 7) & 0x01], {});
  }

  async sendSynthWavetableSelect(selector: number, index: number): Promise<number[]> {
    if (selector !== SynthWavetableSelector.Catalog && selector !== SynthWavetableSelector.BuiltIn) {
      throw new RangeError("selector must identify a catalog or built-in wavetable");
    }
    if (!Number.isInteger(index) || index < 0 || index >= NEW_OBJECT_HANDLE) {
      throw new RangeError("index must be a valid 14-bit wavetable index");
    }
    return this.send(MessageType.SynthWavetableSelect, [selector, ...encodeU14(index)], {});
  }

  async sendSynthPresetSave(preset: EncodedCatalogObject): Promise<number[][]> {
    return this.sendObjectWrite({
      objectType: ObjectType.SynthPreset,
      body: preset.body,
      handle: NEW_OBJECT_HANDLE,
      schemaMajor: preset.schemaMajor,
      schemaMinor: preset.schemaMinor,
      writeFlags: WriteFlag.ApplyToRuntime | WriteFlag.SaveToFlash
    });
  }

  async sendSynthPresetSaveConfirmed(preset: EncodedCatalogObject): Promise<number[][]> {
    return this.sendObjectWriteConfirmed({
      objectType: ObjectType.SynthPreset,
      body: preset.body,
      handle: NEW_OBJECT_HANDLE,
      schemaMajor: preset.schemaMajor,
      schemaMinor: preset.schemaMinor,
      writeFlags: WriteFlag.ApplyToRuntime | WriteFlag.SaveToFlash
    });
  }

  async sendSynthPresetUpdateConfirmed(preset: EncodedCatalogObject, handle: number): Promise<number[][]> {
    return this.sendObjectWriteConfirmed({
      objectType: ObjectType.SynthPreset,
      body: preset.body,
      handle,
      schemaMajor: preset.schemaMajor,
      schemaMinor: preset.schemaMinor,
      writeFlags: WriteFlag.SaveToFlash | WriteFlag.OverwriteExisting
    });
  }

  async sendSynthWavetableImport(wavetable: EncodedCatalogObject): Promise<number[][]> {
    return this.sendObjectWrite({
      objectType: ObjectType.SynthWavetable,
      body: wavetable.body,
      handle: NEW_OBJECT_HANDLE,
      schemaMajor: wavetable.schemaMajor,
      schemaMinor: wavetable.schemaMinor,
      writeFlags: WriteFlag.ApplyToRuntime | WriteFlag.SaveToFlash
    });
  }

  async sendSynthWavetableImportConfirmed(wavetable: EncodedCatalogObject): Promise<number[][]> {
    return this.sendObjectWriteConfirmed({
      objectType: ObjectType.SynthWavetable,
      body: wavetable.body,
      handle: NEW_OBJECT_HANDLE,
      schemaMajor: wavetable.schemaMajor,
      schemaMinor: wavetable.schemaMinor,
      writeFlags: WriteFlag.ApplyToRuntime | WriteFlag.SaveToFlash
    });
  }

  async sendSynthWavetableMetadataUpdate(wavetable: EncodedCatalogObject, handle: number): Promise<number[][]> {
    return this.sendObjectWriteConfirmed({
      objectType: ObjectType.SynthWavetable,
      body: wavetable.body,
      handle,
      schemaMajor: wavetable.schemaMajor,
      schemaMinor: wavetable.schemaMinor,
      writeFlags: WriteFlag.SaveToFlash | WriteFlag.OverwriteExisting
    });
  }

  async sendGeometryBundleSaveConfirmed(body: Uint8Array, onProgress?: TransferProgressCallback): Promise<number[][]> {
    return this.sendObjectWriteConfirmed({
      objectType: ObjectType.GeometryBundle,
      body,
      handle: NEW_OBJECT_HANDLE,
      schemaMajor: 1,
      schemaMinor: 0,
      writeFlags: WriteFlag.SaveToFlash,
      onProgress
    });
  }

  async sendGeometryOrderSaveConfirmed(body: Uint8Array): Promise<number[][]> {
    return this.sendObjectWriteConfirmed({
      objectType: ObjectType.GeometryOrder,
      body,
      handle: NEW_OBJECT_HANDLE,
      schemaMajor: 1,
      schemaMinor: 0,
      writeFlags: WriteFlag.SaveToFlash
    });
  }

  async sendGeometryPreviewConfirmed(objects: EncodedCatalogObject[], atomic = false): Promise<void> {
    if (!atomic) {
      for (const object of objects) await this.sendGeometryObjectPreviewConfirmed(object);
      return;
    }
    await this.sendAndWaitForAck(MessageType.PreviewBegin, []);
    try {
      for (const object of objects) await this.sendGeometryObjectPreviewConfirmed(object);
      await this.sendAndWaitForAck(MessageType.PreviewCommit, []);
    } catch (error) {
      await this.sendAndWaitForAck(MessageType.PreviewAbort, []).catch(() => {});
      throw error;
    }
  }

  async sendGeometryObjectPreviewConfirmed(object: EncodedCatalogObject, handle = NEW_OBJECT_HANDLE): Promise<number[][]> {
    return this.sendGeometryObjectWriteConfirmed(object, WriteFlag.ApplyToRuntime, handle);
  }

  private async sendGeometryObjectWriteConfirmed(
    object: EncodedCatalogObject,
    writeFlags: number,
    handle = NEW_OBJECT_HANDLE
  ): Promise<number[][]> {
    if (!this.isGeometryObjectType(object.objectType)) {
      throw new Error("Unsupported geometry object type");
    }
    return this.sendObjectWriteConfirmed({
      objectType: object.objectType,
      body: object.body,
      handle,
      schemaMajor: object.schemaMajor,
      schemaMinor: object.schemaMinor,
      writeFlags
    });
  }

  subscribeToFrames(listener: (frame: ReturnType<typeof decodePresetSyncFrame>) => void): () => void {
    return this.transport.subscribe((bytes) => {
      const frame = decodeIncomingPresetSyncFrame(bytes);
      if (frame) {
        listener(frame);
      }
    });
  }

  private async send(message: number, payload: number[], live?: object): Promise<number[]> {
    const transaction = this.nextTransaction();
    if (live) {
      this.liveTransactions.delete(transaction);
      this.liveTransactions.set(transaction, live);
      if (this.liveTransactions.size > MAX_LIVE_TRANSACTIONS) {
        this.liveTransactions.delete(this.liveTransactions.keys().next().value!);
      }
    }
    const frame = encodeDefaultPresetSyncFrame(message, transaction, payload);
    await this.transport.send(frame);
    return frame;
  }

  private async requestFrame(
    message: number,
    payload: number[],
    predicate: (frame: PresetSyncFrame) => boolean,
    timeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS
  ): Promise<PresetSyncFrame> {
    const transaction = this.nextTransaction();

    return new Promise((resolve, reject) => {
      const timeout = globalThis.setTimeout(() => {
        unsubscribe();
        reject(new Error("Timed out waiting for HexBoard preset-sync response"));
      }, timeoutMs);

      const unsubscribe = this.transport.subscribe((bytes) => {
        try {
          const frame = decodeIncomingPresetSyncFrame(bytes);
          if (!frame) {
            return;
          }
          if (frame.transactionId !== transaction) {
            return;
          }
          if (frame.message === MessageType.Nack) {
            globalThis.clearTimeout(timeout);
            unsubscribe();
            reject(describeNack(frame));
            return;
          }
          if (predicate(frame)) {
            globalThis.clearTimeout(timeout);
            unsubscribe();
            resolve(frame);
          }
        } catch (error) {
          globalThis.clearTimeout(timeout);
          unsubscribe();
          reject(error);
        }
      });

      const frame = encodeDefaultPresetSyncFrame(message, transaction, payload);
      void this.transport.send(frame).catch((error) => {
        globalThis.clearTimeout(timeout);
        unsubscribe();
        reject(error);
      });
    });
  }

  private async sendAndWaitForAck(
    message: number,
    payload: number[],
    ackPredicate: (ack: ReturnType<typeof decodeAckPayload>) => boolean = () => true,
    timeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS
  ): Promise<number[]> {
    const transaction = this.nextTransaction();
    const frame = encodeDefaultPresetSyncFrame(message, transaction, payload);

    return new Promise((resolve, reject) => {
      const timeout = globalThis.setTimeout(() => {
        unsubscribe();
        reject(new Error(`Timed out waiting for HexBoard ACK for ${messageName(message)}`));
      }, timeoutMs);

      const unsubscribe = this.transport.subscribe((bytes) => {
        try {
          const response = decodeIncomingPresetSyncFrame(bytes);
          if (!response) {
            return;
          }
          if (response.transactionId !== transaction) {
            return;
          }
          if (response.message === MessageType.Nack) {
            globalThis.clearTimeout(timeout);
            unsubscribe();
            reject(describeNack(response));
            return;
          }
          if (response.message !== MessageType.Ack) {
            return;
          }
          const ack = decodeAckPayload(response.payload);
          if (ack.message !== message || !ackPredicate(ack)) {
            return;
          }
          globalThis.clearTimeout(timeout);
          unsubscribe();
          resolve(frame);
        } catch (error) {
          globalThis.clearTimeout(timeout);
          unsubscribe();
          reject(error);
        }
      });

      void this.transport.send(frame).catch((error) => {
        globalThis.clearTimeout(timeout);
        unsubscribe();
        reject(error);
      });
    });
  }

  private async readObject(
    objectType: number,
    handle: number,
    timeoutMs = READ_OBJECT_INACTIVITY_TIMEOUT_MS,
    onProgress?: TransferProgressCallback
  ): Promise<Uint8Array> {
    const transaction = this.nextTransaction(),wide=this.wideGeometry&&(this.isGeometryObjectType(objectType)||objectType===ObjectType.GeometryBundle);

    return new Promise((resolve, reject) => {
      let expectedTransferId: number | null = null;
      let expectedLength = 0;
      let expectedCrc32 = 0;
      let receivedBytes = 0;
      let expectedChunkIndex = 0;
      let output = new Uint8Array();
      let settled = false;
      let timeout: ReturnType<typeof globalThis.setTimeout>;

      const abortActiveRead = (reasonCode: number) => {
        if (expectedTransferId === null) {
          return;
        }
        const abortFrame = encodeDefaultPresetSyncFrame(
          MessageType.TransferAbort,
          transaction,
          encodeTransferAbortPayload({ transferId: expectedTransferId, reasonCode })
        );
        void this.transport.send(abortFrame).catch(() => undefined);
      };

      const armTimeout = () => {
        globalThis.clearTimeout(timeout);
        timeout = globalThis.setTimeout(() => {
          if (settled) {
            return;
          }
          settled = true;
          abortActiveRead(TRANSFER_ABORT_REASON_TIMEOUT);
          unsubscribe();
          reject(new Error("Timed out waiting for HexBoard object read"));
        }, timeoutMs);
      };

      timeout = globalThis.setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        abortActiveRead(TRANSFER_ABORT_REASON_TIMEOUT);
        unsubscribe();
        reject(new Error("Timed out waiting for HexBoard object read"));
      }, timeoutMs);

      const finish = (result: Uint8Array) => {
        if (settled) {
          return;
        }
        settled = true;
        globalThis.clearTimeout(timeout);
        unsubscribe();
        resolve(result);
      };

      const fail = (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        globalThis.clearTimeout(timeout);
        abortActiveRead(TRANSFER_ABORT_REASON_CLIENT_ERROR);
        unsubscribe();
        reject(error);
      };

      const unsubscribe = this.transport.subscribe((bytes) => {
        try {
          const frame = decodeIncomingPresetSyncFrame(bytes);
          if (!frame) {
            return;
          }
          if (frame.transactionId !== transaction) {
            return;
          }
          armTimeout();
          if (frame.message === MessageType.Nack) {
            fail(describeNack(frame));
            return;
          }
          if (frame.message === (wide?MessageType.AdvancedReadBegin:MessageType.ReadBegin)) {
            const begin = decodeReadBeginPayload(frame.payload,wide);
            if (begin.objectType !== objectType || begin.handle !== handle) {
              throw new Error("Unexpected object in HexBoard read response");
            }
            expectedTransferId = begin.transferId;
            expectedLength = begin.rawByteLength;
            expectedCrc32 = begin.objectCrc32;
            receivedBytes = 0;
            expectedChunkIndex = 0;
            output = new Uint8Array(expectedLength);
            onProgress?.({ direction: "download", objectType, transferredBytes: 0, totalBytes: expectedLength });
            void this.transport.send(encodeAckFrame(transaction, wide?MessageType.AdvancedReadBegin:MessageType.ReadBegin)).catch(fail);
            return;
          }
          if (frame.message === MessageType.DataChunk) {
            if (expectedTransferId === null) {
              throw new Error("Received data chunk before read begin");
            }
            const chunk = decodeDataChunkPayload(frame.payload);
            if (chunk.transferId !== expectedTransferId) {
              throw new Error("Unexpected transfer id in read chunk");
            }
            if (chunk.chunkIndex !== expectedChunkIndex || chunk.rawOffset !== receivedBytes) {
              throw new Error("Unexpected chunk order in HexBoard read response");
            }
            output.set(chunk.rawData, chunk.rawOffset);
            receivedBytes += chunk.rawLength;
            expectedChunkIndex += 1;
            onProgress?.({ direction: "download", objectType, transferredBytes: receivedBytes, totalBytes: expectedLength });
            void this.transport.send(encodeAckFrame(transaction, MessageType.DataChunk, expectedChunkIndex)).catch(fail);
            return;
          }
          if (frame.message === MessageType.TransferEnd) {
            const end = decodeTransferEndPayload(frame.payload);
            if (expectedTransferId === null || end.transferId !== expectedTransferId) {
              throw new Error("Unexpected transfer end");
            }
            if (end.finalChunkCount !== expectedChunkIndex) {
              throw new Error("Unexpected final chunk count in HexBoard read response");
            }
            if (receivedBytes !== expectedLength) {
              throw new Error("Incomplete object read from HexBoard");
            }
            if ((crc32(output) >>> 0) !== (expectedCrc32 >>> 0)) {
              throw new Error("HexBoard object read failed its CRC check");
            }
            void this.transport.send(encodeAckFrame(transaction, MessageType.TransferEnd, expectedChunkIndex))
              .then(() => finish(output))
              .catch(fail);
          }
        } catch (error) {
          fail(error);
        }
      });

      const frame = encodeDefaultPresetSyncFrame(
        wide?MessageType.AdvancedReadRequest:MessageType.ReadRequest,
        transaction,
        wide?[objectType,...encodeU21(handle),0]:encodeReadRequestPayload(objectType, handle)
      );
      void this.transport.send(frame).catch(fail);
    });
  }

  private nextTransaction(): number {
    const current = this.transactionId;
    this.transactionId = this.transactionId >= 0x3fff ? 1 : this.transactionId + 1;
    return current;
  }

  private nextTransfer(): number {
    const current = this.transferId;
    this.transferId = this.transferId >= 0x3fff ? 1 : this.transferId + 1;
    return current;
  }

  private isGeometryObjectType(objectType: number): boolean {
    return objectType === ObjectType.UserTuning
      || objectType === ObjectType.UserLayout
      || objectType === ObjectType.UserScale
      || objectType === ObjectType.ScaleColorMap
      || objectType === ObjectType.ExplicitButtonMap;
  }
}
