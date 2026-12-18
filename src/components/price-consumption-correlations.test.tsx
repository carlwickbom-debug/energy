import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PriceConsumptionCorrelations } from "./price-consumption-correlations";

const makePoints = (phase: "historical" | "predicted", basePrice: number, baseLoad: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    timestamp: new Date(Date.UTC(2026, 11, 12, i, 0, 0)).toISOString(),
    label: phase === "historical" ? `${String(i).padStart(2, "0")}:00` : `+${i + 1}h`,
    consumptionMw: baseLoad + i * 250,
    priceEur: Number((basePrice + i * 2.1).toFixed(2)),
    ...(phase === "predicted"
      ? {
          priceLowEur: Number((basePrice + i * 2.1 - 4).toFixed(2)),
          priceHighEur: Number((basePrice + i * 2.1 + 4).toFixed(2)),
          priceMethod: i < 2 ? ("day-ahead" as const) : ("load-regression" as const),
        }
      : { priceMethod: "actual" as const }),
    phase,
  }));

const mockPayload = {
  status: "ok",
  dataStatus: "live" as const,
  updatedAt: "2026-12-12T18:00:00.000Z",
  range: "24H" as const,
  resolution: "hourly" as const,
  selectedZone: "SE3",
  zoneDetails: {
    SE3: {
      zone: "SE3",
      label: "SE3 · Svealand (Stockholm/Forsmark)",
      country: "Sweden",
      priceProvider: "Elprisetjustnu.se",
      loadProvider: "Energy-Charts SE load (60% SE3 share)",
      historical: makePoints("historical", 35, 9200, 8),
      predicted: makePoints("predicted", 51, 10800, 6),
      regression: {
        sampleCount: 8,
        pearsonR: 0.94,
        rSquared: 0.88,
        slopeEurPerGw: 8.4,
        interceptEur: -42.1,
        rmseEur: 3.1,
        avgPriceEur: 42.3,
        avgConsumptionMw: 10075,
        minPriceEur: 35,
        maxPriceEur: 49.7,
        minConsumptionMw: 9200,
        maxConsumptionMw: 10950,
      },
      lagCorrelations: [
        { lagSteps: -2, label: "Price leads -2", pearsonR: 0.72 },
        { lagSteps: -1, label: "Price leads -1", pearsonR: 0.84 },
        { lagSteps: 0, label: "Same step (0)", pearsonR: 0.94 },
        { lagSteps: 1, label: "Price lags +1", pearsonR: 0.81 },
        { lagSteps: 2, label: "Price lags +2", pearsonR: 0.68 },
      ],
      tier: {
        tier: "strong-positive" as const,
        label: "Strong positive coupling",
        shortLabel: "Strong +",
        description: "Spot price climbs sharply alongside higher electricity consumption",
      },
    },
    NO2: {
      zone: "NO2",
      label: "NO2 · Sørlandet (Kristiansand)",
      country: "Norway",
      priceProvider: "Hvakosterstrommen.no",
      loadProvider: "Energy-Charts NO load (22% NO2 share)",
      historical: makePoints("historical", 48, 3400, 8),
      predicted: makePoints("predicted", 62, 3800, 6),
      regression: {
        sampleCount: 8,
        pearsonR: 0.42,
        rSquared: 0.18,
        slopeEurPerGw: 3.8,
        interceptEur: 34.2,
        rmseEur: 4.5,
        avgPriceEur: 55.2,
        avgConsumptionMw: 4275,
        minPriceEur: 48,
        maxPriceEur: 62.7,
        minConsumptionMw: 3400,
        maxConsumptionMw: 5150,
      },
      lagCorrelations: [
        { lagSteps: -2, label: "Price leads -2", pearsonR: 0.2 },
        { lagSteps: -1, label: "Price leads -1", pearsonR: 0.31 },
        { lagSteps: 0, label: "Same step (0)", pearsonR: 0.42 },
        { lagSteps: 1, label: "Price lags +1", pearsonR: 0.36 },
        { lagSteps: 2, label: "Price lags +2", pearsonR: 0.19 },
      ],
      tier: {
        tier: "moderate-positive" as const,
        label: "Moderate positive coupling",
        shortLabel: "Mod +",
        description: "Demand meaningfully lifts prices alongside border & wind drivers",
      },
    },
  },
  timeScale: [
    {
      id: "hist-0",
      index: 0,
      label: "05:00",
      windowLabel: "00:00 → 05:00 (Historical)",
      timestamp: "2026-12-12T05:00:00.000Z",
      startTimestamp: "2026-12-12T00:00:00.000Z",
      endTimestamp: "2026-12-12T05:00:00.000Z",
      phase: "historical" as const,
      zones: {
        SE3: {
          zone: "SE3",
          label: "SE3 · Svealand (Stockholm/Forsmark)",
          country: "Sweden",
          pearsonR: 0.81,
          rSquared: 0.66,
          slopeEurPerGw: 6.9,
          avgPriceEur: 39.4,
          avgConsumptionMw: 9700,
          sampleCount: 5,
          tier: {
            tier: "strong-positive" as const,
            label: "Strong positive coupling",
            shortLabel: "Strong +",
            description: "Spot price climbs sharply alongside higher electricity consumption",
          },
        },
        NO2: {
          zone: "NO2",
          label: "NO2 · Sørlandet (Kristiansand)",
          country: "Norway",
          pearsonR: 0.34,
          rSquared: 0.12,
          slopeEurPerGw: 3.1,
          avgPriceEur: 51.0,
          avgConsumptionMw: 3650,
          sampleCount: 5,
          tier: {
            tier: "moderate-positive" as const,
            label: "Moderate positive coupling",
            shortLabel: "Mod +",
            description: "Demand meaningfully lifts prices alongside border & wind drivers",
          },
        },
      },
    },
    {
      id: "now",
      index: 1,
      label: "Now",
      windowLabel: "Current trailing window (8 pts)",
      timestamp: "2026-12-12T07:00:00.000Z",
      phase: "current" as const,
      zones: {
        SE3: {
          zone: "SE3",
          label: "SE3 · Svealand (Stockholm/Forsmark)",
          country: "Sweden",
          pearsonR: 0.94,
          rSquared: 0.88,
          slopeEurPerGw: 8.4,
          avgPriceEur: 42.3,
          avgConsumptionMw: 10075,
          sampleCount: 8,
          tier: {
            tier: "strong-positive" as const,
            label: "Strong positive coupling",
            shortLabel: "Strong +",
            description: "Spot price climbs sharply alongside higher electricity consumption",
          },
        },
        NO2: {
          zone: "NO2",
          label: "NO2 · Sørlandet (Kristiansand)",
          country: "Norway",
          pearsonR: 0.42,
          rSquared: 0.18,
          slopeEurPerGw: 3.8,
          avgPriceEur: 55.2,
          avgConsumptionMw: 4275,
          sampleCount: 8,
          tier: {
            tier: "moderate-positive" as const,
            label: "Moderate positive coupling",
            shortLabel: "Mod +",
            description: "Demand meaningfully lifts prices alongside border & wind drivers",
          },
        },
      },
    },
    {
      id: "pred-1",
      index: 2,
      label: "+6h",
      windowLabel: "Forecast horizon through +6h",
      timestamp: "2026-12-12T13:00:00.000Z",
      startTimestamp: "2026-12-12T08:00:00.000Z",
      endTimestamp: "2026-12-12T13:00:00.000Z",
      phase: "predicted" as const,
      zones: {
        SE3: {
          zone: "SE3",
          label: "SE3 · Svealand (Stockholm/Forsmark)",
          country: "Sweden",
          pearsonR: 0.97,
          rSquared: 0.94,
          slopeEurPerGw: 9.1,
          avgPriceEur: 56.4,
          avgConsumptionMw: 11200,
          sampleCount: 10,
          tier: {
            tier: "strong-positive" as const,
            label: "Strong positive coupling",
            shortLabel: "Strong +",
            description: "Spot price climbs sharply alongside higher electricity consumption",
          },
        },
        NO2: {
          zone: "NO2",
          label: "NO2 · Sørlandet (Kristiansand)",
          country: "Norway",
          pearsonR: 0.55,
          rSquared: 0.3,
          slopeEurPerGw: 4.5,
          avgPriceEur: 64.0,
          avgConsumptionMw: 4400,
          sampleCount: 10,
          tier: {
            tier: "moderate-positive" as const,
            label: "Moderate positive coupling",
            shortLabel: "Mod +",
            description: "Demand meaningfully lifts prices alongside border & wind drivers",
          },
        },
      },
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PriceConsumptionCorrelations", () => {
  it("renders historical + predicted charts, scatter toggle, and steps backward/forward along the map time scale", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(mockPayload), { status: 200 })),
    );

    render(<PriceConsumptionCorrelations />);

    await waitFor(() => {
      expect(screen.getByText("LIVE TELEMETRY")).toBeTruthy();
    });

    expect(screen.getByRole("heading", { name: "Price & Load Correlations" })).toBeTruthy();
    expect(screen.getByTestId("corr-slice-phase").textContent).toBe("Current (Now)");
    expect(screen.getAllByText("+0.94").length).toBeGreaterThanOrEqual(1);

    // KPI insight drawer interaction
    fireEvent.click(screen.getByRole("button", { name: /Pearson Correlation/i }));
    expect(screen.getByRole("region", { name: "Correlation metric insight" })).toBeTruthy();

    // Scatter view toggle
    fireEvent.click(screen.getByRole("button", { name: /Elasticity Scatter/i }));
    expect(document.querySelectorAll(".corr-scatter-dot").length).toBe(14);
    fireEvent.click(screen.getByRole("button", { name: /Timeline \(Historical \+ Predicted\)/i }));

    // Verify choropleth Voronoi regions render for active zones with tier classes
    const se3Region = document.querySelector("[data-corr-region='SE3']");
    const no2Region = document.querySelector("[data-corr-region='NO2']");
    expect(se3Region?.getAttribute("class")).toContain("tier-strong-positive");
    expect(no2Region?.getAttribute("class")).toContain("tier-moderate-positive");

    // Step backward on time scale -> Historical Window + legend sync indicator
    fireEvent.click(screen.getByRole("button", { name: "Step time scale backward" }));
    expect(screen.getByTestId("corr-slice-phase").textContent).toBe("Historical Window");
    expect(screen.getAllByText("+0.81").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Map Time Slice:/i)).toBeTruthy();

    // Step forward twice -> Predicted Horizon
    fireEvent.click(screen.getByRole("button", { name: "Step time scale forward" }));
    fireEvent.click(screen.getByRole("button", { name: "Step time scale forward" }));
    expect(screen.getByTestId("corr-slice-phase").textContent).toBe("Predicted Horizon");
    expect(screen.getAllByText("+0.97").length).toBeGreaterThanOrEqual(1);

    // Selecting NO2 updates active graph header
    fireEvent.change(screen.getByRole("combobox", { name: "Correlation bidding zone" }), {
      target: { value: "NO2" },
    });
    expect(
      screen.getByRole("heading", { name: /NO2 · .* Spot Price vs\. Consumption/i }),
    ).toBeTruthy();

    // Switching horizon to 30D triggers a new fetch and keeps graph rendered
    fireEvent.click(screen.getByRole("button", { name: /^30D$/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^30D$/ }).getAttribute("aria-pressed")).toBe("true");
    });
    expect(
      screen.getByRole("application", {
        name: /Interactive historical and predicted spot price vs consumption chart/i,
      }),
    ).toBeTruthy();
  });
});
