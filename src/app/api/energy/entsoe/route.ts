import { NextResponse } from "next/server";
import {
  ENTSOE_COUNTRY_EIC,
  EntsoeProvider,
  type EntsoeDataset,
} from "@/lib/providers/entsoe";
import {
  COUNTRY_PRIMARY_ZONE,
  mapEcFuelCategory,
  type CountryMixEntry,
  type GenerationDetailsPayload,
  type HourlyPriceEntry,
  type InstalledTechnologyEntry,
  type RawSubSourceEntry,
} from "@/lib/generation-analytics";
import {
  fetchAllLiveZonePrices,
  fetchEnerginetProdexHistory,
  fetchEnerginetRealtime,
  fetchEnerginetSettlementHistory,
  fetchEnergyChartsFlows,
  fetchEnergyChartsInstalled,
  fetchEnergyChartsPower,
  fetchStatnettOverviewWithFallback,
  fetchZoneHourlyPriceSeries,
  type EnerginetHistoricalSlice,
  type EnergyChartsPowerResult,
} from "@/lib/providers/nordic-live";
import {
  aggregateGroupedSeries,
  aggregateNumericSeries,
  anchorWindowToSeries,
  resolveTimeWindow,
  type ResolvedTimeWindow,
} from "@/lib/time-granularity";
import type { NormalizedPoint } from "@/lib/providers/types";
import { resolveWithDatabaseCache, withPointValidity } from "@/lib/storage/dashboard-cache";
import { dataPointRepository, dataPointRepositoryBackend } from "@/lib/storage/repository";
import { getCachedUmmFeedSnapshot } from "@/lib/storage/umm-feed-cache";

export const dynamic = "force-dynamic";

const ALLOWED_DATASETS = new Set<EntsoeDataset>(["generation", "load", "prices", "flows"]);

