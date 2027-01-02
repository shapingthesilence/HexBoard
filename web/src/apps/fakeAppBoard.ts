import { MockMidiTransport } from "../midi/mockTransport.ts";
import {
  ErrorCode, MessageType, NEW_OBJECT_HANDLE, ObjectType, crc32, decodeDataChunkPayload, decodePresetSyncFrame, decodeU14, decodeWriteBeginPayload,
  encodeAckFrame, encodeDataChunkPayload, encodeDefaultPresetSyncFrame, encodeNackPayload, encodeTransferEndPayload, encodeWriteBeginPayload,
  type WriteBeginPayload
} from "../protocol/index.ts";
import { APP_IDENTITY_BYTES, readAppFile, readAppIdentity } from "./appFile.ts";

/** A whole app file with valid sizes and checksums. */
export function makeAppFile({ name = "Test", id = 1, version = 1, minor = 1, bytes = 400, zero = 64, synth = false } = {}): Uint8Array {
  const image = new Uint8Array(bytes).fill(0x5a), data = new DataView(image.buffer);
  image.fill(0, 0, 140);
  [0x50414248, minor << 16, 140, bytes, zero, 0x20000100].forEach((value, index) => data.setUint32(index * 4, value, true));
  image.fill(id, 32, 48);
  image.set(new TextEncoder().encode(name), 48);
  [version, 0x200001c9, 0x200001dd].forEach((value, index) => data.setUint32(80 + index * 4, value, true));
  if (synth) data.setUint32(108, 0x20000200, true);
  data.setUint32(24, crc32(image.slice(140)), true);
  data.setUint32(28, crc32(image.slice(0, 140)), true);
  return image;
}

/** A Classic board that lists, installs and deletes apps, for tests. */
export class FakeAppBoard extends MockMidiTransport {
  supported = true;
  busy = false;
  interfaceMinor = 1;
  installLimit = 16;
  memoryBytes = 81920;
  delay = 0;
  builtIn = [makeAppFile({ name: "Echo", id: 9, bytes: 3176 })];
  installed: Uint8Array[] = [];
  /** Return true to lose this message, as when the cable is pulled. */
  lose: (message: number, chunk: number) => boolean = () => false;
  refuse: { message: number; errorCode: number } | undefined;
  private writing?: { begin: WriteBeginPayload; body: Uint8Array };
  private reading?: Uint8Array;

  /** Power returns: unfinished transfers are gone and saved apps remain. */
  restart(): void { this.writing = undefined; this.reading = undefined; this.lose = () => false; }

  private catalog(): Uint8Array {
    const files = [...this.builtIn, ...this.installed], body = new Uint8Array(12 + files.length * (4 + APP_IDENTITY_BYTES)), data = new DataView(body.buffer);
    data.setUint16(2, this.interfaceMinor, true);
    data.setUint32(4, this.memoryBytes, true);
    data.setUint16(8, this.installLimit, true);
    files.forEach((file, index) => {
      const at = 12 + index * (4 + APP_IDENTITY_BYTES), builtIn = index < this.builtIn.length;
      data.setUint16(at, index, true);
      data.setUint16(at + 2, (builtIn ? 1 : 0) | (builtIn || readAppIdentity(file).interfaceMinor === this.interfaceMinor ? 2 : 0)
        | (new DataView(file.buffer, file.byteOffset).getUint32(108, true) ? 4 : 0), true);
      body.set(file.slice(0, APP_IDENTITY_BYTES), at + 4);
    });
    return body;
  }

  private commit(): number {
    const { begin, body } = this.writing!;
    this.writing = undefined;
    if (crc32(body) !== begin.objectCrc32) return ErrorCode.BadCrc;
    let id: string;
    try { id = readAppFile(body).objectIdHex; } catch { return ErrorCode.ValidationFailed; }
    if (readAppIdentity(body).interfaceMinor !== this.interfaceMinor) return ErrorCode.SchemaMismatch;
    const has = (file: Uint8Array) => readAppIdentity(file).objectIdHex === id;
    if (this.builtIn.some(has)) return ErrorCode.WriteProtected;
    const at = this.installed.findIndex(has);
    if (at < 0 && this.installed.length >= this.installLimit) return ErrorCode.StorageFull;
    this.installed.splice(at < 0 ? this.installed.length : at, 1, body);
    return 0;
  }

