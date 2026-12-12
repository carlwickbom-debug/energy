import { describe, expect, it } from "vitest";
import { CORRIDOR_METADATA, type InterconnectorCorridor } from "./interconnectors";
import {
  buildZoneHourlyChart,
  classifyZonePriceTier,
  computeZonePriceComparison,
  formatCompactZonePrice,
  getZonePriceSourceMeta,
  isSupportedMapZone,
} from "./zone-prices";

function makeCorridor(id: string, currentFlowMw = 900, availableCapacityMw = 1400): InterconnectorCorridor {
  const meta = CORRIDOR_METADATA.find((c) => c.id === id)!;
  return {
    ...meta,
    availableCapacityMw,
    currentFlowMw,
    status: "normal",
    statusNote: "Active transfer",
    fromPriceEur: null,
    toPriceEur: null,
    dataSource: "Test TSO",
    historyByRange: {
      "1H": [],
      "24H": [],
      "7D": [],
      "30D": [],
    },
  };
}

describe("zone-prices helpers", () => {
  it("classifies spot price tiers accurately including negative and missing values", () => {
    expect(classifyZonePriceTier(-4.2).tier).toBe("low");
    expect(classifyZonePriceTier(-4.2).label).toContain("Negative");
    expect(classifyZonePriceTier(18.5).tier).toBe("low");
    expect(classifyZonePriceTier(44.2).tier).toBe("moderate");
    expect(classifyZonePriceTier(79.9).tier).toBe("elevated");
    expect(classifyZonePriceTier(124.0).tier).toBe("high");
    expect(classifyZonePriceTier(null).tier).toBe("unknown");
  });

  it("formats compact map price pill strings cleanly without decimals", () => {
    expect(formatCompactZonePrice(36.7)).toBe("37€");
    expect(formatCompactZonePrice(-0.2)).toBe("0€");
    expect(formatCompactZonePrice(null)).toBe("—");
  });

  it("computes cross-zone averages, rank, and interconnector spreads for a target zone", () => {
    const zonePrices = {
      SE1: 12.0,
      SE2: 18.0,
      SE3: 45.0,
      DK1: 75.0,
      NO1: 42.0,
    };
    const corridors = [makeCorridor("SE2-SE3"), makeCorridor("SE3-DK1"), makeCorridor("NO1-SE3")];
    const summary = computeZonePriceComparison(zonePrices, "SE3", corridors);

    expect(summary.priceEur).toBe(45);
    expect(summary.tier.tier).toBe("moderate");
    expect(summary.pricedZoneCount).toBe(5);
    expect(summary.nordicAverageEur).toBe(38.4);
    expect(summary.deltaVsAvgEur).toBe(6.6);
    expect(summary.rank).toEqual({ position: 4, total: 5 });

    const dk1Link = summary.connectedCorridors.find((c) => c.corridorId === "SE3-DK1");
    expect(dk1Link?.peerZone).toBe("DK1");
    expect(dk1Link?.direction).toBe("export");
    expect(dk1Link?.spreadEur).toBe(30);

    const se2Link = summary.connectedCorridors.find((c) => c.corridorId === "SE2-SE3");
    expect(se2Link?.peerZone).toBe("SE2");
    expect(se2Link?.direction).toBe("import");
    expect(se2Link?.spreadEur).toBe(-27);
  });

  it("builds valid hourly chart geometry and validates supported zones", () => {
    const chart = buildZoneHourlyChart([
      { timestamp: "2026-12-11T00:00:00Z", label: "00:00", priceEur: 22.5 },
      { timestamp: "2026-12-11T08:00:00Z", label: "08:00", priceEur: 68.4, isCurrent: true },
      { timestamp: "2026-12-11T16:00:00Z", label: "16:00", priceEur: 49.1 },
    ]);

    expect(chart.minEur).toBe(22.5);
    expect(chart.maxEur).toBe(68.4);
    expect(chart.peakLabel).toBe("08:00");
    expect(chart.troughLabel).toBe("00:00");
    expect(chart.linePath).toMatch(/^M\d/);
    expect(chart.areaPath).toMatch(/Z$/);

    expect(isSupportedMapZone("SE3")).toBe(true);
    expect(isSupportedMapZone("GB")).toBe(true);
    expect(isSupportedMapZone("UNKNOWN")).toBe(false);
    expect(getZonePriceSourceMeta("GB").provider).toContain("Elexon");
  });
});
