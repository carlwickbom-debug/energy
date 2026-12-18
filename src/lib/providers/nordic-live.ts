import { ElprisetjustnuProvider } from "./elprisetjustnu";
import { assertAllowedHttpsUrl, fetchWithGuards, type FetchImplementation } from "./http-guard";
import type { EnergyProvider, NormalizedPoint } from "./types";
import type { SystemIncident } from "@/lib/incidents";
import { sortIncidentsByPriority } from "@/lib/incidents-analytics";
import {
  buildZoneOverviewSummary,
  getMarketZoneDescriptor,
  type MarketSeriesPoint,
  type ZoneOverviewSummary,
} from "@/lib/market-analytics";
import { aggregateNumericSeries, shiftIsoDate } from "@/lib/time-granularity";
import { SUPPORTED_MAP_ZONES, type ZoneHourlyPricePoint } from "@/lib/zone-prices";
import {
  alignPriceAndConsumptionSeries,
  buildCorrelationTimeScale,
  buildPredictedCorrelationTrajectory,
  classifyCorrelationStrength,
  computeLagCorrelations,
  getZoneCorrelationMeta,
  ZONE_DEMAND_ALLOCATIONS,
  type AlignedPriceLoadPoint,
  type CorrelationTimeSlice,
  type LagCorrelationItem,
  type LinearRegressionSummary,
} from "@/lib/correlation-analytics";

const MAX_BYTES = 6_000_000;

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export function clearNordicLiveCache(): void {
  cache.clear();
  inflight.clear();
}

async function cachedLoad<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }
  const existing = inflight.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = loader()
    .then((data) => {
      cache.set(key, { expiresAt: Date.now() + ttlMs, data });
      inflight.delete(key);
      return data;
    })
    .catch((err) => {
      inflight.delete(key);
      if (hit) {
        return hit.data as T;
      }
      throw err;
    });
  inflight.set(key, promise);
  return promise;
}

function parseStatnettNumber(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string") return 0;
  const cleaned = raw.replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (!cleaned || cleaned === "-") return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface CountrySystemSnapshot {
  country: string;
  code: string;
  generationMw: number;
  consumptionMw: number;
  netExchangeMw: number;
  mix: {
    Nuclear: number;
    Hydro: number;
    Wind: number;
    Thermal: number;
    Other: number;
  };
}

export interface StatnettOverviewSnapshot {
  measuredAt: string;
  countries: Record<string, CountrySystemSnapshot>;
}

const STATNETT_COLUMN_MAP: Array<{ index: number; code: string; country: string }> = [
  { index: 1, code: "SE", country: "Sweden" },
  { index: 2, code: "DK", country: "Denmark" },
  { index: 3, code: "NO", country: "Norway" },
  { index: 4, code: "FI", country: "Finland" },
  { index: 5, code: "EE", country: "Estonia" },
  { index: 6, code: "LT", country: "Lithuania" },
  { index: 7, code: "LV", country: "Latvia" },
  { index: 8, code: "TOTAL", country: "Nordic & Baltic" },
];

export async function fetchStatnettOverview(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<StatnettOverviewSnapshot> {
  return cachedLoad("statnett-overview", 60_000, async () => {
    const url = "https://driftsdata.statnett.no/restapi/ProductionConsumption/GetLatestDetailedOverview";
    assertAllowedHttpsUrl(url, "driftsdata.statnett.no", "/restapi/");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Statnett Driftsdata",
      maxBytes: MAX_BYTES,
      timeoutMs: 8_000,
      signal,
    });
    const body = JSON.parse(text) as {
      MeasuredAt?: number;
      ProductionData?: Array<{ value?: string }>;
      NuclearData?: Array<{ value?: string }>;
      HydroData?: Array<{ value?: string }>;
      ThermalData?: Array<{ value?: string }>;
      WindData?: Array<{ value?: string }>;
      NotSpecifiedData?: Array<{ value?: string }>;
      ConsumptionData?: Array<{ value?: string }>;
      NetExchangeData?: Array<{ value?: string }>;
    };

    const measuredAt =
      typeof body.MeasuredAt === "number" && Number.isFinite(body.MeasuredAt)
        ? new Date(body.MeasuredAt).toISOString()
        : new Date().toISOString();

    const countries: Record<string, CountrySystemSnapshot> = {};
    for (const col of STATNETT_COLUMN_MAP) {
      const generationMw = parseStatnettNumber(body.ProductionData?.[col.index]?.value);
      const consumptionMw = parseStatnettNumber(body.ConsumptionData?.[col.index]?.value);
      const netExchangeMw = parseStatnettNumber(body.NetExchangeData?.[col.index]?.value);
      countries[col.country] = {
        country: col.country,
        code: col.code,
        generationMw,
        consumptionMw,
        netExchangeMw,
        mix: {
          Nuclear: parseStatnettNumber(body.NuclearData?.[col.index]?.value),
          Hydro: parseStatnettNumber(body.HydroData?.[col.index]?.value),
          Wind: parseStatnettNumber(body.WindData?.[col.index]?.value),
          Thermal: parseStatnettNumber(body.ThermalData?.[col.index]?.value),
          Other: parseStatnettNumber(body.NotSpecifiedData?.[col.index]?.value),
        },
      };
    }

    return { measuredAt, countries };
  });
}

export interface StatnettFrequencySnapshot {
  currentHz: number;
  minHz: number;
  maxHz: number;
  measuredAt: string;
}

export async function fetchStatnettFrequency(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<StatnettFrequencySnapshot> {
  return cachedLoad("statnett-frequency", 30_000, async () => {
    const url = "https://driftsdata.statnett.no/restapi/Frequency/BySecond";
    assertAllowedHttpsUrl(url, "driftsdata.statnett.no", "/restapi/");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Statnett Frequency",
      maxBytes: 500_000,
      timeoutMs: 6_000,
      signal,
    });
    const body = JSON.parse(text) as {
      EndPointUTC?: number;
      Measurements?: number[];
    };
    const values = (body.Measurements ?? []).filter((v) => typeof v === "number" && Number.isFinite(v));
    if (values.length === 0) {
      throw new Error("Invalid Statnett frequency data");
    }
    return {
      currentHz: values[values.length - 1],
      minHz: Math.min(...values),
      maxHz: Math.max(...values),
      measuredAt:
        typeof body.EndPointUTC === "number" && Number.isFinite(body.EndPointUTC)
          ? new Date(body.EndPointUTC).toISOString()
          : new Date().toISOString(),
    };
  });
}

export interface EnerginetRealtimeRecord {
  Minutes1UTC: string;
  CO2Emission: number;
  ProductionGe100MW: number;
  ProductionLt100MW: number;
  SolarPower: number;
  OffshoreWindPower: number;
  OnshoreWindPower: number;
  Exchange_Sum: number;
  Exchange_DK1_DE: number;
  Exchange_DK1_NL: number;
  Exchange_DK1_GB: number;
  Exchange_DK1_NO: number;
  Exchange_DK1_SE: number;
  Exchange_DK1_DK2: number;
  Exchange_DK2_DE: number;
  Exchange_DK2_SE: number;
}

export async function fetchEnerginetRealtime(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  limit = 60,
): Promise<EnerginetRealtimeRecord[]> {
  const safeLimit = Math.min(10_000, Math.max(10, Math.round(limit)));
  return cachedLoad(`energinet-realtime-${safeLimit}`, 60_000, async () => {
    const url = `https://api.energidataservice.dk/dataset/PowerSystemRightNow?limit=${safeLimit}`;
    assertAllowedHttpsUrl(url, "api.energidataservice.dk", "/dataset/");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Energi Data Service",
      maxBytes: MAX_BYTES,
      timeoutMs: 8_000,
      signal,
    });
    const body = JSON.parse(text) as { records?: EnerginetRealtimeRecord[] };
    if (!Array.isArray(body.records) || body.records.length === 0) {
      throw new Error("Invalid Energi Data Service response");
    }
    return body.records;
  });
}

export interface EnerginetHistoricalSlice {
  timestamp: string;
  generationMw: number;
  consumptionMw: number;
  windMw: number;
  thermalMw: number;
  solarMw: number;
  exchangeSumMw: number;
}

const EN_MAX_CONCURRENT = 1;
const EN_MIN_SPACING_MS = 220;
let enInFlight = 0;
let enLastStartMs = 0;
let enCooldownUntilMs = 0;
const enWaitQueue: Array<() => void> = [];

async function withEnerginetSlot<T>(task: () => Promise<T>, pace = true): Promise<T> {
  if (enInFlight >= EN_MAX_CONCURRENT) {
    await new Promise<void>((resolve) => {
      enWaitQueue.push(resolve);
    });
  }
  enInFlight += 1;
  try {
    if (pace) {
      const waitMs = Math.max(enLastStartMs + EN_MIN_SPACING_MS, enCooldownUntilMs) - Date.now();
      if (waitMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      }
      enLastStartMs = Date.now();
    }
    return await task();
  } finally {
    enInFlight -= 1;
    const next = enWaitQueue.shift();
    if (next) next();
  }
}

