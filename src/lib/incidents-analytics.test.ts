import { describe, expect, it } from "vitest";
import {
  buildIncidentImpactSummary,
  buildIncidentTimeline,
  describeIncidentAreaImpact,
  getIncidentDisruptedMw,
  getIncidentGeoAnchor,
  isIncidentProduction,
  sortIncidentsByPriority,
} from "./incidents-analytics";
import { resolveTimeWindow } from "./time-granularity";
import type { SystemIncident } from "./incidents";

function makeSampleIncidents(): SystemIncident[] {
  return [
    {
      id: "umm-gen-1",
      severity: "S3",
      level: "high",
      category: "Generation Availability",
      title: "Forsmark 2 (G21) · Turbine Trip",
      detail: "SE3 · 1120 MW unavailable",
      area: "SE3",
      country: "Sweden",
      impactMw: 1120,
      installedMw: 1120,
      availableMw: 0,
      unavailabilityType: "Forced",
      fuelType: "Nuclear",
      affectedAsset: "Forsmark 2",
      status: "Active · Unavailable",
      tso: "Forsmarks Kraftgrupp AB",
      startedAt: "12-11 08:00 UTC",
      expectedResolution: "12-13 18:00 UTC",
      startIso: "2026-12-11T08:00:00.000Z",
      stopIso: "2026-12-13T18:00:00.000Z",
      age: "4h",
      summary: "Unplanned turbine valve inspection.",
      externalUrl: "https://umm.nordpoolgroup.com/#/messages/umm-gen-1",
    },
    {
      id: "umm-trans-1",
      severity: "S2",
      level: "moderate",
      category: "Transmission Notice",
      title: "NO1 → SE3 · Reconstruction",
      detail: "SE3 · 500 MW unavailable",
      area: "NO1",
      country: "Norway",
      impactMw: 500,
      installedMw: 2145,
      availableMw: 1645,
      unavailabilityType: "Planned",
      affectedAsset: "420ADAL-FROGNER",
      affectedCorridors: [
        { name: "NO1 → SE3", inArea: "NO1", outArea: "SE3", installedMw: 2145, availableMw: 1645, unavailableMw: 500 },
      ],
      status: "Active · Unavailable",
      tso: "Statnett SF",
      startedAt: "12-11 06:00 UTC",
      expectedResolution: "12-12 18:00 UTC",
      startIso: "2026-12-11T06:00:00.000Z",
      stopIso: "2026-12-12T18:00:00.000Z",
      age: "6h",
      summary: "Cross-border line maintenance.",
      corridorId: "NO1-SE3",
      externalUrl: "https://umm.nordpoolgroup.com/#/messages/umm-trans-1",
    },
  ];
}

