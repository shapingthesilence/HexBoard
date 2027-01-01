import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToReadableStream } from "react-dom/server";
import { SynthContext, offlineAdvanced, rememberAdvancedSeen } from "./SynthContext.tsx";
import { MockMidiTransport } from "../midi/mockTransport.ts";
import { CapabilityFlag, type HelloResponsePayload } from "../protocol/index.ts";
import type { MidiTransport } from "../midi/types.ts";
const advanced = { hardwareVersion: 0x20, capabilityFlags: CapabilityFlag.AdvancedPhysicalSynth } as HelloResponsePayload;
const connected: MidiTransport = { label: "Connected main", connected: true, send: async () => {}, subscribe: () => () => {} };
async function markup(props: Parameters<typeof SynthContext>[0]) {
  const stream = await renderToReadableStream(createElement(SynthContext, props));
  await stream.allReady;
  return new Response(stream).text();
}
describe("unreleased Advanced synth visibility", () => {
  it("keeps offline and original-board editing free of Advanced options", async () => {
    for (const hello of [null, { ...advanced, hardwareVersion: 2 }]) {
      const html = await markup({ transport: connected, hello });
      expect(html).not.toContain("Advanced");
      expect(html).not.toContain("SkyBow synth editor");
      expect(html).toContain("Sound actions");
    }
  });
  it("requires a real transport even when a mock has Advanced identity", async () => {
    const html = await markup({ transport: new MockMidiTransport(), hello: advanced });
    expect(html).not.toContain("SkyBow synth editor");
    expect(html).not.toContain("Advanced");
  });
  it("offers offline Advanced editing only after an Advanced board has been connected", () => {
    const values = new Map<string, string>(), store = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(offlineAdvanced(undefined)).toEqual({ known: false, chosen: false });
    values.set("hexboard-sync-offline-synth-board", "advanced");
    expect(offlineAdvanced(store)).toEqual({ known: false, chosen: false }); // A stored choice alone reveals nothing.
    rememberAdvancedSeen(store);
    expect(offlineAdvanced(store)).toEqual({ known: true, chosen: true });
  });
  it("shows the editor for an identified connected Advanced", async () => {
    expect((await markup({ transport: connected, hello: advanced }))).toContain("SkyBow synth editor");
  });
});