  override async send(bytes: ArrayLike<number>): Promise<void> {
    await super.send(bytes);
    const { message, transactionId, payload } = decodePresetSyncFrame(bytes);
    if (this.lose(message, message === MessageType.DataChunk ? decodeDataChunkPayload(payload).chunkIndex : 0)) return;
    const reply = (frame: number[]) => { setTimeout(() => this.emit(frame), this.delay); };
    const nack = (code: number) => reply(encodeDefaultPresetSyncFrame(MessageType.Nack, transactionId, encodeNackPayload({ message, errorCode: code, expectedChunkIndex: 0, detail: 0 })));
    const answer = (code: number) => code ? nack(code) : reply(encodeAckFrame(transactionId, message));
    const sendFrame = (type: number, body: number[]) => reply(encodeDefaultPresetSyncFrame(type, transactionId, body));
    if (message === MessageType.Ack) {
      if (!this.reading) return;
      const next = payload[0] === MessageType.ReadBegin ? 0 : (payload[3] << 7) | payload[4], chunks = Math.ceil(this.reading.length / 64);
      if (payload[0] === MessageType.TransferEnd) this.reading = undefined;
      else if (next >= chunks) sendFrame(MessageType.TransferEnd, encodeTransferEndPayload(1, chunks));
      else sendFrame(MessageType.DataChunk, encodeDataChunkPayload({ transferId: 1, chunkIndex: next, rawOffset: next * 64, rawData: this.reading.slice(next * 64, next * 64 + 64) }));
      return;
    }
    if (this.busy) return nack(ErrorCode.Busy);
    if (this.refuse?.message === message) { this.writing = undefined; return nack(this.refuse.errorCode); }
    switch (message) {
      case MessageType.ReadRequest:
        if (!this.supported || payload[0] !== ObjectType.App) return nack(ErrorCode.BadObjectType);
        if (this.reading || this.writing) return nack(ErrorCode.Busy);
        this.reading = this.catalog();
        return sendFrame(MessageType.ReadBegin, encodeWriteBeginPayload({ objectType: ObjectType.App, handle: NEW_OBJECT_HANDLE, transferId: 1, schemaMajor: 1, schemaMinor: 0,
          rawByteLength: this.reading.length, objectCrc32: crc32(this.reading), rawChunkSize: 64, writeFlags: 0 }));
      case MessageType.WriteBegin: {
        const begin = decodeWriteBeginPayload(payload);
        if (begin.schemaMajor !== 1) return nack(ErrorCode.SchemaMismatch);
        this.writing = { begin, body: new Uint8Array(begin.rawByteLength) };
        return answer(0);
      }
      case MessageType.DataChunk: {
        if (!this.writing) return nack(ErrorCode.UnexpectedChunk);
        const chunk = decodeDataChunkPayload(payload);
        this.writing.body.set(chunk.rawData, chunk.rawOffset);
        return reply(encodeAckFrame(transactionId, message, chunk.chunkIndex + 1));
      }
      case MessageType.TransferEnd: return answer(0);
      case MessageType.WriteCommit: return answer(this.commit());
      case MessageType.TransferAbort: { const active = this.writing; this.writing = undefined; return answer(active ? 0 : ErrorCode.UnexpectedChunk); }
      case MessageType.DeleteRequest: {
        const index = decodeU14(payload, 1) - this.builtIn.length;
        if (index < 0) return nack(ErrorCode.WriteProtected);
        if (!this.installed[index]) return nack(ErrorCode.ObjectMissing);
        this.installed.splice(index, 1);
        return answer(0);
      }
      default: return nack(ErrorCode.UnknownMessage);
    }
  }
}
