import { NextResponse } from "next/server";
import { isSupportedCountry } from "@/lib/providers/coverage";
import {
  fetchEnerginetForecastSpreadPct,
  fetchEnerginetProdexHistory,
  fetchEnerginetRealtime,
  fetchEnerginetSettlementHistory,
  fetchEnergyChartsFlows,
  fetchEnergyChartsInstalled,
  fetchEnergyChartsPower,
  fetchNordPoolUmmIncidents,
  fetchNveReservoirs,
  fetchStatnettFrequency,
  fetchStatnettOverviewWithFallback,
} from "@/lib/providers/nordic-live";
import { computeCurveBounds } from "@/lib/chart-axis";
import { mergeAndSortIncidents } from "@/lib/grid-notices";
import {
  aggregateNumericSeries,
  anchorWindowToSeries,
  buildSvgCurvePath,
  formatBucketLabel,
  getBucketKey,
  pickAxisTicks,
  resolveTimeWindow,
} from "@/lib/time-granularity";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";
import type { SystemIncident } from "@/lib/incidents";

export const dynamic = "force-dynamic";

const EC_COUNTRY_CODE: Record<string, "se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> = {
  "Nordic & Baltic": "se",
  Sweden: "se",
  Norway: "no",
  Denmark: "dk",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

const EC_POWER_CODE: Record<string, "se" | "no" | "fi" | "ee" | "lv" | "lt"> = {
  "Nordic & Baltic": "se",
  Sweden: "se",
  Norway: "no",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

function fmtInt(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const domain = (url.searchParams.get("domain") || "TRANSMISSION").toUpperCase();
  const country = url.searchParams.get("country") || "Nordic & Baltic";
  const win = resolveTimeWindow({
    range: url.searchParams.get("range"),
    granularity: url.searchParams.get("granularity"),
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  if (!["TRANSMISSION", "INFRASTRUCTURE", "INCIDENTS", "SYSTEM RISK"].includes(domain) || !isSupportedCountry(country)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable" }, { status: 400 });
  }

  const ecWindow =
    win.spanDays > 1.2 || win.range === "Custom"
      ? { startUnix: win.startUnix, endUnix: win.endUnix }
      : undefined;

  const forceRefresh = url.searchParams.get("refresh") === "1";
  const ttlMs = win.spanDays > 14 ? 600_000 : 300_000;
  const cacheKey = `analytics:${domain}:${country}:${win.range}:${win.bucketResolution}:${win.startDate}:${win.endDate}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), win.spanDays > 45 ? 32_000 : 14_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey,
      route: "/api/energy/analytics",
      ttlMs,
      forceRefresh,
      computeValidRange: (data, fetchedAtMs, defaultTtlMs) => {
        const firstTick = Array.isArray((data as { ticks?: unknown }).ticks)
          ? String((data as { ticks: string[] }).ticks[0] ?? "")
          : "";
        const hasTimeTicks = /^\d{4}-\d{2}/.test(firstTick);
        return {
          validFromMs: fetchedAtMs,
          validUntilMs: fetchedAtMs + (hasTimeTicks ? defaultTtlMs : 15_000),
        };
      },
      fetcher: async () => {
        const ecCode = EC_COUNTRY_CODE[country] ?? "se";
        const ecPowerCode = EC_POWER_CODE[country] ?? "se";

    if (domain === "TRANSMISSION") {
      const [statnett, freq, flowsPrimary, incidents, dk] = await Promise.all([
        fetchStatnettOverviewWithFallback(fetch, controller.signal),
        fetchStatnettFrequency(fetch, controller.signal).catch(() => null),
        fetchEnergyChartsFlows(ecCode, fetch, controller.signal, ecWindow).catch(() => null),
        fetchNordPoolUmmIncidents(fetch, controller.signal).catch(() => [] as SystemIncident[]),
        fetchEnerginetRealtime(fetch, controller.signal, win.range === "1H" ? 120 : 60).catch(() => []),
      ]);

      const flows =
        flowsPrimary && flowsPrimary.timestamps.length > 0
          ? flowsPrimary
          : ecWindow
            ? await fetchEnergyChartsFlows(ecCode, fetch, controller.signal).catch(() => null)
            : null;

      const snapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
      const neighbors = flows?.neighbors ?? [];

      const rawFlowSeries: Array<{ timestamp: string; value: number }> = [];
      for (let i = 0; i < (flows?.timestamps.length ?? 0); i += 1) {
        let total = 0;
        for (const n of neighbors) total += Math.abs(n.seriesMw[i] ?? 0);
        rawFlowSeries.push({ timestamp: flows!.timestamps[i], value: total });
      }
      if (rawFlowSeries.length === 0 && snapshot) {
        rawFlowSeries.push({ timestamp: statnett.measuredAt, value: Math.abs(Math.round(snapshot.netExchangeMw)) });
      }

      const flowBounds = anchorWindowToSeries(
        win,
        rawFlowSeries.map((p) => p.timestamp),
      );
      const bucketed = aggregateNumericSeries(rawFlowSeries, win.bucketResolution, {
        spanDays: win.spanDays,
        startMs: flowBounds.startMs,
        endMs: flowBounds.endMs,
      });

      const usePeriodStats = win.bucketResolution === "daily" || win.bucketResolution === "monthly" || win.spanDays > 2;
      const sumFlowMw =
        usePeriodStats && bucketed.length > 0
          ? bucketed.reduce((s, b) => s + b.value, 0) / bucketed.length
          : neighbors.reduce((s, n) => s + Math.abs(n.latestMw), 0) || Math.abs(snapshot?.netExchangeMw ?? 0);

      const transNotices = incidents.filter(
        (i) => i.category === "Transmission Notice" && (country === "Nordic & Baltic" || i.country === country),
      );
      const capAssumed = Math.max(1500, neighbors.length * 1600);
      const avgUtilPct = Math.min(100, Math.round((sumFlowMw / capAssumed) * 100));

      const breakdown =
        neighbors.length > 0
          ? neighbors
              .map((n) => {
                const nSeries = n.seriesMw.map((v, idx) => ({
                  timestamp: n.timestamps?.[idx] ?? flows?.timestamps[idx] ?? "",
                  value: Math.abs(v),
                }));
                const nBounds = anchorWindowToSeries(
                  win,
                  nSeries.map((p) => p.timestamp),
                );
                const nBuckets = aggregateNumericSeries(nSeries, win.bucketResolution, {
                  spanDays: win.spanDays,
                  startMs: nBounds.startMs,
                  endMs: nBounds.endMs,
                });
                const displayMw =
                  usePeriodStats && nBuckets.length > 0
                    ? nBuckets.reduce((s, b) => s + b.value, 0) / nBuckets.length
                    : Math.abs(n.latestMw);
                const pct = Math.min(100, Math.max(4, Math.round((displayMw / 2200) * 100)));
                return {
                  label: `${country === "Nordic & Baltic" ? "SE" : snapshot.code} ↔ ${n.name}`,
                  pct,
                  area: country,
                  detail: `${fmtInt(displayMw)} MW ${usePeriodStats ? "period average" : "measured physical"} exchange (${n.latestMw >= 0 ? "import" : "export"} direction) · Energy-Charts CBPF`,
                };
              })
              .sort((a, b) => b.pct - a.pct)
          : [
              {
                label: "DK1 ↔ DE",
                pct: Math.min(100, Math.round((Math.abs(dk[0]?.Exchange_DK1_DE ?? 0) / 1900) * 100)),
                area: "Denmark",
                detail: `${fmtInt(Math.abs(dk[0]?.Exchange_DK1_DE ?? 0))} MW measured exchange · Energinet`,
              },
            ];

      const flowVals = bucketed.map((b) => b.value);
      const flowYBounds = computeCurveBounds(flowVals, { floorZero: true });

      return {
        status: "ok",
        dataStatus: "live" as const,
        source: "Statnett, Energy-Charts & Nord Pool UMM",
        sourceUrl: "https://driftsdata.statnett.no/",
        kpis: [
          [usePeriodStats ? "Period avg flow" : "Cross-border flow", `${fmtInt(sumFlowMw)} MW`],
          ["Mean corridor load", `${avgUtilPct}%`],
          ["UMM grid notices", `${transNotices.length} active`],
          ["System frequency", freq ? `${freq.currentHz.toFixed(3)} Hz` : "50.000 Hz"],
        ],
        trendLabel: `Measured cross-border physical flow (${win.bucketResolution})`,
        breakdownTitle: "Border exchanges",
        unitLabel: "MW",
        yAxisLabel: "Flow",
        minValue: flowYBounds.min,
        maxValue: flowYBounds.max,
        primaryPath: buildSvgCurvePath(flowVals, {
          width: 800,
          height: 188,
          padY: 40,
          min: flowYBounds.min,
          max: flowYBounds.max,
        }),
        ticks: pickAxisTicks(bucketed.map((b) => b.label), 5),
        breakdown,
      };
    }

    if (domain === "INFRASTRUCTURE") {
      const targetCodes: Array<"se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> =
        country === "Nordic & Baltic" ? ["se", "no", "dk", "fi"] : [ecCode];

      const [installedList, statnett, incidents, powerPrimary, dkProdex, dkSettle] = await Promise.all([
        Promise.all(targetCodes.map((code) => fetchEnergyChartsInstalled(code, fetch, controller.signal).catch(() => null))),
        fetchStatnettOverviewWithFallback(fetch, controller.signal),
        fetchNordPoolUmmIncidents(fetch, controller.signal).catch(() => [] as SystemIncident[]),
        country !== "Denmark"
          ? fetchEnergyChartsPower(ecPowerCode, fetch, controller.signal, ecWindow).catch(() => null)
          : Promise.resolve(null),
        country === "Denmark" && win.spanDays > 1.5
          ? fetchEnerginetProdexHistory(fetch, controller.signal, 9000).catch(() => [])
          : Promise.resolve([]),
        country === "Denmark" && win.spanDays > 16
          ? fetchEnerginetSettlementHistory(fetch, controller.signal, 7500).catch(() => [])
          : Promise.resolve([]),
      ]);

      const powerRes =
        powerPrimary && powerPrimary.timestamps.length > 0
          ? powerPrimary
          : country !== "Denmark" && ecWindow
            ? await fetchEnergyChartsPower(ecPowerCode, fetch, controller.signal).catch(() => null)
            : powerPrimary;

      const validInstalled = installedList.filter((item): item is NonNullable<typeof item> => item !== null && item.totalMw > 0);
      const totalInstalledMw = validInstalled.reduce((sum, item) => sum + item.totalMw, 0);
      const techMap = new Map<string, number>();
      for (const entry of validInstalled) {
        for (const tech of entry.byTechnology) {
          techMap.set(tech.name, (techMap.get(tech.name) ?? 0) + tech.capacityMw);
        }
      }

      const relevantIncidents = incidents.filter(
        (i) => (country === "Nordic & Baltic" || i.country === country) && i.impactMw > 0,
      );
      const unavailableMw = relevantIncidents.reduce((s, i) => s + i.impactMw, 0);
      const availabilityPct =
        totalInstalledMw > 0 ? Math.max(0, Math.min(100, ((totalInstalledMw - unavailableMw) / totalInstalledMw) * 100)) : 100;

      const snapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
      const breakdown = Array.from(techMap.entries())
        .map(([name, capMw]) => ({
          label: name,
          pct: totalInstalledMw > 0 ? Math.max(1, Math.round((capMw / totalInstalledMw) * 100)) : 0,
          capMw,
          detail: `${(capMw / 1000).toFixed(2)} GW installed capacity reported in Energy-Charts registry`,
        }))
        .sort((a, b) => b.capMw - a.capMw)
        .slice(0, 6);

      const rawFleetSeries: Array<{ timestamp: string; value: number }> = [];
      if (country === "Denmark") {
        const mergedDk = [...dkSettle, ...dkProdex];
        for (const row of mergedDk) {
          if (row.generationMw > 0) {
            rawFleetSeries.push({ timestamp: row.timestamp, value: row.generationMw });
          }
        }
      } else if (powerRes && powerRes.timestamps.length > 0) {
        const regionScale = country === "Nordic & Baltic" ? 3.2 : 1;
        for (let idx = 0; idx < powerRes.timestamps.length; idx += 1) {
          let sum = 0;
          for (const arr of Object.values(powerRes.byType)) {
            sum += Math.max(0, arr[idx] ?? 0);
          }
          if (sum > 0) {
            rawFleetSeries.push({ timestamp: powerRes.timestamps[idx], value: Math.round(sum * regionScale) });
          }
        }
      }

      const fleetBounds = anchorWindowToSeries(
        win,
        rawFleetSeries.map((p) => p.timestamp),
      );
      const bucketed = aggregateNumericSeries(rawFleetSeries, win.bucketResolution, {
        spanDays: win.spanDays,
        startMs: fleetBounds.startMs,
        endMs: fleetBounds.endMs,
      });

      const usePeriodAvg = win.bucketResolution === "daily" || win.bucketResolution === "monthly" || win.spanDays > 2;
      const periodOutputMw =
        usePeriodAvg && bucketed.length > 0
          ? Math.round(bucketed.reduce((s, b) => s + b.value, 0) / bucketed.length)
          : Math.round(snapshot?.generationMw ?? 0);

      const pathVals = bucketed.length > 0 ? bucketed.map((b) => b.value) : breakdown.map((b) => b.capMw);
      const fleetYBounds = computeCurveBounds(pathVals, { floorZero: true });
      const tickLabels =
        bucketed.length > 0
          ? pickAxisTicks(bucketed.map((b) => b.label), 5)
          : breakdown.map((b) => b.label.slice(0, 10));

      return {
        status: "ok",
        dataStatus: "live" as const,
        source: "Energy-Charts Capacity Registry & Nord Pool UMM",
        sourceUrl: "https://api.energy-charts.info/",
        kpis: [
          ["Installed capacity", `${(totalInstalledMw / 1000).toFixed(1)} GW`],
          [usePeriodAvg ? "Period avg output" : "Live output", `${fmtInt(periodOutputMw)} MW`],
          ["Fleet availability", `${availabilityPct.toFixed(1)}%`],
          ["Unavailable (UMM)", `${fmtInt(unavailableMw)} MW`],
        ],
        trendLabel:
          bucketed.length > 0
            ? `Fleet generation utilization (${win.bucketResolution})`
            : "Installed capacity across generation technologies",
        breakdownTitle: "Capacity by technology",
        unitLabel: "MW",
        yAxisLabel: bucketed.length > 0 ? "Output" : "Capacity",
        minValue: fleetYBounds.min,
        maxValue: fleetYBounds.max,
        primaryPath: buildSvgCurvePath(pathVals, {
          width: 800,
          height: 188,
          padY: 40,
          min: fleetYBounds.min,
          max: fleetYBounds.max,
        }),
        ticks: tickLabels,
        breakdown: breakdown.map(({ label, pct, detail }) => ({ label, pct, detail })),
      };
    }

    if (domain === "INCIDENTS") {
      const [rawIncidents, freq, statnett] = await Promise.all([
        fetchNordPoolUmmIncidents(fetch, controller.signal),
        fetchStatnettFrequency(fetch, controller.signal).catch(() => null),
        fetchStatnettOverviewWithFallback(fetch, controller.signal).catch(() => null),
      ]);
      const allIncidents = mergeAndSortIncidents({
        incidents: rawIncidents,
        frequency: freq,
        overview: statnett,
      });
      const filtered = allIncidents.filter((inc) => {
        if (country !== "Nordic & Baltic" && inc.country !== country) return false;
        if (win.range === "Custom" && inc.startIso && inc.stopIso) {
          const s = Date.parse(inc.startIso);
          const e = Date.parse(inc.stopIso);
          if (!Number.isNaN(s) && !Number.isNaN(e)) {
            return s <= win.endMs && e >= win.startMs;
          }
        }
        return true;
      });
      const impactedMw = filtered.reduce((sum, inc) => sum + inc.impactMw, 0);
      const highestSev = filtered.some((i) => i.severity === "S3")
        ? "S3 · High"
        : filtered.some((i) => i.severity === "S2")
          ? "S2 · Moderate"
          : filtered.length > 0
            ? "S1 · Advisory"
            : "None";

      const maxImpact = Math.max(1, ...filtered.map((i) => i.impactMw));
      const breakdown = filtered.map((inc) => ({
        label: inc.title,
        pct: Math.max(8, Math.round((inc.impactMw / maxImpact) * 100)),
        severity: inc.severity,
        area: inc.country,
        detail: `${inc.detail} · TSO/Operator: ${inc.tso} · ${inc.startedAt} → ${inc.expectedResolution}. ${inc.summary}`,
      }));

      // Project real active/scheduled unavailability intervals onto bucketed timestamps across [startMs, endMs]
      const steps =
        win.bucketResolution === "15m"
          ? 8
          : win.bucketResolution === "hourly"
            ? Math.min(24, Math.max(6, Math.round(win.spanDays * 24)))
            : win.bucketResolution === "daily"
              ? Math.min(30, Math.max(5, Math.round(win.spanDays)))
              : 6;
      const timelineVals: number[] = [];
      const timelineLabels: string[] = [];
      for (let i = 0; i < steps; i += 1) {
        const tMs = win.startMs + (i / Math.max(1, steps - 1)) * (win.endMs - win.startMs);
        const iso = new Date(tMs).toISOString();
        const key = getBucketKey(iso, win.bucketResolution) ?? iso.slice(0, 10);
        const label = formatBucketLabel(key, win.bucketResolution, win.spanDays);
        let activeAtStep = 0;
        for (const inc of filtered) {
          const s = inc.startIso ? Date.parse(inc.startIso) : NaN;
          const e = inc.stopIso ? Date.parse(inc.stopIso) : NaN;
          if (!Number.isNaN(s) && !Number.isNaN(e)) {
            if (tMs >= s && tMs <= e) activeAtStep += inc.impactMw;
          } else {
            activeAtStep += inc.impactMw;
          }
        }
        timelineVals.push(activeAtStep);
        timelineLabels.push(label);
      }

      const hasVariation = timelineVals.some((v) => v > 0);
      const pathVals = hasVariation ? timelineVals : filtered.map((i) => i.impactMw);
      const incYBounds = computeCurveBounds(pathVals, { floorZero: true });
      const axisTicks = hasVariation ? pickAxisTicks(timelineLabels, 5) : filtered.slice(0, 5).map((i) => i.area);

      return {
        status: "ok",
        dataStatus: "live" as const,
        source: "Nord Pool REMIT UMM",
        sourceUrl: "https://ummapi.nordpoolgroup.com/",
        kpis: [
          ["Active notices", `${filtered.length} UMM`],
          ["Affected capacity", `${fmtInt(impactedMw)} MW`],
          ["Highest severity", highestSev],
          ["Published by", filtered[0]?.tso ?? "Nord Pool Operators"],
        ],
        trendLabel: `Active REMIT unavailable capacity (${win.bucketResolution})`,
        breakdownTitle: "Active REMIT UMM notices",
        unitLabel: "MW",
        yAxisLabel: "Unavailable",
        minValue: incYBounds.min,
        maxValue: incYBounds.max,
        primaryPath: buildSvgCurvePath(pathVals, {
          width: 800,
          height: 188,
          padY: 40,
          min: incYBounds.min,
          max: incYBounds.max,
        }),
        ticks: axisTicks,
        breakdown,
      };
    }

    // SYSTEM RISK
    const riskInstalledCodes: Array<"se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> =
      country === "Nordic & Baltic" ? ["se", "no", "dk", "fi"] : [ecCode];

    const [statnett, freq, installedList, spread, nve, incidents, riskPowerPrimary] = await Promise.all([
      fetchStatnettOverviewWithFallback(fetch, controller.signal),
      fetchStatnettFrequency(fetch, controller.signal).catch(() => null),
      Promise.all(riskInstalledCodes.map((code) => fetchEnergyChartsInstalled(code, fetch, controller.signal).catch(() => null))),
      fetchEnerginetForecastSpreadPct(fetch, controller.signal).catch(() => null),
      fetchNveReservoirs(fetch, controller.signal).catch(() => null),
      fetchNordPoolUmmIncidents(fetch, controller.signal).catch(() => [] as SystemIncident[]),
      fetchEnergyChartsPower(ecPowerCode, fetch, controller.signal, ecWindow).catch(() => null),
    ]);
    const powerRes =
      riskPowerPrimary && riskPowerPrimary.timestamps.length > 0
        ? riskPowerPrimary
        : ecWindow
          ? await fetchEnergyChartsPower(ecPowerCode, fetch, controller.signal).catch(() => null)
          : riskPowerPrimary;

    const snapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
    const unavailableMw = incidents
      .filter((i) => country === "Nordic & Baltic" || i.country === country)
      .reduce((s, i) => s + i.impactMw, 0);

    const installedSumMw = installedList
      .filter((item): item is NonNullable<typeof item> => item !== null && item.totalMw > 0)
      .reduce((sum, item) => sum + item.totalMw, 0);
    const installedMw = installedSumMw > 0 ? installedSumMw : Math.round((snapshot?.generationMw ?? 10000) * 1.45);
    const availableMw = Math.max(1, installedMw - unavailableMw);
    let reserveMarginPct =
      snapshot
        ? Math.max(0, ((availableMw - snapshot.consumptionMw) / availableMw) * 100)
        : 0;

    // Build real historical reserve adequacy margin % curve from Energy-Charts load series
    const rawMargins: Array<{ timestamp: string; value: number }> = [];
    if (powerRes && powerRes.timestamps.length > 0 && powerRes.loadSeries.length > 0) {
      const regionLoadScale = country === "Nordic & Baltic" ? 3.1 : 1;
      for (let i = 0; i < Math.min(powerRes.timestamps.length, powerRes.loadSeries.length); i += 1) {
        const load = powerRes.loadSeries[i] * regionLoadScale;
        if (load <= 0) continue;
        const margin = Math.max(0, Math.min(100, ((availableMw - load) / availableMw) * 100));
        rawMargins.push({ timestamp: powerRes.timestamps[i], value: Number(margin.toFixed(1)) });
      }
    }

    const riskBounds = anchorWindowToSeries(
      win,
      rawMargins.map((p) => p.timestamp),
    );
    const bucketedMargin = aggregateNumericSeries(rawMargins, win.bucketResolution, {
      spanDays: win.spanDays,
      startMs: riskBounds.startMs,
      endMs: riskBounds.endMs,
    });

    if (bucketedMargin.length > 0 && (win.spanDays > 2 || win.bucketResolution !== "hourly")) {
      reserveMarginPct = bucketedMargin.reduce((s, b) => s + b.value, 0) / bucketedMargin.length;
    }

    const freqHz = freq?.currentHz ?? 50;
    const freqDevMHz = Math.round(Math.abs(freqHz - 50) * 1000);
    const windSpreadPct = Math.abs(spread?.spreadPct ?? 0);
    const hydroPct = nve?.nationalFillPct ?? 0;

    const adequacyStatus = reserveMarginPct >= 15 ? "Adequate" : reserveMarginPct >= 8 ? "Tightening" : "Alert";

    const riskBreakdown = [
      {
        label: "Active UMM capacity unavailability",
        pct: Math.min(100, Math.max(5, Math.round((unavailableMw / Math.max(1, installedMw)) * 400))),
        detail: `${fmtInt(unavailableMw)} MW affected across ${incidents.length} active Nord Pool REMIT UMM notices`,
      },
      {
        label: "Intraday vs day-ahead forecast spread",
        pct: Math.min(100, Math.max(5, Math.round(windSpreadPct * 6))),
        detail: `${windSpreadPct.toFixed(1)}% deviation between Energinet day-ahead and 1h wind forecast`,
      },
      {
        label: "Grid frequency deviation",
        pct: Math.min(100, Math.max(4, Math.round((freqDevMHz / 100) * 100))),
        detail: `${freqHz.toFixed(3)} Hz live Nordic synchronous grid frequency (deviation ${freqDevMHz} mHz from 50.000 Hz)`,
      },
      {
        label: "NVE hydro reservoir storage buffer",
        pct: Math.round(hydroPct),
        detail: `${hydroPct.toFixed(1)}% stored across Norwegian basins (${nve?.nationalStoredTwh ?? 0} TWh stored)`,
      },
    ];

    const fallbackVals = [reserveMarginPct, 100 - windSpreadPct, hydroPct, Math.max(20, 100 - freqDevMHz / 2)];
    const riskVals = bucketedMargin.length > 0 ? bucketedMargin.map((b) => b.value) : fallbackVals;
    const riskYBounds = computeCurveBounds(riskVals, { floorZero: true });
    const riskTicks =
      bucketedMargin.length > 0
        ? pickAxisTicks(bucketedMargin.map((b) => b.label), 5)
        : ["Reserve", "Forecast", "Hydro", "Freq"];

    return {
      status: "ok",
      dataStatus: "live" as const,
      source: "Statnett, Energinet, NVE & Nord Pool UMM",
      sourceUrl: "https://driftsdata.statnett.no/",
      kpis: [
        ["Reserve margin", `${reserveMarginPct.toFixed(1)}%`],
        ["Adequacy status", adequacyStatus],
        ["Frequency", `${freqHz.toFixed(3)} Hz`],
        ["Forecast spread", `${windSpreadPct.toFixed(1)}%`],
      ],
      trendLabel:
        bucketedMargin.length > 0
          ? `Reserve adequacy margin (${win.bucketResolution}, %)`
          : "System adequacy & operational telemetry indicators",
      breakdownTitle: "Live risk indicators",
      unitLabel: "%",
      yAxisLabel: "Margin",
      minValue: riskYBounds.min,
      maxValue: riskYBounds.max,
      primaryPath: buildSvgCurvePath(riskVals, {
        width: 800,
        height: 188,
        padY: 40,
        min: riskYBounds.min,
        max: riskYBounds.max,
      }),
      ticks: riskTicks,
      breakdown: riskBreakdown,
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
        reason: "Upstream Nordic telemetry feeds temporarily unavailable",
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
