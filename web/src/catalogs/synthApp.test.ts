import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { decodeObjectBody, encodeObjectBody, tlv } from "../protocol/tlv.ts";
import { ClassicAppSoundEditor } from "../views/classicSynth/ClassicSamplerSoundEditor.tsx";
import { clonePreset, exportPreset, normalizedPresetForSave, presetsFromUnknown } from "../views/classicSynth/library.ts";
import { encodeEditablePreset, presetFromObjectBody, presetFromObjectListRecord } from "../views/classicSynth/objects.ts";
import { bytesToHex, synthAppName } from "./synthApp.ts";
import { SynthPresetTlv } from "./synthPresets.ts";

function reference(name = "Pluck") {
  const bytes = new Uint8Array(64).fill(0xff, 48);  // No value yet for any setting.
  bytes.fill(0x12, 0, 16);
  bytes.set(new TextEncoder().encode(name), 16);
  bytes.set([7, 3], 48);
  return bytes;
}
const app = bytesToHex(reference());
const [sound] = presetsFromUnknown({ name: "Harp", folderPath: "Apps", values: { SynthDrive: 2 }, app });
const record = (body: Uint8Array, tag: number) => decodeObjectBody(body).records.find((item) => item.tag === tag)?.value;

describe("Classic synth app sounds", () => {
  it("keep their app on the way to the HexBoard and back", () => {
    const { body } = encodeEditablePreset(sound);
    expect(record(body, SynthPresetTlv.SynthApp)).toEqual(reference());
    expect(presetFromObjectBody(body)).toMatchObject({ app, name: "Harp", values: { SynthDrive: 2 } });
  });

  it("keep their app when copied, saved and exported", () => {
    const again = presetsFromUnknown(JSON.parse(JSON.stringify(exportPreset(normalizedPresetForSave(clonePreset(sound))))))[0];
    expect(again.app).toBe(app);
  });

  it("are refused by firmware that would lose the app, and other sounds are not", () => {
    expect(record(encodeEditablePreset(sound).body, SynthPresetTlv.SynthPresetSchemaVersion)).toEqual(new Uint8Array([10]));
    const plain = encodeEditablePreset({ ...sound, app: undefined }).body;
    expect(record(plain, SynthPresetTlv.SynthPresetSchemaVersion)).toEqual(new Uint8Array([9]));
    // Empty, not missing: the HexBoard keeps a stored sound's app when it is missing.
    expect(record(plain, SynthPresetTlv.SynthApp)).toEqual(new Uint8Array());
    expect(presetFromObjectBody(plain).app).toBeUndefined();
  });

  it("are not taken from damaged data", () => {
    for (const bad of [undefined, 5, "", app.slice(2), `${app}00`, app.replace("50", "zz"), bytesToHex(reference("")), bytesToHex(reference("x".repeat(32)))]) {
      expect(synthAppName(bad)).toBeUndefined();
      expect(presetsFromUnknown({ name: "Harp", values: {}, app: bad })[0].app).toBeUndefined();
    }
    const decoded = decodeObjectBody(encodeEditablePreset(sound).body);
    const records = decoded.records.map((item) => item.tag === SynthPresetTlv.SynthApp ? tlv(item.tag, new Uint8Array(3)) : item);
    expect(() => presetFromObjectBody(encodeObjectBody({ ...decoded, records }))).toThrow("app cannot be read");
  });

  it("show the app's name and the controls the board applies to it", () => {
    const html = renderToStaticMarkup(createElement(ClassicAppSoundEditor, { values: sound.values, onChange: () => {}, appName: "Pluck", modWheel: 0 }));
    for (const shown of ["Pluck", "Synth mode", "Attack", "Release", "Drive", "Vibrato speed"]) expect(html).toContain(shown);
    for (const hidden of ["Smpl", "Wavetable", "LFO"]) expect(html).not.toContain(hidden);
  });
});

it("marks a listed sound that was not read", () => {
  const listed = presetFromObjectListRecord({ handle: 3, flags: 0, objectId: new Uint8Array(16), name: "Harp", folderPath: "/" } as Parameters<typeof presetFromObjectListRecord>[0]);
  expect(listed.unread).toBe(true);
  expect(presetFromObjectBody(encodeEditablePreset(sound).body).unread).toBeUndefined();
});
