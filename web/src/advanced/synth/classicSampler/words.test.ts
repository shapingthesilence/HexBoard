import { describe, expect, it } from "vitest";
import { ErrorCode } from "../../../protocol/index.ts";
import { PresetSyncRefusal } from "../../../midi/presetSyncClient.ts";
import type { Change } from "../sampler/classic/convert.mjs";
import { neutral } from "../sampler/classic/shape.mjs";
import { boardProblem, changeText, envelopeText, fixText, keysText, listNote, readout } from "./words.ts";

const change = (code: Change["code"], values: object = {}) => ({ code, recordings: 1, total: 1, ...values }) as unknown as Change;
const dull = change("highsReduced", { kept: 4000, original: 11000 });

describe("words of the sampler screen", () => {
  it("says at once what was lost, and leaves the rest for who asks", () => {
    expect(changeText(dull, false)).toMatchObject({ text: expect.stringMatching(/4\.0 kHz.*11\.0 kHz.*Main notes/), loss: true });
    expect(changeText(change("highsReduced", { kept: 10500, original: 11000 }), false).loss).toBe(false);
    expect(changeText(change("endsOnItsOwn", { after: 1.2, early: true }), false)).toMatchObject({ loss: true, text: expect.stringContaining("Keep sounding") });
    expect(changeText(change("endsOnItsOwn", { after: 1.2, early: false }), false).loss).toBe(false);
    expect(changeText(change("outlasts"), false)).toMatchObject({ loss: true, text: expect.stringContaining("Fade away") });
    expect(changeText(change("drums", { kept: 10, total: 40 }), true)).toMatchObject({ text: expect.stringMatching(/10 of 40 drums/), loss: true });
  });
  it("does not advise what the player has already done", () => {
    const fading = { fit: {}, settings: { ...neutral, fade: 2 } };
    expect(changeText(change("outlasts"), false, fading)).toEqual({ text: "Held notes fade away in 2.0 s, as you chose.", loss: false });
    expect(changeText(change("steadyTone", { after: 0.5 }), false, fading).text).toContain("while they fade away");
    expect(changeText(dull, false, { fit: { keys: [48, 72] }, settings: neutral }).text).toMatch(/kHz\. Tone can help\.$/);
    expect(changeText(dull, false, { fit: { keys: [48, 72] }, settings: { ...neutral, tone: 20 } }).text).toMatch(/kHz\.$/);
  });
  it("says so when only some of the notes are meant", () => {
    for (const code of ["endsOnItsOwn", "steadyTone"] as const) {
      expect(changeText(change(code, { after: 1, recordings: 1, total: 3 }), false).text).toMatch(/^Some held notes/);
      expect(changeText(change(code, { after: 1, recordings: 3, total: 3 }), false).text).toMatch(/^Held notes/);
    }
  });
  it("never offers a kit a control it does not have", () => {
    for (const each of [dull, change("endsOnItsOwn", { after: 1, early: true })]) expect(changeText(each, true).text).not.toMatch(/Main notes|Keep sounding/);
  });
  it("uses a musician's words", () => {
    const changes: Change[] = [dull, change("recordings", { from: 30, to: 8 }), change("sharedDrums", { drums: 1 }), change("layersBlended", { layers: 2 }), change("strengths", { hardest: false }),
      change("alternates"), change("outlasts"), change("shortened", { seconds: 1, original: 3 }), change("steadyTone", { after: 0.5 }), change("stereoToMono"), change("filterBaked"), change("motionBaked"), change("motionDropped")];
    for (const each of changes) {
      const { text } = changeText(each, false);
      expect(text).toMatch(/^[A-Z1].*\.$/);
      expect(text).not.toMatch(/KiB|PCM|ADSR|region|zone|sample rate/i);
    }
  });
  it("marks sounds in the list only when that helps to choose", () => {
    expect(listNote([dull], false)).toBe("Less bright");
    expect(listNote([], true)).toBe("Drum kit");
    expect(listNote([change("stereoToMono")], false)).toBeUndefined();
  });
  it("shows settings in words and units", () => {
    expect([readout.volume(0), readout.volume(-6), readout.tone(-20), readout.cents(5), readout.octave(-1), readout.release(0, 300), readout.release(40, 1500), readout.release(-40)])
      .toEqual(["Matched to other sounds", "−6 dB", "Darker 20", "5 cents higher", "1 octave lower", "As recorded, 300 ms", "1.5 s", "Shorter 40"]);
  });
  it("names the keys that a fix changes", () => {
    expect(keysText([60])).toBe("only C4");
    expect(keysText([60, 61, 62])).toBe("C4 to D4");
    expect(keysText([60, 64])).toBe("keys between C4 and E4");
    // The Octave control moves some keys off the keyboard, and it is still every key.
    expect(keysText(Array.from({ length: 128 }, (_, key) => key), undefined, 24)).toBe("every key");
    expect(keysText([60, 61, 62], undefined, 12)).toBe("C3 to D3");
    expect(keysText([36, 38], (key) => (key === 36 ? "Bass drum" : undefined))).toBe("Bass drum, D2");
    expect(fixText({ gainDb: -2, cents: 5 })).toBe("2 dB quieter, 5 cents sharper");
  });
  it("says when the sound's Amp envelope is in charge of a control", () => {
    expect(envelopeText("attack", 0b10000, {})).toBeUndefined();
    expect(envelopeText("held", 0b01000, { EnvelopeSustainLevel: 127 })).toBe("Set to sustain 100% in this sound's Amp envelope.");
  });
  it("says what to do when the HexBoard refuses a sound", () => {
    const refusal = (errorCode: number) => new PresetSyncRefusal("refused", errorCode);
    expect(boardProblem(refusal(ErrorCode.StorageFull))).toContain("Delete some sounds");
    expect(boardProblem(refusal(ErrorCode.Busy))).toContain("send again");
    expect(boardProblem(Error("Request timed out"))).toContain("cable");
  });
});
