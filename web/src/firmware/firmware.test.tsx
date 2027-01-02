import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MockMidiTransport } from "../midi/mockTransport.ts";
import { PresetSyncClient } from "../midi/presetSyncClient.ts";
import { ErrorCode, MessageType, decodePresetSyncFrame, encodeDefaultPresetSyncFrame } from "../protocol/index.ts";
import { DeviceConnect, type DeviceConnection } from "../views/DeviceConnect.tsx";
import { FirmwareChanges, guidePhase, type FirmwareUpdate } from "./FirmwareUpdate.tsx";
import { beforeSync, changesSince, isOlderFirmware, isPostponed, parseRelease, postpone, readableNotes, shownVersion, updateFile, updateKeeps, versionForSettings } from "./release.ts";

const answer = {
  tag_name: "v1.0.6",
  body: "December 23.\n\n## Installing\n\n1. Copy the\n   file.\n\n## SkyBow\n\n- **Pan** moves each\n  string.\n- Solo\n",
  assets: [
    { name: "notes.txt", browser_download_url: "https://github.com/shapingthesilence/HexBoard_Advanced/releases/download/v1.0.6/notes.txt", size: 9 },
    { name: "HexBoard-Advanced-1.0.6.uf2", browser_download_url: "https://github.com/shapingthesilence/HexBoard_Advanced/releases/download/v1.0.6/HexBoard-Advanced-1.0.6.uf2", size: 3338752 }
  ]
};

const original = {
  tag_name: "v2.0.0",
  body: "# HexBoard 2.0\n\nIt is here.\n\n## Read This Before Installing\n\nTwo files.\n\n## The Synth\n\nNew.\n\n## How to Update\n\n1. Plug in.\n\n### Backup\n\nHold it.\n",
  assets: ["HexBoard_Factory", "HexBoard_Sequencer_Factory", "HexBoard_Sequencer_Update", "HexBoard_Update"].map((name, index) => ({
    name: `${name}.uf2`, browser_download_url: `https://github.com/shapingthesilence/HexBoard/releases/download/v2.0.0/${name}.uf2`, size: index + 1
  }))
};

describe("newest firmware release", () => {
  it("finds the firmware file and the change log", () => {
    expect(parseRelease("advanced", answer)).toEqual({
      board: "advanced", version: "1.0.6", files: [{ name: "HexBoard-Advanced-1.0.6.uf2", url: answer.assets[1].browser_download_url, bytes: 3338752 }],
      notes: "December 23.\n\n## SkyBow\n\n- **Pan** moves each string.\n- Solo"
    });
  });
  it("offers nothing it does not recognize", () => {
    for (const odd of [null, {}, { ...answer, tag_name: "nightly" }, { ...answer, assets: [] },
      { ...answer, assets: [{ name: "a.uf2", browser_download_url: "https://example.com/a.uf2" }] }]) expect(parseRelease("advanced", odd)).toBeNull();
    expect(parseRelease("hexboard", answer)).toBeNull();
  });
  it("joins wrapped lines without joining headings, lists or paragraphs", () => {
    expect(readableNotes("# A\nb\nc\n\nd\n- e\n- f")).toBe("# A\nb c\n\nd\n- e\n- f");
  });
});

describe("what is new since the board's version", () => {
  const listed = (...tags: string[]) => tags.map(tag_name => ({ tag_name, body: `Notes for ${tag_name}.\n\n## Installing\n\nSteps.` }));
  const versions = (firmware: string | null, release: ReturnType<typeof parseRelease>, answer: unknown) => changesSince(firmware, release!, answer).map(change => change.version);
  const newest = parseRelease("advanced", { ...answer, tag_name: "v1.0.10" });
  const all = listed("v1.0.9", "v1.0.10", "v1.0.7", "v1.0.6", "nightly", "v1.0.5", "v1.0.4", "v1.1.0");

  it("has every change log in between, newest first", () => {
    expect(versions("1.0.6", newest, all)).toEqual(["1.0.10", "1.0.9", "1.0.7"]);
    expect(versions("1.0.9", newest, all)).toEqual(["1.0.10"]);
    expect(changesSince("1.0.7", newest!, all)[1]).toEqual({ version: "1.0.9", notes: "Notes for v1.0.9." });
  });
  it("marks the one a board that cannot say may already have", () => {
    const changes = changesSince(null, newest!, all);
    expect(changes.map(change => [change.version, Boolean(change.uncertain)])).toEqual([["1.0.10", false], ["1.0.9", false], ["1.0.7", false], ["1.0.6", false], ["1.0.5", true]]);
    const page = renderToStaticMarkup(<FirmwareChanges changes={changes} />);
    expect(page).toContain("in 5 versions");
    expect(page).toContain("your board may already have this");
  });
  it("follows the original through its betas", () => {
    const releases = listed("v2.0.0", "v2.0.0-beta.4", "v2.0.0-beta.3", "v2.0.0-beta.2", "v1.3.0", "1.2.0", "v1.0.2-alpha");
    expect(versions("2.0.0-beta.3", parseRelease("hexboard", original), releases)).toEqual(["2.0.0", "2.0.0-beta.4"]);
    expect(versions(beforeSync, parseRelease("hexboard", original), releases)).toEqual(["2.0.0", "2.0.0-beta.4", "2.0.0-beta.3", "2.0.0-beta.2"]);
  });
  it("still has the newest one's without GitHub's list, and skips unpublished ones", () => {
    expect(versions("1.0.5", newest, null)).toEqual(["1.0.10"]);
    expect(versions("1.0.5", newest, { message: "rate limited" })).toEqual(["1.0.10"]);
    expect(versions("1.0.7", newest, [{ ...all[0], prerelease: true }])).toEqual(["1.0.10"]);
  });
  it("drops a title that only repeats the version", () => {
    const titled = parseRelease("advanced", { ...answer, body: "# HexBoard Advanced 1.0.6\n\nDecember 23." });
    expect(changesSince("1.0.5", titled!, null)[0].notes).toBe("December 23.");
  });
});

