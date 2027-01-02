import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ErrorCode, MessageType, decodePresetSyncFrame } from "../protocol/index.ts";
import { readAppFile } from "./appFile.ts";
import { BoardAppsClient, appErrorText, appProblem, installProblem, type BoardApps } from "./boardApps.ts";
import { AppList, AppsView, InstallDialog } from "./AppsView.tsx";
import { FakeAppBoard, makeAppFile } from "./fakeAppBoard.ts";

// apps/tests/hang, as scripts/build_app.py writes it.
const built = Uint8Array.from(atob("SEJBUAAAAQCMAAAA0AAAAAgAAAAAAQAgr2nsYJ7XznpIQnRlc3QEAAAAAAAAAAAAVGVzdCBoYW5nAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAjQEAIK0BACAAAAAAAAAAAAAAAACpAQAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAESxC1GGDDaZhHA0sYYAAgEL3ARtQBACDQAQAg/ucAAAVLELUbaMAaBEuYQgPZBEsbaFtqmEcQvdABACA/DQMA1AEAIA=="), character => character.charCodeAt(0));
const messages = (board: FakeAppBoard) => board.sentMessages.map(bytes => decodePresetSyncFrame(bytes).message);
const list = async (board: FakeAppBoard): Promise<BoardApps> => (await new BoardAppsClient(board).list())!;
const names = (board: FakeAppBoard) => board.installed.map(file => `${readAppFile(file).name} ${readAppFile(file).version}`);
const install = (board: FakeAppBoard, file: Uint8Array, options = {}) => new BoardAppsClient(board).install(file, readAppFile(file), options);
afterEach(() => vi.useRealTimers());

describe("app files", () => {
  it("reads a file from the app builder", () => {
    expect(readAppFile(built)).toMatchObject({ name: "Test hang", version: 1, interfaceMajor: 0, interfaceMinor: 1, imageBytes: 208, memoryBytes: 216,
      objectIdHex: "48427465737404000000000000000000" });
  });
  it("refuses other files, and any damaged byte or shortened file", () => {
    expect(() => readAppFile(new TextEncoder().encode("HXS1 a sound"))).toThrow("not a HexBoard app");
    for (let at = 0; at < built.length; at += 1) {
      const damaged = built.slice(); damaged[at] ^= 0x10;
      expect(() => readAppFile(damaged)).toThrow();
      expect(() => readAppFile(built.slice(0, at))).toThrow();
    }
  });
});

describe("apps on the board", () => {
  it("installs, updates in place and deletes", async () => {
    const board = new FakeAppBoard(), progress: number[] = [];
    await install(board, makeAppFile({ name: "Snake", id: 1 }), { progress: (value: number) => progress.push(value) });
    await install(board, makeAppFile({ name: "Maze", id: 2 }));
    expect(progress.at(-1)).toBe(1);
    const after = await install(board, makeAppFile({ name: "Snake", id: 1, version: 2, bytes: 800 }));
    expect(after.apps.map(app => [app.name, app.version, app.builtIn])).toEqual([["Echo", 1, true], ["Snake", 2, false], ["Maze", 1, false]]);
    expect((await new BoardAppsClient(board).remove(after.apps[1])).apps.map(app => app.name)).toEqual(["Echo", "Maze"]);
  });
  it("deletes the chosen app even when its place in the list moved", async () => {
    const board = new FakeAppBoard();
    board.installed = [makeAppFile({ name: "Snake", id: 1 }), makeAppFile({ name: "Maze", id: 2 })];
    const maze = (await list(board)).apps[2];
    board.installed.shift();
    await new BoardAppsClient(board).remove(maze);
    expect(names(board)).toEqual([]);
  });
  it("tells firmware without apps from a busy board", async () => {
    const board = new FakeAppBoard(); board.supported = false;
    expect(await new BoardAppsClient(board).list()).toBeUndefined();
    board.busy = true;
    await expect(new BoardAppsClient(board).list(2, 1)).rejects.toThrow("Busy");
  });
  it("waits for a read that an earlier page left running", async () => {
    const client = new BoardAppsClient(new FakeAppBoard()), first = client.list();
    expect((await client.list(5, 20))?.apps).toHaveLength(1);
    await first;
  });
  it("cancels by aborting the transfer and keeps the earlier version", async () => {
    const board = new FakeAppBoard(); board.installed = [makeAppFile({ id: 1 })];
    let sent = 0;
    await expect(install(board, makeAppFile({ id: 1, version: 2 }), { progress: () => { sent += 1; }, cancelled: () => sent > 2 })).rejects.toThrow();
    expect(messages(board)).toContain(MessageType.TransferAbort);
    expect(messages(board)).not.toContain(MessageType.WriteCommit);
    expect(names(board)).toEqual(["Test 1"]);
  });
  it("trusts the board's list when the answer to saving is lost", async () => {
    vi.useFakeTimers();
    const board = new FakeAppBoard(), emit = board.emit.bind(board);
    board.emit = bytes => { const frame = decodePresetSyncFrame(bytes); if (frame.message !== MessageType.Ack || frame.payload[0] !== MessageType.WriteCommit) emit(bytes); };
    const result = install(board, makeAppFile({ name: "Snake" }));
    await vi.advanceTimersByTimeAsync(60000);
    expect((await result).apps.map(app => app.name)).toEqual(["Echo", "Snake"]);
  });
  it("reports a lost connection without claiming success", async () => {
    vi.useFakeTimers();
    const board = new FakeAppBoard(); board.installed = [makeAppFile({ id: 1 })];
    let gone = false;
    board.lose = (message, chunk) => (gone ||= message === MessageType.DataChunk && chunk === 2);
    const result = install(board, makeAppFile({ id: 1, version: 2 })).then(() => "", appErrorText);
    await vi.advanceTimersByTimeAsync(60000);
    expect(await result).toMatch("stopped answering");
    board.restart();
    const back = list(board); await vi.advanceTimersByTimeAsync(100);
    expect((await back).apps.map(app => app.version)).toEqual([1, 1]);
  });
  it("explains refusals", async () => {
    const board = new FakeAppBoard(), file = makeAppFile();
    for (const [errorCode, text] of [[ErrorCode.StorageFull, "free storage"], [ErrorCode.ValidationFailed, "Nothing was changed"], [ErrorCode.Busy, "1.5 seconds"]] as const) {
      board.refuse = { message: MessageType.WriteCommit, errorCode };
      expect(await install(board, file).then(() => "", appErrorText)).toContain(text);
    }
  });
  it("explains what a board cannot take before sending", async () => {
    const board = new FakeAppBoard(); board.installLimit = 1; board.installed = [makeAppFile({ id: 1 })];
    const apps = await list(board), why = (file: Uint8Array) => installProblem(readAppFile(file), apps);
    expect(why(makeAppFile({ id: 1, version: 2 }))).toBeUndefined();
    expect(why(makeAppFile({ id: 2 }))).toContain("the most it can hold");
    expect(why(makeAppFile({ id: 1, minor: 0 }))).toContain("made for older firmware");
    expect(why(makeAppFile({ id: 1, minor: 2 }))).toContain("needs newer firmware");
    expect(why(makeAppFile({ id: 1, zero: 90000 }))).toContain("needs 88 KB of memory. Your HexBoard has 80 KB");
    expect(why(makeAppFile({ id: 9, name: "Echo" }))).toContain("built into");
    expect(why(makeAppFile({ id: 9, name: "Mine" }))).toContain("object_id");
  });
});