async function fetchEnerginetText(
  fetchImpl: FetchImplementation,
  url: string,
  opts: { providerLabel: string; timeoutMs: number; signal?: AbortSignal },
): Promise<string> {
  const pace = fetchImpl === fetch;
  const maxAttempts = pace ? 3 : 1;
  let lastErr: unknown;
  for (let i = 0; i < maxAttempts; i += 1) {
    try {
      return await withEnerginetSlot(
        () =>
          fetchWithGuards(fetchImpl, url, {
            providerLabel: opts.providerLabel,
            maxBytes: MAX_BYTES,
            timeoutMs: opts.timeoutMs,
            signal: opts.signal,
          }),
        pace,
      );
    } catch (err) {
      lastErr = err;
      if (opts.signal?.aborted || i === maxAttempts - 1) throw err;
      const isRateLimit = err instanceof Error && err.message.includes("429");
      const delayMs = isRateLimit ? 1800 * (i + 1) : 400;
      if (isRateLimit) {
        enCooldownUntilMs = Math.max(enCooldownUntilMs, Date.now() + delayMs);
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (opts.signal?.aborted) throw err;
    }
  }
  throw lastErr;
}

export async function fetchEnerginetProdexHistory(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  limit = 8000,
): Promise<EnerginetHistoricalSlice[]> {
  const safeLimit = Math.min(12_000, Math.max(200, Math.round(limit)));
  return cachedLoad(`energinet-prodex-${safeLimit}`, 300_000, async () => {
    const url = `https://api.energidataservice.dk/dataset/ElectricityProdex5MinRealtime?limit=${safeLimit}&sort=Minutes5UTC%20DESC`;
    assertAllowedHttpsUrl(url, "api.energidataservice.dk", "/dataset/");
    const text = await fetchEnerginetText(fetchImpl, url, {
      providerLabel: "Energi Data Service 5-Min",
      timeoutMs: 10_000,
      signal,
    });
    const body = JSON.parse(text) as {
      records?: Array<{
        Minutes5UTC?: string;
        ProductionLt100MW?: number | null;
        ProductionGe100MW?: number | null;
        OffshoreWindPower?: number | null;
        OnshoreWindPower?: number | null;
        SolarPower?: number | null;
        ExchangeGreatBelt?: number | null;
        ExchangeGermany?: number | null;
        ExchangeNetherlands?: number | null;
        ExchangeGreatBritain?: number | null;
        ExchangeNorway?: number | null;
        ExchangeSweden?: number | null;
        BornholmSE4?: number | null;
      }>;
    };

    const byTs = new Map<string, EnerginetHistoricalSlice>();
    for (const r of body.records ?? []) {
      if (!r.Minutes5UTC) continue;
      const iso = r.Minutes5UTC.endsWith("Z") ? r.Minutes5UTC : `${r.Minutes5UTC}Z`;
      const windMw = (r.OffshoreWindPower ?? 0) + (r.OnshoreWindPower ?? 0);
      const thermalMw = (r.ProductionGe100MW ?? 0) + (r.ProductionLt100MW ?? 0);
      const solarMw = r.SolarPower ?? 0;
      const genMw = windMw + thermalMw + solarMw;
      // Sum external net imports (+ means import) across all borders excluding internal Great Belt
      const extExch =
        (r.ExchangeGermany ?? 0) +
        (r.ExchangeNetherlands ?? 0) +
        (r.ExchangeGreatBritain ?? 0) +
        (r.ExchangeNorway ?? 0) +
        (r.ExchangeSweden ?? 0) +
        (r.BornholmSE4 ?? 0);
      const existing = byTs.get(iso);
      if (!existing) {
        byTs.set(iso, {
          timestamp: iso,
          generationMw: genMw,
          consumptionMw: Math.max(0, genMw + extExch),
          windMw,
          thermalMw,
          solarMw,
          exchangeSumMw: extExch,
        });
      } else {
        existing.windMw += windMw;
        existing.thermalMw += thermalMw;
        existing.solarMw += solarMw;
        existing.generationMw += genMw;
        existing.exchangeSumMw += extExch;
        existing.consumptionMw = Math.max(0, existing.generationMw + existing.exchangeSumMw);
      }
    }

    return Array.from(byTs.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  });
}

export async function fetchEnerginetSettlementHistory(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  limit = 7500,
): Promise<EnerginetHistoricalSlice[]> {
  const safeLimit = Math.min(10_000, Math.max(200, Math.round(limit)));
  return cachedLoad(`energinet-settlement-${safeLimit}`, 600_000, async () => {
    const url = `https://api.energidataservice.dk/dataset/ProductionConsumptionSettlement?limit=${safeLimit}&sort=HourUTC%20DESC`;
    assertAllowedHttpsUrl(url, "api.energidataservice.dk", "/dataset/");
    const text = await fetchEnerginetText(fetchImpl, url, {
      providerLabel: "Energi Data Service Settlement",
      timeoutMs: 12_000,
      signal,
    });
    const body = JSON.parse(text) as {
      records?: Array<{
        HourUTC?: string;
        CentralPowerMWh?: number | null;
        LocalPowerMWh?: number | null;
        CommercialPowerMWh?: number | null;
        OffshoreWindGe100MW_MWh?: number | null;
        OffshoreWindLt100MW_MWh?: number | null;
        OnshoreWindGe50kW_MWh?: number | null;
        OnshoreWindLt50kW_MWh?: number | null;
        SolarPowerGe40kW_MWh?: number | null;
        SolarPowerLt40kW_MWh?: number | null;
        GrossConsumptionMWh?: number | null;
      }>;
    };

    const byTs = new Map<string, EnerginetHistoricalSlice>();
    for (const r of body.records ?? []) {
      if (!r.HourUTC) continue;
      const iso = r.HourUTC.endsWith("Z") ? r.HourUTC : `${r.HourUTC}Z`;
      const thermalMw = (r.CentralPowerMWh ?? 0) + (r.LocalPowerMWh ?? 0) + (r.CommercialPowerMWh ?? 0);
      const windMw =
        (r.OffshoreWindGe100MW_MWh ?? 0) +
        (r.OffshoreWindLt100MW_MWh ?? 0) +
        (r.OnshoreWindGe50kW_MWh ?? 0) +
        (r.OnshoreWindLt50kW_MWh ?? 0);
      const solarMw = (r.SolarPowerGe40kW_MWh ?? 0) + (r.SolarPowerLt40kW_MWh ?? 0);
      const genMw = thermalMw + windMw + solarMw;
      const consMw = Math.max(0, r.GrossConsumptionMWh ?? genMw);

      const existing = byTs.get(iso);
      if (!existing) {
        byTs.set(iso, {
          timestamp: iso,
          generationMw: genMw,
          consumptionMw: consMw,
          windMw,
          thermalMw,
          solarMw,
          exchangeSumMw: consMw - genMw,
        });
      } else {
        existing.windMw += windMw;
        existing.thermalMw += thermalMw;
        existing.solarMw += solarMw;
        existing.generationMw += genMw;
        existing.consumptionMw += consMw;
        existing.exchangeSumMw = existing.consumptionMw - existing.generationMw;
      }
    }

    return Array.from(byTs.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  });
}

export async function fetchEnerginetPrices(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  return cachedLoad("energinet-prices", 300_000, async () => {
    const url = "https://api.energidataservice.dk/dataset/DayAheadPrices?limit=150&sort=TimeUTC%20DESC";
    assertAllowedHttpsUrl(url, "api.energidataservice.dk", "/dataset/");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Energi Data Service Prices",
      maxBytes: MAX_BYTES,
      timeoutMs: 8_000,
      signal,
    });
    const body = JSON.parse(text) as {
      records?: Array<{ TimeUTC?: string; PriceArea?: string; DayAheadPriceEUR?: number }>;
    };
    const prices: Record<string, number> = {};
    const nowIso = new Date().toISOString().slice(0, 19);
    for (const row of body.records ?? []) {
      if (!row.PriceArea || typeof row.DayAheadPriceEUR !== "number" || !Number.isFinite(row.DayAheadPriceEUR)) {
        continue;
      }
      const area = row.PriceArea === "DE" ? "DE" : row.PriceArea;
      // Prefer the current or closest past interval before falling back to future hours
      if (row.TimeUTC && row.TimeUTC <= nowIso && !(area in prices)) {
        prices[area] = Number(row.DayAheadPriceEUR.toFixed(2));
      }
    }
    for (const row of body.records ?? []) {
      if (!row.PriceArea || typeof row.DayAheadPriceEUR !== "number" || !Number.isFinite(row.DayAheadPriceEUR)) {
        continue;
      }
      const area = row.PriceArea === "DE" ? "DE" : row.PriceArea;
      if (!(area in prices)) {
        prices[area] = Number(row.DayAheadPriceEUR.toFixed(2));
      }
    }
    return prices;
  });
}

export async function fetchEnerginetForecastSpreadPct(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<{ spreadPct: number; dayAheadMw: number; intradayMw: number }> {
  return cachedLoad("energinet-forecast-spread", 300_000, async () => {
    const url = "https://api.energidataservice.dk/dataset/Forecasts_Hour?limit=48&sort=HourUTC%20DESC";
    assertAllowedHttpsUrl(url, "api.energidataservice.dk", "/dataset/");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Energi Data Service Forecasts",
      maxBytes: MAX_BYTES,
      timeoutMs: 8_000,
      signal,
    });
    const body = JSON.parse(text) as {
      records?: Array<{
        ForecastDayAhead?: number | null;
        ForecastIntraday?: number | null;
        Forecast5Hour?: number | null;
        Forecast1Hour?: number | null;
        ForecastCurrent?: number | null;
      }>;
    };
    const resolveShortTerm = (r: {
      ForecastIntraday?: number | null;
      Forecast5Hour?: number | null;
      Forecast1Hour?: number | null;
      ForecastCurrent?: number | null;
    }) => r.Forecast1Hour ?? r.ForecastIntraday ?? r.Forecast5Hour ?? r.ForecastCurrent;

    const valid = (body.records ?? []).filter(
      (r) => typeof r.ForecastDayAhead === "number" && typeof resolveShortTerm(r) === "number",
    );
    if (valid.length === 0) {
      return { spreadPct: 0, dayAheadMw: 0, intradayMw: 0 };
    }
    const dayAheadMw = valid.reduce((sum, r) => sum + (r.ForecastDayAhead ?? 0), 0);
    const intradayMw = valid.reduce((sum, r) => sum + (resolveShortTerm(r) ?? 0), 0);
    const spreadPct = dayAheadMw > 0 ? ((intradayMw - dayAheadMw) / dayAheadMw) * 100 : 0;
    return {
      spreadPct: Number(spreadPct.toFixed(1)),
      dayAheadMw: Math.round(dayAheadMw),
      intradayMw: Math.round(intradayMw),
    };
  });
}

export interface EnergyChartsPowerResult {
  timestamps: string[];
  byType: Record<string, number[]>;
  loadSeries: number[];
  renewableShareGen: number[];
}

const EC_MAX_CONCURRENT = 1;
const EC_MIN_SPACING_MS = 720;
let ecInFlight = 0;
let ecLastStartMs = 0;
let ecCooldownUntilMs = 0;
const ecWaitQueue: Array<() => void> = [];

async function withEnergyChartsSlot<T>(task: () => Promise<T>, pace = true): Promise<T> {
  if (ecInFlight >= EC_MAX_CONCURRENT) {
    await new Promise<void>((resolve) => {
      ecWaitQueue.push(resolve);
    });
  }
  ecInFlight += 1;
  try {
    if (pace) {
      const waitMs = Math.max(ecLastStartMs + EC_MIN_SPACING_MS, ecCooldownUntilMs) - Date.now();
      if (waitMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      }
      ecLastStartMs = Date.now();
    }
    return await task();
  } finally {
    ecInFlight -= 1;
    const next = ecWaitQueue.shift();
    if (next) next();
  }
}

export interface EnergyChartsWindow {
  startUnix?: number;
  endUnix?: number;
}

function buildEcWindowParams(window?: EnergyChartsWindow): { query: string; cacheSuffix: string; timeoutMs: number } {
  if (!window?.startUnix || !window?.endUnix || window.endUnix <= window.startUnix) {
    return { query: "", cacheSuffix: "default", timeoutMs: 8_000 };
  }
  const s = Math.floor(window.startUnix / 3600) * 3600;
  const e = Math.ceil(window.endUnix / 3600) * 3600;
  const spanDays = (e - s) / 86_400;
  return {
    query: `&start=${s}&end=${e}`,
    cacheSuffix: `${s}-${e}`,
    timeoutMs: spanDays > 45 ? 18_000 : 12_000,
  };
}

async function fetchEnergyChartsText(
  fetchImpl: FetchImplementation,
  url: string,
  opts: { providerLabel: string; timeoutMs: number; signal?: AbortSignal },
): Promise<string> {
  const pace = fetchImpl === fetch;
  const attempt = () =>
    withEnergyChartsSlot(
      () =>
        fetchWithGuards(fetchImpl, url, {
          providerLabel: opts.providerLabel,
          maxBytes: MAX_BYTES,
          timeoutMs: opts.timeoutMs,
          signal: opts.signal,
        }),
      pace,
    );

  let lastErr: unknown;
  const maxAttempts = pace ? 5 : 2;
  for (let i = 0; i < maxAttempts; i += 1) {
    try {
      return await attempt();
    } catch (err) {
      lastErr = err;
      if (opts.signal?.aborted || i === maxAttempts - 1) throw err;
      const isRateLimit = err instanceof Error && err.message.includes("429");
      const delayMs = pace ? (isRateLimit ? 3000 + i * 1000 : 500) : 50;
      if (pace && isRateLimit) {
        ecCooldownUntilMs = Math.max(ecCooldownUntilMs, Date.now() + delayMs);
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (opts.signal?.aborted) throw err;
    }
  }
  throw lastErr;
}

export async function fetchEnergyChartsPower(
  countryCode: "se" | "no" | "fi" | "ee" | "lv" | "lt" | "de" | "pl",
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  window?: EnergyChartsWindow,
): Promise<EnergyChartsPowerResult> {
  const win = buildEcWindowParams(window);
  return cachedLoad(`ec-power-${countryCode}-${win.cacheSuffix}`, 600_000, async () => {
    const url = `https://api.energy-charts.info/public_power?country=${countryCode}${win.query}`;
    assertAllowedHttpsUrl(url, "api.energy-charts.info", "/public_power");
    const text = await fetchEnergyChartsText(fetchImpl, url, {
      providerLabel: "Energy-Charts",
      timeoutMs: win.timeoutMs,
      signal,
    });
    const body = JSON.parse(text) as {
      unix_seconds?: number[];
      production_types?: Array<{ name?: string; data?: Array<number | null> }>;
    };
    const unix = body.unix_seconds ?? [];
    const timestamps = unix.map((sec) => new Date(sec * 1000).toISOString());
    const byType: Record<string, number[]> = {};
    let loadSeries: number[] = [];
    let renewableShareGen: number[] = [];
    for (const pt of body.production_types ?? []) {
      if (!pt.name || !Array.isArray(pt.data)) continue;
      const clean = pt.data.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0));
      if (pt.name === "Load") {
        loadSeries = clean;
      } else if (pt.name === "Renewable share of generation") {
        renewableShareGen = clean;
      } else if (
        pt.name !== "Cross border electricity trading" &&
        pt.name !== "Residual load" &&
        pt.name !== "Renewable share of load"
      ) {
        byType[pt.name] = clean;
      }
    }
    return { timestamps, byType, loadSeries, renewableShareGen };
  });
}