describe("incidents-analytics", () => {
  it("computes production vs distribution KPIs and forced outage share", () => {
    const nowMs = Date.parse("2026-12-11T12:00:00.000Z");
    const summary = buildIncidentImpactSummary(
      makeSampleIncidents(),
      {
        country: "Nordic & Baltic",
        liveGenerationMw: 42_000,
        liveConsumptionMw: 40_000,
        netExchangeMw: 2_000,
        installedCapacityMw: 85_000,
      },
      nowMs,
    );

    expect(summary.activeCount).toBe(2);
    expect(summary.ongoingNowCount).toBe(2);
    expect(summary.productionMw).toBe(1120);
    expect(summary.distributionMw).toBe(500);
    expect(summary.totalImpactMw).toBe(1620);
    expect(summary.forcedMw).toBe(1120);
    expect(summary.plannedMw).toBe(500);
    expect(summary.forcedSharePct).toBe(69);
    expect(summary.corridorsAffectedCount).toBe(1);
    expect(summary.pctOfLiveGeneration).toBe(2.7);
  });

  it("decomposes incident impact across hourly and daily time buckets", () => {
    const win = resolveTimeWindow({
      range: "24H",
      granularity: "hourly",
      now: new Date("2026-12-11T16:00:00.000Z"),
    });
    const series = buildIncidentTimeline(makeSampleIncidents(), win, 40_000);
    expect(series.length).toBeGreaterThanOrEqual(8);
    const activePoint = series[series.length - 1];
    expect(activePoint.productionMw).toBe(1120);
    expect(activePoint.distributionMw).toBe(500);
    expect(activePoint.totalMw).toBe(1620);
    expect(activePoint.activeCount).toBe(2);
  });

  it("maps zone/corridor coordinates and generates area impact analysis", () => {
    const incidents = makeSampleIncidents();
    const genAnchor = getIncidentGeoAnchor(incidents[0]);
    expect(genAnchor.zoneCode).toBe("SE3");
    expect(genAnchor.isCorridor).toBe(false);

    const transAnchor = getIncidentGeoAnchor(incidents[1]);
    expect(transAnchor.isCorridor).toBe(true);
    expect(transAnchor.corridorId).toBe("NO1-SE3");

    const prodImpact = describeIncidentAreaImpact(
      incidents[0],
      {
        country: "Sweden",
        liveGenerationMw: 16_000,
        liveConsumptionMw: 14_500,
        netExchangeMw: 1_500,
        installedCapacityMw: 35_000,
      },
      Date.parse("2026-12-11T12:00:00.000Z"),
    );
    expect(prodImpact.scopeLabel).toBe("Production Outage");
    expect(prodImpact.unitOutagePct).toBe(100);
    expect(prodImpact.productionEffect).toContain("Nuclear");

    const distImpact = describeIncidentAreaImpact(
      incidents[1],
      {
        country: "Norway",
        liveGenerationMw: 18_000,
        liveConsumptionMw: 16_000,
        netExchangeMw: 2_000,
        installedCapacityMw: 38_000,
      },
      Date.parse("2026-12-11T12:00:00.000Z"),
    );
    expect(distImpact.scopeLabel).toBe("Distribution & Transmission Constraint");
    expect(distImpact.distributionEffect).toContain("NO1 → SE3");
  });

  it("classifies system notices vs generation and sorts incidents by disrupted capacity per segment", () => {
    const base = makeSampleIncidents();
    const nowMs = Date.parse("2026-12-11T12:00:00.000Z");
    const extra: SystemIncident[] = [
      {
        ...base[0],
        id: "umm-gen-small",
        severity: "S3",
        impactMw: 150,
        title: "Small CHP · Boiler check",
        unavailabilityType: "Planned",
      },
      {
        ...base[1],
        id: "umm-tx-big",
        severity: "S2",
        impactMw: 1400,
        title: "SE3 → DK1 · Major HVDC derate",
      },
      {
        ...base[1],
        id: "statnett-frequency-excursion",
        severity: "S3",
        level: "high",
        category: "Frequency Excursion",
        impactMw: 0,
        title: "Grid frequency 49.89 Hz",
      },
    ];

    const all = [...extra, ...base];
    expect(isIncidentProduction(base[0])).toBe(true);
    expect(isIncidentProduction(base[1])).toBe(false);
    expect(isIncidentProduction(extra[2])).toBe(false);
    expect(getIncidentDisruptedMw(base[1])).toBe(500);

    const sortedAll = sortIncidentsByPriority(all, nowMs);
    // Frequency excursion should lead ongoing alerts, followed by highest MW impact per segment
    expect(sortedAll[0].id).toBe("statnett-frequency-excursion");
    expect(sortedAll[1].id).toBe("umm-tx-big");
    expect(sortedAll[2].id).toBe("umm-gen-1");

    const productionOnly = sortIncidentsByPriority(all.filter(isIncidentProduction), nowMs);
    expect(productionOnly.map((i) => i.id)).toEqual(["umm-gen-1", "umm-gen-small"]);

    const distributionOnly = sortIncidentsByPriority(all.filter((i) => !isIncidentProduction(i)), nowMs);
    expect(distributionOnly.map((i) => i.id)).toEqual([
      "statnett-frequency-excursion",
      "umm-tx-big",
      "umm-trans-1",
    ]);
  });
});
