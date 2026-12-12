import { beforeEach, describe, expect, it } from "vitest";
import {
  clearNordicLiveCache,
  fetchEnerginetForecastSpreadPct,
  fetchStatnettOverviewWithFallback,
  NordicLiveProvider,
} from "./nordic-live";
import { getProvider, providerRegistry } from "./registry";

beforeEach(() => {
  clearNordicLiveCache();
});

describe("provider framework", () => {
  it("returns normalized live points from Statnett open data", async () => {
    const fakeStatnett = {
      MeasuredAt: Date.UTC(2026, 11, 7, 12, 0, 0),
      ProductionData: [null, { value: "18\u00a0500" }, { value: "4\u00a0200" }, { value: "16\u00a0800" }, { value: "9\u00a0100" }, { value: "650" }, { value: "520" }, { value: "410" }, { value: "50\u00a0180" }],
      NuclearData: [null, { value: "6\u00a0400" }],
      HydroData: [null, { value: "7\u00a0900" }],
      WindData: [null, { value: "3\u00a0200" }],
      ThermalData: [null, { value: "1\u00a0000" }],
      NotSpecifiedData: [null, { value: "0" }],
      ConsumptionData: [null, { value: "14\u00a0800" }],
      NetExchangeData: [null, { value: "3\u00a0700" }],
    };

    const provider = new NordicLiveProvider(
      async () => new Response(JSON.stringify(fakeStatnett), { status: 200 }),
    );
    const points = await provider.getOverview("Sweden");
    expect(points).toHaveLength(4);
    expect(points[0].country).toBe("Sweden");
    expect(points[0].status).toBe("live");
    expect(points[0].value).toBe(18500);
    expect(points[0].source).toBe("Statnett & Nordic TSO Open Data");
  });

  it("registers the live Nordic provider by id", () => {
    expect(providerRegistry).toHaveLength(1);
    expect(getProvider("nordic-live-tso")?.enabled).toBe(true);
  });

  it("falls back to live Energy-Charts and Energinet telemetry when Statnett fails", async () => {
    const fakeFetch = async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("driftsdata.statnett.no")) {
        return new Response("upstream error", { status: 503 });
      }
      if (url.includes("api.energy-charts.info/public_power")) {
        return new Response(
          JSON.stringify({
            unix_seconds: [1765213200],
            production_types: [
              { name: "Hydro water reservoir", data: [9000] },
              { name: "Wind onshore", data: [3000] },
              { name: "Load", data: [10500] },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("api.energidataservice.dk/dataset/PowerSystemRightNow")) {
        return new Response(
          JSON.stringify({
            records: [
              {
                Minutes1UTC: "2026-12-08T18:00:00",
                ProductionGe100MW: 1200,
                ProductionLt100MW: 300,
                SolarPower: 50,
                OffshoreWindPower: 1400,
                OnshoreWindPower: 800,
                Exchange_Sum: 250,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const overview = await fetchStatnettOverviewWithFallback(fakeFetch);
    expect(overview.countries.Sweden.generationMw).toBe(12000);
    expect(overview.countries.Denmark.consumptionMw).toBe(4000);
    expect(overview.countries["Nordic & Baltic"].generationMw).toBeGreaterThan(12000);
  });

  it("computes forecast spread using ForecastCurrent when Forecast1Hour and ForecastIntraday are null", async () => {
    const fakeFetch = async () =>
      new Response(
        JSON.stringify({
          records: [
            { ForecastDayAhead: 1000, Forecast1Hour: null, ForecastIntraday: null, ForecastCurrent: 1120 },
          ],
        }),
        { status: 200 },
      );
    const spread = await fetchEnerginetForecastSpreadPct(fakeFetch);
    expect(spread.spreadPct).toBe(12);
    expect(spread.dayAheadMw).toBe(1000);
    expect(spread.intradayMw).toBe(1120);
  });
});
