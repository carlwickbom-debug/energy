import { describe, expect, it } from "vitest";
import { buildSystemRiskAnalysis } from "./risk-analytics";
import type { SystemIncident } from "./incidents";

const BASE_INCIDENTS: SystemIncident[] = [
  {
    id: "umm-forced-1",
    severity: "S1",
    level: "high",
    category: "Generation outage",
    title: "Ringhals 4 forced reactor trip",
    detail: "Unplanned shutdown following turbine valve fault",
    area: "SE3",
    country: "Sweden",
    impactMw: 1130,
    unavailabilityType: "Forced",
    fuelType: "Nuclear",
    affectedAsset: "Ringhals 4",
    status: "Active",
    tso: "Svenska kraftnät",
    startedAt: "2026-12-18 06:00",
    expectedResolution: "2026-12-22 18:00",
    startIso: "2026-12-18T06:00:00Z",
    stopIso: "2026-12-22T18:00:00Z",
    age: "7h",
    summary: "Forced nuclear outage",
  },
  {
    id: "umm-planned-1",
    severity: "S2",
    level: "moderate",
    category: "Generation maintenance",
    title: "Messaure hydro unit 2 planned maintenance",
    detail: "Scheduled turbine overhaul",
    area: "SE1",
    country: "Sweden",
    impactMw: 450,
    unavailabilityType: "Planned",
    fuelType: "Hydro",
    affectedAsset: "Messaure G2",
    status: "Scheduled",
    tso: "Svenska kraftnät",
    startedAt: "2026-12-19 00:00",
    expectedResolution: "2026-12-23 23:00",
    startIso: "2026-12-19T00:00:00Z",
    stopIso: "2026-12-23T23:00:00Z",
    age: "1d",
    summary: "Scheduled hydro overhaul",
  },
  {
    id: "umm-tx-1",
    severity: "S2",
    level: "moderate",
    category: "Transmission",
    title: "SE3-FI Fenno-Skan corridor derating",
    detail: "Forced line limitation",
    area: "SE3-FI",
    country: "Finland",
    impactMw: 300,
    unavailabilityType: "Forced",
    affectedAsset: "Fenno-Skan 1",
    status: "Active",
    tso: "Fingrid",
    startedAt: "2026-12-18 02:00",
    expectedResolution: "2026-12-20 12:00",
    startIso: "2026-12-18T02:00:00Z",
    stopIso: "2026-12-20T12:00:00Z",
    age: "11h",
    summary: "Cross-border cable limit",
  },
];