describe("Apps page", () => {
  it("shows apps a firmware update left behind, with a way out", async () => {
    const board = new FakeAppBoard(); board.installed = [makeAppFile({ name: "Snake", id: 1 })]; board.interfaceMinor = 2;
    const apps = await list(board), html = renderToStaticMarkup(<AppList board={apps} onDelete={() => {}} />);
    expect(html).toContain("Cannot run on this firmware. Install a newer version");
    expect(html).toContain("Delete Snake");
    expect(html).not.toContain("Delete Echo");
  });
  it("says which apps are instruments", async () => {
    const board = new FakeAppBoard(); board.installed = [makeAppFile({ name: "Strings", id: 1, synth: true })];
    const html = renderToStaticMarkup(<AppList board={await list(board)} onDelete={() => {}} />);
    expect(html.match(/Synth app/g)).toHaveLength(1);
    expect(html).toContain("Installed · Synth app · Version 1");
  });
  it("calls an unreadable app damaged and lets a good copy replace it", async () => {
    const board = new FakeAppBoard(); board.installed = [makeAppFile({ name: "Unknown app", id: 1 }).fill(0, 0, 32)];
    const apps = await list(board);
    expect(appProblem(apps.apps[1], apps)).toContain("damaged");
    apps.installLimit = 1;
    expect(installProblem(readAppFile(makeAppFile({ name: "Snake", id: 1 })), apps)).toBeUndefined();
  });
  it("marks an installed copy of an app that is now built in", async () => {
    const board = new FakeAppBoard(); board.installed = [makeAppFile({ name: "Echo", id: 9 })];
    const apps = await list(board);
    expect(apps.apps.map(app => appProblem(app, apps) ?? "")).toEqual(["", expect.stringContaining("now built into")]);
  });
  it("does not call unavailable storage an empty list", async () => {
    const board = new FakeAppBoard(); board.installLimit = 0;
    const html = renderToStaticMarkup(<AppList board={await list(board)} onDelete={() => {}} />);
    expect(html).toContain("storage is not available"); expect(html).not.toContain("No apps installed");
  });
  it("offers to install the same file again, for an app damaged in flash", async () => {
    const board = new FakeAppBoard(), bytes = makeAppFile({ name: "Snake", id: 1 }); board.installed = [bytes];
    const html = renderToStaticMarkup(<InstallDialog chosen={{ fileName: "snake.hbapp", bytes, app: readAppFile(bytes) }} board={await list(board)}
      error="" onInstall={() => {}} onCancelSending={() => {}} onClose={() => {}} />);
    expect(html).toContain("already has this exact app"); expect(html).toContain("Install again");
  });
  it("warns before installing, and offers nothing when the file cannot run", async () => {
    const apps = await list(new FakeAppBoard());
    const show = (bytes: Uint8Array, sending?: number) => renderToStaticMarkup(<InstallDialog chosen={{ fileName: "snake.hbapp", bytes, app: readAppFile(bytes) }} board={apps} sending={sending}
      error="" onInstall={() => {}} onCancelSending={() => {}} onClose={() => {}} />);
    const good = show(makeAppFile({ name: "Snake", id: 1 }));
    expect(good).toContain("snake.hbapp"); expect(good).toContain("full control of your HexBoard"); expect(good).toContain("Install app");
    expect(show(makeAppFile({ name: "Snake", id: 1, minor: 2 }))).not.toContain("Install app");
    expect(show(makeAppFile({ name: "Snake", id: 1 }), 0.5)).toContain("50%");
  });
  it("asks for a board when none is connected", () => {
    const html = renderToStaticMarkup(<AppsView transport={new FakeAppBoard()} connected={false} />);
    expect(html).toContain("Connect your HexBoard"); expect(html).not.toContain("Install app");
  });
});
