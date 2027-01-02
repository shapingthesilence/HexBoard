import { describe, expect, it } from "vitest";
import { hexBoardGeometry } from "../../catalogs/hexBoardGeometry.ts";
import { advance, finished, startProgress } from "../lessonProgress.ts";
import { boardKeys } from "./boardShape.ts";
import { classicFigures, classicKit, classicManual, classicReferenceTitle } from "./kit.ts";
import { ClassicSimulator } from "./simulator.ts";
import { decodeClassicWhere, describeClassicPath, describeClassicWhere, matchesClassic, type ClassicWhere } from "./where.ts";

const text = (value: string) => [...value].map(c => c.charCodeAt(0));

describe("the HexBoard's menu report", () => {
  it("decodes the board's reply", () => {
    // As src/firmware/menu/MenuWhere.cpp encodes it: editing Brightness, row 2 of 135.
    const where = decodeClassicWhere([1, 2, 0, 135 & 127, 135 >> 7, ...text("Lights & Colors"), 0, ...text("Brightness"), 0, ...text("Dim"), 0]);
    expect(where).toEqual({ page: "Lights & Colors", label: "Brightness", value: "Dim", flags: 1, row: 2, rows: 135 });
    expect(matchesClassic({ page: "Lights & Colors", label: "Brightness", editing: "yes", list: "no" }, where)).toBe(true);
    expect(matchesClassic({ editing: "no" }, where)).toBe(false);
    // The demo board's own library and settings are checked on the simulator only.
    expect(matchesClassic({ label: "Brightness", "~value": "Low" }, where)).toBe(false);
    expect(matchesClassic({ label: "Brightness", "~value": "Low" }, where, true)).toBe(true);
    expect(describeClassicWhere(where)).toBe("Lights & Colors › Brightness Dim (editing)");
    expect(() => decodeClassicWhere([0, 0])).toThrow();
  });
  it("names the main menu and the Back row", () => {
    expect(describeClassicWhere({ page: "HexBoard", label: "Tuning", value: "12 EDO (Normal)", flags: 0, row: 0, rows: 10 })).toBe("Main menu › Tuning 12 EDO (Normal)");
    expect(matchesClassic({ back: "yes", list: "yes" }, { page: "Tuning", label: "Back", value: "", flags: 6, row: 0, rows: 24 })).toBe(true);
    expect(classicReferenceTitle("HexBoard")).toBe("Main menu");
    expect(classicReferenceTitle("List: Tuning")).toBe("Tuning");
  });
  it("reads knob paths aloud", () => {
    expect(describeClassicPath("cw 7; click; cw 6; click")).toBe("Turn clockwise ×7, press the knob, turn clockwise ×6, press the knob.");
    expect(describeClassicPath("click; ccw 1; click")).toBe("Press the knob, turn counterclockwise, press the knob.");
    expect(describeClassicPath("")).toBe("");
  });
});

describe("the HexBoard's manual content", () => {
  it("has every figure a lesson or topic shows", () => {
    const texts = [...classicManual.chapters.flatMap(chapter => chapter.lessons.map(lesson => [lesson.id, lesson.text])), ...classicManual.topics.map(topic => [topic.id, topic.text])];
    for (const [id, body] of texts)
      for (const [, name] of body.matchAll(/^!\[[^\]]+\]\(([^)\s]+)\)$/gm)) expect(classicFigures[name], `${id}: ${name}`).toBeTruthy();
  });
  it("offers every topic, and every offer opens one", () => {
    const offers = [...classicManual.chapters.flatMap(chapter => chapter.lessons.map(lesson => lesson.more)), ...classicManual.reference.map(entry => entry.more)].filter(Boolean);
    for (const id of offers) expect(classicManual.topics.find(topic => topic.id === id)?.text, id).toBeTruthy();
    for (const topic of classicManual.topics) expect(offers, topic.id).toContain(topic.id);
  });
  it("describes every page and row of the outline it was generated with", () => {
    for (const page of classicManual.outline) {
      const entry = classicManual.reference.find(candidate => candidate.keys.includes(page.key));
      expect(entry?.text, page.key).toBeTruthy();
      const rows = page.rows.filter(row => /[^-]/.test(row.label)); // A row of dashes only divides.
      for (const row of rows) expect(entry!.rows[row.label], `${page.key}: ${row.label}`).toBeTruthy();
    }
  });
});