describe("buildSystemRiskAnalysis", () => {
  it("computes evaluation KPIs, net surplus/deficit, sectors, outages, and winter outlook accurately", () => {
    const payload = buildSystemRiskAnalysis({
      country: "Nordic & Baltic",
      nowIso: "2026-12-18T12:00:00Z",
      resolution: "hourly",
      overview: {
        measuredAt: "2026-12-18T12:00:00Z",
        countries: {
          "Nordic & Baltic": {
            country: "Nordic & Baltic",
            code: "NB",
            generationMw: 54000,
            consumptionMw: 52000,
            netExchangeMw: 2000,
            mix: { Hydro: 28000, Wind: 12000, Nuclear: 7500, Thermal: 4000, Other: 2500 },
          },
          Sweden: {
            country: "Sweden",
            code: "SE",
            generationMw: 21000,
            consumptionMw: 17000,
            netExchangeMw: 4000,
            mix: { Hydro: 9500, Nuclear: 6000, Wind: 4500, Thermal: 1000, Other: 0 },
          },
          Norway: {
            country: "Norway",
            code: "NO",
            generationMw: 20000,
            consumptionMw: 16500,
            netExchangeMw: 3500,
            mix: { Hydro: 17500, Wind: 2200, Nuclear: 0, Thermal: 300, Other: 0 },
          },
          Finland: {
            country: "Finland",
            code: "FI",
            generationMw: 9000,
            consumptionMw: 12500,
            netExchangeMw: -3500,
            mix: { Nuclear: 1500, Hydro: 1000, Wind: 3500, Thermal: 3000, Other: 0 },
          },
        },
      },
      frequency: {
        currentHz: 49.94,
        minHz: 49.91,
        maxHz: 50.03,
        measuredAt: "2026-12-18T12:00:00Z",
      },
      installedByFuel: {
        Hydro: 48000,
        Wind: 24000,
        Nuclear: 11000,
        Thermal: 12000,
        Biomass: 5000,
        Solar: 4000,
      },
      incidents: BASE_INCIDENTS,
      nve: {
        latestDate: "2026-12-16",
        nationalFillPct: 62.5,
        nationalStoredTwh: 54.4,
        nationalCapacityTwh: 87.0,
        nationalChangePct: -2.1,
        areas: [],
        history: [],
      },
      windForecastSpread: { spreadPct: -9.5, dayAheadMw: 4200, intradayMw: 3800 },
      zonePrices: { SE1: 28, SE3: 55, SE4: 82, NO1: 60, NO2: 78, FI: 94, DK1: 71 },
      powerSeries: {
        timestamps: [
          "2026-12-18T00:00:00Z",
          "2026-12-18T03:00:00Z",
          "2026-12-18T06:00:00Z",
          "2026-12-18T09:00:00Z",
          "2026-12-18T12:00:00Z",
        ],
        byType: {
          "Hydro water reservoir": [24000, 25000, 26000, 27000, 28000],
          "Wind onshore": [8000, 9000, 10000, 11000, 12500],
          Nuclear: [8500, 8400, 8200, 7700, 7500],
          "Fossil gas": [4000, 4000, 4000, 4000, 4000],
        },
        loadSeries: [49000, 50000, 51500, 52000, 51800],
      },
    });

    // Core KPIs present
    expect(payload.kpis).toHaveLength(8);
    expect(payload.balance.netBalanceMw).toBe(2000);
    expect(payload.balance.surplusCountries).toBe(2);
    expect(payload.balance.deficitCountries).toBe(1);
    expect(payload.balance.totalDeficitMw).toBe(3500);
    expect(payload.balance.series.length).toBe(5);

    // Outage classification split
    expect(payload.outages.forcedTotalMw).toBe(1430);
    expect(payload.outages.plannedTotalMw).toBe(450);
    expect(payload.outages.forcedCount).toBe(2);
    expect(payload.outages.plannedCount).toBe(1);
    expect(payload.outages.transmissionNoticeCount).toBe(1);
    expect(payload.outages.timeline).toHaveLength(14);
    expect(payload.outages.peakOverlapDate).toBe("2026-12-19");
    expect(payload.outages.peakOverlapMw).toBe(1880);

    // Trending vs failing sources
    expect(payload.momentum.trending.some((s) => s.fuel === "Wind")).toBe(true);
    expect(payload.momentum.failing.some((s) => s.fuel === "Nuclear")).toBe(true);
    const nuclearSector = payload.sectors.find((s) => s.fuel === "Nuclear");
    expect(nuclearSector?.forcedOutageMw).toBe(1130);
    expect(nuclearSector?.status).toBe("Degraded");

    // Seasonal December winter profile + NVE delta vs Dec median (70%)
    expect(payload.seasonal.seasonName).toBe("Winter heating peak");
    expect(payload.seasonal.nveSeasonalMedianPct).toBe(70);
    expect(payload.seasonal.nveDeltaPct).toBe(-7.5);

    // Upward price pressure driven by forced outages + below-median hydro + winter heating + negative wind spread
    expect(payload.summary.pricePressure).toBe("Upward");
    expect(payload.outlook.horizons).toHaveLength(3);
    expect(payload.prices.spreadEurMwh).toBe(66);
    expect(payload.prices.minZone).toBe("SE1");
    expect(payload.prices.maxZone).toBe("FI");
  });

  it("identifies downward price bias during summer surplus and above-median hydro fill", () => {
    const payload = buildSystemRiskAnalysis({
      country: "Norway",
      nowIso: "2026-07-15T12:00:00Z",
      overview: {
        measuredAt: "2026-07-15T12:00:00Z",
        countries: {
          Norway: {
            country: "Norway",
            code: "NO",
            generationMw: 16500,
            consumptionMw: 11000,
            netExchangeMw: 5500,
            mix: { Hydro: 14500, Wind: 2000, Nuclear: 0, Thermal: 0, Other: 0 },
          },
        },
      },
      frequency: { currentHz: 50.01, minHz: 49.99, maxHz: 50.02, measuredAt: "2026-07-15T12:00:00Z" },
      installedByFuel: { Hydro: 34000, Wind: 5200 },
      incidents: [],
      nve: {
        latestDate: "2026-07-14",
        nationalFillPct: 88.0,
        nationalStoredTwh: 76.5,
        nationalCapacityTwh: 87.0,
        nationalChangePct: 1.8,
        areas: [],
        history: [],
      },
      windForecastSpread: { spreadPct: 8.2, dayAheadMw: 1400, intradayMw: 1515 },
      zonePrices: { NO1: 18, NO2: 24, NO3: 9, NO4: 6, NO5: 19 },
    });

    expect(payload.summary.adequacyStatus).toBe("Adequate");
    expect(payload.summary.pricePressure).toBe("Downward");
    expect(payload.summary.disruptionRisk).toBe("Low");
    expect(payload.seasonal.seasonName).toBe("Summer low-load & maintenance");
    expect(payload.balance.status).toBe("Surplus exporter");
  });
});
