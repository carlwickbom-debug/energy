import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketPrices } from "./market-prices";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("MarketPrices", () => {
  it("shows live normalized prices and source attribution", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [
      { timestamp: "2026-12-02T00:00:00+01:00", biddingZone: "SE3", value: 99.06, unit: "EUR/MWh", status: "live", source: "Elprisetjustnu.se", sourceUrl: "https://www.elprisetjustnu.se/elpris-api", retrievedAt: "2026-12-02T12:00:00+01:00", quality: "high" },
    ] }), { status: 200 })));

    render(<MarketPrices />);
    await waitFor(() => expect(screen.getByText("Markets & Prices")).toBeTruthy());
    expect((await screen.findAllByText("99.06 €/MWh")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Elprisetjustnu.se/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Hourly" }));
    expect(screen.getByText("DAY-AHEAD / HOURLY AVERAGE")).toBeTruthy();
  });

  it("does not substitute stale data when the provider fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 503 })));
    render(<MarketPrices />);
    expect(await screen.findByText(/No stale price is being substituted/)).toBeTruthy();
  });

  it("rejects HTTP 200 envelopes with mismatched source or status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      status: "ok",
      dataStatus: "mock",
      data: [{ timestamp: "2026-12-02T00:00:00+01:00", biddingZone: "SE3", value: 99.06, unit: "EUR/MWh", status: "live", source: "WrongSource", sourceUrl: "https://example.com", retrievedAt: "2026-12-02T12:00:00+01:00", quality: "high" }],
    }), { status: 200 })));
    render(<MarketPrices />);
    expect(await screen.findByText(/No stale price is being substituted/)).toBeTruthy();
  });

  it("displays SE4 - SE1 spread and selected interval details when bars are clicked", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        const value = url.includes("zone=SE1") ? 12.0 : url.includes("zone=SE4") ? 82.0 : 50.0;
        const zone = url.includes("zone=SE1") ? "SE1" : url.includes("zone=SE2") ? "SE2" : url.includes("zone=SE4") ? "SE4" : "SE3";
        return new Response(
          JSON.stringify({
            data: [
              {
                timestamp: "2026-12-02T10:00:00+01:00",
                biddingZone: zone,
                value,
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
    await waitFor(() => expect(screen.getByText(/SE4 − SE1 spread:/)).toBeTruthy());
    expect(screen.getByText("+70.00 €/MWh")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /10:00 50.00 EUR\/MWh/i }));
    expect(screen.getByText(/Selected interval: 2026-12-02 10:00/)).toBeTruthy();
  });
});
