import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MidiTransport } from "../../midi/types.ts";
import { MessageType, decodePresetSyncFrame, encodeDefaultPresetSyncFrame } from "../../protocol/index.ts";
import { ProfileRow } from "./ProfilesView.tsx";
import { ProfilesClient, decodeProfile, decodeProfileStatus, profileNameError } from "./protocol.ts";

const text = (s: string) => [s.length, ...Array.from(s, c => c.charCodeAt(0))];
const body = (index: number, name: string) => [index, 1, ...text(name), ...text("Warm Pad"), ...text("31 EDO"), ...text("Bosanquet"), ...text("Major")];
function board(answer: (payload: number[]) => { payload: number[] } | { nack: number }) {
  let listener: (bytes: number[]) => void = () => {};
  const asked: number[][] = [];
  const transport = { label: "test", subscribe: (f: typeof listener) => { listener = f; return () => {}; }, send: async (bytes: ArrayLike<number>) => {
    const frame = decodePresetSyncFrame(Array.from(bytes)), payload = Array.from(frame.payload);
    expect(frame.message).toBe(0x5c); asked.push(payload);
    const reply = answer(payload);
    listener(Array.from("nack" in reply ? encodeDefaultPresetSyncFrame(MessageType.Nack, frame.transactionId, [0x5c, reply.nack, 0, 0, 0, 0])
      : encodeDefaultPresetSyncFrame(MessageType.ProfileResponse, frame.transactionId, reply.payload)));
  } } as unknown as MidiTransport;
  return { client: new ProfilesClient(transport), asked };
}

describe("profiles", () => {
  it("reads the status and a profile, and refuses a damaged one", () => {
    expect(decodeProfileStatus([0, 8, 3, 0, 0, 1, 2])).toEqual({ count: 8, current: 3, revision: 130 });
    const reply = [1, ...body(2, "Set closer")];
    expect(decodeProfile(reply)).toEqual({ index: 2, used: true, name: "Set closer", sound: "Warm Pad", tuning: "31 EDO", layout: "Bosanquet", scale: "Major" });
    expect(decodeProfile([1, 0, 0, 0, 0, 0, 0, 0]).used).toBe(false);
    expect(() => decodeProfile(reply.slice(0, -1))).toThrow(); expect(() => decodeProfile([...reply, 0])).toThrow();
  });
  it("lists and renames on the board", async () => {
    const { client, asked } = board(p => ({ payload: [p[0], ...body(p[1], p[0] === 2 ? String.fromCharCode(...p.slice(3)) : `P${p[1]}`)] }));
    expect((await client.all(3)).map(p => p.name)).toEqual(["P0", "P1", "P2"]);
    expect((await client.rename(1, "Solo")).name).toBe("Solo");
    expect(asked[3]).toEqual([2, 1, 4, 83, 111, 108, 111]);
    await expect(client.rename(1, "This name is too long")).rejects.toThrow(/16/);
    expect(asked).toHaveLength(4);
  });
  it("says when the firmware has none", async () => {
    await expect(board(() => ({ nack: 2 })).client.status()).rejects.toThrow(/Update it/);
  });
  it("takes the names the board takes", () => {
    for (const good of ["A", "Set 1: solo", "Sixteen letters!"]) expect(profileNameError(good)).toBe("");
    for (const bad of ["", " A", "A ", "Seventeen letters", "Caf\u00e9"]) expect(profileNameError(bad)).not.toBe("");
  });
  it("marks the last used profile and offers a new name only for a saved one", () => {
    const profile = decodeProfile([1, ...body(0, "Solo")]);
    const used = renderToStaticMarkup(<ProfileRow profile={profile} current onRename={async () => {}} />);
    expect(used).toContain("Rename"); expect(used).toContain("Last used"); expect(used).toContain("Warm Pad · 31 EDO · Bosanquet · Major");
    const empty = renderToStaticMarkup(<ProfileRow profile={{ ...profile, used: false, name: "" }} current={false} onRename={async () => {}} />);
    expect(empty).toContain("Empty"); expect(empty).not.toContain("Rename");
  });
});