export interface EnergyChartsFlowNeighbor {
  name: string;
  seriesMw: number[];
  timestamps: string[];
  latestMw: number;
}

export async function fetchEnergyChartsFlows(
  countryCode: "se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt",
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  window?: EnergyChartsWindow,
): Promise<{ timestamps: string[]; neighbors: EnergyChartsFlowNeighbor[] }> {
  const win = buildEcWindowParams(window);
  return cachedLoad(`ec-cbpf-${countryCode}-${win.cacheSuffix}`, 600_000, async () => {
    const url = `https://api.energy-charts.info/cbpf?country=${countryCode}${win.query}`;
    assertAllowedHttpsUrl(url, "api.energy-charts.info", "/cbpf");
    const text = await fetchEnergyChartsText(fetchImpl, url, {
      providerLabel: "Energy-Charts Flows",
      timeoutMs: win.timeoutMs,
      signal,
    });
    const body = JSON.parse(text) as {
      unix_seconds?: number[];
      countries?: Array<{ name?: string; data?: Array<number | null> }>;
    };
    const timestamps = (body.unix_seconds ?? []).map((sec) => new Date(sec * 1000).toISOString());
    const neighbors: EnergyChartsFlowNeighbor[] = (body.countries ?? [])
      .filter((c) => c.name && c.name !== "sum" && Array.isArray(c.data))
      .map((c) => {
        const raw = (c.data ?? []).map((v) =>
          typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) : null,
        );
        // Energy-Charts cbpf emits literal 0 in the newest 1-3 unfinished 15m slots before TSO settlement.
        // Trim up to 3 trailing 0/null entries ONLY if there is an active non-zero reading right before them.
        let endIdx = raw.length - 1;
        while (endIdx >= 0 && raw[endIdx] === null) {
          endIdx -= 1;
        }
        let trailingZeros = 0;
        while (
          endIdx - trailingZeros >= 0 &&
          trailingZeros < 3 &&
          raw[endIdx - trailingZeros] === 0
        ) {
          trailingZeros += 1;
        }
        const candidateIdx = endIdx - trailingZeros;
        const effectiveEnd =
          trailingZeros > 0 &&
          candidateIdx >= 0 &&
          raw[candidateIdx] !== null &&
          raw[candidateIdx] !== 0
            ? candidateIdx
            : endIdx;

        const slicedRaw = effectiveEnd >= 0 ? raw.slice(0, effectiveEnd + 1) : [];
        const slicedTs = effectiveEnd >= 0 ? timestamps.slice(0, effectiveEnd + 1) : [];
        const seriesMw = slicedRaw.map((v) => (typeof v === "number" ? v : 0));
        const latestMw = seriesMw.length > 0 ? seriesMw[seriesMw.length - 1] : 0;

        return {
          name: c.name as string,
          seriesMw,
          timestamps: slicedTs,
          latestMw,
        };
      });
    return { timestamps, neighbors };
  });
}

export async function fetchEnergyChartsInstalled(
  countryCode: "se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt",
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<{ totalMw: number; byTechnology: Array<{ name: string; capacityMw: number; pct: number }> }> {
  return cachedLoad(`ec-installed-${countryCode}`, 3_600_000, async () => {
    const url = `https://api.energy-charts.info/installed_power?country=${countryCode}`;
    assertAllowedHttpsUrl(url, "api.energy-charts.info", "/installed_power");
    const text = await withEnergyChartsSlot(() =>
      fetchWithGuards(fetchImpl, url, {
        providerLabel: "Energy-Charts Installed",
        maxBytes: 500_000,
        timeoutMs: 8_000,
        signal,
      }),
    );
    const body = JSON.parse(text) as {
      production_types?: Array<{ name?: string; data?: Array<number | null> }>;
    };
    const items: Array<{ name: string; capacityMw: number }> = [];
    for (const pt of body.production_types ?? []) {
      if (!pt.name || !Array.isArray(pt.data)) continue;
      const valid = pt.data.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (valid.length === 0) continue;
      items.push({ name: pt.name, capacityMw: Math.round(valid[valid.length - 1] * 1000) });
    }
    const totalMw = items.reduce((sum, item) => sum + item.capacityMw, 0);
    return {
      totalMw,
      byTechnology: items
        .map((item) => ({
          ...item,
          pct: totalMw > 0 ? Math.round((item.capacityMw / totalMw) * 100) : 0,
        }))
        .sort((a, b) => b.capacityMw - a.capacityMw),
    };
  });
}

function normalizeHourlyLabels(
  rows: Array<{ ms: number; value: number }>,
  timeZone: string,
  nowMs: number,
): ZoneHourlyPricePoint[] {
  const hourFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const dateHourFmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  });

  const currentKey = dateHourFmt.format(new Date(nowMs)).replace(" ", "T");
  const buckets = new Map<string, { label: string; timestamp: string; sum: number; count: number; isCurrent: boolean }>();

  for (const row of rows) {
    if (!Number.isFinite(row.ms) || !Number.isFinite(row.value)) continue;
    const d = new Date(row.ms);
    const key = dateHourFmt.format(d).replace(" ", "T");
    const hourOnly = `${hourFmt.format(d).slice(0, 2)}:00`;
    const existing = buckets.get(key);
    if (existing) {
      existing.sum += row.value;
      existing.count += 1;
    } else {
      buckets.set(key, {
        label: hourOnly,
        timestamp: d.toISOString(),
        sum: row.value,
        count: 1,
        isCurrent: key === currentKey,
      });
    }
  }

  return Array.from(buckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, b]) => ({
      timestamp: b.timestamp,
      label: b.label,
      priceEur: Number((b.sum / b.count).toFixed(2)),
      isCurrent: b.isCurrent,
    }));
}

async function fetchEnergyChartsPricePayload(
  bzn: string,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  window?: EnergyChartsWindow,
): Promise<{ unix_seconds?: number[]; price?: Array<number | null> }> {
  const ecBzn = bzn === "DE" ? "DE-LU" : bzn;
  const win = buildEcWindowParams(window);
  const key = window ? `ec-price-raw-${ecBzn}-${win.cacheSuffix}` : `ec-price-raw-${ecBzn}`;
  return cachedLoad(key, 600_000, async () => {
    const url = `https://api.energy-charts.info/price?bzn=${encodeURIComponent(ecBzn)}${win.query}`;
    assertAllowedHttpsUrl(url, "api.energy-charts.info", "/price");
    const text = await fetchEnergyChartsText(fetchImpl, url, {
      providerLabel: "Energy-Charts Price",
      timeoutMs: win.timeoutMs,
      signal,
    });
    return JSON.parse(text) as { unix_seconds?: number[]; price?: Array<number | null> };
  });
}

