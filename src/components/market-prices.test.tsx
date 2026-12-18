import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketPrices } from "./market-prices";
import { buildZoneOverviewSummary } from "@/lib/market-analytics";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MarketPrices", () => {
  it("shows live normalized prices and source attribution", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("/api/markets/overview")) {
          return new Response(
            JSON.stringify({
              status: "ok",
              dataStatus: "live",
              zones: [
                buildZoneOverviewSummary("SE1", [{ timestamp: "2026-12-02T10:00:00Z", value: 18 }]),
                buildZoneOverviewSummary("SE3", [{ timestamp: "2026-12-02T10:00:00Z", value: 99.06 }]),
                buildZoneOverviewSummary("NO2", [{ timestamp: "2026-12-02T10:00:00Z", value: 54 }]),
                buildZoneOverviewSummary("DK1", [{ timestamp: "2026-12-02T10:00:00Z", value: 76 }]),
                buildZoneOverviewSummary("GB", [{ timestamp: "2026-12-02T10:00:00Z", value: 110 }]),
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "live",
            data: [
              {
                timestamp: "2026-12-02T00:00:00+01:00",
                biddingZone: "SE3",
                value: 99.06,
                unit: "EUR/MWh",
                status: "live",
                source: "Elprisetjustnu.se",
                sourceUrl: "https://www.elprisetjustnu.se/elpris-api",
                retrievedAt: "2026-12-02T12:00:00+01:00",
                quality: "high",
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    render(<MarketPrices />);
    await waitFor(() => expect(screen.getByText("Markets & Prices")).toBeTruthy());
    expect((await screen.findAllByText("99.06 €/MWh")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Elprisetjustnu.se/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Hourly" }));
    expect(screen.getByText("DAY-AHEAD / HOURLY AVERAGE")).toBeTruthy();
  });

  it("does not substitute stale data when the provider fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 503 })));
    render(<MarketPrices />);
    expect(await screen.findByText(/No stale price is being substituted/)).toBeTruthy();
  });

  it("rejects HTTP 200 envelopes with mismatched source or status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "mock",
            data: [
              {
                timestamp: "2026-12-02T00:00:00+01:00",
                biddingZone: "SE3",
                value: 99.06,
                unit: "EUR/MWh",
                status: "live",
                source: "WrongSource",
                sourceUrl: "https://example.com",
                retrievedAt: "2026-12-02T12:00:00+01:00",
                quality: "high",
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );
    render(<MarketPrices />);
    expect(await screen.findByText(/No stale price is being substituted/)).toBeTruthy();
  });

  it("displays SE4 - SE1 spread, 18-zone overview, clickable KPIs, and selected interval details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("/api/markets/overview")) {
          return new Response(
            JSON.stringify({
              status: "ok",
              dataStatus: "live",
              zones: [
                buildZoneOverviewSummary("SE1", [{ timestamp: "2026-12-02T10:00:00Z", value: 12 }]),
                buildZoneOverviewSummary("SE4", [{ timestamp: "2026-12-02T10:00:00Z", value: 82 }]),
                buildZoneOverviewSummary("SE3", [{ timestamp: "2026-12-02T10:00:00Z", value: 50 }]),
                buildZoneOverviewSummary("NO2", [{ timestamp: "2026-12-02T10:00:00Z", value: 44 }]),
                buildZoneOverviewSummary("GB", [{ timestamp: "2026-12-02T10:00:00Z", value: 112 }]),
              ],
            }),
            { status: 200 },
          );
        }

        const zoneMatch = /zone=([A-Z0-9]+)/.exec(url);
        const zone = zoneMatch?.[1] ?? "SE3";
        const isNorway = zone.startsWith("NO");
        return new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "live",
            data: [
              {
                timestamp: "2026-12-02T02:00:00+01:00",
                biddingZone: zone,
                value: isNorway ? 32.0 : 20.0,
                unit: "EUR/MWh",
                status: "live",
                source: isNorway ? "Hvakosterstrommen.no" : "Elprisetjustnu.se",
                sourceUrl: isNorway
                  ? "https://www.hvakosterstrommen.no/strompris-api"
                  : "https://www.elprisetjustnu.se/elpris-api",
                retrievedAt: "2026-12-02T12:00:00+01:00",
                quality: "high",
              },
              {
                timestamp: "2026-12-02T10:00:00+01:00",
                biddingZone: zone,
                value: isNorway ? 44.0 : 50.0,
                unit: "EUR/MWh",
                status: "live",
                source: isNorway ? "Hvakosterstrommen.no" : "Elprisetjustnu.se",
                sourceUrl: isNorway
                  ? "https://www.hvakosterstrommen.no/strompris-api"
                  : "https://www.elprisetjustnu.se/elpris-api",
                retrievedAt: "2026-12-02T12:00:00+01:00",
                quality: "high",
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    render(<MarketPrices />);
    await waitFor(() => expect(screen.getByText(/SE4 − SE1 spread:/)).toBeTruthy());
    expect(screen.getByText("+70.00 €/MWh")).toBeTruthy();

    // Clicking a KPI card opens interactive insight drawer
    fireEvent.click(screen.getByRole("button", { name: /Intraday swing & range/i }));
    const insightDrawer = await screen.findByRole("region", { name: "Market insight detail" });
    expect(insightDrawer).toBeTruthy();
    expect(insightDrawer.textContent).toContain("Standard deviation");

    // Clicking a chart bar shows interval readout
    fireEvent.click(screen.getByRole("button", { name: /2026-12-02 10:00:00 50\.00 EUR\/MWh/i }));
    expect(screen.getByText(/Selected interval: 2026-12-02 10:00:00/)).toBeTruthy();

    // Switching to Norwegian zone NO2 updates active zone
    fireEvent.change(screen.getByRole("combobox", { name: "Bidding zone" }), { target: { value: "NO2" } });
    await waitFor(() => expect(screen.getByText(/NO2 · Norway/)).toBeTruthy());
  });
});
