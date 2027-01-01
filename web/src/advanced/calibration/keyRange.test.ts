import { describe, expect, it } from "vitest";
import { keyList, keySet, lightPress, median, rangeColor, rangeRows } from "./keyRange.ts";
import { PreviewBoard } from "./previewBoard.ts";
import { CalibrationClient } from "./client.ts";
import { parseHallPeaks } from "./HallPeakMap.tsx";

describe("key range", () => {
  it("lists keys from the weakest against the board's median", () => {
    const peaks = Array<number>(133).fill(1234); peaks[69] = 1100; peaks[25] = 1161; peaks[4] = 1435;
    const rows = rangeRows(peaks, 1145, peaks.map((_, key) => key === 69 ? 1200 : 0));
    expect(median(peaks)).toBe(1234);
    expect(rows.slice(0, 2)).toEqual([{ key: 69, range: 1100, percent: 89, weak: true, change: -100 }, { key: 25, range: 1161, percent: 94, weak: false, change: null }]);
    expect(rows[132].key).toBe(4);
  });
  it("colours by share of the median", () => {
    expect([1000, 1234, 2000].map(v => rangeColor(v, 1234))).toEqual(["hsl(0 80% 38%)", "hsl(120 80% 38%)", "hsl(240 80% 38%)"]);
  });
  it("writes key sets as the firmware reads them", () => {
    expect(keySet([0])).toBe("1" + "0".repeat(33));
    expect(keySet([5, 132])).toBe("02" + "0".repeat(31) + "1");
    expect(() => keySet([133])).toThrow();
  });
  it("marks light presses", () => { expect([lightPress(1200, 1079), lightPress(1200, 1080), lightPress(0, 10)]).toEqual([true, false, false]); });
  it("names keys", () => { expect([keyList([4]), keyList([4, 7, 9])]).toEqual(["key 4", "keys 4, 7 and 9"]); });
});
describe("preview board", () => {
  it("measures only the chosen keys and restores the factory copy", async () => {
    const client = new CalibrationClient(new PreviewBoard()); await client.open();
    const peaks = async () => parseHallPeaks(await client.command("cal progress"));
    const before = await peaks();
    await client.command(`cal start ${keySet([7])}`);
    await new Promise(resolve => setTimeout(resolve, 700));
    await client.command("cal finish");
    const after = await peaks();
    expect(after.flatMap((v, key) => v === before[key] ? [] : [key])).toEqual([7]);
    await client.command(`cal restore ${keySet([7])}`);
    expect((await client.command("cal protected"))[1]).toBe("cal,protected,copy=factory");
    expect((await peaks())[7]).toBe(parseHallPeaks([(await client.command("cal protected"))[0].replace("protected_peaks", "peaks")])[7]);
    await client.close();
  });
});
