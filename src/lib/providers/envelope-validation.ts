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

const TRUSTED_MARKET_SOURCES: Record<string, string> = {
  "Elprisetjustnu.se": "https://www.elprisetjustnu.se/",
  "Hvakosterstrommen.no": "https://www.hvakosterstrommen.no/",
  "Energy-Charts ENTSO-E": "https://api.energy-charts.info/",
  "Energinet Energi Data Service": "https://api.energidataservice.dk/",
  "Elexon BMRS + ECB Frankfurter": "https://data.elexon.co.uk/",
};

function validateEnvelopeStatus(body: Record<string, unknown>, expectedSources: string | string[]): boolean {
  if (body.status !== undefined && body.status !== "ok") return false;
  if (body.dataStatus !== undefined && body.dataStatus !== "live") return false;
  if (body.source !== undefined) {
    const allowed = Array.isArray(expectedSources) ? expectedSources : [expectedSources];
    if (typeof body.source !== "string" || !allowed.includes(body.source)) return false;
  }
  return Array.isArray(body.data) && body.data.length > 0;
}

export function validateMarketPricesEnvelope(raw: unknown): ValidatedPricePoint[] | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  const allowedSources = Object.keys(TRUSTED_MARKET_SOURCES);
  if (!validateEnvelopeStatus(body, allowedSources)) return null;
  if (typeof body.source === "string" && body.sourceUrl !== undefined) {
    const prefix = TRUSTED_MARKET_SOURCES[body.source];
    if (typeof body.sourceUrl !== "string" || !prefix || !body.sourceUrl.startsWith(prefix)) {
      return null;
    }
  }

  const points: ValidatedPricePoint[] = [];
  for (const item of body.data as unknown[]) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const rowSource = typeof row.source === "string" ? row.source : "";
    const rowSourcePrefix = TRUSTED_MARKET_SOURCES[rowSource];
    if (
      typeof row.timestamp !== "string" ||
      Number.isNaN(Date.parse(row.timestamp)) ||
      typeof row.biddingZone !== "string" ||
      typeof row.value !== "number" ||
      !Number.isFinite(row.value) ||
      row.unit !== "EUR/MWh" ||
      row.status !== "live" ||
      !rowSourcePrefix ||
      typeof row.sourceUrl !== "string" ||
      !row.sourceUrl.startsWith(rowSourcePrefix) ||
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
      source: row.source as string,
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