describe("the original HexBoard", () => {
  const release = parseRelease("hexboard", original)!;
  it("knows each release by its settings version", () => {
    expect([23, 26, 29, 37, 38].map(versionForSettings)).toEqual(["2.0.0-beta.2", "2.0.0-beta.3", "2.0.0-beta.4", "2.0.0", undefined]);
    expect(shownVersion("2.0.0-beta.4")).toBe("2.0.0 beta 4");
    expect(shownVersion("2.1.0+sequencer")).toBe("2.1.0");
  });
  it("offers 2.0.0 to the betas only, and later releases to 2.0.0", () => {
    expect(isOlderFirmware("2.0.0-beta.4", "2.0.0")).toBe(true);
    expect(isOlderFirmware("2.0.0-beta.3", "2.0.0-beta.4")).toBe(true);
    expect(isOlderFirmware("2.0.0", "2.0.0")).toBe(false);
    expect(isOlderFirmware("2.0.0", "2.1.0")).toBe(true);
    expect(isOlderFirmware("2.1.0+sequencer", "2.1.0")).toBe(false);
  });
  it("gives the erasing file only to boards whose library cannot be kept", () => {
    const file = (firmware: string) => [updateKeeps("hexboard", firmware), updateFile(release, firmware)?.name];
    expect(file(beforeSync)).toEqual(["nothing", "HexBoard_Factory.uf2"]);
    expect(file("2.0.0-beta.3")).toEqual(["nothing", "HexBoard_Factory.uf2"]);
    expect(file("2.0.0-beta.4")).toEqual(["library", "HexBoard_Update.uf2"]);
    expect(file("2.0.0")).toEqual(["everything", "HexBoard_Update.uf2"]);
    expect(file("2.0.0+sequencer")).toEqual(["everything", "HexBoard_Sequencer_Update.uf2"]);
    expect(updateFile(release, beforeSync, true)?.name).toBe("HexBoard_Sequencer_Factory.uf2");
    expect(updateFile({ ...release, files: release.files.slice(0, 1) }, "2.0.0")).toBeUndefined();
  });
  it("gives every board the same file once the Sequencer has none of its own", () => {
    const single = { ...release, version: "2.1.0", files: release.files.filter(file => !file.name.includes("Sequencer")) };
    for (const firmware of ["2.0.0", "2.0.0+sequencer"]) expect(updateFile(single, firmware)?.name).toBe("HexBoard_Update.uf2");
    expect(updateFile(single, beforeSync, true)).toBe(updateFile(single, beforeSync, false));
  });
  it("leaves the release's own steps out of what is new", () => {
    expect(release.notes).toBe("# HexBoard 2.0\n\nIt is here.\n\n## The Synth\n\nNew.");
  });
  it("waits for a board it cannot see to leave and come back", () => {
    const seen = { connected: false, onUsb: true, left: false, firmware: undefined, unseen: true };
    expect(guidePhase(seen, "2.0.0")).toBe("prepare");
    expect(guidePhase({ ...seen, onUsb: false, left: true }, "2.0.0")).toBe("copy");
    expect(guidePhase({ ...seen, left: true }, "2.0.0")).toBe("returning");
    expect(guidePhase({ ...seen, connected: true, left: true, firmware: "2.0.0" }, "2.0.0")).toBe("done");
  });
});

