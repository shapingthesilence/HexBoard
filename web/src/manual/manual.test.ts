import { describe, expect, it } from "vitest";
import { advance, finished, startProgress } from "./lessonProgress.ts";
import { manual } from "./manualData.ts";
import { describePath } from "./ManualView.tsx";
import { HexBoardSimulator } from "./simulator.ts";
import { decodeWhere, describeWhere, matches, screenCharacter } from "./where.ts";

describe("menu reports", () => {
  it("decodes the board's reply, escaped screen symbols included", () => {
    // As the firmware's web control test sends it: the editor's Filter page, Cutoff held at ±2c, row 200.
    const text = [..."Filter"].map(c => c.charCodeAt(0));
    const bytes = [30, 3, 0, 7, 200 & 127, 200 >> 7, ...text, 0, ..."Cutoff".split("").map(c => c.charCodeAt(0)), 0, 127, 0x71, 50, 99, 0, ...text, 0];
    const where = decodeWhere(bytes);
    expect(where).toEqual({ page: "SoundEdit", flags: 3, sector: -1, selected: 6, row: 200, title: "Filter", label: "Cutoff", value: "±2c", editor: "Filter" });
    expect(matches({ editor: "Filter", label: "Cutoff", editing: "yes", pad: "no" }, where)).toBe(true);
    expect(matches({ editing: "no" }, where)).toBe(false);
    // The demo instrument's own content and settings are checked on the simulator only.
    expect(matches({ editor: "Filter", "~value": "1.4kHz" }, where)).toBe(false);
    expect(matches({ editor: "Filter", "~value": "1.4kHz" }, where, true)).toBe(true);
    expect(describeWhere(where)).toBe("Sound editor › Filter › Cutoff ±2c (editing)");
  });
  it("maps the screen font's symbols", () => {
    expect(screenCharacter(0x1a)).toBe("→");
    expect(screenCharacter(0x10)).toBe("►");
    expect(screenCharacter(0xf8)).toBe("°");
    expect(screenCharacter(65)).toBe("A");
  });
  it("reads gesture paths aloud", () => {
    expect(describePath("hold; push synth; flick down; flick down; flick right")).toBe("Hold the stick button, push toward Synth, flick down ×2, flick right.");
    expect(describePath("push fx")).toBe("Push toward FX.");
  });
});

describe("the manual on the simulated HexBoard", () => {
  it("covers the outline it was generated with", () => {
    for (const page of manual.outline) expect(manual.reference.some(entry => entry.keys.includes(page.key)), page.key).toBe(true);
  });
  // Every lesson as a player would take it: each step's demonstration in real time,
  // with the Manual's own coaching rule following the menu.
  for (const chapter of manual.chapters) for (const lesson of chapter.lessons) {
    it(`${chapter.title}: ${lesson.title}`, async () => {
      const sim = await HexBoardSimulator.create();
      sim.fastForward(lesson.start);
      let progress = advance(startProgress(), lesson, sim.where());
      for (const step of lesson.steps) {
        const before = progress.step;
        expect(sim.play(step.show), step.show).toBe(true);
        for (let ms = 0; ms < 20000 && (sim.busy || ms < 300) && progress.step === before; ms += 10) {
          sim.step(10);
          progress = advance(progress, lesson, sim.where());
        }
        while (sim.busy) sim.step(10);
        sim.step(150);
        progress = advance(progress, lesson, sim.where());
        expect(progress.step, `${step.do} → ${JSON.stringify(sim.where())}`).toBe(before + 1);
      }
      expect(finished(progress, lesson)).toBe(true);
    });
  }
});