export async function fetchEnergyChartsPrice(
  bzn: string,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<number | null> {
  const ecBzn = bzn === "DE" ? "DE-LU" : bzn;
  return cachedLoad(`ec-price-${ecBzn}`, 600_000, async () => {
    const body = await fetchEnergyChartsPricePayload(ecBzn, fetchImpl, signal);
    const prices = body.price ?? [];
    const unix = body.unix_seconds ?? [];
    const nowSec = Math.floor(Date.now() / 1000);

    if (unix.length === prices.length && unix.length > 0) {
      let currentCandidate: number | null = null;
      for (let idx = 0; idx < prices.length; idx += 1) {
        const val = prices[idx];
        const ts = unix[idx];
        if (typeof val === "number" && Number.isFinite(val) && typeof ts === "number" && ts <= nowSec) {
          currentCandidate = Number(val.toFixed(2));
        }
      }
      if (currentCandidate !== null) return currentCandidate;
    }

    const valid = prices.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return valid.length > 0 ? Number(valid[valid.length - 1].toFixed(2)) : null;
  });
}

export interface NveReservoirArea {
  code: string;
  label: string;
  country: string;
  fillPct: number;
  storedTwh: number;
  capacityTwh: number;
  changePct: number;
  date: string;
}

export interface NveHydroSnapshot {
  latestDate: string;
  nationalFillPct: number;
  nationalStoredTwh: number;
  nationalCapacityTwh: number;
  nationalChangePct: number;
  areas: NveReservoirArea[];
  history: Array<{ date: string; fillPct: number; storedTwh: number }>;
}

const NVE_EL_LABELS: Record<number, string> = {
  1: "NO1 · Østlandet",
  2: "NO2 · Sørlandet",
  3: "NO3 · Midt-Norge",
  4: "NO4 · Nord-Norge",
  5: "NO5 · Vestlandet",
};

export async function fetchNveReservoirs(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<NveHydroSnapshot> {
  return cachedLoad("nve-reservoirs", 600_000, async () => {
    const latestUrl = "https://biapi.nve.no/magasinstatistikk/api/Magasinstatistikk/HentOffentligDataSisteUke";
    const histUrl = "https://biapi.nve.no/magasinstatistikk/api/Magasinstatistikk/HentOffentligData";
    assertAllowedHttpsUrl(latestUrl, "biapi.nve.no", "/magasinstatistikk/");
    assertAllowedHttpsUrl(histUrl, "biapi.nve.no", "/magasinstatistikk/");

    const [latestText, histText] = await Promise.all([
      fetchWithGuards(fetchImpl, latestUrl, {
        providerLabel: "NVE Magasinstatistikk",
        maxBytes: 500_000,
        timeoutMs: 8_000,
        signal,
      }),
      fetchWithGuards(fetchImpl, histUrl, {
        providerLabel: "NVE Magasinstatistikk History",
        maxBytes: MAX_BYTES,
        timeoutMs: 8_000,
        signal,
      }).catch(() => "[]"),
    ]);

    type NveRow = {
      dato_Id?: string;
      omrType?: string;
      omrnr?: number;
      fyllingsgrad?: number;
      kapasitet_TWh?: number;
      fylling_TWh?: number;
      endring_fyllingsgrad?: number;
    };

    const latestRows = JSON.parse(latestText) as NveRow[];
    if (!Array.isArray(latestRows) || latestRows.length === 0) {
      throw new Error("Invalid NVE reservoir response");
    }

    const national = latestRows.find((r) => r.omrType === "NO" && r.omrnr === 0) ?? latestRows[0];
    const elAreas = latestRows
      .filter((r) => r.omrType === "EL" && typeof r.omrnr === "number" && r.omrnr >= 1 && r.omrnr <= 5)
      .sort((a, b) => (a.omrnr ?? 0) - (b.omrnr ?? 0))
      .map((r) => ({
        code: `NO${r.omrnr}`,
        label: NVE_EL_LABELS[r.omrnr ?? 1] ?? `NO${r.omrnr}`,
        country: "Norway",
        fillPct: Number(((r.fyllingsgrad ?? 0) * 100).toFixed(1)),
        storedTwh: Number((r.fylling_TWh ?? 0).toFixed(2)),
        capacityTwh: Number((r.kapasitet_TWh ?? 0).toFixed(2)),
        changePct: Number(((r.endring_fyllingsgrad ?? 0) * 100).toFixed(1)),
        date: r.dato_Id ?? "",
      }));

    const histRows = JSON.parse(histText) as NveRow[];
    const nationalHist = Array.isArray(histRows)
      ? histRows
          .filter((r) => r.omrType === "NO" && r.omrnr === 0 && typeof r.dato_Id === "string" && typeof r.fyllingsgrad === "number")
          .sort((a, b) => (a.dato_Id ?? "").localeCompare(b.dato_Id ?? ""))
          .slice(-52)
          .map((r) => ({
            date: r.dato_Id ?? "",
            fillPct: Number(((r.fyllingsgrad ?? 0) * 100).toFixed(1)),
            storedTwh: Number((r.fylling_TWh ?? 0).toFixed(2)),
          }))
      : [];

    return {
      latestDate: national.dato_Id ?? "",
      nationalFillPct: Number(((national.fyllingsgrad ?? 0) * 100).toFixed(1)),
      nationalStoredTwh: Number((national.fylling_TWh ?? 0).toFixed(2)),
      nationalCapacityTwh: Number((national.kapasitet_TWh ?? 0).toFixed(2)),
      nationalChangePct: Number(((national.endring_fyllingsgrad ?? 0) * 100).toFixed(1)),
      areas: elAreas,
      history: nationalHist,
    };
  });
}

const ZONE_COUNTRY_MAP: Record<string, string> = {
  SE1: "Sweden",
  SE2: "Sweden",
  SE3: "Sweden",
  SE4: "Sweden",
  NO1: "Norway",
  NO2: "Norway",
  NO3: "Norway",
  NO4: "Norway",
  NO5: "Norway",
  DK1: "Denmark",
  DK2: "Denmark",
  FI: "Finland",
  EE: "Estonia",
  LV: "Latvia",
  LT: "Lithuania",
};

function areaToCountryAndZone(areaRaw: string): { country: string; area: string } {
  const match = /\b(SE[1-4]|NO[1-5]|DK[1-2]|FI|EE|LV|LT)\b/i.exec(areaRaw);
  if (match) {
    const code = match[1].toUpperCase();
    return { country: ZONE_COUNTRY_MAP[code] ?? "Nordic & Baltic", area: code };
  }
  return { country: "Nordic & Baltic", area: areaRaw.trim() || "Regional" };
}

function compactUmmText(raw: string, maxLen = 72): string {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

function matchCorridorId(text: string): string | undefined {
  const up = text.toUpperCase();
  const pairs: Array<[RegExp, string]> = [
    [/DK1.*DE|DE.*DK1/, "DK1-DE"],
    [/DK2.*DE|DE.*DK2/, "DK2-DE"],
    [/DK1.*DK2|DK2.*DK1/, "DK1-DK2"],
    [/NO2.*DK1|DK1.*NO2/, "NO2-DK1"],
    [/NO2.*GB|GB.*NO2/, "NO2-GB"],
    [/SE1.*SE2|SE2.*SE1/, "SE1-SE2"],
    [/SE2.*SE3|SE3.*SE2/, "SE2-SE3"],
    [/SE3.*SE4|SE4.*SE3/, "SE3-SE4"],
    [/SE3.*DK1|DK1.*SE3/, "SE3-DK1"],
    [/SE4.*DK2|DK2.*SE4/, "SE4-DK2"],
    [/SE1.*FI|FI.*SE1/, "SE1-FI"],
    [/SE2.*FI|FI.*SE2/, "SE2-FI"],
    [/FI.*EE|EE.*FI/, "FI-EE"],
    [/EE.*LV|LV.*EE/, "EE-LV"],
    [/LV.*LT|LT.*LV/, "LV-LT"],
    [/LT.*PL|PL.*LT/, "LT-PL"],
    [/SE4.*PL|PL.*SE4/, "SE4-PL"],
    [/SE4.*LT|LT.*SE4/, "SE4-LT"],
    [/NO4.*SE1|SE1.*NO4/, "NO4-SE1"],
    [/NO3.*SE2|SE2.*NO3/, "NO3-SE2"],
    [/NO1.*SE3|SE3.*NO1/, "NO1-SE3"],
  ];
  for (const [re, id] of pairs) {
    if (re.test(up)) return id;
  }
  return undefined;
}

function formatShortTime(iso?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "Scheduled";
  return new Date(iso).toISOString().slice(5, 16).replace("T", " ") + " UTC";
}

function formatRelativeAge(iso?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "Now";
  const diffMin = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 48) return `${diffHours}h`;
  return `${Math.round(diffHours / 24)}d`;
}

const UMM_FUEL_TYPES: Record<number, string> = {
  1: "Biomass",
  2: "Brown Coal",
  5: "Natural Gas",
  6: "Hard Coal",
  9: "Geothermal",
  10: "Hydro Pumped Storage",
  11: "Hydro Run-of-River",
  12: "Hydro Reservoir",
  14: "Nuclear",
  15: "Other Thermal",
  16: "Solar",
  17: "Waste",
  18: "Offshore Wind",
  19: "Onshore Wind",
};

interface RawUmmMessage {
  messageId?: string;
  messageType?: number;
  unavailabilityType?: number;
  unavailabilityReason?: string;
  remarks?: string;
  eventStart?: string;
  eventStop?: string;
  publicationDate?: string;
  publisherName?: string;
  version?: number;
  acerRssMessageIds?: string[];
  marketParticipants?: Array<{ name?: string }>;
  assets?: Array<{ name?: string; code?: string }>;
  transmissionUnits?: Array<{
    name?: string;
    inAreaName?: string;
    outAreaName?: string;
    installedCapacity?: number;
    timePeriods?: Array<{ unavailableCapacity?: number; availableCapacity?: number; eventStart?: string; eventStop?: string }>;
  }>;
  generationUnits?: Array<{
    productionUnitName?: string;
    productionUnitInstalledCapacity?: number;
    name?: string;
    areaName?: string;
    fuelType?: number;
    installedCapacity?: number;
    timePeriods?: Array<{ unavailableCapacity?: number; availableCapacity?: number; eventStart?: string; eventStop?: string }>;
  }>;
  productionUnits?: Array<{
    productionUnitName?: string;
    productionUnitInstalledCapacity?: number;
    name?: string;
    areaName?: string;
    fuelType?: number;
    installedCapacity?: number;
    timePeriods?: Array<{ unavailableCapacity?: number; availableCapacity?: number; eventStart?: string; eventStop?: string }>;
  }>;
}

function mapRawUmmToIncident(item: RawUmmMessage, idx: number): SystemIncident {
  const transList = item.transmissionUnits ?? [];
  const trans = transList[0];
  const gen = item.generationUnits?.[0] ?? item.productionUnits?.[0];
  const tp = trans?.timePeriods?.[0] ?? gen?.timePeriods?.[0];
  const unavailableMw = Math.round(tp?.unavailableCapacity ?? 0);
  const installedMw = Math.round(trans?.installedCapacity ?? gen?.installedCapacity ?? 0);
  const availableMw =
    typeof tp?.availableCapacity === "number"
      ? Math.round(tp.availableCapacity)
      : Math.max(0, installedMw - unavailableMw);
  const impactMw = unavailableMw > 0 ? unavailableMw : installedMw;

  const areaSource = trans
    ? `${trans.name ?? ""} ${trans.inAreaName ?? ""} ${trans.outAreaName ?? ""}`
    : `${gen?.areaName ?? ""} ${item.assets?.[0]?.name ?? ""} ${item.remarks ?? ""}`;
  const { country, area } = areaToCountryAndZone(areaSource);
  const participant =
    item.marketParticipants?.find((m) => m.name && m.name !== "NUCS")?.name ??
    item.publisherName ??
    "Nordic TSO / Operator";
  const assetName =
    trans?.name ??
    (gen?.productionUnitName && gen?.name
      ? `${gen.productionUnitName} (${gen.name})`
      : gen?.name) ??
    item.assets?.[0]?.name ??
    "Nordic grid asset";
  const reason =
    item.unavailabilityReason && item.unavailabilityReason !== "n/a"
      ? item.unavailabilityReason
      : trans
        ? "Transmission capacity notice"
        : "Unit availability notice";
  const shortReason = compactUmmText(reason, 72);

  const severity: SystemIncident["severity"] =
    impactMw >= 700 ? "S3" : impactMw >= 250 ? "S2" : "S1";
  const level: SystemIncident["level"] =
    severity === "S3" ? "high" : severity === "S2" ? "moderate" : "low";

  const startIso = tp?.eventStart ?? item.eventStart ?? item.publicationDate;
  const stopIso = tp?.eventStop ?? item.eventStop;
  const id = item.messageId ?? `umm-${idx}`;
  const unavailabilityType: SystemIncident["unavailabilityType"] =
    item.unavailabilityType === 1
      ? "Forced"
      : item.unavailabilityType === 2
        ? "Planned"
        : "Unknown";
  const fuelType =
    typeof gen?.fuelType === "number"
      ? UMM_FUEL_TYPES[gen.fuelType] ?? `Fuel #${gen.fuelType}`
      : undefined;

  const affectedCorridors = transList.map((u) => {
    const uTp = u.timePeriods?.[0];
    const uInst = Math.round(u.installedCapacity ?? 0);
    const uUnavail = Math.round(uTp?.unavailableCapacity ?? 0);
    const uAvail =
      typeof uTp?.availableCapacity === "number"
        ? Math.round(uTp.availableCapacity)
        : Math.max(0, uInst - uUnavail);
    return {
      name: u.name ?? `${u.inAreaName ?? ""} → ${u.outAreaName ?? ""}`.trim(),
      inArea: u.inAreaName,
      outArea: u.outAreaName,
      installedMw: uInst,
      availableMw: uAvail,
      unavailableMw: uUnavail,
    };
  });

  const primaryCorridorText = trans
    ? `${trans.name ?? ""} ${trans.inAreaName ?? ""} ${trans.outAreaName ?? ""}`
    : `${assetName} ${areaSource}`;

  const cleanRemarks = item.remarks?.trim() || undefined;
  return {
    id,
    severity,
    level,
    category: trans ? "Transmission Notice" : "Generation Availability",
    title: `${assetName} · ${shortReason}`,
    detail:
      unavailableMw > 0
        ? `${area} · ${unavailableMw} MW unavailable`
        : `${area} · ${installedMw > 0 ? `${installedMw} MW capacity monitored` : "Active UMM"}`,
    area,
    country,
    impactMw,
    installedMw: installedMw > 0 ? installedMw : undefined,
    availableMw: installedMw > 0 ? availableMw : undefined,
    unavailabilityType,
    fuelType,
    unitName: gen?.productionUnitName
      ? `${gen.productionUnitName}${gen.name ? ` · ${gen.name}` : ""}`
      : trans?.name,
    reason,
    remarks: cleanRemarks,
    publicationIso:
      item.publicationDate && !Number.isNaN(Date.parse(item.publicationDate))
        ? new Date(item.publicationDate).toISOString()
        : undefined,
    version: item.version,
    acerId: item.acerRssMessageIds?.[0],
    affectedAsset: item.assets?.[0]?.name ?? assetName,
    affectedCorridors: affectedCorridors.length > 0 ? affectedCorridors : undefined,
    status: unavailableMw > 0 ? "Active · Unavailable" : "Active · Scheduled",
    tso: participant,
    startedAt: formatShortTime(startIso),
    expectedResolution: formatShortTime(stopIso),
    startIso: startIso && !Number.isNaN(Date.parse(startIso)) ? new Date(startIso).toISOString() : undefined,
    stopIso: stopIso && !Number.isNaN(Date.parse(stopIso)) ? new Date(stopIso).toISOString() : undefined,
    age: formatRelativeAge(item.publicationDate ?? startIso),
    summary:
      cleanRemarks ||
      `Official Nord Pool REMIT UMM notice for ${assetName} (${area}). ${unavailableMw > 0 ? `${unavailableMw} MW of ${installedMw} MW unavailable.` : `Full ${installedMw} MW capacity scheduled under operational review.`}`,
    corridorId: matchCorridorId(primaryCorridorText),
    externalUrl: `https://umm.nordpoolgroup.com/#/messages/${encodeURIComponent(id)}`,
  };
}

export async function fetchNordPoolUmmIncidents(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<SystemIncident[]> {
  return cachedLoad("nordpool-umm-active", 120_000, async () => {
    const url = "https://ummapi.nordpoolgroup.com/messages?limit=60&status=Active";
    assertAllowedHttpsUrl(url, "ummapi.nordpoolgroup.com", "/messages");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Nord Pool REMIT UMM",
      maxBytes: MAX_BYTES,
      timeoutMs: 8_000,
      signal,
    });
    const body = JSON.parse(text) as { items?: RawUmmMessage[] };
    const nordicRegex = /\b(SE[1-4]|NO[1-5]|DK[1-2]|FI|EE|LV|LT)\b/i;
    const items = (body.items ?? []).filter((item) => nordicRegex.test(JSON.stringify(item)));
    const mapped = items.map((item, idx) => mapRawUmmToIncident(item, idx));
    return sortIncidentsByPriority(mapped).slice(0, 48);
  });
}

export async function fetchNordPoolUmmIncidentById(
  messageId: string,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<SystemIncident | null> {
  const safeId = messageId.trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(safeId)) {
    return null;
  }
  const active = await fetchNordPoolUmmIncidents(fetchImpl, signal).catch(() => [] as SystemIncident[]);
  const cachedMatch = active.find((inc) => inc.id === safeId);
  if (cachedMatch) return cachedMatch;

  return cachedLoad(`nordpool-umm-item-${safeId}`, 120_000, async () => {
    const url = `https://ummapi.nordpoolgroup.com/messages/${encodeURIComponent(safeId)}`;
    assertAllowedHttpsUrl(url, "ummapi.nordpoolgroup.com", "/messages");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Nord Pool REMIT UMM",
      maxBytes: MAX_BYTES,
      timeoutMs: 8_000,
      signal,
    });
    const parsed = JSON.parse(text) as RawUmmMessage | RawUmmMessage[];
    const versions = Array.isArray(parsed) ? parsed : [parsed];
    if (versions.length === 0) return null;
    const latest = [...versions].sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
    return latest ? mapRawUmmToIncident(latest, 0) : null;
  });
}

