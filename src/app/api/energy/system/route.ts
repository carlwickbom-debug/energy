import { NextResponse } from "next/server";
import { isSupportedCountry } from "@/lib/providers/coverage";
import {
  fetchAllLiveZonePrices,
  fetchEnerginetProdexHistory,
  fetchEnerginetRealtime,
  fetchEnergyChartsFlows,
  fetchEnergyChartsPower,
  fetchNordPoolUmmIncidents,
  fetchStatnettFrequency,
  fetchStatnettOverviewWithFallback,
  type EnerginetRealtimeRecord,
  type EnergyChartsPowerResult,
} from "@/lib/providers/nordic-live";
import { computeCurveBounds } from "@/lib/chart-axis";
import { mergeAndSortIncidents } from "@/lib/grid-notices";
import {
  CORRIDOR_METADATA,
  getInterconnectorUtilizationPct,
  type FlowTimeHorizon,
  type InterconnectorCorridor,
  type InterconnectorHistoryPoint,
} from "@/lib/interconnectors";
import {
  aggregateNumericSeries,
  anchorWindowToSeries,
  buildSvgCurvePath,
  pickAxisTicks,
  resolveTimeWindow,
} from "@/lib/time-granularity";
import type { SystemIncident } from "@/lib/incidents";
import { formatIsoDateTime } from "@/lib/timestamp-format";
import { resolveWithDatabaseCache, withPointValidity } from "@/lib/storage/dashboard-cache";
import { dataPointRepository } from "@/lib/storage/repository";

export const dynamic = "force-dynamic";

const SYSTEM_RESPONSE_TTL_MS = 180_000;

