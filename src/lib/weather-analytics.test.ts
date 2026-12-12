import { describe, expect, it } from "vitest";
import {
  buildChartScale,
  buildMetricSummary,
  buildSvgAreaAndLine,
  buildWeatherTimeline,
  computeHeatingDemandImpact,
  computeHydroInflowImpact,
  computeSolarPowerImpact,
  computeWindPowerImpact,
} from "./weather-analytics";
import type { ValidatedWeatherPoint } from "./providers/envelope-validation";

function makePoints(timestamps: string[]): ValidatedWeatherPoint[] {
  const out: ValidatedWeatherPoint[] = [];
  timestamps.forEach((ts, idx) => {
    const entries: Array<[string, number, string]> = [
      ["temperature", -1 + idx * 1.2, "°C"],
      ["wind-speed", 12 + idx * 6, "km/h"],
      ["solar-radiation", idx % 2 === 0 ? 320 : 40, "W/m²"],
      ["precipitation", idx === 1 ? 3.5 : 0.4, "mm"],
      ["cloud-cover", 45 + idx * 5, "%"],
    ];
    for (const [subcategory, value, unit] of entries) {
      out.push({
        timestamp: ts,
        subcategory,
        value,
        unit,
        status: "live",
        source: "Open-Meteo",
        retrievedAt: "2026-12-11T12:00:00Z",
        quality: "high",
      });
    }
  });
  return out;
}

describe("weather-analytics", () => {
  it("computes IEC wind power curve across calm, ramping, rated, and storm regimes", () => {
    expect(computeWindPowerImpact(5).capacityFactorPct).toBe(0);
    expect(computeWindPowerImpact(5).regime).toBe("Below cut-in");

    const ramp = computeWindPowerImpact(22);
    expect(ramp.capacityFactorPct).toBeGreaterThan(5);
    expect(ramp.capacityFactorPct).toBeLessThan(100);

    expect(computeWindPowerImpact(40).capacityFactorPct).toBe(100);
    expect(computeWindPowerImpact(40).regime).toBe("Rated wind output");

    expect(computeWindPowerImpact(95).capacityFactorPct).toBe(0);
    expect(computeWindPowerImpact(95).regime).toBe("Storm cut-out risk");
  });

  it("computes solar PV thermal bonus in cold Nordic air and rain vs snow hydro inflow", () => {
    const coldClear = computeSolarPowerImpact(500, 0, 15);
    expect(coldClear.capacityFactorPct).toBeGreaterThan(50);
    expect(coldClear.thermalDeltaPct).toBeGreaterThan(0);

    const rain = computeHydroInflowImpact(4.2, 4.0);
    expect(rain.liquidRunoffMm).toBe(4.2);
    expect(rain.snowpackMm).toBe(0);

    const snow = computeHydroInflowImpact(4.2, -3.5);
    expect(snow.liquidRunoffMm).toBe(0);
    expect(snow.snowpackMm).toBe(4.2);

    const heating = computeHeatingDemandImpact(-5, 25);
    expect(heating.heatingDegrees).toBeGreaterThan(22);
    expect(heating.demandIndexPct).toBeGreaterThan(70);
  });

  it("partitions hourly and daily timelines into historical and forecast phases", () => {
    const points = makePoints([
      "2026-12-10T10:00",
      "2026-12-10T11:00",
      "2026-12-11T12:00",
      "2026-12-11T13:00",
      "2026-12-12T10:00",
    ]);

    const hourly = buildWeatherTimeline(points, "72H", "2026-12-11T12:00");
    expect(hourly).toHaveLength(5);
    expect(hourly.filter((p) => p.phase === "historical")).toHaveLength(3);
    expect(hourly.filter((p) => p.phase === "forecast")).toHaveLength(2);

    const summary = buildMetricSummary(hourly, "temperature");
    expect(summary.pivotIndex).toBe(2);
    expect(summary.historical.count).toBe(3);
    expect(summary.forecast.count).toBe(2);
    expect(summary.deltaAvg).not.toBeNull();

    const daily = buildWeatherTimeline(points, "7D", "2026-12-11T12:00");
    expect(daily).toHaveLength(3);
    expect(daily[0].phase).toBe("historical");
    expect(daily[1].phase).toBe("historical");
    expect(daily[2].phase).toBe("forecast");
  });

  it("builds bounded scales and area/line SVG geometry", () => {
    const scale = buildChartScale([0, 1.4, 3.2], "mm");
    expect(scale.min).toBe(0);
    expect(scale.max).toBeGreaterThanOrEqual(4);
    expect(scale.ticks).toHaveLength(5);

    const geo = buildSvgAreaAndLine([1, 2, 3], 0, 4, 800, 240);
    expect(geo.coords).toHaveLength(3);
    expect(geo.linePath).toContain("M0 ");
    expect(geo.areaPath).toContain("Z");
  });
});