async function fetchGbpToEurRate(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<number> {
  return cachedLoad("ecb-fx-gbp-eur", 6 * 3_600_000, async () => {
    const url = "https://api.frankfurter.dev/v1/latest?base=GBP&symbols=EUR";
    assertAllowedHttpsUrl(url, "api.frankfurter.dev", "/v1/latest");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "ECB Frankfurter FX",
      maxBytes: 50_000,
      timeoutMs: 5_000,
      signal,
    });
    const parsed = JSON.parse(text) as { rates?: { EUR?: number } };
    const rate = parsed.rates?.EUR;
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
      throw new Error("Invalid GBP/EUR FX response");
    }
    return rate;
  });
}

function splitIsoDateChunks(fromIso: string, toIso: string, maxInclusiveDays = 6): Array<{ from: string; to: string }> {
  const startMs = Date.parse(`${fromIso}T00:00:00.000Z`);
  const endMs = Date.parse(`${toIso}T00:00:00.000Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    return [{ from: fromIso, to: toIso }];
  }
  const chunks: Array<{ from: string; to: string }> = [];
  const stepMs = Math.max(1, maxInclusiveDays - 1) * 86_400_000;
  let cur = startMs;
  while (cur <= endMs) {
    const sliceEnd = Math.min(endMs, cur + stepMs);
    chunks.push({
      from: new Date(cur).toISOString().slice(0, 10),
      to: new Date(sliceEnd).toISOString().slice(0, 10),
    });
    cur = sliceEnd + 86_400_000;
  }
  return chunks;
}

async function fetchGbRawPricePoints(
  fromIso: string,
  toIso: string,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<Array<{ timestamp: string; value: number }>> {
  return cachedLoad(`elexon-gb-raw-${fromIso}-${toIso}`, 600_000, async () => {
    const chunks = splitIsoDateChunks(fromIso, toIso, 6);
    const fxRate = await fetchGbpToEurRate(fetchImpl, signal);
    const settled = await Promise.allSettled(
      chunks.map(async (chunk) => {
        const url = `https://data.elexon.co.uk/bmrs/api/v1/balancing/pricing/market-index?from=${chunk.from}T00:00Z&to=${chunk.to}T23:59Z&dataProviders=APXMIDP`;
        assertAllowedHttpsUrl(url, "data.elexon.co.uk", "/bmrs/api/v1/");
        const text = await fetchWithGuards(fetchImpl, url, {
          providerLabel: "Elexon BMRS Market Index",
          maxBytes: 1_500_000,
          timeoutMs: 8_000,
          signal,
        });
        const body = JSON.parse(text) as {
          data?: Array<{ startTime?: string; price?: number; volume?: number }>;
        };
        return (body.data ?? [])
          .filter(
            (r) =>
              typeof r.startTime === "string" &&
              typeof r.price === "number" &&
              Number.isFinite(r.price) &&
              (r.volume ?? 1) > 0,
          )
          .map((r) => ({
            timestamp: r.startTime as string,
            value: Number(((r.price as number) * fxRate).toFixed(2)),
          }));
      }),
    );

    const byTs = new Map<string, number>();
    for (const res of settled) {
      if (res.status !== "fulfilled") continue;
      for (const pt of res.value) {
        byTs.set(pt.timestamp, pt.value);
      }
    }
    return Array.from(byTs.entries())
      .map(([timestamp, value]) => ({ timestamp, value }))
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  });
}