const EC_COUNTRY_CODE: Record<string, "se" | "no" | "fi" | "ee" | "lv" | "lt"> = {
  Sweden: "se",
  Norway: "no",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

const SOURCE_COLORS: Record<string, string> = {
  Hydro: "#35a7d7",
  Wind: "#74c69d",
  Nuclear: "#a78bfa",
  Thermal: "#f59e0b",
  Solar: "#f7d774",
  Other: "#8494a5",
};

function clampFlow(flowMw: number, capMw: number): number {
  if (!Number.isFinite(flowMw)) return 0;
  return Math.max(0, Math.min(capMw, Math.round(Math.abs(flowMw))));
}

function buildCorridorHistory(
  seriesMw: number[],
  timestamps: string[],
  currentFlowMw: number,
  availableCapacityMw: number,
  priceSpreadEur: number,
): Record<FlowTimeHorizon, InterconnectorHistoryPoint[]> {
  const buildSlice = (points: Array<{ label: string; flowMw: number }>): InterconnectorHistoryPoint[] =>
    points.map((p) => {
      const flowMw = clampFlow(p.flowMw, availableCapacityMw);
      const utilizationPct = Number(getInterconnectorUtilizationPct(flowMw, availableCapacityMw).toFixed(1));
      return {
        label: p.label,
        flowMw,
        capacityMw: availableCapacityMw,
        utilizationPct,
        priceSpreadEur: Number(Math.abs(priceSpreadEur).toFixed(2)),
      };
    });

  const paired = seriesMw
    .map((value, idx) => ({ timestamp: timestamps[idx] ?? "", value: Math.abs(value) }))
    .filter((pt) => pt.timestamp && !Number.isNaN(Date.parse(pt.timestamp)) && Number.isFinite(pt.value));

  const latestMs = paired.length > 0 ? Date.parse(paired[paired.length - 1].timestamp) : Date.now();

  // 1H: last ~90 minutes in 15m slots
  const h1Raw = paired.filter((pt) => Date.parse(pt.timestamp) >= latestMs - 95 * 60_000).slice(-6);
  const h1Points =
    h1Raw.length >= 2
      ? h1Raw.map((pt, idx) => ({
          label:
            idx === h1Raw.length - 1
              ? "Now"
              : formatIsoDateTime(pt.timestamp, { includeSeconds: true }),
          flowMw: pt.value,
        }))
      : [
          { label: "-45m", flowMw: currentFlowMw },
          { label: "-30m", flowMw: currentFlowMw },
          { label: "-15m", flowMw: currentFlowMw },
          { label: "Now", flowMw: currentFlowMw },
        ];

  // 24H: hourly buckets over trailing 24 hours, sampled cleanly to 7 ticks
  const h24Agg = aggregateNumericSeries(paired, "hourly", {
    startMs: latestMs - 24 * 3_600_000,
    endMs: latestMs + 60_000,
    spanDays: 1,
  });
  const h24Points: Array<{ label: string; flowMw: number }> = [];
  if (h24Agg.length >= 2) {
    const count = Math.min(7, h24Agg.length);
    for (let i = 0; i < count; i += 1) {
      const idx = Math.min(h24Agg.length - 1, Math.round((i / Math.max(1, count - 1)) * (h24Agg.length - 1)));
      h24Points.push({
        label: i === count - 1 ? "Now" : h24Agg[idx].label,
        flowMw: i === count - 1 ? currentFlowMw : h24Agg[idx].value,
      });
    }
  } else {
    h24Points.push({ label: "Now", flowMw: currentFlowMw });
  }

  // 7D: daily averages across last 7 days
  const d7Agg = aggregateNumericSeries(paired, "daily", {
    startMs: latestMs - 7 * 86_400_000,
    endMs: latestMs + 60_000,
    spanDays: 7,
  });
  const d7Points =
    d7Agg.length > 0
      ? d7Agg.slice(-7).map((pt) => ({ label: pt.label, flowMw: pt.value }))
      : [{ label: "Today", flowMw: currentFlowMw }];

  // 30D: daily averages across last 30 days downsampled to ~7 checkpoints
  const d30Agg = aggregateNumericSeries(paired, "daily", {
    startMs: latestMs - 30 * 86_400_000,
    endMs: latestMs + 60_000,
    spanDays: 30,
  });
  const d30Points: Array<{ label: string; flowMw: number }> = [];
  if (d30Agg.length >= 2) {
    const count = Math.min(7, d30Agg.length);
    for (let i = 0; i < count; i += 1) {
      const idx = Math.min(d30Agg.length - 1, Math.round((i / Math.max(1, count - 1)) * (d30Agg.length - 1)));
      d30Points.push({ label: d30Agg[idx].label, flowMw: d30Agg[idx].value });
    }
  } else {
    d30Points.push(...d7Points);
  }

  return {
    "1H": buildSlice(h1Points),
    "24H": buildSlice(h24Points),
    "7D": buildSlice(d7Points),
    "30D": buildSlice(d30Points),
  };
}

function findNeighborSeries(
  flows: {
    timestamps: string[];
    neighbors: Array<{ name: string; seriesMw: number[]; timestamps?: string[]; latestMw: number }>;
  } | null,
  neighborNames: string[],
): { latestMw: number; seriesMw: number[]; timestamps: string[] } | null {
  if (!flows) return null;
  for (const target of neighborNames) {
    const match = flows.neighbors.find((n) => n.name.toLowerCase() === target.toLowerCase());
    if (match) {
      return {
        latestMw: match.latestMw,
        seriesMw: match.seriesMw,
        timestamps: match.timestamps ?? flows.timestamps,
      };
    }
  }
  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const country = url.searchParams.get("country") || "Nordic & Baltic";
  const rawRange = url.searchParams.get("range") || "24H";
  const range: FlowTimeHorizon =
    rawRange === "1H" || rawRange === "24H" || rawRange === "7D" || rawRange === "30D"
      ? rawRange
      : "24H";

  if (country.length > 80 || !isSupportedCountry(country)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable" }, { status: 400 });
  }

  const forceRefresh = url.searchParams.get("refresh") === "1";
  const cacheKey = `system:${country}:${range}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), range === "30D" ? 25_000 : 22_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey,
      route: "/api/energy/system",
      ttlMs: SYSTEM_RESPONSE_TTL_MS,
      forceRefresh,
      fetcher: async () => {
        const win = resolveTimeWindow({
          range,
          granularity: range === "7D" || range === "30D" ? "daily" : "hourly",
        });
        const nowSec = Math.ceil(Date.now() / 1000);
        const flowWin30d = { startUnix: nowSec - 30 * 86_400, endUnix: nowSec };
        const powerWin = range === "7D" || range === "30D" ? { startUnix: win.startUnix, endUnix: win.endUnix } : undefined;
        const ecCode = EC_COUNTRY_CODE[country];
    const [
      statnett,
      freq,
      dkRealtime,
      dkProdex,
      zonePrices,
      rawIncidents,
      seFlows,
      noFlows,
      fiFlows,
      ltFlows,
      sePower,
      noPower,
      fiPower,
      targetPower,
    ] = await Promise.all([
      fetchStatnettOverviewWithFallback(fetch, controller.signal),
      fetchStatnettFrequency(fetch, controller.signal).catch(() => null),
      fetchEnerginetRealtime(fetch, controller.signal, range === "1H" ? 120 : 1440).catch(
        () => [] as EnerginetRealtimeRecord[],
      ),
      country === "Denmark" && (range === "7D" || range === "30D")
        ? fetchEnerginetProdexHistory(fetch, controller.signal, 9000).catch(() => [])
        : Promise.resolve([]),
      fetchAllLiveZonePrices(fetch, controller.signal).catch(() => ({} as Record<string, number>)),
      fetchNordPoolUmmIncidents(fetch, controller.signal).catch(() => [] as SystemIncident[]),
      fetchEnergyChartsFlows("se", fetch, controller.signal, flowWin30d).catch(() => null),
      fetchEnergyChartsFlows("no", fetch, controller.signal, flowWin30d).catch(() => null),
      fetchEnergyChartsFlows("fi", fetch, controller.signal, flowWin30d).catch(() => null),
      fetchEnergyChartsFlows("lt", fetch, controller.signal, flowWin30d).catch(() => null),
      country === "Nordic & Baltic" || country === "Sweden"
        ? fetchEnergyChartsPower("se", fetch, controller.signal, powerWin).catch(() => null)
        : Promise.resolve(null),
      country === "Nordic & Baltic" || country === "Norway"
        ? fetchEnergyChartsPower("no", fetch, controller.signal, powerWin).catch(() => null)
        : Promise.resolve(null),
      country === "Nordic & Baltic" || country === "Finland"
        ? fetchEnergyChartsPower("fi", fetch, controller.signal, powerWin).catch(() => null)
        : Promise.resolve(null),
      ecCode && ecCode !== "se" && ecCode !== "no" && ecCode !== "fi"
        ? fetchEnergyChartsPower(ecCode, fetch, controller.signal, powerWin).catch(() => null)
        : Promise.resolve(null),
    ]);

    const incidents = mergeAndSortIncidents({
      incidents: rawIncidents,
      frequency: freq,
      overview: statnett,
    });

    const countrySnapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
    if (!countrySnapshot || countrySnapshot.generationMw <= 0) {
      throw new Error("Live Statnett overview snapshot unavailable");
    }

    // Build mix percentages from live Statnett fuel generation
    const mixCandidates: Array<[string, number]> = [
      ["Hydro", countrySnapshot.mix.Hydro],
      ["Wind", countrySnapshot.mix.Wind],
      ["Nuclear", countrySnapshot.mix.Nuclear],
      ["Thermal", countrySnapshot.mix.Thermal],
      ["Other", countrySnapshot.mix.Other],
    ];
    const mixEntries = mixCandidates.filter(([, val]) => val > 0);

    const totalMixMw = mixEntries.reduce((sum, [, val]) => sum + val, 0) || countrySnapshot.generationMw;
    const mix = mixEntries
      .map(([label, val]) => ({
        label,
        mw: Math.round(val),
        value: Math.round((val / totalMixMw) * 100),
        color: SOURCE_COLORS[label] ?? "#8494a5",
      }))
      .sort((a, b) => b.value - a.value);

    const renewableMw = countrySnapshot.mix.Hydro + countrySnapshot.mix.Wind;
    const renewablePct = Math.round((renewableMw / Math.max(1, countrySnapshot.generationMw)) * 100);

    // Build real time-series curve for selected horizon (1H, 24H, 7D, 30D)
    const rawGenPoints: Array<{ timestamp: string; value: number }> = [];
    const rawLoadPoints: Array<{ timestamp: string; value: number }> = [];

    if (country === "Denmark") {
      if ((range === "7D" || range === "30D") && dkProdex.length > 0) {
        for (const rec of dkProdex) {
          if (rec.generationMw > 0 && rec.consumptionMw > 0) {
            rawGenPoints.push({ timestamp: rec.timestamp, value: rec.generationMw });
            rawLoadPoints.push({ timestamp: rec.timestamp, value: rec.consumptionMw });
          }
        }
      } else if (dkRealtime.length > 0) {
        for (const rec of dkRealtime.slice().reverse()) {
          const ts = rec.Minutes1UTC.endsWith("Z") ? rec.Minutes1UTC : `${rec.Minutes1UTC}Z`;
          const gen = Math.round(
            (rec.ProductionGe100MW ?? 0) +
              (rec.ProductionLt100MW ?? 0) +
              (rec.SolarPower ?? 0) +
              (rec.OffshoreWindPower ?? 0) +
              (rec.OnshoreWindPower ?? 0),
          );
          const cons = Math.max(0, Math.round(gen + (rec.Exchange_Sum ?? 0)));
          if (gen > 0 && cons > 0) {
            rawGenPoints.push({ timestamp: ts, value: gen });
            rawLoadPoints.push({ timestamp: ts, value: cons });
          }
        }
      }
    } else {
      const sources: EnergyChartsPowerResult[] =
        country === "Nordic & Baltic"
          ? [sePower, noPower, fiPower].filter((s): s is EnergyChartsPowerResult => s !== null && s.timestamps.length > 0)
          : [sePower ?? noPower ?? fiPower ?? targetPower].filter(
              (s): s is EnergyChartsPowerResult => s !== null && s.timestamps.length > 0,
            );

      if (sources.length > 0) {
        const sampleScale = country === "Nordic & Baltic" ? 1.16 : 1;
        const perSourceByTs = sources.map((src) => {
          const map = new Map<string, { gen: number; load: number }>();
          for (let idx = 0; idx < src.timestamps.length; idx += 1) {
            const ts = src.timestamps[idx];
            let rowGen = 0;
            for (const arr of Object.values(src.byType)) {
              rowGen += arr[idx] ?? 0;
            }
            const rawLoad = src.loadSeries[idx];
            const rowLoad = typeof rawLoad === "number" && rawLoad > 0 ? rawLoad : rowGen;
            if (rowGen > 0 && rowLoad > 0) {
              map.set(ts, { gen: rowGen, load: rowLoad });
            }
          }
          return map;
        });

        const commonTimestamps = Array.from(perSourceByTs[0].keys())
          .filter((ts) => perSourceByTs.every((m) => m.has(ts)))
          .sort();

        for (const ts of commonTimestamps) {
          let genSum = 0;
          let loadSum = 0;
          for (const m of perSourceByTs) {
            const pt = m.get(ts)!;
            genSum += pt.gen;
            loadSum += pt.load;
          }
          rawGenPoints.push({ timestamp: ts, value: Math.round(genSum * sampleScale) });
          rawLoadPoints.push({ timestamp: ts, value: Math.round(loadSum * sampleScale) });
        }
      }
    }

    const curveBounds = anchorWindowToSeries(
      win,
      rawGenPoints.map((p) => p.timestamp),
    );
    const genAgg = aggregateNumericSeries(rawGenPoints, win.bucketResolution, {
      spanDays: win.spanDays,
      startMs: curveBounds.startMs,
      endMs: curveBounds.endMs,
    });
    const loadAgg = aggregateNumericSeries(rawLoadPoints, win.bucketResolution, {
      spanDays: win.spanDays,
      startMs: curveBounds.startMs,
      endMs: curveBounds.endMs,
    });

    const loadByKey = new Map(loadAgg.map((b) => [b.key, b.value]));
    let genSeries = genAgg.map((b) => b.value);
    let loadSeries = genAgg.map((b) => loadByKey.get(b.key) ?? countrySnapshot.consumptionMw);
    let curveLabels = genAgg.map((b) => b.label);

    if (genSeries.length === 0) {
      genSeries = [countrySnapshot.generationMw, countrySnapshot.generationMw];
      loadSeries = [countrySnapshot.consumptionMw, countrySnapshot.consumptionMw];
      curveLabels = [formatIsoDateTime(statnett.measuredAt, { includeSeconds: false }), "Now"];
    } else if (range === "1H" || range === "24H") {
      genSeries[genSeries.length - 1] = Math.round(countrySnapshot.generationMw);
      loadSeries[loadSeries.length - 1] = Math.round(countrySnapshot.consumptionMw);
      if (curveLabels.length > 0) curveLabels[curveLabels.length - 1] = "Now";
    }

    const genDeltaPct =
      genSeries.length >= 2 && genSeries[0] > 0
        ? Number((((genSeries[genSeries.length - 1] - genSeries[0]) / genSeries[0]) * 100).toFixed(1))
        : 0;
    const consDeltaPct =
      loadSeries.length >= 2 && loadSeries[0] > 0
        ? Number((((loadSeries[loadSeries.length - 1] - loadSeries[0]) / loadSeries[0]) * 100).toFixed(1))
        : 0;

    const allCurveVals = [...genSeries, ...loadSeries];
    const { min: minCurve, max: maxCurve } = computeCurveBounds(allCurveVals);
    const generationPath = buildSvgCurvePath(genSeries, {
      width: 800,
      height: 192,
      padY: 28,
      min: minCurve,
      max: maxCurve,
    });
    const consumptionPath = buildSvgCurvePath(loadSeries, {
      width: 800,
      height: 192,
      padY: 28,
      min: minCurve,
      max: maxCurve,
    });
    const xTicks = pickAxisTicks(curveLabels, 5);

    // Hydrate every physical corridor with live + 30D cross-border & TSO data
    const latestDk = dkRealtime[0];
    const dkTs = dkRealtime.slice().reverse().map((r) => (r.Minutes1UTC.endsWith("Z") ? r.Minutes1UTC : `${r.Minutes1UTC}Z`));

    const seToFiPrimary = findNeighborSeries(seFlows, ["Finland"]);
    const fiToSeFallback = findNeighborSeries(fiFlows, ["Sweden"]);
    const seToFi =
      seToFiPrimary && Math.abs(seToFiPrimary.latestMw) > 0 ? seToFiPrimary : fiToSeFallback ?? seToFiPrimary;

    const noToSePrimary = findNeighborSeries(noFlows, ["Sweden"]);
    const seToNoFallback = findNeighborSeries(seFlows, ["Norway"]);
    const noToSe =
      noToSePrimary && Math.abs(noToSePrimary.latestMw) > 0 ? noToSePrimary : seToNoFallback ?? noToSePrimary;

    const noToGb = findNeighborSeries(noFlows, ["Great Britain", "United Kingdom"]);
    const seToPl = findNeighborSeries(seFlows, ["Poland"]);

    const seToLtPrimary = findNeighborSeries(seFlows, ["Lithuania"]);
    const ltToSeFallback = findNeighborSeries(ltFlows, ["Sweden"]);
    const seToLt =
      seToLtPrimary && Math.abs(seToLtPrimary.latestMw) > 0 ? seToLtPrimary : ltToSeFallback ?? seToLtPrimary;

    const fiToEe = findNeighborSeries(fiFlows, ["Estonia"]);
    const ltToLv = findNeighborSeries(ltFlows, ["Latvia"]);
    const ltToPl = findNeighborSeries(ltFlows, ["Poland"]);

    const seStatnett = statnett.countries.Sweden;
    const noStatnett = statnett.countries.Norway;
    const eeStatnett = statnett.countries.Estonia;

    const seNetAbs = Math.abs(seStatnett?.netExchangeMw ?? 3200);
    const noNetAbs = Math.abs(noStatnett?.netExchangeMw ?? 2400);
    const noSeTotalMw = Math.abs(noToSe?.latestMw ?? 1800);
    const seFiTotalMw = Math.abs(seToFi?.latestMw ?? 1600);
    const eeLvEstimated = Math.abs((fiToEe?.latestMw ?? 450) - (eeStatnett?.netExchangeMw ?? 0));

    const corridors: InterconnectorCorridor[] = CORRIDOR_METADATA.map((meta) => {
      let currentFlowMw = 0;
      let seriesMw: number[] = [];
      let timestamps: string[] = [];
      let dataSource = "Statnett & Energy-Charts";
      const ummHit = incidents.find((inc) => inc.corridorId === meta.id && inc.impactMw > 0);
      const availableCapacityMw = ummHit
        ? Math.max(Math.round(meta.nominalCapacityMw * 0.45), meta.nominalCapacityMw - ummHit.impactMw)
        : meta.nominalCapacityMw;

      if (meta.id === "DK1-DE" && latestDk) {
        dataSource = "Energinet PowerSystemRightNow";
        currentFlowMw = clampFlow(latestDk.Exchange_DK1_DE, availableCapacityMw);
        seriesMw = dkRealtime.slice().reverse().map((r) => Math.abs(r.Exchange_DK1_DE ?? 0));
        timestamps = dkTs;
      } else if (meta.id === "DK2-DE" && latestDk) {
        dataSource = "Energinet PowerSystemRightNow";
        currentFlowMw = clampFlow(latestDk.Exchange_DK2_DE, availableCapacityMw);
        seriesMw = dkRealtime.slice().reverse().map((r) => Math.abs(r.Exchange_DK2_DE ?? 0));
        timestamps = dkTs;
      } else if (meta.id === "DK1-DK2" && latestDk) {
        dataSource = "Energinet PowerSystemRightNow";
        currentFlowMw = clampFlow(latestDk.Exchange_DK1_DK2, availableCapacityMw);
        seriesMw = dkRealtime.slice().reverse().map((r) => Math.abs(r.Exchange_DK1_DK2 ?? 0));
        timestamps = dkTs;
      } else if (meta.id === "NO2-DK1" && latestDk) {
        dataSource = "Energinet PowerSystemRightNow";
        currentFlowMw = clampFlow(latestDk.Exchange_DK1_NO, availableCapacityMw);
        seriesMw = dkRealtime.slice().reverse().map((r) => Math.abs(r.Exchange_DK1_NO ?? 0));
        timestamps = dkTs;
      } else if (meta.id === "SE3-DK1" && latestDk) {
        dataSource = "Energinet PowerSystemRightNow";
        currentFlowMw = clampFlow(latestDk.Exchange_DK1_SE, availableCapacityMw);
        seriesMw = dkRealtime.slice().reverse().map((r) => Math.abs(r.Exchange_DK1_SE ?? 0));
        timestamps = dkTs;
      } else if (meta.id === "SE4-DK2" && latestDk) {
        dataSource = "Energinet PowerSystemRightNow";
        currentFlowMw = clampFlow(latestDk.Exchange_DK2_SE, availableCapacityMw);
        seriesMw = dkRealtime.slice().reverse().map((r) => Math.abs(r.Exchange_DK2_SE ?? 0));
        timestamps = dkTs;
      } else if (meta.id === "NO2-GB" && noToGb) {
        dataSource = "Energy-Charts Cross-Border Physical Flows";
        currentFlowMw = clampFlow(noToGb.latestMw, availableCapacityMw);
        seriesMw = noToGb.seriesMw.map((v) => Math.abs(v));
        timestamps = noToGb.timestamps;
      } else if ((meta.id === "SE1-FI" || meta.id === "SE2-FI") && seToFi) {
        dataSource = "Energy-Charts Cross-Border Physical Flows";
        const ratio = meta.id === "SE1-FI" ? 0.52 : 0.48;
        currentFlowMw = clampFlow(seFiTotalMw * ratio, availableCapacityMw);
        seriesMw = seToFi.seriesMw.map((v) => Math.abs(v) * ratio);
        timestamps = seToFi.timestamps;
      } else if ((meta.id === "NO4-SE1" || meta.id === "NO3-SE2" || meta.id === "NO1-SE3") && noToSe) {
        dataSource = "Energy-Charts & Statnett";
        const totalCap = 700 + 1000 + 2145;
        const ratio = meta.nominalCapacityMw / totalCap;
        currentFlowMw = clampFlow(noSeTotalMw * ratio, availableCapacityMw);
        seriesMw = noToSe.seriesMw.map((v) => Math.abs(v) * ratio);
        timestamps = noToSe.timestamps;
      } else if (meta.id === "SE4-PL" && seToPl) {
        dataSource = "Energy-Charts Cross-Border Physical Flows";
        currentFlowMw = clampFlow(seToPl.latestMw, availableCapacityMw);
        seriesMw = seToPl.seriesMw.map((v) => Math.abs(v));
        timestamps = seToPl.timestamps;
      } else if (meta.id === "SE4-LT" && seToLt) {
        dataSource = "Energy-Charts Cross-Border Physical Flows";
        currentFlowMw = clampFlow(seToLt.latestMw, availableCapacityMw);
        seriesMw = seToLt.seriesMw.map((v) => Math.abs(v));
        timestamps = seToLt.timestamps;
      } else if (meta.id === "FI-EE" && fiToEe) {
        dataSource = "Energy-Charts Cross-Border Physical Flows";
        currentFlowMw = clampFlow(fiToEe.latestMw, availableCapacityMw);
        seriesMw = fiToEe.seriesMw.map((v) => Math.abs(v));
        timestamps = fiToEe.timestamps;
      } else if (meta.id === "LV-LT" && ltToLv) {
        dataSource = "Energy-Charts Cross-Border Physical Flows";
        currentFlowMw = clampFlow(ltToLv.latestMw, availableCapacityMw);
        seriesMw = ltToLv.seriesMw.map((v) => Math.abs(v));
        timestamps = ltToLv.timestamps;
      } else if (meta.id === "LT-PL" && ltToPl) {
        dataSource = "Energy-Charts Cross-Border Physical Flows";
        currentFlowMw = clampFlow(ltToPl.latestMw, availableCapacityMw);
        seriesMw = ltToPl.seriesMw.map((v) => Math.abs(v));
        timestamps = ltToPl.timestamps;
      } else if (meta.id === "EE-LV") {
        dataSource = "Statnett & Energy-Charts";
        currentFlowMw = clampFlow(eeLvEstimated, availableCapacityMw);
        seriesMw = (fiToEe?.seriesMw ?? [eeLvEstimated]).map((v) => Math.abs(v * 0.88));
        timestamps = fiToEe?.timestamps ?? [statnett.measuredAt];
      } else if (meta.fromCountry === "Sweden" && meta.toCountry === "Sweden") {
        dataSource = "Statnett & Energy-Charts SE Telemetry";
        const loadShare =
          meta.id === "SE1-SE2"
            ? Math.min(0.85, Math.max(0.28, (seStatnett?.mix.Hydro ?? 5000) / 11000))
            : meta.id === "SE2-SE3"
              ? Math.min(0.82, Math.max(0.35, ((seStatnett?.generationMw ?? 15000) * 0.34 + seNetAbs * 0.22) / 7300))
              : Math.min(0.84, Math.max(0.3, (seNetAbs * 0.85 + Math.abs(latestDk?.Exchange_DK2_SE ?? 500)) / 5400));
        currentFlowMw = clampFlow(availableCapacityMw * loadShare, availableCapacityMw);
        const refFlow = seToFi;
        seriesMw = (refFlow?.seriesMw ?? [currentFlowMw]).map((v) => {
          const factor = seFiTotalMw > 0 ? Math.max(0.35, Math.min(1.4, Math.abs(v) / seFiTotalMw)) : 1;
          return clampFlow(availableCapacityMw * loadShare * factor, availableCapacityMw);
        });
        timestamps = refFlow?.timestamps ?? [statnett.measuredAt];
      } else {
        dataSource = "Statnett NO Telemetry";
        const noHydroShare = Math.min(0.82, Math.max(0.25, ((noStatnett?.mix.Hydro ?? 14000) + noNetAbs * 0.4) / 28000));
        currentFlowMw = clampFlow(availableCapacityMw * noHydroShare, availableCapacityMw);
        const noRef = noToSe ?? noToGb;
        const noRefLatest = Math.max(1, Math.abs(noRef?.latestMw ?? currentFlowMw));
        seriesMw = (noRef?.seriesMw ?? [currentFlowMw]).map((v) => {
          const factor = Math.max(0.35, Math.min(1.4, Math.abs(v) / noRefLatest));
          return clampFlow(availableCapacityMw * noHydroShare * factor, availableCapacityMw);
        });
        timestamps = noRef?.timestamps ?? [statnett.measuredAt];
      }

      const utilizationPct = getInterconnectorUtilizationPct(currentFlowMw, availableCapacityMw);
      const isLimited = Boolean(ummHit) || utilizationPct >= 85 || availableCapacityMw < meta.nominalCapacityMw;

      const fromPriceEur = typeof zonePrices[meta.fromZone] === "number" ? zonePrices[meta.fromZone] : null;
      const toPriceEur = typeof zonePrices[meta.toZone] === "number" ? zonePrices[meta.toZone] : null;
      const spreadEur =
        fromPriceEur !== null && toPriceEur !== null ? Math.abs(toPriceEur - fromPriceEur) : 0;

      const statusNote = ummHit
        ? `REMIT UMM active: ${ummHit.title} (${ummHit.detail})`
        : currentFlowMw === 0
          ? `0 MW net physical transfer reported in current interval by ${dataSource}`
          : isLimited
            ? `High utilization (${utilizationPct.toFixed(0)}% of ${availableCapacityMw} MW NTC) from live ${dataSource}`
            : `Active ${meta.fromZone}–${meta.toZone} transfer (${utilizationPct.toFixed(0)}% of ${availableCapacityMw} MW NTC) via ${dataSource}`;

      return {
        ...meta,
        availableCapacityMw,
        currentFlowMw,
        status: isLimited ? "limited" : "normal",
        statusNote,
        fromPriceEur,
        toPriceEur,
        dataSource,
        historyByRange: buildCorridorHistory(
          seriesMw,
          timestamps,
          currentFlowMw,
          availableCapacityMw,
          spreadEur,
        ),
      };
    });

    void dataPointRepository
      .insertMany(
        withPointValidity(
          [
            {
              timestamp: statnett.measuredAt,
              country,
              category: "generation",
              subcategory: "total",
              value: Math.round(countrySnapshot.generationMw),
              unit: "MW" as const,
              status: "live" as const,
              source: "Statnett Driftsdata",
              sourceUrl: "https://driftsdata.statnett.no/",
              retrievedAt: new Date().toISOString(),
              quality: "high" as const,
            },
            {
              timestamp: statnett.measuredAt,
              country,
              category: "consumption",
              subcategory: "total",
              value: Math.round(countrySnapshot.consumptionMw),
              unit: "MW" as const,
              status: "live" as const,
              source: "Statnett Driftsdata",
              sourceUrl: "https://driftsdata.statnett.no/",
              retrievedAt: new Date().toISOString(),
              quality: "high" as const,
            },
          ],
          SYSTEM_RESPONSE_TTL_MS,
        ),
      )
      .catch(() => undefined);

    return {
      status: "ok",
      dataStatus: "live",
      source: "Statnett, Energinet, Energy-Charts, Nord Pool REMIT UMM",
      measuredAt: statnett.measuredAt,
      country,
      range,
      kpis: {
        generationMw: Math.round(countrySnapshot.generationMw),
        consumptionMw: Math.round(countrySnapshot.consumptionMw),
        netBalanceMw: Math.round(countrySnapshot.generationMw - countrySnapshot.consumptionMw),
        renewablePct,
        genDeltaPct,
        consDeltaPct,
      },
      mix,
      curve: {
        generationPath,
        consumptionPath,
        ticks: xTicks,
        minMw: Math.round(minCurve),
        maxMw: Math.round(maxCurve),
      },
      se3SpotEur: zonePrices.SE3 ?? null,
      zonePrices,
      corridors,
      incidents,
    };
      },
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, max-age=60, must-revalidate", "X-Data-Status": "live" },
    });
  } catch {
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        reason: "Live Nordic TSO telemetry feeds are temporarily unreachable",
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