const EC_POWER_CODE: Record<string, "se" | "no" | "fi" | "ee" | "lv" | "lt"> = {
  Sweden: "se",
  Norway: "no",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

const EC_INSTALLED_CODE: Record<string, "se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> = {
  Sweden: "se",
  Norway: "no",
  Denmark: "dk",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

function mapEcFuelLabel(name: string): string {
  return mapEcFuelCategory(name);
}

function mergeDkHistories(
  settlement: EnerginetHistoricalSlice[],
  prodex: EnerginetHistoricalSlice[],
): EnerginetHistoricalSlice[] {
  const byTs = new Map<string, EnerginetHistoricalSlice>();
  for (const item of settlement) {
    byTs.set(item.timestamp, item);
  }
  for (const item of prodex) {
    byTs.set(item.timestamp, item);
  }
  return Array.from(byTs.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

async function fetchPublicLiveDataset(
  dataset: EntsoeDataset,
  country: string,
  win: ResolvedTimeWindow,
  signal: AbortSignal,
  includeDetails = false,
): Promise<{
  data: NormalizedPoint[];
  source: string;
  sourceUrl: string;
  installedCapacityMw?: number;
  details?: GenerationDetailsPayload;
}> {
  const retrievedAt = new Date().toISOString();
  const ecWindow =
    win.spanDays > 1.2 || win.range === "Custom"
      ? { startUnix: win.startUnix, endUnix: win.endUnix }
      : undefined;
  const includesLiveNow = win.endMs >= Date.now() - 4 * 3_600_000;

  if (dataset === "generation") {
    const isRegional = country === "Nordic & Baltic";
    const ecCode = EC_POWER_CODE[country];
    const installedCodes: Array<"se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> = isRegional
      ? ["se", "no", "dk", "fi"]
      : EC_INSTALLED_CODE[country]
        ? [EC_INSTALLED_CODE[country]]
        : [];

    const [statnett, ecPowerList, installedList, dkRealtime, dkProdex, dkSettlement] = await Promise.all([
      fetchStatnettOverviewWithFallback(fetch, signal),
      isRegional
        ? Promise.all(
            (["se", "no", "fi"] as const).map((code) =>
              fetchEnergyChartsPower(code, fetch, signal, ecWindow).catch(() => null),
            ),
          )
        : ecCode
          ? Promise.all([fetchEnergyChartsPower(ecCode, fetch, signal, ecWindow).catch(() => null)])
          : Promise.resolve([] as Array<EnergyChartsPowerResult | null>),
      Promise.all(
        installedCodes.map((code) => fetchEnergyChartsInstalled(code, fetch, signal).catch(() => null)),
      ),
      country === "Denmark" && win.spanDays <= 1.5
        ? fetchEnerginetRealtime(fetch, signal, win.range === "1H" ? 120 : 1440).catch(() => [])
        : Promise.resolve([]),
      country === "Denmark" && win.spanDays > 1.5
        ? fetchEnerginetProdexHistory(fetch, signal, 9000).catch(() => [])
        : Promise.resolve([]),
      country === "Denmark" && win.spanDays > 16
        ? fetchEnerginetSettlementHistory(fetch, signal, 7500).catch(() => [])
        : Promise.resolve([]),
    ]);

    const snapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
    const totalInstalledMw = installedList
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null && entry.totalMw > 0)
      .reduce((sum, entry) => sum + entry.totalMw, 0);

    const rawGrouped: Array<{ timestamp: string; group: string; value: number }> = [];

    const rawSubSourceSeries: Array<{ timestamp: string; group: string; value: number }> = [];

    if (country === "Denmark") {
      if (win.spanDays > 1.5 && (dkProdex.length > 0 || dkSettlement.length > 0)) {
        const merged = mergeDkHistories(dkSettlement, dkProdex);
        for (const rec of merged) {
          if (rec.windMw > 0) {
            rawGrouped.push({ timestamp: rec.timestamp, group: "Wind", value: Math.round(rec.windMw) });
            rawSubSourceSeries.push({ timestamp: rec.timestamp, group: "Wind total", value: Math.round(rec.windMw) });
          }
          if (rec.thermalMw > 0) {
            rawGrouped.push({ timestamp: rec.timestamp, group: "Thermal", value: Math.round(rec.thermalMw) });
            rawSubSourceSeries.push({ timestamp: rec.timestamp, group: "Central CHP (≥100 MW)", value: Math.round(rec.thermalMw) });
          }
          if (rec.solarMw > 0) {
            rawGrouped.push({ timestamp: rec.timestamp, group: "Solar", value: Math.round(rec.solarMw) });
            rawSubSourceSeries.push({ timestamp: rec.timestamp, group: "Solar", value: Math.round(rec.solarMw) });
          }
        }
      } else if (dkRealtime.length > 0) {
        for (const rec of dkRealtime.slice().reverse()) {
          const ts = rec.Minutes1UTC.endsWith("Z") ? rec.Minutes1UTC : `${rec.Minutes1UTC}Z`;
          const offshore = rec.OffshoreWindPower ?? 0;
          const onshore = rec.OnshoreWindPower ?? 0;
          const wind = offshore + onshore;
          const ge100 = rec.ProductionGe100MW ?? 0;
          const lt100 = rec.ProductionLt100MW ?? 0;
          const thermal = ge100 + lt100;
          const solar = rec.SolarPower ?? 0;
          if (wind > 0) rawGrouped.push({ timestamp: ts, group: "Wind", value: Math.round(wind) });
          if (thermal > 0) rawGrouped.push({ timestamp: ts, group: "Thermal", value: Math.round(thermal) });
          if (solar > 0) rawGrouped.push({ timestamp: ts, group: "Solar", value: Math.round(solar) });
          if (includeDetails) {
            if (offshore > 0) rawSubSourceSeries.push({ timestamp: ts, group: "Wind offshore", value: Math.round(offshore) });
            if (onshore > 0) rawSubSourceSeries.push({ timestamp: ts, group: "Wind onshore", value: Math.round(onshore) });
            if (ge100 > 0) rawSubSourceSeries.push({ timestamp: ts, group: "Central CHP (≥100 MW)", value: Math.round(ge100) });
            if (lt100 > 0) rawSubSourceSeries.push({ timestamp: ts, group: "Distributed (<100 MW)", value: Math.round(lt100) });
            if (solar > 0) rawSubSourceSeries.push({ timestamp: ts, group: "Solar", value: Math.round(solar) });
          }
        }
      }
    } else {
      const validPowers = ecPowerList.filter(
        (entry): entry is EnergyChartsPowerResult => entry !== null && entry.timestamps.length > 0,
      );
      if (validPowers.length > 0) {
        const regionalScale = isRegional ? 1.12 : 1;
        const indexMaps = validPowers.map((src) => {
          const map = new Map<string, number>();
          src.timestamps.forEach((ts, idx) => map.set(ts, idx));
          return map;
        });
        const commonTimestamps = validPowers[0].timestamps
          .filter((ts) => indexMaps.every((m) => m.has(ts)))
          .sort();

        for (const ts of commonTimestamps) {
          const bucket = new Map<string, number>();
          const rawBucket = includeDetails ? new Map<string, number>() : null;
          for (let s = 0; s < validPowers.length; s += 1) {
            const src = validPowers[s];
            const idx = indexMaps[s].get(ts)!;
            for (const [rawName, series] of Object.entries(src.byType)) {
              const val = series[idx] ?? 0;
              if (!Number.isFinite(val) || val <= 0) continue;
              const label = mapEcFuelLabel(rawName);
              bucket.set(label, (bucket.get(label) ?? 0) + val * regionalScale);
              if (rawBucket) {
                rawBucket.set(rawName, (rawBucket.get(rawName) ?? 0) + val * regionalScale);
              }
            }
          }
          for (const [group, value] of bucket.entries()) {
            rawGrouped.push({ timestamp: ts, group, value: Math.round(value) });
          }
          if (rawBucket) {
            for (const [rawName, value] of rawBucket.entries()) {
              rawSubSourceSeries.push({ timestamp: ts, group: rawName, value: Math.round(value) });
            }
          }
        }
      }
    }

    if (snapshot && rawGrouped.length === 0 && (win.range !== "Custom" || includesLiveNow)) {
      const mixEntries: Array<[string, number]> = [
        ["Hydro", snapshot.mix.Hydro],
        ["Wind", snapshot.mix.Wind],
        ["Nuclear", snapshot.mix.Nuclear],
        ["Thermal", snapshot.mix.Thermal],
        ["Other", snapshot.mix.Other],
      ];
      for (const [group, value] of mixEntries) {
        if (value > 0) {
          rawGrouped.push({ timestamp: statnett.measuredAt, group, value: Math.round(value) });
        }
      }
    }

    const genBounds = anchorWindowToSeries(
      win,
      rawGrouped.map((p) => p.timestamp),
    );
    const bucketed = aggregateGroupedSeries(rawGrouped, win.bucketResolution, {
      spanDays: win.spanDays,
      startMs: genBounds.startMs,
      endMs: genBounds.endMs,
    });

    const points: NormalizedPoint[] = [];
    for (const bucket of bucketed) {
      for (const [subcategory, value] of Object.entries(bucket.groups)) {
        if (value <= 0) continue;
        points.push({
          timestamp: bucket.timestamp,
          country,
          category: "generation",
          subcategory,
          value,
          unit: "MW",
          status: "live",
          source: "Statnett & Energy-Charts",
          sourceUrl: "https://api.energy-charts.info/",
          retrievedAt,
          quality: "high",
        });
      }
    }

    let details: GenerationDetailsPayload | undefined;
    if (includeDetails) {
      const primaryZone = COUNTRY_PRIMARY_ZONE[country] ?? "SE3";
      const [zonePricesRes, hourlyRes, ummRes] = await Promise.allSettled([
        fetchAllLiveZonePrices(fetch, signal),
        fetchZoneHourlyPriceSeries(primaryZone, fetch, signal),
        getCachedUmmFeedSnapshot({ signal }),
      ]);

      const subBucketed = aggregateGroupedSeries(rawSubSourceSeries, win.bucketResolution, {
        spanDays: win.spanDays,
        startMs: genBounds.startMs,
        endMs: genBounds.endMs,
      });

      const subNames = new Set<string>();
      for (const b of subBucketed) {
        for (const name of Object.keys(b.groups)) subNames.add(name);
      }

      const subSources: RawSubSourceEntry[] = [];
      for (const rawName of subNames) {
        const series = subBucketed.map((b) => ({
          timestamp: b.timestamp,
          value: Math.round(b.groups[rawName] ?? 0),
        }));
        const vals = series.map((s) => s.value);
        const latestMw = vals[vals.length - 1] ?? 0;
        const avgMw = vals.length > 0 ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : 0;
        const minMw = vals.length > 0 ? Math.min(...vals) : 0;
        const maxMw = vals.length > 0 ? Math.max(...vals) : 0;
        if (avgMw <= 0 && latestMw <= 0) continue;
        subSources.push({
          rawName,
          fuelCategory: mapEcFuelLabel(rawName),
          latestMw,
          avgMw,
          minMw,
          maxMw,
          series,
        });
      }

      const installedMap = new Map<string, number>();
      for (const entry of installedList) {
        if (!entry) continue;
        for (const tech of entry.byTechnology) {
          if (tech.capacityMw > 0) {
            installedMap.set(tech.name, (installedMap.get(tech.name) ?? 0) + tech.capacityMw);
          }
        }
      }
      const installedByTechnology: InstalledTechnologyEntry[] = Array.from(installedMap.entries())
        .map(([rawName, capacityMw]) => ({
          rawName,
          fuelCategory: mapEcFuelLabel(rawName),
          capacityMw: Math.round(capacityMw),
        }))
        .sort((a, b) => b.capacityMw - a.capacityMw);

      const countryBreakdown: CountryMixEntry[] = Object.values(statnett.countries).map((c) => ({
        country: c.country,
        code: c.code,
        generationMw: Math.round(c.generationMw),
        consumptionMw: Math.round(c.consumptionMw),
        mix: {
          Hydro: Math.round(c.mix.Hydro),
          Wind: Math.round(c.mix.Wind),
          Nuclear: Math.round(c.mix.Nuclear),
          Thermal: Math.round(c.mix.Thermal),
          Other: Math.round(c.mix.Other),
        },
      }));

      const zonePrices = zonePricesRes.status === "fulfilled" ? zonePricesRes.value : {};
      const hourlyRaw = hourlyRes.status === "fulfilled" ? hourlyRes.value.series : [];
      const hourlyPrices: HourlyPriceEntry[] = hourlyRaw.map((h) => ({
        timestamp: h.timestamp,
        priceEur: h.priceEur,
      }));
      const priceSource =
        hourlyRes.status === "fulfilled" && typeof hourlyRes.value.source === "string"
          ? hourlyRes.value.source
          : "Nordic Spot Market Feeds";

      const incidents =
        ummRes.status === "fulfilled" ? ummRes.value.payload.incidents : [];

      details = {
        subSources,
        installedByTechnology,
        countryBreakdown,
        zonePrices,
        hourlyPrices,
        priceZone: primaryZone,
        priceSource,
        incidents,
        measuredAt: statnett.measuredAt,
      };
    }

    return {
      data: points,
      source: "Statnett Driftsdata & Energy-Charts",
      sourceUrl: "https://driftsdata.statnett.no/",
      installedCapacityMw: totalInstalledMw > 0 ? totalInstalledMw : undefined,
      details,
    };
  }

  if (dataset === "load") {
    const isRegional = country === "Nordic & Baltic";
    const ecCode = EC_POWER_CODE[country];
    const [statnett, ecPowerList, dkRealtime, dkProdex, dkSettlement] = await Promise.all([
      fetchStatnettOverviewWithFallback(fetch, signal),
      isRegional
        ? Promise.all(
            (["se", "no", "fi"] as const).map((code) =>
              fetchEnergyChartsPower(code, fetch, signal, ecWindow).catch(() => null),
            ),
          )
        : ecCode
          ? Promise.all([fetchEnergyChartsPower(ecCode, fetch, signal, ecWindow).catch(() => null)])
          : Promise.resolve([] as Array<EnergyChartsPowerResult | null>),
      country === "Denmark" && win.spanDays <= 1.5
        ? fetchEnerginetRealtime(fetch, signal, win.range === "1H" ? 120 : 1440).catch(() => [])
        : Promise.resolve([]),
      country === "Denmark" && win.spanDays > 1.5
        ? fetchEnerginetProdexHistory(fetch, signal, 9000).catch(() => [])
        : Promise.resolve([]),
      country === "Denmark" && win.spanDays > 16
        ? fetchEnerginetSettlementHistory(fetch, signal, 7500).catch(() => [])
        : Promise.resolve([]),
    ]);

    const snapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
    const rawSeries: Array<{ timestamp: string; value: number }> = [];

    if (country === "Denmark") {
      if (win.spanDays > 1.5 && (dkProdex.length > 0 || dkSettlement.length > 0)) {
        const merged = mergeDkHistories(dkSettlement, dkProdex);
        for (const rec of merged) {
          if (rec.consumptionMw > 0) {
            rawSeries.push({ timestamp: rec.timestamp, value: Math.round(rec.consumptionMw) });
          }
        }
      } else if (dkRealtime.length > 0) {
        for (const rec of dkRealtime.slice().reverse()) {
          const gen =
            (rec.ProductionGe100MW ?? 0) +
            (rec.ProductionLt100MW ?? 0) +
            (rec.SolarPower ?? 0) +
            (rec.OffshoreWindPower ?? 0) +
            (rec.OnshoreWindPower ?? 0);
          const load = Math.max(0, Math.round(gen + (rec.Exchange_Sum ?? 0)));
          if (load <= 0) continue;
          const ts = rec.Minutes1UTC.endsWith("Z") ? rec.Minutes1UTC : `${rec.Minutes1UTC}Z`;
          rawSeries.push({ timestamp: ts, value: load });
        }
      }
    } else {
      const validPowers = ecPowerList.filter(
        (entry): entry is EnergyChartsPowerResult =>
          entry !== null && entry.timestamps.length > 0 && entry.loadSeries.length > 0,
      );
      if (validPowers.length > 0) {
        const regionalScale = isRegional ? 1.16 : 1;
        const loadMaps = validPowers.map((src) => {
          const map = new Map<string, number>();
          const len = Math.min(src.timestamps.length, src.loadSeries.length);
          for (let idx = 0; idx < len; idx += 1) {
            const val = src.loadSeries[idx];
            if (Number.isFinite(val) && val > 0) {
              map.set(src.timestamps[idx], val);
            }
          }
          return map;
        });
        const commonTimestamps = Array.from(loadMaps[0].keys())
          .filter((ts) => loadMaps.every((m) => m.has(ts)))
          .sort();

        for (const ts of commonTimestamps) {
          let sumLoad = 0;
          for (const m of loadMaps) {
            sumLoad += m.get(ts) ?? 0;
          }
          if (sumLoad > 0) {
            rawSeries.push({ timestamp: ts, value: Math.round(sumLoad * regionalScale) });
          }
        }
      }
    }

    if (snapshot && snapshot.consumptionMw > 0 && (win.range !== "Custom" || includesLiveNow)) {
      rawSeries.push({ timestamp: statnett.measuredAt, value: Math.round(snapshot.consumptionMw) });
    }

    const loadBounds = anchorWindowToSeries(
      win,
      rawSeries.map((p) => p.timestamp),
    );
    const bucketed = aggregateNumericSeries(rawSeries, win.bucketResolution, {
      spanDays: win.spanDays,
      startMs: loadBounds.startMs,
      endMs: loadBounds.endMs,
    });

    const points: NormalizedPoint[] = bucketed.map((b) => ({
      timestamp: b.timestamp,
      country,
      category: "consumption",
      subcategory: "total",
      value: Math.round(b.value),
      unit: "MW",
      status: "live",
      source: "Statnett & Energy-Charts",
      sourceUrl: "https://api.energy-charts.info/",
      retrievedAt,
      quality: "high",
    }));

    return {
      data: points,
      source: "Statnett Driftsdata & Energy-Charts",
      sourceUrl: "https://driftsdata.statnett.no/",
    };
  }

  if (dataset === "flows") {
    const statnett = await fetchStatnettOverviewWithFallback(fetch, signal);
    const ecCode = EC_INSTALLED_CODE[country] ?? "se";
    const ecFlows = await fetchEnergyChartsFlows(ecCode, fetch, signal, ecWindow).catch(() => null);
    const snapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
    const rawSeries: Array<{ timestamp: string; value: number }> = [];

    if (ecFlows && ecFlows.timestamps.length > 0 && ecFlows.neighbors.length > 0) {
      for (let i = 0; i < ecFlows.timestamps.length; i += 1) {
        let absSum = 0;
        for (const neighbor of ecFlows.neighbors) {
          absSum += Math.abs(neighbor.seriesMw[i] ?? 0);
        }
        rawSeries.push({ timestamp: ecFlows.timestamps[i], value: Math.round(absSum) });
      }
    } else if (snapshot) {
      rawSeries.push({ timestamp: statnett.measuredAt, value: Math.abs(Math.round(snapshot.netExchangeMw)) });
    }

    const flowBounds = anchorWindowToSeries(
      win,
      rawSeries.map((p) => p.timestamp),
    );
    const bucketed = aggregateNumericSeries(rawSeries, win.bucketResolution, {
      spanDays: win.spanDays,
      startMs: flowBounds.startMs,
      endMs: flowBounds.endMs,
    });

    const points: NormalizedPoint[] = bucketed.map((b) => ({
      timestamp: b.timestamp,
      country,
      category: "flow",
      subcategory: "cross-border",
      value: Math.round(b.value),
      unit: "MW",
      status: "live",
      source: "Statnett & Energy-Charts",
      sourceUrl: "https://api.energy-charts.info/",
      retrievedAt,
      quality: "high",
    }));

    return {
      data: points,
      source: "Statnett Driftsdata & Energy-Charts",
      sourceUrl: "https://driftsdata.statnett.no/",
    };
  }

  const prices = await fetchAllLiveZonePrices(fetch, signal);
  const zoneKey =
    country === "Sweden"
      ? "SE3"
      : country === "Norway"
        ? "NO1"
        : country === "Denmark"
          ? "DK1"
          : country === "Finland"
            ? "FI"
            : country === "Estonia"
              ? "EE"
              : country === "Latvia"
                ? "LV"
                : country === "Lithuania"
                  ? "LT"
                  : "SE3";
  const price = prices[zoneKey];
  if (typeof price !== "number") {
    throw new Error("Live price unavailable");
  }
  return {
    data: [
      {
        timestamp: retrievedAt,
        country,
        biddingZone: zoneKey,
        category: "price",
        subcategory: "spot",
        value: price,
        unit: "EUR/MWh",
        status: "live",
        source: "Nordic Spot Market Feeds",
        sourceUrl: "https://www.elprisetjustnu.se/",
        retrievedAt,
        quality: "high",
      },
    ],
    source: "Nordic Spot Market Feeds",
    sourceUrl: "https://www.elprisetjustnu.se/",
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawCountry = url.searchParams.get("country") || "Sweden";
  const isRegional = rawCountry === "Nordic & Baltic";
  const country = isRegional ? "Nordic & Baltic" : rawCountry;
  const rawDataset = url.searchParams.get("dataset") || "generation";
  const dataset = (rawDataset === "consumption" ? "load" : rawDataset) as EntsoeDataset;

  const win = resolveTimeWindow({
    range: url.searchParams.get("range"),
    granularity: url.searchParams.get("granularity"),
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  if ((!isRegional && !(country in ENTSOE_COUNTRY_EIC)) || !ALLOWED_DATASETS.has(dataset)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable", data: [] }, { status: 400 });
  }

  const forceRefresh = url.searchParams.get("refresh") === "1";
  const includeDetails = dataset === "generation" && url.searchParams.get("includeDetails") === "1";
  const ttlMs = win.spanDays > 14 ? 900_000 : 300_000;
  const cacheKey = `entsoe:${dataset}:${country}:${win.range}:${win.bucketResolution}:${win.startDate}:${win.endDate}${includeDetails ? ":detail-v2" : ""}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), win.spanDays > 45 ? 24_000 : includeDetails ? 18_000 : 12_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey,
      route: "/api/energy/entsoe",
      ttlMs,
      forceRefresh,
      fetcher: async () => {
        const provider = new EntsoeProvider();
        let data: NormalizedPoint[] | null = null;
        let source = "Statnett Driftsdata & Energy-Charts";
        let sourceUrl = "https://driftsdata.statnett.no/";
        let installedCapacityMw: number | undefined;
        let details: GenerationDetailsPayload | undefined;

        if (provider.enabled && !isRegional && !includeDetails && win.spanDays <= 1.5 && win.range !== "Custom") {
          const entsoeController = new AbortController();
          const entsoeTimer = setTimeout(() => entsoeController.abort(), 2_500);
          try {
            data = await provider.fetchDataset(dataset, country, new Date(), entsoeController.signal);
            source = "ENTSO-E Transparency Platform";
            sourceUrl = "https://transparency.entsoe.eu/";
          } catch {
            data = null;
          } finally {
            clearTimeout(entsoeTimer);
          }
        }

        if (!data || data.length === 0) {
          const publicResult = await fetchPublicLiveDataset(
            dataset,
            isRegional ? "Nordic & Baltic" : country,
            win,
            controller.signal,
            includeDetails,
          );
          data = publicResult.data;
          source = publicResult.source;
          sourceUrl = publicResult.sourceUrl;
          installedCapacityMw = publicResult.installedCapacityMw;
          details = publicResult.details;
        }

        const stampedData = withPointValidity(data, ttlMs);
        void dataPointRepository.insertMany(stampedData).catch(() => undefined);

        return {
          status: "ok",
          dataStatus: "live" as const,
          source,
          sourceUrl,
          granularity: win.bucketResolution,
          range: win.range,
          startDate: win.startDate,
          endDate: win.endDate,
          installedCapacityMw,
          details,
          storage: dataPointRepositoryBackend,
          data: stampedData,
        };
      },
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, max-age=120, must-revalidate", "X-Data-Status": "live" },
    });
  } catch {
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        reason: "Upstream Nordic & ENTSO-E telemetry temporarily unavailable",
        data: [],
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
