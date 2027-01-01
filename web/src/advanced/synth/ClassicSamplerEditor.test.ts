import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import type { MidiTransport } from "../../midi/types.ts";
import { ClassicSamplerEditor } from "./ClassicSamplerEditor.tsx";
import { SamplerDesk } from "./classicSampler/desk.ts";
import { soundFile } from "./classicSampler/soundFile.ts";
import { convert, type Converted } from "./sampler/classic/convert.mjs";
import { drumName } from "./sampler/classic/drumNames.mjs";
import { noise, patchOf, recording, tone, zone } from "./sampler/classic/testAudio.ts";
import type { SourceEntry } from "./sampler/classic/sourceStore.ts";
import { decodeHexSound } from "../../catalogs/hexSound.ts";

const POOL = 81920;
const transport: MidiTransport = { label: "Board", connected: true, send: async () => {}, subscribe: () => () => {} };
const board = { pool: async () => POOL, library: async () => [], settings: async () => new Uint8Array(), send: async () => {} };
const settled = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve)); };
let note: Converted, kit: Converted;

beforeAll(async () => {
  note = await convert({ patch: patchOf([recording(tone(262, 0.5, { decay: 3 }), 60)]) }, { pool: POOL });
  const keys = [36, 38, 42, 46, 49, 51, 39, 37, 45, 48, 50, 56];
  kit = await convert({ patch: patchOf(keys.map((key, i) => recording(noise(0.1, { decay: 30, seed: i + 1 }), key)), keys.map((key, i) => zone(i, key, key))), drums: true }, { pool: POOL });
  for (const drum of kit.kit!.drums) drum.name = drumName(drum.key)!; // As in a SoundFont kit.
}, 30000);

async function open(result: Converted, names = ["Flute", "Harp"]) {
  const converter = { open: async () => ({ name: "Font", sounds: names.map((name, id) => ({ id, name, drums: Boolean(result.kit) })) }), convert: async () => result, cancel() {}, dispose() {} };
  const store = { save: async () => true, load: async (): Promise<SourceEntry | undefined> => undefined, remove: async () => {} };
  const desk = new SamplerDesk({ converter: () => converter, store, patience: 0 });
  desk.connect(board);
  await desk.openFiles([{ path: "Font.sf2", file: new File(["font"], "Font.sf2") }]);
  await settled();
  return desk;
}
const markup = (desk: SamplerDesk, props: Partial<Parameters<typeof ClassicSamplerEditor>[0]> = {}) =>
  renderToStaticMarkup(createElement(ClassicSamplerEditor, { desk, transport, onBack() {}, ...props }));

/** Whether a button with this text can be used, or undefined when there is none. */
function usable(html: string, text: string): boolean | undefined {
  const button = html.match(/<button[^>]*>.*?<\/button>/gs)?.find((each) => each.replace(/<[^>]*>/g, "").includes(text));
  return button === undefined ? undefined : !/^<button[^>]* (disabled|aria-disabled="true")/.test(button);
}

describe("the Classic sampler screen", () => {
  it("starts with one thing to do", () => {
    const html = markup(new SamplerDesk());
    expect(html).toContain("Start with a sound");
    expect(html).not.toContain("Shape the whole sound");
  });
  it("shows an opened sound ready to play, change and send, in plain words", async () => {
    const html = markup(await open(note));
    for (const text of ["Keep sounding", "Main notes", "Fix one note", "Octave", 'aria-label="Keyboard"', 'role="meter"']) expect(html).toContain(text);
    for (const text of ["Send to HexBoard", "Save file", "Detailed editing", "HexBoard", "Original"]) expect(usable(html, text)).toBe(true);
    expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/KiB|PCM|ADSR|region|zone/i);
  });
  it("gives a drum kit pads and a list of drums, and no pitch controls", async () => {
    const html = markup(await open(kit, ["Kit"]));
    for (const text of ["Drums to keep", "Basic 10", 'aria-label="Drum pads"', 'aria-label="Play Snare"', "Fix one drum"]) expect(html).toContain(text);
    for (const text of ["Fine tune", "Octave", "Main notes", "Keep sounding"]) expect(html).not.toContain(text);
  });
  it("offers only what still works for a sound whose original is gone, and says so", async () => {
    const desk = await open(note);
    await desk.openTarget({ name: "Old", folderPath: "/", ...decodeHexSound(soundFile({ instrument: note.bytes, name: "Old", folder: "/" })) });
    await settled();
    const html = markup(desk);
    expect(usable(html, "Open the original file")).toBe(true);
    expect(usable(html, "SFZ folder…")).toBe(true);
    expect(usable(html, "Original")).toBe(false);
    expect(html).not.toContain("<legend>Main notes");
    expect(html).toMatch(/<input type="radio"[^>]*disabled=""[^>]*\/>Keep sounding/);
  });
  it("turns the choices about the original off after detailed editing, and offers the way back", async () => {
    const desk = await open(note);
    desk.takeHandEdits(note.patch);
    await settled();
    const html = markup(desk);
    expect(usable(html, "Start over from the original")).toBe(true);
    expect(html).not.toContain("<legend>Main notes");
    desk.startOver();
    await settled();
    expect(markup(desk)).toContain("<legend>Main notes");
  });
  it("keeps the way out open without a HexBoard", async () => {
    const html = markup(await open(note), { transport: undefined });
    expect(html).toContain("Connect your HexBoard to send this sound");
    expect(html).toContain("made for the HexBoard you connected last");
    expect([usable(html, "Send to HexBoard"), usable(html, "Save file")]).toEqual([false, true]);
  });
  it("keeps the keyboard, the pads and each list one stop for the Tab key", async () => {
    const stops = (html: string, group: string) => html.slice(html.indexOf(group)).split("</div>")[0].match(/<button[^>]* tabindex="0"/g)?.length;
    expect(stops(markup(await open(note)), 'aria-label="Keyboard"')).toBe(1);
    expect(stops(markup(await open(kit, ["Kit"])), 'aria-label="Drum pads"')).toBe(1);
  });
  it("comes back to unfinished detailed editing", async () => {
    const desk = await open(note);
    await desk.openDetailed();
    expect(markup(desk)).not.toContain("Shape the whole sound");
    desk.closeDetailed();
    expect(markup(desk)).toContain("Shape the whole sound");
  });
});
