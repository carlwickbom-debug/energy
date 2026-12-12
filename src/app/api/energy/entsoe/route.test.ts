import { afterEach, describe, expect, it, vi } from "vitest";
import { EntsoeProvider } from "@/lib/providers/entsoe";
import * as nordicLive from "@/lib/providers/nordic-live";
import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/energy/entsoe", () => {
  it("falls back to public live telemetry with installed capacity for Nordic & Baltic and accepts consumption alias", async () => {
    vi.spyOn(EntsoeProvider.prototype, "enabled", "get").mockReturnValue(true);
    vi.spyOn(EntsoeProvider.prototype, "fetchDataset").mockRejectedValue(new Error("aborted"));

    vi.spyOn(nordicLive, "fetchStatnettOverviewWithFallback").mockResolvedValue({
      measuredAt: "2026-12-08T18:00:00.000Z",
      countries: {
        "Nordic & Baltic": {
          country: "Nordic & Baltic",
          code: "TOTAL",
          generationMw: 64000,
          consumptionMw: 62000,
          netExchangeMw: 2000,
          mix: { Nuclear: 8000, Hydro: 34000, Wind: 15000, Thermal: 5000, Other: 2000 },
        },
        Sweden: {
          country: "Sweden",
          code: "SE",
          generationMw: 22000,
          consumptionMw: 17000,
          netExchangeMw: 5000,
          mix: { Nuclear: 6000, Hydro: 10000, Wind: 5000, Thermal: 1000, Other: 0 },
        },
      },
    });
    vi.spyOn(nordicLive, "fetchEnergyChartsPower").mockResolvedValue({
      timestamps: ["2026-12-08T16:00:00.000Z", "2026-12-08T17:00:00.000Z"],
      byType: { Hydro: [10000, 10500], Wind: [4000, 4200] },
      loadSeries: [14000, 15000],
      renewableShareGen: [80, 82],
    });
    vi.spyOn(nordicLive, "fetchEnergyChartsInstalled").mockResolvedValue({
      totalMw: 32000,
      byTechnology: [{ name: "Hydro", capacityMw: 20000, pct: 63 }],
    });
    vi.spyOn(nordicLive, "fetchEnerginetRealtime").mockResolvedValue([]);

    const genRes = await GET(
      new Request("http://127.0.0.1:3000/api/energy/entsoe?country=Nordic%20%26%20Baltic&dataset=generation"),
    );
    expect(genRes.status).toBe(200);
    const genBody = await genRes.json();
    expect(genBody.status).toBe("ok");
    expect(genBody.installedCapacityMw).toBe(128000);
    expect(genBody.data.length).toBeGreaterThan(2);

    const consRes = await GET(
      new Request("http://127.0.0.1:3000/api/energy/entsoe?country=Sweden&dataset=consumption"),
    );
    expect(consRes.status).toBe(200);
    const consBody = await consRes.json();
    expect(consBody.status).toBe("ok");
    expect(consBody.data.length).toBeGreaterThan(1);
    expect(consBody.data[0].category).toBe("consumption");
  });
});