describe("which boards to offer it to", () => {
  it("compares numbers, not text", () => {
    expect(isOlderFirmware("1.0.9", "1.0.10")).toBe(true);
    expect(isOlderFirmware("1.0.6", "1.0.6")).toBe(false);
    expect(isOlderFirmware("1.1.0", "1.0.6")).toBe(false);
  });
  it("covers firmware that cannot say, and leaves unknown and modified boards alone", () => {
    expect(isOlderFirmware(null, "1.0.6")).toBe(true);
    expect(isOlderFirmware(null, "1.0.5")).toBe(false);
    expect(isOlderFirmware(undefined, "1.0.6")).toBe(false);
    expect(isOlderFirmware("1.0.5-jane", "1.0.6")).toBe(false);
  });
  it("rests for a week, or until the next release", () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) } as unknown as Storage;
    expect(isPostponed(storage, "firmware", "1.0.6", 0)).toBe(false);
    postpone(storage, "firmware", "1.0.6", 0);
    expect(isPostponed(storage, "firmware", "1.0.6", 6 * 86_400_000)).toBe(true);
    expect(isPostponed(storage, "firmware", "1.0.6", 7 * 86_400_000)).toBe(false);
    expect(isPostponed(storage, "firmware", "1.0.7", 0)).toBe(false);
    expect(isPostponed(storage, "hexboard-firmware", "1.0.6", 0)).toBe(false);
  });
});

describe("asking the board", () => {
  async function ask(reply: (transaction: number) => number[]) {
    const transport = new MockMidiTransport();
    const version = new PresetSyncClient(transport).readFirmwareVersion(50);
    const sent = decodePresetSyncFrame(transport.sentMessages[0]);
    expect(sent.message).toBe(MessageType.FirmwareVersionRequest);
    expect(sent.payload).toHaveLength(0);
    transport.emit(reply(sent.transactionId));
    return version;
  }
  const nack = (code: number) => (transaction: number) => encodeDefaultPresetSyncFrame(MessageType.Nack, transaction, [MessageType.FirmwareVersionRequest, code, 0, 0, 0, 0]);

  it("reads the version", async () => {
    await expect(ask(transaction => encodeDefaultPresetSyncFrame(MessageType.FirmwareVersionResponse, transaction, [...new TextEncoder().encode("1.0.6")]))).resolves.toBe("1.0.6");
  });
  it("tells firmware that cannot say from a busy board", async () => {
    await expect(ask(nack(ErrorCode.UnknownMessage))).resolves.toBeNull();
    await expect(ask(nack(ErrorCode.Busy))).rejects.toThrow("Busy");
  });
});

describe("the update guide", () => {
  const seen = { connected: true, onUsb: true, left: false, firmware: null as string | null | undefined };
  it("follows the board away and back", () => {
    expect(guidePhase(seen, "1.0.6")).toBe("prepare");
    expect(guidePhase({ ...seen, connected: false, onUsb: false, left: true }, "1.0.6")).toBe("copy");
    expect(guidePhase({ ...seen, connected: false, left: true }, "1.0.6")).toBe("returning");
    expect(guidePhase({ ...seen, left: true, firmware: "1.0.6" }, "1.0.6")).toBe("done");
  });
  it("never calls an update done without the board's word", () => {
    expect(guidePhase({ ...seen, left: true, firmware: undefined }, "1.0.6")).toBe("returning");
    expect(guidePhase({ ...seen, left: true }, "1.0.6")).toBe("unchanged");
  });
  it("shows the offer beside the board's name until it is put off", () => {
    const idle = async () => {};
    const connection: DeviceConnection = {
      connectionLabel: "HexBoard: HexBoard Advanced", status: "Connected", busy: false, hasConnected: true, devices: [], selectedDeviceKey: "a",
      connected: true, onUsb: true, noneFound: false, board: "advanced", firmware: null, soundSet: null, selectDevice: () => {}, connect: idle, findAgain: idle, reconnect: idle, connectTo: idle
    };
    const update: FirmwareUpdate = { offer: parseRelease("advanced", answer), installing: null, prompting: true, unseen: false, open: () => {}, close: () => {}, later: () => {} };
    expect(renderToStaticMarkup(<DeviceConnect connection={connection} update={update} />)).toContain("Your board has an earlier version.");
    const later = renderToStaticMarkup(<DeviceConnect connection={connection} update={{ ...update, prompting: false }} />);
    expect(later).not.toContain("An update is ready");
    expect(later).toContain("data-update");
    const warned = renderToStaticMarkup(<DeviceConnect connection={{ ...connection, board: "hexboard", firmware: "2.0.0-beta.3" }} update={{ ...update, offer: parseRelease("hexboard", original) }} />);
    expect(warned).toContain("Your board has 2.0.0 beta 3.");
    expect(warned).toContain("clears the sounds and settings");
    const unseen = renderToStaticMarkup(<DeviceConnect connection={{ ...connection, connected: false, connectionLabel: "Not connected" }} update={{ ...update, offer: null, prompting: false, unseen: true }} />);
    expect(unseen).toContain("Is it an original HexBoard?");
  });
});
