import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { advance, finished, startProgress } from "./lessonProgress.ts";
import { findTopic, manual, manualFigures, referenceTitle } from "./manualData.ts";
import { describePath } from "./advancedKit.ts";
import { TopicButton } from "./ManualView.tsx";
import { HexBoardSimulator } from "./simulator.ts";
import { decodeWhere, describeWhere, matches, screenCharacter, type MenuWhere } from "./where.ts";

describe("lesson figures", () => {
  it("has every figure a lesson shows", () => {
    for (const chapter of manual.chapters) for (const lesson of chapter.lessons)
      for (const [, name] of lesson.text.matchAll(/^!\[[^\]]+\]\(([^)\s]+)\)$/gm)) expect(manualFigures[name], `${lesson.id}: ${name}`).toBeTruthy();
  });
});

describe("topics", () => {
  const offers = [
    ...manual.chapters.flatMap(chapter => chapter.lessons.map(lesson => lesson.more)),
    ...manual.reference.map(entry => entry.more),
  ].filter(Boolean);
  it("opens every topic a lesson or reference page offers, and each is offered", () => {
    for (const id of offers) expect(findTopic(id)?.text, id).toBeTruthy();
    for (const topic of manual.topics) expect(offers, topic.id).toContain(topic.id);
  });
  it("explains Dynamic JI from its lessons and its pages", () => {
    expect(manual.chapters.flatMap(chapter => chapter.lessons).filter(lesson => lesson.more === "dynamic-ji").length).toBeGreaterThan(0);
    expect(manual.reference.find(entry => entry.keys.includes("DynamicJi"))?.more).toBe("dynamic-ji");
    expect(renderToStaticMarkup(createElement(TopicButton, { id: "dynamic-ji", topics: manual.topics }))).toContain(findTopic("dynamic-ji")!.title);
    expect(renderToStaticMarkup(createElement(TopicButton, { id: "nothing", topics: manual.topics }))).toBe("");
  });
  it("has every figure a topic shows", () => {
    for (const topic of manual.topics)
      for (const [, name] of topic.text.matchAll(/^!\[[^\]]+\]\(([^)\s]+)\)$/gm)) expect(manualFigures[name], `${topic.id}: ${name}`).toBeTruthy();
  });
});

describe("menu reports", () => {
  it("keeps the Performance reference under its page name when the screen shows the wordmark", () => {
    expect(manual.outline.find(page => page.key === "Performance")?.title).toBe("HexBoard");
    expect(referenceTitle("Performance")).toBe("Performance");
  });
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

describe("the simulated keys", () => {
  const settle = (sim: HexBoardSimulator, script: string) => { sim.fastForward(script); sim.step(300); };
  const total = (leds: Uint16Array) => leds.reduce((sum, v) => sum + v, 0);
  it("light as the board's LEDs: power, brightness, content and playing", async () => {
    const sim = await HexBoardSimulator.create();
    settle(sim, "");
    const resting = Array.from(sim.leds());
    expect(total(sim.leds())).toBeGreaterThan(0);
    // A played key glows above the resting level.
    sim.key(60, true); sim.step(120);
    const glowing = sim.leds();
    expect(glowing[180] + glowing[181] + glowing[182]).toBeGreaterThan(resting[180] + resting[181] + resting[182]);
    sim.key(60, false); sim.step(2000);
    // Brightness changes the light; LED power off darkens every key.
    settle(sim, "hold; push colors; flick down; flick right; flick up; flick up; flick up");
    expect(total(sim.leds())).toBeGreaterThan(total(Uint16Array.from(resting)));
    settle(sim, "flick left; flick up; flick right");
    expect(sim.where().value).toBe("Off");
    expect(total(sim.leds())).toBe(0);
    // Resting on another layout recolours the keys before it is chosen.
    const sim2 = await HexBoardSimulator.create();
    settle(sim2, "hold; push layout");
    const before = Array.from(sim2.leds());
    settle(sim2, "flick down; wait 300");
    expect(Array.from(sim2.leds())).not.toEqual(before);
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
      let progress = advance(startProgress<MenuWhere>(), lesson, sim.where(), matches);
      for (const step of lesson.steps) {
        const before = progress.step;
        expect(sim.play(step.show), step.show).toBe(true);
        for (let ms = 0; ms < 20000 && (sim.busy || ms < 300) && progress.step === before; ms += 10) {
          sim.step(10);
          progress = advance(progress, lesson, sim.where(), matches);
        }
        while (sim.busy) sim.step(10);
        sim.step(150);
        progress = advance(progress, lesson, sim.where(), matches);
        expect(progress.step, `${step.do} → ${JSON.stringify(sim.where())}`).toBe(before + 1);
      }
      expect(finished(progress, lesson)).toBe(true);
    });
  }
});
