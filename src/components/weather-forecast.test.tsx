import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeatherForecast } from "./weather-forecast";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("WeatherForecast", () => {
  it("renders live weather data and CC BY attribution", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [
      { timestamp: "2026-12-02T00:00", country: "Sweden", category: "weather", subcategory: "temperature", value: 2.1, unit: "°C", status: "live", source: "Open-Meteo", retrievedAt: "2026-12-02T12:00:00Z", quality: "high" },
      { timestamp: "2026-12-02T00:00", country: "Sweden", category: "weather", subcategory: "wind-speed", value: 8.4, unit: "km/h", status: "live", source: "Open-Meteo", retrievedAt: "2026-12-02T12:00:00Z", quality: "high" },
    ] }), { status: 200 })));

    render(<WeatherForecast />);
    await waitFor(() => expect(screen.getByText("Weather & Renewable Forecasts")).toBeTruthy());
    expect(await screen.findByText("2.1 °C")).toBeTruthy();
    expect(screen.getByRole("img", { name: /stockholm temperature and wind forecast/i })).toBeTruthy();
    expect(screen.getByText(/CC BY 4.0/)).toBeTruthy();
  });

  it("shows unavailable state without stale weather", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 503 })));
    render(<WeatherForecast />);
    expect(await screen.findByText(/No stale weather forecast is being substituted/)).toBeTruthy();
  });

  it("rejects HTTP 200 envelopes with mismatched source or non-finite values", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      status: "ok",
      dataStatus: "stale",
      data: [{ timestamp: "2026-12-02T00:00", subcategory: "temperature", value: 2.1, unit: "°C", status: "live", source: "Unknown", retrievedAt: "2026-12-02T12:00:00Z", quality: "high" }],
    }), { status: 200 })));
    render(<WeatherForecast />);
    expect(await screen.findByText(/No stale weather forecast is being substituted/)).toBeTruthy();
  });
});
