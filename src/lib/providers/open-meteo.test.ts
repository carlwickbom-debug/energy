import { describe, expect, it, vi } from "vitest";
import { OpenMeteoProvider } from "./open-meteo";

describe("OpenMeteoProvider", () => {
  it("normalizes hourly weather into normalized points", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      latitude: 59.329,
      longitude: 18.068,
      timezone: "Europe/Stockholm",
      utc_offset_seconds: 3600,
      hourly: {
        time: ["2026-12-02T00:00", "2026-12-02T01:00"],
        temperature_2m: [2.1, 1.8],
        wind_speed_10m: [8.4, 9.1],
        shortwave_radiation: [0, 12],
        precipitation: [0.2, 0.1],
        cloud_cover: [82, 75],
      },
    }), { status: 200 }));

    const provider = new OpenMeteoProvider(fetchImpl);
    const points = await provider.getForecast("Stockholm", 59.3293, 18.0686);
    expect(points.length).toBe(10);
    expect(points[0]).toMatchObject({ country: "Sweden", category: "weather", status: "live", source: "Open-Meteo" });
  });

  it("rejects invalid coordinates", async () => {
    const provider = new OpenMeteoProvider();
    await expect(provider.getForecast("Invalid", 91, 18)).rejects.toThrow("Invalid coordinates");
  });

  it("rejects malformed weather responses", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ hourly: {} }), { status: 200 }));
    const provider = new OpenMeteoProvider(fetchImpl);
    await expect(provider.getForecast("Stockholm", 59.3293, 18.0686)).rejects.toThrow("Invalid Open-Meteo response");
  });
});
