import type { NormalizedPoint } from "./types";

export type FetchImplementation = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class OpenMeteoProvider {
  constructor(private readonly fetchImpl: FetchImplementation = fetch) {}

  async getForecast(location: string, latitude: number, longitude: number, signal?: AbortSignal, country = "Sweden"): Promise<NormalizedPoint[]> {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      throw new Error("Invalid coordinates");
    }

    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(latitude));
    url.searchParams.set("longitude", String(longitude));
    url.searchParams.set("hourly", "temperature_2m,wind_speed_10m,shortwave_radiation,precipitation,cloud_cover");
    url.searchParams.set("forecast_days", "3");
    url.searchParams.set("timezone", "Europe/Stockholm");

    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), { signal, headers: { Accept: "application/json" }, redirect: "error", cache: "no-store" });
    } catch {
      throw new Error("Open-Meteo request failed");
    }
    if (!response.ok) throw new Error(`Open-Meteo returned ${response.status}`);

    const text = await response.text();
    if (text.length > 4_000_000) throw new Error("Open-Meteo response too large");
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new Error("Invalid Open-Meteo response"); }

    const hourly = (body as { hourly?: unknown })?.hourly as Record<string, unknown> | undefined;
    if (!hourly || !Array.isArray(hourly.time) || hourly.time.length === 0) throw new Error("Invalid Open-Meteo response");

    const times = hourly.time as unknown[];
    const fields: Array<{ key: string; subcategory: string; unit: NormalizedPoint["unit"] }> = [
      { key: "temperature_2m", subcategory: "temperature", unit: "°C" },
      { key: "wind_speed_10m", subcategory: "wind-speed", unit: "km/h" },
      { key: "shortwave_radiation", subcategory: "solar-radiation", unit: "W/m²" },
      { key: "precipitation", subcategory: "precipitation", unit: "mm" },
      { key: "cloud_cover", subcategory: "cloud-cover", unit: "%" },
    ];

    const retrievedAt = new Date().toISOString();
    const points: NormalizedPoint[] = [];
    for (const field of fields) {
      const values = hourly[field.key];
      if (!Array.isArray(values) || values.length !== times.length) throw new Error("Invalid Open-Meteo response");
      times.forEach((timestamp, index) => {
        const value = values[index];
        if (typeof timestamp !== "string" || Number.isNaN(Date.parse(timestamp)) || typeof value !== "number" || !Number.isFinite(value)) {
          throw new Error("Invalid Open-Meteo response");
        }
        points.push({
          timestamp,
          country,
          category: "weather",
          subcategory: field.subcategory,
          value,
          unit: field.unit,
          status: "live",
          source: "Open-Meteo",
          sourceUrl: "https://open-meteo.com/en/docs",
          retrievedAt,
          quality: "high",
        });
      });
    }
    return points;
  }
}
