import { describe, expect, it } from "vitest";
import {
  INTERCONNECTOR_CORRIDORS,
  formatCorridorFlow,
  getCorridorDisplayFlow,
  getInterconnectorHeadroomMw,
  getInterconnectorUtilizationPct,
  summarizeInterconnectorHistory,
} from "./interconnectors";

describe("interconnectors contract", () => {
  it("provides directional zone-to-zone corridors with capacity and multi-range history", () => {
    expect(INTERCONNECTOR_CORRIDORS.length).toBeGreaterThanOrEqual(24);
    const labels = new Set(INTERCONNECTOR_CORRIDORS.map((c) => c.label));
    for (const required of ["SE1–SE2", "SE2–SE3", "SE3–SE4", "NO4–SE1", "NO3–SE2", "NO1–SE3", "NO5–NO1", "NO1–NO2", "NO2–DK1", "SE4–DK2", "DK1–DK2", "SE4–LT", "SE1–FI"]) {
      expect(labels.has(required)).toBe(true);
    }
    for (const corridor of INTERCONNECTOR_CORRIDORS) {
      expect(corridor.fromZone).not.toBe(corridor.toZone);
      expect(corridor.availableCapacityMw).toBeGreaterThan(0);
      expect(corridor.nominalCapacityMw).toBeGreaterThanOrEqual(corridor.availableCapacityMw);
      expect(corridor.historyByRange["1H"].length).toBeGreaterThanOrEqual(6);
      expect(corridor.historyByRange["24H"].length).toBeGreaterThanOrEqual(6);
      expect(corridor.historyByRange["7D"].length).toBeGreaterThanOrEqual(6);
      expect(corridor.historyByRange["30D"].length).toBeGreaterThanOrEqual(6);
    }
  });

  it("computes utilization percentage, headroom, formatting, and history summary accurately", () => {
    const dk1De = INTERCONNECTOR_CORRIDORS.find((c) => c.id === "DK1-DE");
    expect(dk1De).toBeTruthy();
    const util = getInterconnectorUtilizationPct(1180, 1480);
    expect(util).toBeCloseTo(79.7, 1);
    expect(getInterconnectorHeadroomMw(1180, 1480)).toBe(300);
    expect(formatCorridorFlow(1420, "MW")).toBe("1 420 MW");
    expect(formatCorridorFlow(1420, "GW")).toBe("1.42 GW");

    const latest = getCorridorDisplayFlow(dk1De!, "24H");
    expect(latest.flowMw).toBe(dk1De!.currentFlowMw);
    const summary = summarizeInterconnectorHistory(dk1De!.historyByRange["24H"]);
    expect(summary.peakFlowMw).toBeGreaterThanOrEqual(summary.avgFlowMw);
    expect(summary.avgFlowMw).toBeGreaterThanOrEqual(summary.minFlowMw);
  });
});
