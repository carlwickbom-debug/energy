const VALID_QUALITIES = new Set(["high", "medium", "low"]);
const WEATHER_UNITS = new Set(["°C", "km/h", "W/m²", "mm", "%"]);

export interface ValidatedPricePoint {
  timestamp: string;
  biddingZone: string;
  value: number;
  unit: "EUR/MWh";
  status: "live";
  source: string;
  sourceUrl: string;
  retrievedAt: string;
  quality: "high" | "medium" | "low";
}

export interface ValidatedWeatherPoint {
  timestamp: string;
  subcategory: string;
  value: number;
  unit: string;
  status: "live";
  source: string;
  retrievedAt: string;
  quality: string;
}

function validateEnvelopeStatus(body: Record<string, unknown>, expectedSource: string): boolean {
  if (body.status !== undefined && body.status !== "ok") return false;
  if (body.dataStatus !== undefined && body.dataStatus !== "live") return false;
  if (body.source !== undefined && body.source !== expectedSource) return false;
  return Array.isArray(body.data) && body.data.length > 0;
}

export function validateMarketPricesEnvelope(raw: unknown): ValidatedPricePoint[] | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  if (!validateEnvelopeStatus(body, "Elprisetjustnu.se")) return null;
  if (
    body.sourceUrl !== undefined &&
    (typeof body.sourceUrl !== "string" || !body.sourceUrl.startsWith("https://www.elprisetjustnu.se/"))
  ) {
    return null;
  }

  const points: ValidatedPricePoint[] = [];
  for (const item of body.data as unknown[]) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (
      typeof row.timestamp !== "string" ||
      Number.isNaN(Date.parse(row.timestamp)) ||
      typeof row.biddingZone !== "string" ||
      typeof row.value !== "number" ||
      !Number.isFinite(row.value) ||
      row.unit !== "EUR/MWh" ||
      row.status !== "live" ||
      row.source !== "Elprisetjustnu.se" ||
      typeof row.sourceUrl !== "string" ||
      !row.sourceUrl.startsWith("https://www.elprisetjustnu.se/") ||
      typeof row.retrievedAt !== "string" ||
      Number.isNaN(Date.parse(row.retrievedAt)) ||
      typeof row.quality !== "string" ||
      !VALID_QUALITIES.has(row.quality)
    ) {
      return null;
    }

    points.push({
      timestamp: row.timestamp,
      biddingZone: row.biddingZone,
      value: row.value,
      unit: "EUR/MWh",
      status: "live",
      source: row.source,
      sourceUrl: row.sourceUrl,
      retrievedAt: row.retrievedAt,
      quality: row.quality as "high" | "medium" | "low",
    });
  }

  return points;
}

export function validateWeatherForecastEnvelope(raw: unknown): ValidatedWeatherPoint[] | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  if (!validateEnvelopeStatus(body, "Open-Meteo")) return null;

  const points: ValidatedWeatherPoint[] = [];
  for (const item of body.data as unknown[]) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (
      typeof row.timestamp !== "string" ||
      Number.isNaN(Date.parse(row.timestamp)) ||
      typeof row.subcategory !== "string" ||
      typeof row.value !== "number" ||
      !Number.isFinite(row.value) ||
      typeof row.unit !== "string" ||
      !WEATHER_UNITS.has(row.unit) ||
      row.status !== "live" ||
      row.source !== "Open-Meteo" ||
      typeof row.retrievedAt !== "string" ||
      Number.isNaN(Date.parse(row.retrievedAt)) ||
      typeof row.quality !== "string" ||
      !VALID_QUALITIES.has(row.quality)
    ) {
      return null;
    }

    points.push({
      timestamp: row.timestamp,
      subcategory: row.subcategory,
      value: row.value,
      unit: row.unit,
      status: "live",
      source: row.source,
      retrievedAt: row.retrievedAt,
      quality: row.quality,
    });
  }

  return points;
}
