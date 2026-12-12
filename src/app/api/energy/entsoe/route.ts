import { NextResponse } from "next/server";
import {
  ENTSOE_COUNTRY_EIC,
  EntsoeProvider,
  type EntsoeDataset,
} from "@/lib/providers/entsoe";
import {
  fetchAllLiveZonePrices,
  fetchEnerginetProdexHistory,
  fetchEnerginetRealtime,
  fetchEnerginetSettlementHistory,
  fetchEnergyChartsFlows,
  fetchEnergyChartsInstalled,
  fetchEnergyChartsPower,
  fetchStatnettOverviewWithFallback,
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
import { dataPointRepository, dataPointRepositoryBackend } from "@/lib/storage/repository";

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
  const lower = name.toLowerCase();
  if (lower.includes("hydro")) return "Hydro";
  if (lower.includes("wind")) return "Wind";
  if (lower.includes("nuclear")) return "Nuclear";
  if (lower.includes("solar")) return "Solar";
  if (lower.includes("biomass")) return "Biomass";
  if (lower.includes("fossil") || lower.includes("coal") || lower.includes("gas") || lower.includes("oil")) return "Thermal";
  return "Other";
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
): Promise<{ data: NormalizedPoint[]; source: string; sourceUrl: string; installedCapacityMw?: number }> {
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

    if (country === "Denmark") {
      if (win.spanDays > 1.5 && (dkProdex.length > 0 || dkSettlement.length > 0)) {
        const merged = mergeDkHistories(dkSettlement, dkProdex);
        for (const rec of merged) {
          if (rec.windMw > 0) rawGrouped.push({ timestamp: rec.timestamp, group: "Wind", value: Math.round(rec.windMw) });
          if (rec.thermalMw > 0) rawGrouped.push({ timestamp: rec.timestamp, group: "Thermal", value: Math.round(rec.thermalMw) });
          if (rec.solarMw > 0) rawGrouped.push({ timestamp: rec.timestamp, group: "Solar", value: Math.round(rec.solarMw) });
        }
      } else if (dkRealtime.length > 0) {
        for (const rec of dkRealtime.slice().reverse()) {
          const ts = rec.Minutes1UTC.endsWith("Z") ? rec.Minutes1UTC : `${rec.Minutes1UTC}Z`;
          const wind = (rec.OffshoreWindPower ?? 0) + (rec.OnshoreWindPower ?? 0);
          const thermal = (rec.ProductionGe100MW ?? 0) + (rec.ProductionLt100MW ?? 0);
          const solar = rec.SolarPower ?? 0;
          if (wind > 0) rawGrouped.push({ timestamp: ts, group: "Wind", value: Math.round(wind) });
          if (thermal > 0) rawGrouped.push({ timestamp: ts, group: "Thermal", value: Math.round(thermal) });
          if (solar > 0) rawGrouped.push({ timestamp: ts, group: "Solar", value: Math.round(solar) });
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
          for (let s = 0; s < validPowers.length; s += 1) {
            const src = validPowers[s];
            const idx = indexMaps[s].get(ts)!;
            for (const [rawName, series] of Object.entries(src.byType)) {
              const val = series[idx] ?? 0;
              if (!Number.isFinite(val) || val <= 0) continue;
              const label = mapEcFuelLabel(rawName);
              bucket.set(label, (bucket.get(label) ?? 0) + val * regionalScale);
            }
          }
          for (const [group, value] of bucket.entries()) {
            rawGrouped.push({ timestamp: ts, group, value: Math.round(value) });
          }
        }
      }
    }

    if (snapshot && (win.range !== "Custom" || includesLiveNow)) {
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

    return {
      data: points,
      source: "Statnett Driftsdata & Energy-Charts",
      sourceUrl: "https://driftsdata.statnett.no/",
      installedCapacityMw: totalInstalledMw > 0 ? totalInstalledMw : undefined,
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), win.spanDays > 45 ? 18_000 : 12_000);

  try {
    const provider = new EntsoeProvider();
    let data: NormalizedPoint[] | null = null;
    let source = "Statnett Driftsdata & Energy-Charts";
    let sourceUrl = "https://driftsdata.statnett.no/";
    let installedCapacityMw: number | undefined;

    if (provider.enabled && !isRegional && win.spanDays <= 1.5 && win.range !== "Custom") {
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
      );
      data = publicResult.data;
      source = publicResult.source;
      sourceUrl = publicResult.sourceUrl;
      installedCapacityMw = publicResult.installedCapacityMw;
    }

    void dataPointRepository.insertMany(data).catch(() => undefined);

    return NextResponse.json(
      {
        status: "ok",
        dataStatus: "live",
        source,
        sourceUrl,
        granularity: win.bucketResolution,
        range: win.range,
        startDate: win.startDate,
        endDate: win.endDate,
        installedCapacityMw,
        storage: dataPointRepositoryBackend,
        data,
      },
      { headers: { "Cache-Control": "public, max-age=120, must-revalidate", "X-Data-Status": "live" } },
    );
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
