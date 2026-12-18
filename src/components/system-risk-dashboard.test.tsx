import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SystemRiskDashboard } from "./system-risk-dashboard";
import { buildSystemRiskAnalysis } from "@/lib/risk-analytics";

const SAMPLE_PAYLOAD = buildSystemRiskAnalysis({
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
  frequency: { currentHz: 49.95, minHz: 49.92, maxHz: 50.02, measuredAt: "2026-12-18T12:00:00Z" },
  installedByFuel: { Hydro: 48000, Wind: 24000, Nuclear: 11000, Thermal: 12000, Biomass: 5000, Solar: 4000 },
  incidents: [
    {
      id: "umm-f1",
      severity: "S1",
      level: "high",
      category: "Generation outage",
      title: "Ringhals 4 forced reactor trip",
      detail: "Unplanned turbine valve shutdown",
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
      age: "6h",
      summary: "Forced nuclear outage",
    },
    {
      id: "umm-p1",
      severity: "S2",
      level: "moderate",
      category: "Generation maintenance",
      title: "Messaure planned hydro overhaul",
      detail: "Scheduled maintenance",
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
      summary: "Scheduled overhaul",
    },
  ],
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
  zonePrices: { SE1: 28, SE3: 55, FI: 94 },
  powerSeries: {
    timestamps: ["2026-12-18T00:00:00Z", "2026-12-18T06:00:00Z", "2026-12-18T09:00:00Z", "2026-12-18T12:00:00Z"],
    byType: {
      "Hydro water reservoir": [24000, 26000, 27000, 28000],
      "Wind onshore": [8000, 10000, 11000, 12500],
      Nuclear: [8500, 8200, 7700, 7500],
    },
    loadSeries: [49000, 51500, 52000, 51800],
  },
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SystemRiskDashboard", () => {
  it("renders KPIs, Y-axis balance chart, sectors, and switches across all analytic tabs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(SAMPLE_PAYLOAD), { status: 200 })),
    );

    render(<SystemRiskDashboard />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /system adequacy/i })).toBeTruthy();
    });

    expect(screen.getByText("Reserve margin")).toBeTruthy();
    expect(screen.getByText("Forced outage rate")).toBeTruthy();
    expect(screen.getByText("Balance (MW)")).toBeTruthy();

    // Expand KPI detail on click
    fireEvent.click(screen.getByRole("button", { name: /Reserve margin/i }));
    expect(screen.getByText(/MW headroom after/i)).toBeTruthy();

    // Switch to Trending & Failing tab
    fireEvent.click(screen.getByRole("tab", { name: /Trending & Failing/i }));
    expect(screen.getByText("Trending power sources")).toBeTruthy();
    expect(screen.getByText("Failing & strained energy sorts")).toBeTruthy();

    // Switch to Incidents & Planned tab
    fireEvent.click(screen.getByRole("tab", { name: /Incidents & Planned/i }));
    expect(screen.getByText("Unavailable (MW)")).toBeTruthy();
    expect(screen.getByText("Ringhals 4 forced reactor trip")).toBeTruthy();
    expect(screen.getByText("Messaure planned hydro overhaul")).toBeTruthy();

    // Switch to Seasonal & Outlook tab
    fireEvent.click(screen.getByRole("tab", { name: /Seasonal & Outlook/i }));
    expect(screen.getByText(/Time-of-year seasonal factors/i)).toBeTruthy();
    expect(screen.getByText("Immediate (0–24H)")).toBeTruthy();
    expect(screen.getByText("Planned window (1–7D)")).toBeTruthy();
    expect(screen.getByText("Seasonal (30–90D)")).toBeTruthy();
  });

  it("shows explicit unavailable state when risk endpoint returns 503", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ status: "unavailable", dataStatus: "unavailable", reason: "Feed timeout" }),
          { status: 503 },
        ),
      ),
    );

    render(<SystemRiskDashboard />);

    await waitFor(() => {
      expect(screen.getByText("System risk telemetry temporarily unavailable")).toBeTruthy();
      expect(screen.getByText("Feed timeout")).toBeTruthy();
    });
  });
});
