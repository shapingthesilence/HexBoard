import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDefaultTuningBundle, encodeTuningBundle, parseTuningBundleFile, serializeTuningBundle, TuningTlv } from "./layoutsCatalog.ts";
import { decodeDeviceGeometryBundle } from "./deviceGeometry.ts";
import { decodeTuningRatios, encodeTuningRatios, parseRatios, ratioLimits, validateTuningRatios, type TuningRatios } from "./jiRatios.ts";
import { TuningRatiosControls } from "../views/TuningRatiosControls.tsx";

const odd: TuningRatios = { choice: 0x81, tables: [{ name: "Wide", repeat: 2, ratios: [[81, 64]] }, { name: "Odd", repeat: 3, ratios: [[5, 3], [7, 5]] }] };

describe("a tuning's Dynamic JI ratios", () => {
  it("keep the HexBoard's bytes exactly, and nothing for the usual limit", () => {
    // The same field as tests/dynamic_tuning_test.cpp in the Advanced firmware.
    expect(Array.from(encodeTuningRatios(odd)!)).toEqual([0x81, 4, 87, 105, 100, 101, 2, 1, 81, 0, 64, 0, 3, 79, 100, 100, 3, 2, 5, 0, 3, 0, 7, 0, 5, 0]);
    expect(decodeTuningRatios(encodeTuningRatios(odd))).toEqual(odd);
    expect(encodeTuningRatios({ choice: 5, tables: [] })).toBeUndefined();
    expect(Array.from(encodeTuningRatios({ choice: 7, tables: [] })!)).toEqual([7]);
    expect(decodeTuningRatios(undefined)).toBeUndefined();
  });
  it("read ratios as they are typed, reduced and once each", () => {
    expect(parseRatios("3/2, 5:4  10/8;7/4")).toEqual([[3, 2], [5, 4], [7, 4]]);
    for (const bad of ["", "3", "3/0", "1.5/1", "fifth", "20001/20000"]) expect(() => parseRatios(bad)).toThrow();
    expect(() => parseRatios(Array.from({ length: ratioLimits.ratios + 1 }, (_, i) => `${i + 2}/1`).join(" "))).toThrow(/64/);
  });
  it("refuse what a HexBoard would", () => {
    const table = odd.tables[0];
    for (const bad of [{ choice: 6, tables: [] }, { choice: 0x80, tables: [] }, { choice: 5, tables: [{ ...table, name: "" }] }, { choice: 5, tables: [{ ...table, name: "Thirteen long" }] },
      { choice: 5, tables: [{ ...table, name: "Septième" }] }, { choice: 5, tables: [{ ...table, repeat: 4 }] }, { choice: 5, tables: [{ ...table, ratios: [] }] }, { choice: 5, tables: [{ ...table, ratios: [[3, 0]] }] }])
      expect(() => validateTuningRatios(bad)).toThrow();
    const full = { name: "Full", repeat: 2 as const, ratios: Array.from({ length: 64 }, (_, i) => [i + 65, 64] as const) };
    expect(() => validateTuningRatios({ choice: 5, tables: [full, full, full, full] })).toThrow(/Remove some/);
  });
  it("travel with the tuning through files and the HexBoard", () => {
    const bundle = { ...createDefaultTuningBundle(), ratios: odd };
    expect(parseTuningBundleFile(JSON.parse(serializeTuningBundle(bundle))).ratios).toEqual(odd);
    const encoded = encodeTuningBundle(bundle), field = encoded.tuning.records.find((record) => record.tag === TuningTlv.DynamicJiRatios);
    expect(decodeTuningRatios(field?.value)).toEqual(odd);
    expect(decodeDeviceGeometryBundle({ deviceHandle: 0, name: encoded.tuning.name, folderPath: "/", catalogOrder: 0 }, encoded.bundleFile).bundle.ratios).toEqual(odd);
    const { ratios: _, ...plain } = bundle;
    expect(encodeTuningBundle(plain).tuning.records.some((record) => record.tag === TuningTlv.DynamicJiRatios)).toBe(false);
  });
  it("are edited beside the tuning's pitches", () => {
    const html = renderToStaticMarkup(createElement(TuningRatiosControls, { ratios: odd, periodCents: 1902, onChange: () => undefined }));
    for (const text of ["Dynamic JI", "7-limit", "Wide", "5/3, 7/5", "5/3 = 884.4¢", "Add a table of your own"]) expect(html).toContain(text);
  });
});
