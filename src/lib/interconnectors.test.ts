import { describe, expect, it } from "vitest";
import {
  CORRIDOR_METADATA,
  formatCorridorFlow,
  getCorridorDisplayFlow,
  getInterconnectorHeadroomMw,
  getInterconnectorUtilizationPct,
  summarizeInterconnectorHistory,
  type InterconnectorCorridor,
} from "./interconnectors";

describe("interconnectors contract", () => {
  it("provides directional zone-to-zone corridor metadata across Nordic, Baltic, GB, DE & PL", () => {
    expect(CORRIDOR_METADATA.length).toBeGreaterThanOrEqual(24);
    const labels = new Set(CORRIDOR_METADATA.map((c) => c.label));
    for (const required of ["SE1–SE2", "SE2–SE3", "SE3–SE4", "NO4–SE1", "NO3–SE2", "NO1–SE3", "NO5–NO1", "NO1–NO2", "NO2–DK1", "SE4–DK2", "DK1–DK2", "SE4–LT", "SE1–FI"]) {
      expect(labels.has(required)).toBe(true);
    }
    for (const corridor of CORRIDOR_METADATA) {
      expect(corridor.fromZone).not.toBe(corridor.toZone);
      expect(corridor.nominalCapacityMw).toBeGreaterThan(0);
    }
  });

  it("computes utilization percentage, headroom, formatting, and history summary accurately", () => {
    const dk1DeMeta = CORRIDOR_METADATA.find((c) => c.id === "DK1-DE");
    expect(dk1DeMeta).toBeTruthy();

    const dk1De: InterconnectorCorridor = {
      ...dk1DeMeta!,
      availableCapacityMw: 1480,
      currentFlowMw: 1180,
      status: "normal",
      statusNote: "Live Energinet telemetry",
      fromPriceEur: 54.8,
      toPriceEur: 74.2,
      dataSource: "Energinet PowerSystemRightNow",
      historyByRange: {
        "1H": [{ label: "Now", flowMw: 1180, capacityMw: 1480, utilizationPct: 79.7, priceSpreadEur: 19.4 }],
        "24H": [
          { label: "00:00", flowMw: 900, capacityMw: 1480, utilizationPct: 60.8, priceSpreadEur: 15.0 },
          { label: "24:00", flowMw: 1180, capacityMw: 1480, utilizationPct: 79.7, priceSpreadEur: 19.4 },
        ],
        "7D": [{ label: "Mon", flowMw: 1050, capacityMw: 1480, utilizationPct: 70.9, priceSpreadEur: 17.2 }],
        "30D": [{ label: "W-1", flowMw: 1020, capacityMw: 1480, utilizationPct: 68.9, priceSpreadEur: 16.5 }],
      },
    };

    const util = getInterconnectorUtilizationPct(1180, 1480);
    expect(util).toBeCloseTo(79.7, 1);
    expect(getInterconnectorHeadroomMw(1180, 1480)).toBe(300);
    expect(formatCorridorFlow(1420, "MW")).toBe("1 420 MW");
    expect(formatCorridorFlow(1420, "GW")).toBe("1.42 GW");

    const latest = getCorridorDisplayFlow(dk1De, "24H");
    expect(latest.flowMw).toBe(dk1De.currentFlowMw);
    const summary = summarizeInterconnectorHistory(dk1De.historyByRange["24H"]);
    expect(summary.peakFlowMw).toBeGreaterThanOrEqual(summary.avgFlowMw);
    expect(summary.avgFlowMw).toBeGreaterThanOrEqual(summary.minFlowMw);
  });
});
