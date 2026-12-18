import { describe, expect, it } from "vitest";
import {
  buildGenerationSourceDeepDive,
  describeSubSource,
  mapEcFuelCategory,
  matchIncidentToFuel,
  type GenerationDetailsPayload,
} from "./generation-analytics";

describe("generation-analytics", () => {
  it("maps Energy-Charts production types cleanly to canonical fuel categories", () => {
    expect(mapEcFuelCategory("Hydro water reservoir")).toBe("Hydro");
    expect(mapEcFuelCategory("Hydro Run-of-River")).toBe("Hydro");
    expect(mapEcFuelCategory("Wind offshore")).toBe("Wind");
    expect(mapEcFuelCategory("Nuclear")).toBe("Nuclear");
    expect(mapEcFuelCategory("Fossil gas")).toBe("Thermal");
    expect(mapEcFuelCategory("Fossil oil shale")).toBe("Thermal");
    expect(mapEcFuelCategory("Biomass")).toBe("Biomass");
    expect(mapEcFuelCategory("Solar")).toBe("Solar");
    expect(mapEcFuelCategory("Waste")).toBe("Other");
  });

  it("describes sub-sources with accurate sector and dispatch roles", () => {
    const reservoir = describeSubSource("Hydro water reservoir");
    expect(reservoir.label).toBe("Hydro water reservoir");
    expect(reservoir.sector).toMatch(/reservoir/i);

    const offshore = describeSubSource("Wind offshore");
    expect(offshore.label).toBe("Wind offshore");
    expect(offshore.sector).toMatch(/offshore/i);

    const ge100 = describeSubSource("Central CHP (≥100 MW)");
    expect(ge100.sector).toMatch(/CHP/i);
  });

  it("computes sub-sources, sectors, stats, live capture economics, trends, and station outage matches", () => {
    const details: GenerationDetailsPayload = {
      subSources: [
        {
          rawName: "Hydro water reservoir",
          fuelCategory: "Hydro",
          latestMw: 14000,
          avgMw: 13500,
          minMw: 12000,
          maxMw: 15000,
          series: [
            { timestamp: "2026-12-18T10:00:00.000Z", value: 12000 },
            { timestamp: "2026-12-18T11:00:00.000Z", value: 14000 },
          ],
        },
        {
          rawName: "Hydro Run-of-River",
          fuelCategory: "Hydro",
          latestMw: 6000,
          avgMw: 6000,
          minMw: 5800,
          maxMw: 6200,
          series: [
            { timestamp: "2026-12-18T10:00:00.000Z", value: 6000 },
            { timestamp: "2026-12-18T11:00:00.000Z", value: 6000 },
          ],
        },
      ],
      installedByTechnology: [
        { rawName: "Hydro water reservoir", fuelCategory: "Hydro", capacityMw: 20000 },
        { rawName: "Hydro Run-of-River", fuelCategory: "Hydro", capacityMw: 10000 },
      ],
      countryBreakdown: [
        { country: "Norway", code: "NO", generationMw: 20000, consumptionMw: 16000, mix: { Hydro: 18000, Wind: 2000, Nuclear: 0, Thermal: 0, Other: 0 } },
        { country: "Sweden", code: "SE", generationMw: 22000, consumptionMw: 18000, mix: { Hydro: 10000, Wind: 5000, Nuclear: 6000, Thermal: 1000, Other: 0 } },
      ],
      zonePrices: { SE3: 80, NO1: 60, FI: 70 },
      hourlyPrices: [
        { timestamp: "2026-12-18T10:00:00.000Z", priceEur: 50 },
        { timestamp: "2026-12-18T11:00:00.000Z", priceEur: 100 },
      ],
      priceZone: "SE3",
      priceSource: "Elprisetjustnu",
      incidents: [
        {
          id: "inc-aurland",
          severity: "S2",
          level: "moderate",
          category: "Generation outage",
          title: "Aurland 1 (G1) - Planned maintenance",
          detail: "280 MW unavailable",
          area: "NO5",
          country: "Norway",
          impactMw: 280,
          fuelType: "Hydro Water Reservoir",
          affectedAsset: "Aurland 1",
          status: "Active",
          tso: "Nord Pool UMM",
          startedAt: "2026-12-18 08:00",
          expectedResolution: "2026-12-20 12:00 UTC",
          age: "2h",
          summary: "Hydro turbine inspection",
        },
      ],
      measuredAt: "2026-12-18T11:00:00.000Z",
    };

    const deepDive = buildGenerationSourceDeepDive({
      fuelLabel: "Hydro",
      country: "Nordic & Baltic",
      color: "#4ba8d1",
      spanDays: 1,
      series: [
        { label: "2026-12-18 10:00", totalMw: 40000, groups: { Hydro: 18000, Wind: 12000 } },
        { label: "2026-12-18 11:00", totalMw: 40000, groups: { Hydro: 20000, Wind: 10000 } },
      ],
      totalMixPct: 50,
      activeFuelMw: 20000,
      details,
    });

    expect(deepDive.subSources).toHaveLength(2);
    expect(deepDive.subSources[0].shareOfFuelPct).toBe(70);
    expect(deepDive.subSources[1].shareOfFuelPct).toBe(30);
    expect(deepDive.sectors.length).toBeGreaterThanOrEqual(2);
    expect(deepDive.countryFootprint[0].country).toBe("Norway");
    expect(deepDive.stats.installedMw).toBe(30000);
    expect(deepDive.stats.capacityFactorPct).toBe(67);
    expect(deepDive.stats.unavailableMw).toBe(280);
    expect(deepDive.stats.activeOutageCount).toBe(1);
    expect(deepDive.trends.deltaMw).toBe(2000);
    expect(deepDive.trends.momentum).toBe("Rising");
    expect(deepDive.economics.capturedPriceEurMwh).toBeGreaterThan(75);
    expect(deepDive.economics.estimatedRevenueEurPerHour).toBeGreaterThan(0);

    const aurland = deepDive.stations.find((s) => s.id === "no-aurland");
    expect(aurland?.status).toBe("Partial outage");
    expect(aurland?.unavailableMw).toBe(280);
    expect(matchIncidentToFuel(details.incidents[0], "Hydro")).toBe(true);
    expect(matchIncidentToFuel(details.incidents[0], "Nuclear")).toBe(false);
  });
});
