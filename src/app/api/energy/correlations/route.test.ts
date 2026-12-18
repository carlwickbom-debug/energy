import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import * as nordicLive from "@/lib/providers/nordic-live";

describe("GET /api/energy/correlations", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 400 when zone or range parameter is invalid", async () => {
    const badZoneRes = await GET(new Request("http://localhost:3000/api/energy/correlations?zone=INVALID&range=24H"));
    expect(badZoneRes.status).toBe(400);

    const badRangeRes = await GET(new Request("http://localhost:3000/api/energy/correlations?zone=SE3&range=99D"));
    expect(badRangeRes.status).toBe(400);
  });

  it("returns validated correlation payload when upstream live dataset loads", async () => {
    vi.spyOn(nordicLive, "fetchCorrelationsDataset").mockResolvedValueOnce({
      status: "ok",
      dataStatus: "live",
      updatedAt: "2026-12-12T12:00:00.000Z",
      range: "24H",
      resolution: "hourly",
      selectedZone: "SE3",
      zoneDetails: {
        SE3: {
          zone: "SE3",
          label: "SE3 · Svealand (Stockholm/Forsmark)",
          country: "Sweden",
          priceProvider: "Elprisetjustnu.se",
          loadProvider: "Energy-Charts SE load (60% SE3 share)",
          historical: [
            { timestamp: "2026-12-12T08:00:00.000Z", label: "08:00", consumptionMw: 9500, priceEur: 55, phase: "historical", priceMethod: "actual" },
            { timestamp: "2026-12-12T09:00:00.000Z", label: "09:00", consumptionMw: 10800, priceEur: 74, phase: "historical", priceMethod: "actual" },
          ],
          predicted: [
            { timestamp: "2026-12-12T10:00:00.000Z", label: "10:00", consumptionMw: 11200, priceEur: 80, priceLowEur: 72, priceHighEur: 88, phase: "predicted", priceMethod: "day-ahead" },
          ],
          regression: {
            sampleCount: 2,
            pearsonR: 0.99,
            rSquared: 0.98,
            slopeEurPerGw: 14.62,
            interceptEur: -83.85,
            rmseEur: 0,
            avgPriceEur: 64.5,
            avgConsumptionMw: 10150,
            minPriceEur: 55,
            maxPriceEur: 74,
            minConsumptionMw: 9500,
            maxConsumptionMw: 10800,
          },
          lagCorrelations: [{ lagSteps: 0, label: "Same step (0)", pearsonR: 0.99 }],
          tier: {
            tier: "strong-positive",
            label: "Strong positive coupling",
            shortLabel: "Strong +",
            description: "Spot price climbs sharply alongside higher electricity consumption",
          },
        },
      },
      timeScale: [],
    });

    const response = await GET(new Request("http://localhost:3000/api/energy/correlations?zone=SE3&range=24H"));
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Data-Status")).toBe("live");

    const body = await response.json();
    expect(body.status).toBe("ok");
    expect(body.selectedZone).toBe("SE3");
    expect(body.zoneDetails.SE3.regression.pearsonR).toBe(0.99);
  });

  it("returns 503 when upstream correlation providers fail", async () => {
    vi.spyOn(nordicLive, "fetchCorrelationsDataset").mockRejectedValueOnce(new Error("upstream down"));
    const response = await GET(new Request("http://localhost:3000/api/energy/correlations?zone=NO1&range=7D"));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.dataStatus).toBe("unavailable");
  });
});
