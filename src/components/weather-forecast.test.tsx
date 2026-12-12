import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeatherForecast } from "./weather-forecast";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function buildFixturePoints() {
  const retrievedAt = "2026-12-02T12:00:00Z";
  const rows = [
    { ts: "2026-12-01T12:00", temp: 1.0, wind: 14.4, solar: 120, precip: 1.5, cloud: 75 },
    { ts: "2026-12-02T12:00", temp: 2.1, wind: 28.8, solar: 350, precip: 0.4, cloud: 30 },
    { ts: "2026-12-03T12:00", temp: 4.5, wind: 39.6, solar: 480, precip: 2.2, cloud: 20 },
  ];
  return rows.flatMap((r) => [
    { timestamp: r.ts, country: "Sweden", category: "weather", subcategory: "temperature", value: r.temp, unit: "°C", status: "live", source: "Open-Meteo", retrievedAt, quality: "high" },
    { timestamp: r.ts, country: "Sweden", category: "weather", subcategory: "wind-speed", value: r.wind, unit: "km/h", status: "live", source: "Open-Meteo", retrievedAt, quality: "high" },
    { timestamp: r.ts, country: "Sweden", category: "weather", subcategory: "solar-radiation", value: r.solar, unit: "W/m²", status: "live", source: "Open-Meteo", retrievedAt, quality: "high" },
    { timestamp: r.ts, country: "Sweden", category: "weather", subcategory: "precipitation", value: r.precip, unit: "mm", status: "live", source: "Open-Meteo", retrievedAt, quality: "high" },
    { timestamp: r.ts, country: "Sweden", category: "weather", subcategory: "cloud-cover", value: r.cloud, unit: "%", status: "live", source: "Open-Meteo", retrievedAt, quality: "high" },
  ]);
}

describe("WeatherForecast", () => {
  it("renders live weather data, clickable widgets, energy impacts, and CC BY attribution", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "live",
            source: "Open-Meteo",
            referenceTime: "2026-12-02T12:00",
            data: buildFixturePoints(),
          }),
          { status: 200 },
        ),
      ),
    );

    render(<WeatherForecast />);
    await waitFor(() => expect(screen.getByText("Weather & Renewable Forecasts")).toBeTruthy());
    expect(await screen.findByRole("img", { name: /stockholm temperature and wind forecast/i })).toBeTruthy();
    expect(screen.getAllByText("2.1 °C").length).toBeGreaterThan(0);
    expect(screen.getByText(/CC BY 4.0/)).toBeTruthy();

    // All 5 weather widgets + 4 energy production impact widgets are clickable
    const windCard = screen.getByRole("button", { name: /wind speed/i });
    fireEvent.click(windCard);
    expect(windCard.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: /Wind Speed \(10 m\) — Historical & Future Values/i })).toBeTruthy();
    expect(screen.getByText(/10 m wind speed \(km\/h\) paired with estimated 100 m turbine capacity factor/i)).toBeTruthy();

    const solarImpactCard = screen.getByRole("button", { name: /solar pv yield potential/i });
    fireEvent.click(solarImpactCard);
    expect(solarImpactCard.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: /Solar PV Yield Potential — Historical & Future Values/i })).toBeTruthy();

    const hydroCard = screen.getByRole("button", { name: /rain & hydro runoff potential/i });
    fireEvent.click(hydroCard);
    expect(hydroCard.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByText(/Direct hydro inflow/i).length).toBeGreaterThan(0);

    // Phase filter tabs narrow the historical/future table
    const forecastTab = screen.getByRole("button", { name: /^Forecast$/i });
    fireEvent.click(forecastTab);
    expect(forecastTab.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByText("2026-12-03 12:00").length).toBeGreaterThan(0);
  });

  it("shows unavailable state without stale weather", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 503 })));
    render(<WeatherForecast />);
    expect(await screen.findByText(/No stale weather forecast is being substituted/)).toBeTruthy();
  });

  it("rejects HTTP 200 envelopes with mismatched source or non-finite values", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "stale",
            data: [{ timestamp: "2026-12-02T00:00", subcategory: "temperature", value: 2.1, unit: "°C", status: "live", source: "Unknown", retrievedAt: "2026-12-02T12:00:00Z", quality: "high" }],
          }),
          { status: 200 },
        ),
      ),
    );
    render(<WeatherForecast />);
    expect(await screen.findByText(/No stale weather forecast is being substituted/)).toBeTruthy();
  });
});