async function fetchGbHourlyPriceSeries(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<ZoneHourlyPricePoint[]> {
  return cachedLoad("elexon-gb-hourly", 600_000, async () => {
    const today = new Date().toISOString().slice(0, 10);
    const pts = await fetchGbRawPricePoints(today, today, fetchImpl, signal);
    const rows = pts.map((r) => ({
      ms: Date.parse(r.timestamp),
      value: r.value,
    }));
    return normalizeHourlyLabels(rows, "Europe/London", Date.now());
  });
}

async function fetchHvakosterNorwayDay(
  zone: string,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  isoDateOverride?: string,
): Promise<Array<{ EUR_per_kWh?: number; time_start?: string; time_end?: string }>> {
  let y: string | undefined;
  let m: string | undefined;
  let d: string | undefined;
  if (isoDateOverride && /^\d{4}-\d{2}-\d{2}$/.test(isoDateOverride)) {
    [y, m, d] = isoDateOverride.split("-");
  } else {
    const parts = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Oslo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    y = parts.find((p) => p.type === "year")?.value;
    m = parts.find((p) => p.type === "month")?.value;
    d = parts.find((p) => p.type === "day")?.value;
  }
  if (!y || !m || !d) return [];

  return cachedLoad(`hks-day-${y}-${m}-${d}-${zone}`, 600_000, async () => {
    const url = `https://www.hvakosterstrommen.no/api/v1/prices/${y}/${m}-${d}_${zone}.json`;
    assertAllowedHttpsUrl(url, "www.hvakosterstrommen.no", "/api/v1/prices/");
    const text = await fetchWithGuards(fetchImpl, url, {
      providerLabel: "Hvakosterstrommen.no",
      maxBytes: 500_000,
      timeoutMs: 6_000,
      signal,
    });
    const rows = JSON.parse(text) as Array<{ EUR_per_kWh?: number; time_start?: string; time_end?: string }>;
    return Array.isArray(rows) ? rows : [];
  });
}

export async function fetchHvakosterNorwayPrices(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  return cachedLoad("hks-norway-prices", 600_000, async () => {
    const zones = ["NO1", "NO2", "NO3", "NO4", "NO5"];
    const nowMs = Date.now();
    const results = await Promise.all(
      zones.map(async (zone): Promise<[string, number] | null> => {
        try {
          const rows = await fetchHvakosterNorwayDay(zone, fetchImpl, signal);
          if (rows.length === 0) return null;
          const matching =
            rows.find((row) => {
              const s = row.time_start ? Date.parse(row.time_start) : Number.NaN;
              const e = row.time_end ? Date.parse(row.time_end) : Number.NaN;
              return !Number.isNaN(s) && !Number.isNaN(e) && nowMs >= s && nowMs < e;
            }) ??
            rows[Math.min(rows.length - 1, Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Oslo", hour: "2-digit", hour12: false }).format(new Date())) || 0)];
          const val = matching?.EUR_per_kWh;
          if (typeof val !== "number" || !Number.isFinite(val)) return null;
          return [zone, Number((val * 1000).toFixed(2))];
        } catch {
          return null;
        }
      }),
    );

    const map: Record<string, number> = {};
    for (const pair of results) {
      if (pair) map[pair[0]] = pair[1];
    }
    return map;
  });
}

export async function fetchAllLiveZonePrices(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  return cachedLoad("all-live-zone-prices", 300_000, async () => {
    const elpriset = new ElprisetjustnuProvider(fetchImpl);
    const seZones = ["SE1", "SE2", "SE3", "SE4"];
    const nowMs = Date.now();

    const [seEntries, noPrices, edPrices, gbSeries] = await Promise.all([
      Promise.all(
        seZones.map(async (zone): Promise<[string, number] | null> => {
          try {
            const pts = await elpriset.getPrices(zone, new Date(), signal);
            if (pts.length === 0) return null;
            const currentSlot =
              pts.find((pt) => {
                const startMs = Date.parse(pt.timestamp);
                const endMs = pt.timeEnd ? Date.parse(pt.timeEnd) : startMs + 3_600_000;
                return !Number.isNaN(startMs) && !Number.isNaN(endMs) && nowMs >= startMs && nowMs < endMs;
              }) ?? pts[pts.length - 1];
            return currentSlot ? [zone, Number(currentSlot.value.toFixed(2))] : null;
          } catch {
            return null;
          }
        }),
      ),
      fetchHvakosterNorwayPrices(fetchImpl, signal).catch(() => ({})),
      fetchEnerginetPrices(fetchImpl, signal).catch(() => ({})),
      fetchGbHourlyPriceSeries(fetchImpl, signal).catch(() => [] as ZoneHourlyPricePoint[]),
    ]);

    const merged: Record<string, number> = { ...noPrices, ...edPrices };
    for (const entry of seEntries) {
      if (entry) merged[entry[0]] = entry[1];
    }
    if (gbSeries.length > 0) {
      const currentGb = gbSeries.find((pt) => pt.isCurrent) ?? gbSeries[gbSeries.length - 1];
      if (currentGb) {
        merged.GB = currentGb.priceEur;
      }
    }

    const fallbackZones = (["FI", "EE", "LV", "LT", "PL", "DK1", "DK2", "DE"] as const).filter(
      (zone) => typeof merged[zone] !== "number",
    );
    if (fallbackZones.length > 0) {
      const ecResults = await Promise.all(
        fallbackZones.map(async (zone): Promise<[string, number | null]> => [
          zone,
          await fetchEnergyChartsPrice(zone, fetchImpl, signal).catch(() => null),
        ]),
      );
      for (const [zone, val] of ecResults) {
        if (val !== null) merged[zone] = val;
      }
    }
    if (Object.keys(merged).length < 16) {
      setTimeout(() => {
        const entry = cache.get("all-live-zone-prices");
        if (entry && entry.data === merged) {
          cache.delete("all-live-zone-prices");
        }
      }, 25_000);
    }
    return merged;
  });
}

export async function fetchZoneHourlyPriceSeries(
  zone: string,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<{
  zone: string;
  source: string;
  sourceUrl: string;
  currentEur: number | null;
  series: ZoneHourlyPricePoint[];
}> {
  const nowMs = Date.now();

  if (zone.startsWith("SE")) {
    const pts = await new ElprisetjustnuProvider(fetchImpl).getPrices(zone, new Date(), signal);
    const series = normalizeHourlyLabels(
      pts.map((pt) => ({ ms: Date.parse(pt.timestamp), value: pt.value })),
      "Europe/Stockholm",
      nowMs,
    );
    const current = series.find((pt) => pt.isCurrent) ?? series[series.length - 1] ?? null;
    return {
      zone,
      source: "Elprisetjustnu.se",
      sourceUrl: "https://www.elprisetjustnu.se/elpris-api",
      currentEur: current?.priceEur ?? null,
      series,
    };
  }

  if (zone.startsWith("NO")) {
    const rows = await fetchHvakosterNorwayDay(zone, fetchImpl, signal);
    const series = normalizeHourlyLabels(
      rows
        .filter((r) => typeof r.time_start === "string" && typeof r.EUR_per_kWh === "number")
        .map((r) => ({ ms: Date.parse(r.time_start as string), value: (r.EUR_per_kWh as number) * 1000 })),
      "Europe/Oslo",
      nowMs,
    );
    const current = series.find((pt) => pt.isCurrent) ?? series[series.length - 1] ?? null;
    return {
      zone,
      source: "Hvakosterstrommen.no",
      sourceUrl: "https://www.hvakosterstrommen.no/strompris-api",
      currentEur: current?.priceEur ?? null,
      series,
    };
  }

  if (zone === "GB") {
    const series = await fetchGbHourlyPriceSeries(fetchImpl, signal);
    const current = series.find((pt) => pt.isCurrent) ?? series[series.length - 1] ?? null;
    return {
      zone,
      source: "Elexon BMRS + ECB Frankfurter",
      sourceUrl: "https://data.elexon.co.uk/",
      currentEur: current?.priceEur ?? null,
      series,
    };
  }

  const ecBzn = zone === "DE" ? "DE-LU" : zone;
  try {
    const payload = await fetchEnergyChartsPricePayload(ecBzn, fetchImpl, signal);
    const unix = payload.unix_seconds ?? [];
    const prices = payload.price ?? [];
    const rows: Array<{ ms: number; value: number }> = [];
    for (let i = 0; i < Math.min(unix.length, prices.length); i += 1) {
      const ts = unix[i];
      const val = prices[i];
      if (typeof ts === "number" && typeof val === "number" && Number.isFinite(val)) {
        rows.push({ ms: ts * 1000, value: val });
      }
    }
    const series = normalizeHourlyLabels(rows, "Europe/Berlin", nowMs);
    if (series.length > 0) {
      const current = series.find((pt) => pt.isCurrent) ?? series[series.length - 1] ?? null;
      return {
        zone,
        source: "Energy-Charts ENTSO-E",
        sourceUrl: "https://api.energy-charts.info/",
        currentEur: current?.priceEur ?? null,
        series,
      };
    }
  } catch {
    // Fall back to Energinet DayAheadPrices below when applicable
  }

  if (zone === "DK1" || zone === "DK2" || zone === "DE") {
    const edPrices = await fetchEnerginetPrices(fetchImpl, signal);
    const val = edPrices[zone];
    if (typeof val === "number") {
      const label = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Copenhagen",
        hour: "2-digit",
        hour12: false,
      }).format(new Date());
      return {
        zone,
        source: "Energinet Energi Data Service",
        sourceUrl: "https://api.energidataservice.dk/",
        currentEur: val,
        series: [{ timestamp: new Date().toISOString(), label: `${label}:00`, priceEur: val, isCurrent: true }],
      };
    }
  }

  throw new Error(`No live intraday series available for zone ${zone}`);
}

async function fetchEnerginetDayAheadSeriesByArea(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
  limit = 260,
  opts?: { startDate?: string; filterAreas?: string[] },
): Promise<Record<string, MarketSeriesPoint[]>> {
  const filterKey = opts?.filterAreas?.join(",") ?? "all";
  const startKey = opts?.startDate ?? "desc";
  return cachedLoad(`energinet-da-series-${limit}-${startKey}-${filterKey}`, 300_000, async () => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (opts?.startDate) {
      params.set("start", `${opts.startDate}T00:00`);
      params.set("sort", "TimeUTC ASC");
    } else {
      params.set("sort", "TimeUTC DESC");
    }
    if (opts?.filterAreas && opts.filterAreas.length > 0) {
      params.set("filter", JSON.stringify({ PriceArea: opts.filterAreas }));
    }
    const url = `https://api.energidataservice.dk/dataset/DayAheadPrices?${params.toString()}`;
    assertAllowedHttpsUrl(url, "api.energidataservice.dk", "/dataset/");
    const text = await fetchEnerginetText(fetchImpl, url, {
      providerLabel: "Energi Data Service Prices",
      timeoutMs: 10_000,
      signal,
    });
    const body = JSON.parse(text) as {
      records?: Array<{ TimeUTC?: string; PriceArea?: string; DayAheadPriceEUR?: number }>;
    };
    const grouped: Record<string, MarketSeriesPoint[]> = {};
    for (const row of body.records ?? []) {
      if (!row.PriceArea || !row.TimeUTC || typeof row.DayAheadPriceEUR !== "number" || !Number.isFinite(row.DayAheadPriceEUR)) {
        continue;
      }
      const area = row.PriceArea === "DE" ? "DE" : row.PriceArea;
      const ts = row.TimeUTC.endsWith("Z") ? row.TimeUTC : `${row.TimeUTC}Z`;
      if (!grouped[area]) grouped[area] = [];
      grouped[area].push({ timestamp: ts, value: Number(row.DayAheadPriceEUR.toFixed(2)) });
    }
    for (const key of Object.keys(grouped)) {
      grouped[key].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    }
    return grouped;
  });
}

function toNormalizedMarketPoints(
  points: MarketSeriesPoint[],
  zone: string,
  country: string,
  source: string,
  sourceUrl: string,
): NormalizedPoint[] {
  const retrievedAt = new Date().toISOString();
  return points.map((pt) => ({
    timestamp: pt.timestamp,
    country,
    biddingZone: zone,
    category: "price",
    subcategory: "spot",
    value: Number(pt.value.toFixed(2)),
    unit: "EUR/MWh",
    status: "live",
    source,
    sourceUrl,
    retrievedAt,
    quality: "high",
  }));
}

export async function fetchZoneMarketPrices(
  zone: string,
  range: "24h" | "7d",
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<{
  zone: string;
  source: string;
  sourceUrl: string;
  data: NormalizedPoint[];
}> {
  const desc = getMarketZoneDescriptor(zone);
  const todayIso = new Date().toISOString().slice(0, 10);

  if (zone.startsWith("SE")) {
    const provider = new ElprisetjustnuProvider(fetchImpl);
    if (range === "7d") {
      const dayDates = Array.from({ length: 7 }, (_, i) => {
        const d = shiftIsoDate(todayIso, -(6 - i));
        return new Date(`${d}T12:00:00.000Z`);
      });
      const settled = await Promise.allSettled(
        dayDates.map((d) => provider.getPrices(zone, d, signal)),
      );
      const rawPoints = settled
        .filter((res): res is PromiseFulfilledResult<NormalizedPoint[]> => res.status === "fulfilled")
        .flatMap((res) => res.value);
      if (rawPoints.length === 0) {
        throw new Error(`No 7-day Elprisetjustnu series available for ${zone}`);
      }
      const dailyBuckets = aggregateNumericSeries(
        rawPoints.map((p) => ({ timestamp: p.timestamp, value: p.value })),
        "daily",
        { spanDays: 7 },
      );
      return {
        zone,
        source: "Elprisetjustnu.se",
        sourceUrl: "https://www.elprisetjustnu.se/elpris-api",
        data: toNormalizedMarketPoints(
          dailyBuckets.map((b) => ({ timestamp: `${b.key}T12:00:00.000Z`, value: b.value })),
          zone,
          desc.country,
          "Elprisetjustnu.se",
          "https://www.elprisetjustnu.se/elpris-api",
        ),
      };
    }

    const data = await provider.getPrices(zone, new Date(), signal);
    return {
      zone,
      source: "Elprisetjustnu.se",
      sourceUrl: "https://www.elprisetjustnu.se/elpris-api",
      data,
    };
  }

  if (zone.startsWith("NO")) {
    const osloToday = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Oslo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const dates =
      range === "7d"
        ? Array.from({ length: 7 }, (_, i) => shiftIsoDate(osloToday, -(6 - i)))
        : [osloToday];
    const settled = await Promise.allSettled(
      dates.map((iso) => fetchHvakosterNorwayDay(zone, fetchImpl, signal, iso)),
    );
    const rawPts: MarketSeriesPoint[] = settled
      .filter((r): r is PromiseFulfilledResult<Array<{ EUR_per_kWh?: number; time_start?: string }>> => r.status === "fulfilled")
      .flatMap((r) => r.value)
      .filter((row) => typeof row.time_start === "string" && typeof row.EUR_per_kWh === "number" && Number.isFinite(row.EUR_per_kWh))
      .map((row) => ({
        timestamp: row.time_start as string,
        value: Number(((row.EUR_per_kWh as number) * 1000).toFixed(2)),
      }))
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    if (rawPts.length === 0) {
      throw new Error(`No Hvakosterstrommen price data available for ${zone}`);
    }

    const finalSeries =
      range === "7d"
        ? aggregateNumericSeries(rawPts, "daily", { spanDays: 7 }).map((b) => ({
            timestamp: `${b.key}T12:00:00.000Z`,
            value: b.value,
          }))
        : rawPts;

    return {
      zone,
      source: "Hvakosterstrommen.no",
      sourceUrl: "https://www.hvakosterstrommen.no/strompris-api",
      data: toNormalizedMarketPoints(
        finalSeries,
        zone,
        desc.country,
        "Hvakosterstrommen.no",
        "https://www.hvakosterstrommen.no/strompris-api",
      ),
    };
  }

  if (zone === "GB") {
    const fromIso = range === "7d" ? shiftIsoDate(todayIso, -6) : todayIso;
    const rawPts = await fetchGbRawPricePoints(fromIso, todayIso, fetchImpl, signal);
    if (rawPts.length === 0) {
      throw new Error("No Elexon BMRS market index data available for GB");
    }
    const finalSeries =
      range === "7d"
        ? aggregateNumericSeries(rawPts, "daily", { spanDays: 7 }).map((b) => ({
            timestamp: `${b.key}T12:00:00.000Z`,
            value: b.value,
          }))
        : rawPts;
    return {
      zone,
      source: "Elexon BMRS + ECB Frankfurter",
      sourceUrl: "https://data.elexon.co.uk/",
      data: toNormalizedMarketPoints(
        finalSeries,
        zone,
        desc.country,
        "Elexon BMRS + ECB Frankfurter",
        "https://data.elexon.co.uk/",
      ),
    };
  }

  // FI, EE, LV, LT, PL, DK1, DK2, DE via Energy-Charts (with Energinet fallback for DK1, DK2, DE)
  const ecBzn = zone === "DE" ? "DE-LU" : zone;
  const nowSec = Math.floor(Date.now() / 1000);
  const ecWindow: EnergyChartsWindow | undefined =
    range === "7d" ? { startUnix: nowSec - 7 * 86_400, endUnix: nowSec } : undefined;

  try {
    const payload = await fetchEnergyChartsPricePayload(ecBzn, fetchImpl, signal, ecWindow);
    const unix = payload.unix_seconds ?? [];
    const prices = payload.price ?? [];
    const rawPts: MarketSeriesPoint[] = [];
    for (let i = 0; i < Math.min(unix.length, prices.length); i += 1) {
      const ts = unix[i];
      const val = prices[i];
      if (typeof ts === "number" && typeof val === "number" && Number.isFinite(val)) {
        rawPts.push({
          timestamp: new Date(ts * 1000).toISOString(),
          value: Number(val.toFixed(2)),
        });
      }
    }
    if (rawPts.length > 0) {
      const sliced =
        range === "7d"
          ? aggregateNumericSeries(rawPts, "daily", { spanDays: 7 }).map((b) => ({
              timestamp: `${b.key}T12:00:00.000Z`,
              value: b.value,
            }))
          : rawPts.slice(-96);
      return {
        zone,
        source: "Energy-Charts ENTSO-E",
        sourceUrl: "https://api.energy-charts.info/",
        data: toNormalizedMarketPoints(
          sliced,
          zone,
          desc.country,
          "Energy-Charts ENTSO-E",
          "https://api.energy-charts.info/",
        ),
      };
    }
  } catch {
    // Fall back to Energinet DayAheadPrices below when applicable
  }

  if (zone === "DK1" || zone === "DK2" || zone === "DE") {
    const edGrouped = await fetchEnerginetDayAheadSeriesByArea(
      fetchImpl,
      signal,
      range === "7d" ? 900 : 260,
    );
    const areaSeries = edGrouped[zone] ?? [];
    if (areaSeries.length > 0) {
      const finalSeries =
        range === "7d"
          ? aggregateNumericSeries(areaSeries, "daily", { spanDays: 7 }).map((b) => ({
              timestamp: `${b.key}T12:00:00.000Z`,
              value: b.value,
            }))
          : areaSeries.slice(-24);
      return {
        zone,
        source: "Energinet Energi Data Service",
        sourceUrl: "https://api.energidataservice.dk/",
        data: toNormalizedMarketPoints(
          finalSeries,
          zone,
          desc.country,
          "Energinet Energi Data Service",
          "https://api.energidataservice.dk/",
        ),
      };
    }
  }

  throw new Error(`No live market series available for zone ${zone}`);
}

export async function fetchAllZoneMarketSummaries(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<ZoneOverviewSummary[]> {
  return cachedLoad("all-zone-market-summaries-v1", 300_000, async () => {
    const elpriset = new ElprisetjustnuProvider(fetchImpl);
    const seZones = ["SE1", "SE2", "SE3", "SE4"] as const;
    const noZones = ["NO1", "NO2", "NO3", "NO4", "NO5"] as const;
    const ecZones = ["FI", "EE", "LV", "LT", "PL"] as const;
    const today = new Date().toISOString().slice(0, 10);

    const [seResults, noResults, edSeries, gbPts] = await Promise.all([
      Promise.all(
        seZones.map(async (z) => {
          try {
            const pts = await elpriset.getPrices(z, new Date(), signal);
            return buildZoneOverviewSummary(
              z,
              pts.map((p) => ({ timestamp: p.timestamp, value: p.value })),
            );
          } catch {
            return buildZoneOverviewSummary(z, []);
          }
        }),
      ),
      Promise.all(
        noZones.map(async (z) => {
          try {
            const rows = await fetchHvakosterNorwayDay(z, fetchImpl, signal);
            const pts = rows
              .filter((r) => typeof r.time_start === "string" && typeof r.EUR_per_kWh === "number")
              .map((r) => ({
                timestamp: r.time_start as string,
                value: (r.EUR_per_kWh as number) * 1000,
              }));
            return buildZoneOverviewSummary(z, pts);
          } catch {
            return buildZoneOverviewSummary(z, []);
          }
        }),
      ),
      fetchEnerginetDayAheadSeriesByArea(fetchImpl, signal, 260).catch(() => ({} as Record<string, MarketSeriesPoint[]>)),
      fetchGbRawPricePoints(today, today, fetchImpl, signal).catch(() => [] as Array<{ timestamp: string; value: number }>),
    ]);

    const byZone = new Map<string, ZoneOverviewSummary>();
    for (const s of [...seResults, ...noResults]) {
      byZone.set(s.zone, s);
    }
    byZone.set("GB", buildZoneOverviewSummary("GB", gbPts));

    for (const z of ["DK1", "DK2", "DE"] as const) {
      const series = (edSeries[z] ?? []).slice(-24);
      if (series.length > 0) {
        byZone.set(z, buildZoneOverviewSummary(z, series));
      }
    }

    const neededEc: string[] = [...ecZones];
    for (const z of ["DK1", "DK2", "DE"] as const) {
      if (!byZone.has(z) || (byZone.get(z)?.pointCount ?? 0) === 0) {
        neededEc.push(z);
      }
    }

    const ecResults = await Promise.all(
      neededEc.map(async (z) => {
        try {
          const payload = await fetchEnergyChartsPricePayload(z === "DE" ? "DE-LU" : z, fetchImpl, signal);
          const unix = payload.unix_seconds ?? [];
          const prices = payload.price ?? [];
          const pts: MarketSeriesPoint[] = [];
          for (let i = 0; i < Math.min(unix.length, prices.length); i += 1) {
            const ts = unix[i];
            const val = prices[i];
            if (typeof ts === "number" && typeof val === "number" && Number.isFinite(val)) {
              pts.push({ timestamp: new Date(ts * 1000).toISOString(), value: val });
            }
          }
          return buildZoneOverviewSummary(z, pts.slice(-96));
        } catch {
          return buildZoneOverviewSummary(z, []);
        }
      }),
    );

    for (const s of ecResults) {
      byZone.set(s.zone, s);
    }

    const ordered = SUPPORTED_MAP_ZONES.map(
      (z) => byZone.get(z) ?? buildZoneOverviewSummary(z, []),
    );

    const pricedCount = ordered.filter((z) => z.current !== null).length;
    if (pricedCount < 16) {
      setTimeout(() => {
        const entry = cache.get("all-zone-market-summaries-v1");
        if (entry && entry.data === ordered) {
          cache.delete("all-zone-market-summaries-v1");
        }
      }, 25_000);
    }

    return ordered;
  });
}

function classifyEcFuel(rawName: string): keyof CountrySystemSnapshot["mix"] {
  const lower = rawName.toLowerCase();
  if (lower.includes("nuclear")) return "Nuclear";
  if (lower.includes("hydro")) return "Hydro";
  if (lower.includes("wind")) return "Wind";
  if (lower.includes("fossil") || lower.includes("coal") || lower.includes("gas") || lower.includes("oil") || lower.includes("lignite")) {
    return "Thermal";
  }
  return "Other";
}

export async function fetchStatnettOverviewWithFallback(
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<StatnettOverviewSnapshot> {
  try {
    return await fetchStatnettOverview(fetchImpl, signal);
  } catch {
    const countryPairs: Array<{ country: string; code: string; ec?: "se" | "no" | "fi" | "ee" | "lv" | "lt" }> = [
      { country: "Sweden", code: "SE", ec: "se" },
      { country: "Norway", code: "NO", ec: "no" },
      { country: "Finland", code: "FI", ec: "fi" },
      { country: "Estonia", code: "EE", ec: "ee" },
      { country: "Latvia", code: "LV", ec: "lv" },
      { country: "Lithuania", code: "LT", ec: "lt" },
    ];
    const [ecResults, dkRecords] = await Promise.all([
      Promise.all(
        countryPairs.map(async (item) => ({
          item,
          power: item.ec ? await fetchEnergyChartsPower(item.ec, fetchImpl, signal).catch(() => null) : null,
        })),
      ),
      fetchEnerginetRealtime(fetchImpl, signal).catch(() => [] as EnerginetRealtimeRecord[]),
    ]);

    const countries: Record<string, CountrySystemSnapshot> = {};
    let measuredAt = new Date().toISOString();

    for (const { item, power } of ecResults) {
      if (!power || power.timestamps.length === 0) continue;
      const idx = power.timestamps.length - 1;
      measuredAt = power.timestamps[idx] ?? measuredAt;
      const mix = { Nuclear: 0, Hydro: 0, Wind: 0, Thermal: 0, Other: 0 };
      let generationMw = 0;
      for (const [name, series] of Object.entries(power.byType)) {
        const val = Math.max(0, series[idx] ?? 0);
        if (val <= 0) continue;
        generationMw += val;
        mix[classifyEcFuel(name)] += val;
      }
      const consumptionMw = Math.max(0, Math.round(power.loadSeries[idx] ?? generationMw));
      countries[item.country] = {
        country: item.country,
        code: item.code,
        generationMw: Math.round(generationMw),
        consumptionMw,
        netExchangeMw: Math.round(generationMw - consumptionMw),
        mix: {
          Nuclear: Math.round(mix.Nuclear),
          Hydro: Math.round(mix.Hydro),
          Wind: Math.round(mix.Wind),
          Thermal: Math.round(mix.Thermal),
          Other: Math.round(mix.Other),
        },
      };
    }

    if (dkRecords.length > 0) {
      const dk = dkRecords[0];
      const wind = (dk.OffshoreWindPower ?? 0) + (dk.OnshoreWindPower ?? 0);
      const thermal = (dk.ProductionGe100MW ?? 0) + (dk.ProductionLt100MW ?? 0);
      const solar = dk.SolarPower ?? 0;
      const gen = Math.round(wind + thermal + solar);
      const cons = Math.max(0, Math.round(gen + (dk.Exchange_Sum ?? 0)));
      countries.Denmark = {
        country: "Denmark",
        code: "DK",
        generationMw: gen,
        consumptionMw: cons,
        netExchangeMw: Math.round(-(dk.Exchange_Sum ?? 0)),
        mix: { Nuclear: 0, Hydro: 0, Wind: Math.round(wind), Thermal: Math.round(thermal), Other: Math.round(solar) },
      };
    }

    const activeCountries = Object.values(countries);
    if (activeCountries.length === 0) {
      throw new Error("All live Nordic telemetry feeds unavailable");
    }

    countries["Nordic & Baltic"] = {
      country: "Nordic & Baltic",
      code: "TOTAL",
      generationMw: activeCountries.reduce((s, c) => s + c.generationMw, 0),
      consumptionMw: activeCountries.reduce((s, c) => s + c.consumptionMw, 0),
      netExchangeMw: activeCountries.reduce((s, c) => s + c.netExchangeMw, 0),
      mix: {
        Nuclear: activeCountries.reduce((s, c) => s + c.mix.Nuclear, 0),
        Hydro: activeCountries.reduce((s, c) => s + c.mix.Hydro, 0),
        Wind: activeCountries.reduce((s, c) => s + c.mix.Wind, 0),
        Thermal: activeCountries.reduce((s, c) => s + c.mix.Thermal, 0),
        Other: activeCountries.reduce((s, c) => s + c.mix.Other, 0),
      },
    };

    return { measuredAt, countries };
  }
}

export class NordicLiveProvider implements EnergyProvider {
  id = "nordic-live-tso";
  name = "Statnett & Nordic TSO Open Data";
  enabled = true;

  constructor(private readonly fetchImpl: FetchImplementation = fetch) {}

  async getOverview(country: string): Promise<NormalizedPoint[]> {
    const overview = await fetchStatnettOverview(this.fetchImpl);
    const entry = overview.countries[country];
    if (!entry) {
      throw new Error(`Unsupported country: ${country}`);
    }
    const renewableMw = entry.mix.Hydro + entry.mix.Wind;
    const points: Array<[string, string, number, NormalizedPoint["unit"]]> = [
      ["generation", "total", entry.generationMw, "MW"],
      ["consumption", "total", entry.consumptionMw, "MW"],
      ["generation", "renewable", renewableMw, "MW"],
      ["flow", "net-exchange", entry.netExchangeMw, "MW"],
    ];

    return points.map(([category, subcategory, value, unit]) => ({
      timestamp: overview.measuredAt,
      country,
      category,
      subcategory,
      value,
      unit,
      status: "live",
      source: this.name,
      sourceUrl: "https://driftsdata.statnett.no/",
      retrievedAt: new Date().toISOString(),
      quality: "high",
    }));
  }
}

export async function fetchGbDemandOutturn(
  fromIso: string,
  toIso: string,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal,
): Promise<MarketSeriesPoint[]> {
  return cachedLoad(`elexon-gb-demand-${fromIso}-${toIso}`, 600_000, async () => {
    const chunks = splitIsoDateChunks(fromIso, toIso, 6);
    const settled = await Promise.allSettled(
      chunks.map(async (chunk) => {
        const url = `https://data.elexon.co.uk/bmrs/api/v1/demand/outturn?settlementDateFrom=${chunk.from}&settlementDateTo=${chunk.to}`;
        assertAllowedHttpsUrl(url, "data.elexon.co.uk", "/bmrs/api/v1/");
        const text = await fetchWithGuards(fetchImpl, url, {
          providerLabel: "Elexon BMRS Demand Outturn",
          maxBytes: 2_500_000,
          timeoutMs: 10_000,
          signal,
        });
        const body = JSON.parse(text) as {
          data?: Array<{
            startTime?: string;
            initialDemandOutturn?: number | null;
            initialTransmissionSystemDemandOutturn?: number | null;
          }>;
        };
        return (body.data ?? [])
          .filter((row) => {
            const val = row.initialDemandOutturn ?? row.initialTransmissionSystemDemandOutturn;
            return typeof row.startTime === "string" && typeof val === "number" && Number.isFinite(val) && val > 0;
          })
          .map((row) => ({
            timestamp: row.startTime as string,
            value: Math.round((row.initialDemandOutturn ?? row.initialTransmissionSystemDemandOutturn) as number),
          }));
      }),
    );

    const byTs = new Map<string, number>();
    for (const res of settled) {
      if (res.status !== "fulfilled") continue;
      for (const pt of res.value) {
        byTs.set(pt.timestamp, pt.value);
      }
    }
    return Array.from(byTs.entries())
      .map(([timestamp, value]) => ({ timestamp, value }))
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  });
}

export type CorrelationHorizonRange = "24H" | "7D" | "30D";

export interface ZoneCorrelationPayload {
  zone: string;
  label: string;
  country: string;
  priceProvider: string;
  loadProvider: string;
  historical: AlignedPriceLoadPoint[];
  predicted: AlignedPriceLoadPoint[];
  regression: LinearRegressionSummary;
  lagCorrelations: LagCorrelationItem[];
  tier: ReturnType<typeof classifyCorrelationStrength>;
}

export interface CorrelationsDatasetResponse {
  status: "ok";
  dataStatus: "live";
  updatedAt: string;
  range: CorrelationHorizonRange;
  resolution: "hourly" | "daily";
  selectedZone: string;
  zoneDetails: Record<string, ZoneCorrelationPayload>;
  timeScale: CorrelationTimeSlice[];
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const runWorker = async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx;
      nextIdx += 1;
      results[idx] = await worker(items[idx]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, () => runWorker()),
  );
  return results;
}

export async function fetchCorrelationsDataset(
  opts: {
    range: CorrelationHorizonRange;
    selectedZone?: string;
    fetchImpl?: FetchImplementation;
    signal?: AbortSignal;
  },
): Promise<CorrelationsDatasetResponse> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const signal = opts.signal;
  const range = opts.range;

  const base = await cachedLoad(`correlations-dataset-${range}-v2`, 300_000, async () => {
    const resolution: "hourly" | "daily" = range === "30D" ? "daily" : "hourly";
    const spanDays = range === "24H" ? 2 : range === "7D" ? 7 : 30;
    const stepsAhead = range === "24H" ? 18 : range === "7D" ? 24 : 7;
    const nowMs = Date.now();
    const hourAnchorSec = Math.floor(nowMs / 3_600_000) * 3_600;
    // Share a unified 31-day Energy-Charts window when fetching live so 24H <-> 7D <-> 30D switches reuse cache without 429 bursts
    const ecSpanDays = fetchImpl === fetch ? 31 : spanDays;
    const loadEcWindow: EnergyChartsWindow = {
      startUnix: hourAnchorSec - ecSpanDays * 86_400,
      endUnix: hourAnchorSec + 3_600,
    };
    const priceEcWindow: EnergyChartsWindow = {
      startUnix: hourAnchorSec - ecSpanDays * 86_400,
      endUnix: hourAnchorSec + 36 * 3_600,
    };

    const todayIso = new Date(nowMs).toISOString().slice(0, 10);
    const fromIso = shiftIsoDate(todayIso, -(spanDays - 1));
    const tomorrowIso = shiftIsoDate(todayIso, 1);
    const edFromIso = shiftIsoDate(todayIso, -Math.max(spanDays, 30));

    const ecLoadCountries: Array<"se" | "no" | "fi" | "ee" | "lv" | "lt" | "de" | "pl"> = [
      "se",
      "no",
      "fi",
      "ee",
      "lv",
      "lt",
      "de",
      "pl",
    ];
    const elpriset = new ElprisetjustnuProvider(fetchImpl);
    const seZones = ["SE1", "SE2", "SE3", "SE4"] as const;
    const noZones = ["NO1", "NO2", "NO3", "NO4", "NO5"] as const;
    const ecPriceZones = ["FI", "EE", "LV", "LT", "PL"] as const;

    const seDaysToFetch = Array.from({ length: spanDays + 1 }, (_, i) =>
      new Date(`${shiftIsoDate(fromIso, i)}T12:00:00.000Z`),
    );
    const osloToday = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Oslo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(nowMs));
    const osloFrom = shiftIsoDate(osloToday, -(spanDays - 1));
    const noDatesToFetch = Array.from({ length: spanDays + 1 }, (_, i) =>
      shiftIsoDate(osloFrom, i),
    );

    const sePriceTasks = seZones.flatMap((z) => seDaysToFetch.map((d) => ({ zone: z, date: d })));
    const noPriceTasks = noZones.flatMap((z) => noDatesToFetch.map((iso) => ({ zone: z, iso })));

    const [
      ecLoads,
      dkLoadHistory,
      gbLoadSeries,
      seTaskResults,
      noTaskResults,
      edPriceGrouped,
      gbPriceSeries,
      ecPricePayloads,
    ] = await Promise.all([
      Promise.all(
        ecLoadCountries.map(async (cc): Promise<[string, MarketSeriesPoint[]]> => {
          try {
            const res = await fetchEnergyChartsPower(cc, fetchImpl, signal, loadEcWindow);
            const pts: MarketSeriesPoint[] = [];
            for (let i = 0; i < Math.min(res.timestamps.length, res.loadSeries.length); i += 1) {
              const val = res.loadSeries[i];
              if (typeof val === "number" && Number.isFinite(val) && val > 0) {
                pts.push({ timestamp: res.timestamps[i], value: Math.round(val) });
              }
            }
            return [cc, pts];
          } catch {
            return [cc, []];
          }
        }),
      ),
      (async (): Promise<MarketSeriesPoint[]> => {
        try {
          if (range === "24H") {
            const rows = await fetchEnerginetProdexHistory(fetchImpl, signal, 1400);
            return rows.map((r) => ({ timestamp: r.timestamp, value: r.consumptionMw }));
          }
          const [settlement, prodex] = await Promise.all([
            fetchEnerginetSettlementHistory(fetchImpl, signal, 2000).catch(() => []),
            fetchEnerginetProdexHistory(fetchImpl, signal, 2600).catch(() => []),
          ]);
          const byHour = new Map<string, number>();
          for (const row of settlement) {
            byHour.set(row.timestamp.slice(0, 13), row.consumptionMw);
          }
          for (const row of prodex) {
            const hKey = row.timestamp.slice(0, 13);
            if (!byHour.has(hKey)) {
              byHour.set(hKey, row.consumptionMw);
            }
          }
          return Array.from(byHour.entries())
            .map(([h, value]) => ({ timestamp: `${h}:00:00.000Z`, value }))
            .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
        } catch {
          return [];
        }
      })(),
      fetchGbDemandOutturn(fromIso, todayIso, fetchImpl, signal).catch(() => [] as MarketSeriesPoint[]),
      runWithConcurrency(sePriceTasks, 16, async (task) => {
        try {
          const pts = await elpriset.getPrices(task.zone, task.date, signal);
          return {
            zone: task.zone,
            points: pts.map((p) => ({ timestamp: p.timestamp, value: p.value })),
          };
        } catch {
          return { zone: task.zone, points: [] as MarketSeriesPoint[] };
        }
      }),
      runWithConcurrency(noPriceTasks, 16, async (task) => {
        try {
          const rows = await fetchHvakosterNorwayDay(task.zone, fetchImpl, signal, task.iso);
          const points = rows
            .filter(
              (row) =>
                typeof row.time_start === "string" &&
                typeof row.EUR_per_kWh === "number" &&
                Number.isFinite(row.EUR_per_kWh),
            )
            .map((row) => ({
              timestamp: row.time_start as string,
              value: Number(((row.EUR_per_kWh as number) * 1000).toFixed(2)),
            }));
          return { zone: task.zone, points };
        } catch {
          return { zone: task.zone, points: [] as MarketSeriesPoint[] };
        }
      }),
      fetchEnerginetDayAheadSeriesByArea(fetchImpl, signal, 10000, {
        startDate: edFromIso,
        filterAreas: ["DK1", "DK2", "DE"],
      }).catch(() => ({} as Record<string, MarketSeriesPoint[]>)),
      fetchGbRawPricePoints(fromIso, tomorrowIso, fetchImpl, signal).catch(() => [] as MarketSeriesPoint[]),
      Promise.all(
        ecPriceZones.map(async (z): Promise<[string, MarketSeriesPoint[]]> => {
          try {
            const payload = await fetchEnergyChartsPricePayload(
              z,
              fetchImpl,
              signal,
              priceEcWindow,
            );
            const unix = payload.unix_seconds ?? [];
            const prices = payload.price ?? [];
            const pts: MarketSeriesPoint[] = [];
            for (let i = 0; i < Math.min(unix.length, prices.length); i += 1) {
              const ts = unix[i];
              const val = prices[i];
              if (typeof ts === "number" && typeof val === "number" && Number.isFinite(val)) {
                pts.push({ timestamp: new Date(ts * 1000).toISOString(), value: Number(val.toFixed(2)) });
              }
            }
            return [z, pts];
          } catch {
            return [z, []];
          }
        }),
      ),
    ]);

    const loadByCountry: Record<string, MarketSeriesPoint[]> = {
      dk: dkLoadHistory,
      gb: gbLoadSeries,
    };
    for (const [cc, pts] of ecLoads) {
      loadByCountry[cc] = pts;
    }

    const sePriceMap: Record<string, MarketSeriesPoint[]> = { SE1: [], SE2: [], SE3: [], SE4: [] };
    for (const item of seTaskResults) {
      sePriceMap[item.zone].push(...item.points);
    }
    const sePriceEntries: Array<[string, MarketSeriesPoint[]]> = seZones.map((z) => [
      z,
      sePriceMap[z].sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
    ]);

    const noPriceMap: Record<string, MarketSeriesPoint[]> = { NO1: [], NO2: [], NO3: [], NO4: [], NO5: [] };
    for (const item of noTaskResults) {
      noPriceMap[item.zone].push(...item.points);
    }
    const noPriceEntries: Array<[string, MarketSeriesPoint[]]> = noZones.map((z) => [
      z,
      noPriceMap[z].sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
    ]);

    const priceByZone: Record<string, MarketSeriesPoint[]> = {
      GB: gbPriceSeries,
      DK1: edPriceGrouped.DK1 ?? [],
      DK2: edPriceGrouped.DK2 ?? [],
      DE: edPriceGrouped.DE ?? [],
    };
    for (const [z, pts] of [...sePriceEntries, ...noPriceEntries, ...ecPricePayloads]) {
      if (pts.length > 0 || !priceByZone[z]?.length) {
        priceByZone[z] = pts;
      }
    }

    const zoneDetails: Record<string, ZoneCorrelationPayload> = {};
    const timeScaleInput: Record<
      string,
      { historical: AlignedPriceLoadPoint[]; predicted: AlignedPriceLoadPoint[] }
    > = {};

    for (const zone of SUPPORTED_MAP_ZONES) {
      const alloc = ZONE_DEMAND_ALLOCATIONS[zone];
      const nationalLoad = loadByCountry[alloc.ecCountryCode] ?? [];
      const zonalLoad = nationalLoad.map((pt) => ({
        timestamp: pt.timestamp,
        value: Math.max(10, Math.round(pt.value * alloc.demandShare)),
      }));
      const zonalPrices = priceByZone[zone] ?? [];

      const { historical, futurePublishedPrices } = alignPriceAndConsumptionSeries(
        zonalPrices,
        zonalLoad,
        { resolution, nowMs, spanDays },
      );

      const { predicted, regression } = buildPredictedCorrelationTrajectory(
        historical,
        futurePublishedPrices,
        { resolution, stepsAhead, spanDays },
      );

      const lagCorrelations = computeLagCorrelations(historical);
      const meta = getZoneCorrelationMeta(zone);

      zoneDetails[zone] = {
        zone,
        label: meta.label,
        country: meta.country,
        priceProvider: meta.priceProvider,
        loadProvider: meta.loadProvider,
        historical,
        predicted,
        regression,
        lagCorrelations,
        tier: classifyCorrelationStrength(regression.pearsonR),
      };

      timeScaleInput[zone] = { historical, predicted };
    }

    const populatedCount = Object.values(zoneDetails).filter(
      (z) => z.historical.length >= 2,
    ).length;
    if (populatedCount === 0) {
      throw new Error("All upstream correlation telemetry feeds unavailable");
    }

    const refZone =
      (zoneDetails.SE3?.historical.length ?? 0) >= 4
        ? "SE3"
        : (SUPPORTED_MAP_ZONES.find((z) => (zoneDetails[z]?.historical.length ?? 0) >= 4) ?? "SE3");

    const timeScale = buildCorrelationTimeScale(timeScaleInput, {
      referenceZone: refZone,
      resolution,
    });

    if (populatedCount < 18) {
      setTimeout(() => {
        const entry = cache.get(`correlations-dataset-${range}-v2`);
        if (entry) cache.delete(`correlations-dataset-${range}-v2`);
      }, 15_000);
    }

    return {
      updatedAt: new Date(nowMs).toISOString(),
      range,
      resolution,
      zoneDetails,
      timeScale,
    };
  });

  const zone =
    opts.selectedZone && (SUPPORTED_MAP_ZONES as readonly string[]).includes(opts.selectedZone)
      ? opts.selectedZone
      : "SE3";

  return {
    status: "ok",
    dataStatus: "live",
    updatedAt: base.updatedAt,
    range: base.range,
    resolution: base.resolution,
    selectedZone: zone,
    zoneDetails: base.zoneDetails,
    timeScale: base.timeScale,
  };
}
