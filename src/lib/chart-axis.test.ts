import { describe, expect, it } from "vitest";
import {
  buildYAxisTicks,
  computeCurveBounds,
  formatEurAxisTick,
  formatPercentAxisTick,
  formatPowerAxisTick,
} from "./chart-axis";

describe("chart-axis utilities", () => {
  it("computes explicit bounds and expands flat series cleanly", () => {
    expect(computeCurveBounds([])).toEqual({ min: 0, max: 100 });
    expect(computeCurveBounds([500], { floorZero: true })).toEqual({ min: 450, max: 550 });
    expect(computeCurveBounds([1200, 1800, 1500])).toEqual({ min: 1200, max: 1800 });
    expect(computeCurveBounds([10, 40], { min: 0, max: 100 })).toEqual({ min: 0, max: 100 });
  });

  it("builds descending graded Y-axis ticks from top (max) to bottom (min)", () => {
    const ticks = buildYAxisTicks(0, 12000, 4, (v) => formatPowerAxisTick(v, "MW"));
    expect(ticks).toEqual(["12,000", "8,000", "4,000", "0"]);

    const gwTicks = buildYAxisTicks(10000, 40000, 4, (v) => formatPowerAxisTick(v, "GW", 30000));
    expect(gwTicks).toEqual(["40.0", "30.0", "20.0", "10.0"]);
  });

  it("formats percent and EUR ticks consistently", () => {
    expect(buildYAxisTicks(0, 100, 3, formatPercentAxisTick)).toEqual(["100%", "50%", "0%"]);
    expect(buildYAxisTicks(20, 80, 4, (v) => formatEurAxisTick(v, 60))).toEqual([
      "80 €",
      "60 €",
      "40 €",
      "20 €",
    ]);
  });
});