describe("the simulated HexBoard", () => {
  it("draws a button for each of the firmware's 140, once", () => {
    expect(boardKeys.map(key => key.index).sort((a, b) => a - b)).toEqual(hexBoardGeometry.map(key => key.index));
    expect(boardKeys.filter(key => key.command)).toHaveLength(7);
    expect(new Set(boardKeys.map(key => `${key.x},${key.y}`)).size).toBe(140);
  });
  it("puts the command buttons beside rows seven to thirteen, staggered with the keys", () => {
    const commands = boardKeys.filter(key => key.command);
    commands.forEach((command, n) => {
      const row = boardKeys.filter(key => !key.command && key.y === command.y).sort((a, b) => a.x - b.x);
      // On a row of keys, a key and a half left of its first key.
      expect(row.length, `command ${n}`).toBe(n % 2 ? 10 : 9);
      expect(row[0].x - command.x).toBe(75);
      if (n) expect(command.y - commands[n - 1].y).toBe(42);
    });
    // Top to bottom in the firmware's order, ending one row above the last.
    expect(commands.map(key => key.index)).toEqual([0, 20, 40, 60, 80, 100, 120]);
    expect(Math.max(...boardKeys.map(key => key.y)) - commands[6].y).toBe(42);
  });
  it("starts on the main menu, lit, and follows the knob", async () => {
    const sim = await ClassicSimulator.create();
    expect(sim.where()).toMatchObject({ page: "HexBoard", label: "Tuning", flags: 0, row: 0 });
    expect(sim.leds().reduce((sum, v) => sum + v, 0)).toBeGreaterThan(0);
    const image = { data: new Uint8ClampedArray(128 * 128 * 4) } as ImageData;
    sim.draw(image);
    expect(image.data.filter((v, i) => i % 4 === 0 && v === 255).length).toBeGreaterThan(500);
    // A hand's turns: two rows down, then a press opens the Scales list.
    sim.turn(2); sim.step(200);
    expect(sim.where().label).toBe("Scale");
    sim.press(true); sim.step(80); sim.press(false); sim.step(200);
    expect(sim.where()).toMatchObject({ page: "Scales", flags: 2 });
    expect(sim.knobTurns).toBe(2);
  });
  it("lights a played key and dims with Brightness", async () => {
    const sim = await ClassicSimulator.create();
    const resting = Array.from(sim.leds());
    const total = (leds: ArrayLike<number>) => Array.from(leds).reduce((sum, v) => sum + v, 0);
    sim.key(65, true); sim.step(120);
    const lit = sim.leds();
    expect(lit[195] + lit[196] + lit[197]).toBeGreaterThan(resting[195] + resting[196] + resting[197]);
    sim.key(65, false); sim.step(1500);
    // Lights & Colors › Brightness, one step brighter.
    sim.fastForward("cw 5; click; cw 1; click; cw 1; click");
    expect(sim.where()).toMatchObject({ page: "Lights & Colors", label: "Brightness", flags: 0 });
    expect(total(sim.leds())).toBeGreaterThan(total(resting));
  });
  it("sleeps its screen and wakes on a turn", async () => {
    const sim = await ClassicSimulator.create();
    for (let i = 0; i < 320; i++) sim.step(100);
    expect(sim.where().flags & 8).toBe(8);
    const image = { data: new Uint8ClampedArray(128 * 128 * 4) } as ImageData;
    sim.draw(image);
    expect(image.data.some((v, i) => i % 4 === 0 && v !== 0)).toBe(false);
    sim.turn(1); sim.step(200);
    expect(sim.where()).toMatchObject({ flags: 0, label: "Layout" });
  });
});

describe("the manual on the simulated HexBoard", () => {
  // Every lesson as a player would take it: each step's demonstration in real time,
  // with the Manual's own coaching rule following the menu.
  for (const chapter of classicManual.chapters) for (const lesson of chapter.lessons) {
    it(`${chapter.title}: ${lesson.title}`, async () => {
      const sim = await ClassicSimulator.create();
      sim.fastForward(lesson.start);
      let progress = advance(startProgress<ClassicWhere>(), lesson, sim.where(), classicKit.matches);
      for (const step of lesson.steps) {
        const before = progress.step;
        expect(sim.play(step.show), step.show).toBe(true);
        for (let ms = 0; ms < 20000 && (sim.busy || ms < 300) && progress.step === before; ms += 10) {
          sim.step(10);
          progress = advance(progress, lesson, sim.where(), classicKit.matches);
        }
        while (sim.busy) sim.step(10);
        sim.step(350);
        progress = advance(progress, lesson, sim.where(), classicKit.matches);
        expect(progress.step, `${step.do} → ${JSON.stringify(sim.where())}`).toBe(before + 1);
      }
      expect(finished(progress, lesson)).toBe(true);
    });
  }
});
