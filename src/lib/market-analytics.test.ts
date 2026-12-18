import { describe, expect, it } from "vitest";
import {
  buildZoneOverviewSummary,
  computeMarketPeriodMetrics,
  computeRegionalOverviewAnalytics,
  MARKET_ZONE_CATALOG,
} from "./market-analytics";
import { SUPPORTED_MAP_ZONES } from "./zone-prices";

describe("market-analytics", () => {
  it("catalogs all 18 supported Nordic, Baltic, and border bidding zones", () => {
    expect(MARKET_ZONE_CATALOG).toHaveLength(SUPPORTED_MAP_ZONES.length);
    for (const zone of SUPPORTED_MAP_ZONES) {
      expect(MARKET_ZONE_CATALOG.some((item) => item.zone === zone)).toBe(true);
    }
  });

  it("computes intraday volatility, peak/off-peak averages, and cheapest 3-hour window", () => {
    const points = [
      { timestamp: "2026-12-10T01:00:00+01:00", value: 12 },
      { timestamp: "2026-12-10T02:00:00+01:00", value: 8 },
      { timestamp: "2026-12-10T03:00:00+01:00", value: 10 },
      { timestamp: "2026-12-10T04:00:00+01:00", value: 18 },
      { timestamp: "2026-12-10T10:00:00+01:00", value: 65 },
      { timestamp: "2026-12-10T18:00:00+01:00", value: 112 },
    ];

    const metrics = computeMarketPeriodMetrics(points, "1h");
    expect(metrics.current).toBe(112);
    expect(metrics.minimum).toBe(8);
    expect(metrics.maximum).toBe(112);
    expect(metrics.spreadEur).toBe(104);
    expect(metrics.lowHoursCount).toBe(4);
    expect(metrics.highHoursCount).toBe(1);
    expect(metrics.offPeakAvgEur).toBe(12);
    expect(metrics.peakAvgEur).toBe(88.5);
    expect(metrics.cheapestWindow3h).toEqual({
      startTime: "2026-12-10 01:00:00",
      endTime: "04:00:00",
      avgEur: 10,
    });
    expect(metrics.blocks).toHaveLength(5);
  });

  it("computes 18-zone ranking, regional spread, and connected cross-border arbitrage pairs", () => {
    const se1 = buildZoneOverviewSummary("SE1", [{ timestamp: "2026-12-10T10:00:00Z", value: 15 }]);
    const se4 = buildZoneOverviewSummary("SE4", [{ timestamp: "2026-12-10T10:00:00Z", value: 75 }]);
    const no2 = buildZoneOverviewSummary("NO2", [{ timestamp: "2026-12-10T10:00:00Z", value: 42 }]);
    const gb = buildZoneOverviewSummary("GB", [{ timestamp: "2026-12-10T10:00:00Z", value: 108 }]);

    const overview = computeRegionalOverviewAnalytics([se1, se4, no2, gb], "NO2");
    expect(overview.pricedCount).toBe(4);
    expect(overview.lowestZone?.zone).toBe("SE1");
    expect(overview.highestZone?.zone).toBe("GB");
    expect(overview.regionalSpreadEur).toBe(93);
    expect(overview.seNorthSouthSpreadEur).toBe(60);
    expect(overview.activeZoneRank).toEqual({ position: 2, total: 4 });
    expect(overview.topArbitrage?.corridorId).toBe("NO2-GB");
    expect(overview.topArbitrage?.absSpreadEur).toBe(66);
    expect(overview.topArbitrage?.cheaperZone).toBe("NO2");
    expect(overview.topArbitrage?.dearerZone).toBe("GB");
  });
});
