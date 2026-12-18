import { NextResponse } from "next/server";
import { isSupportedCountry } from "@/lib/providers/coverage";
import {
  fetchEnergyChartsPower,
  fetchNveReservoirs,
  fetchStatnettOverviewWithFallback,
} from "@/lib/providers/nordic-live";
import { OpenMeteoProvider } from "@/lib/providers/open-meteo";
import { computeCurveBounds } from "@/lib/chart-axis";
import {
  aggregateNumericSeries,
  anchorWindowToSeries,
  buildSvgCurvePath,
  pickAxisTicks,
  resolveTimeWindow,
} from "@/lib/time-granularity";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";

export const dynamic = "force-dynamic";

const CAPITAL_FOR_COUNTRY: Record<string, { city: string; lat: number; lon: number }> = {
  "Nordic & Baltic": { city: "Oslo", lat: 59.91, lon: 10.75 },
  Norway: { city: "Oslo", lat: 59.91, lon: 10.75 },
  Sweden: { city: "Stockholm", lat: 59.33, lon: 18.07 },
  Finland: { city: "Helsinki", lat: 60.17, lon: 24.94 },
  Denmark: { city: "Copenhagen", lat: 55.68, lon: 12.57 },
  Estonia: { city: "Tallinn", lat: 59.44, lon: 24.75 },
  Latvia: { city: "Riga", lat: 56.95, lon: 24.11 },
  Lithuania: { city: "Vilnius", lat: 54.69, lon: 25.28 },
};

const HYDRO_EC_CODE: Record<string, "no" | "se" | "fi" | "lv" | "lt"> = {
  "Nordic & Baltic": "no",
  Norway: "no",
  Sweden: "se",
  Finland: "fi",
  Latvia: "lv",
  Lithuania: "lt",
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const country = url.searchParams.get("country") || "Nordic & Baltic";
  if (country.length > 80 || !isSupportedCountry(country)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable" }, { status: 400 });
  }

  const win = resolveTimeWindow({
    range: url.searchParams.get("range"),
    granularity: url.searchParams.get("granularity"),
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  const forceRefresh = url.searchParams.get("refresh") === "1";
  const ttlMs = win.spanDays > 14 ? 600_000 : 300_000;
  const cacheKey = `hydro:${country}:${win.range}:${win.bucketResolution}:${win.startDate}:${win.endDate}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), win.spanDays > 45 ? 16_000 : 10_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey,
      route: "/api/energy/hydro",
      ttlMs,
      forceRefresh,
      fetcher: async () => {
    const cap = CAPITAL_FOR_COUNTRY[country] ?? CAPITAL_FOR_COUNTRY.Norway;
    const city = cap.city;
    const weather = new OpenMeteoProvider(fetch);
    const ecCode = HYDRO_EC_CODE[country] ?? "no";
    const ecWindow =
      win.spanDays > 1.2 || win.range === "Custom"
        ? { startUnix: win.startUnix, endUnix: win.endUnix }
        : undefined;

    const useReservoirCurve =
      win.bucketResolution === "monthly" ||
      (win.bucketResolution === "daily" && win.spanDays >= 21);

    const [nve, statnett, weatherPoints, ecPower] = await Promise.all([
      fetchNveReservoirs(fetch, controller.signal),
      fetchStatnettOverviewWithFallback(fetch, controller.signal),
      weather.getForecast(cap.city, cap.lat, cap.lon, controller.signal, country).catch(() => []),
      !useReservoirCurve
        ? fetchEnergyChartsPower(ecCode, fetch, controller.signal, ecWindow).catch(() => null)
        : Promise.resolve(null),
    ]);

    const snapshot = statnett.countries[country] ?? statnett.countries["Nordic & Baltic"];
    const precipPoint = weatherPoints.find((p) => p.subcategory === "precipitation");
    const precipMm = precipPoint ? Number(precipPoint.value.toFixed(1)) : null;

    let hydroOutputMw = Math.round(snapshot?.mix.Hydro ?? 0);
    const windOutputMw = Math.round(snapshot?.mix.Wind ?? 0);
    let reservoirFillPct = nve.nationalFillPct;
    const storedGwh = Math.round(nve.nationalStoredTwh * 1000);
    const capacityGwh = Math.round(nve.nationalCapacityTwh * 1000);
    const weeklyChangePct = nve.nationalChangePct;

    let trendPath = "";
    let ticks: string[] = [];
    let trendSubtitle = "RESERVOIRS · NVE SERIES";
    let trendTitle = "Reservoir fill trend";
    let unitLabel: "%" | "MW" = "%";
    let minValue = 0;
    let maxValue = 100;

    if (useReservoirCurve && nve.history.length > 0) {
      const nvePoints = nve.history.map((h) => ({
        timestamp: `${h.date}T12:00:00.000Z`,
        value: h.fillPct,
      }));
      const nveBounds = anchorWindowToSeries(
        win,
        nvePoints.map((p) => p.timestamp),
      );
      const filtered = aggregateNumericSeries(nvePoints, win.bucketResolution, {
        spanDays: win.spanDays,
        startMs: nveBounds.startMs,
        endMs: nveBounds.endMs,
      });
      const series =
        filtered.length >= 2
          ? filtered
          : aggregateNumericSeries(nvePoints.slice(-12), win.bucketResolution, { spanDays: 90 });

      if (series.length > 0) {
        reservoirFillPct = Number(series[series.length - 1].value.toFixed(1));
        unitLabel = "%";
        minValue = 0;
        maxValue = 100;
        trendPath = buildSvgCurvePath(
          series.map((s) => s.value),
          { width: 800, height: 190, padY: 40, min: 0, max: 100 },
        );
        ticks = pickAxisTicks(series.map((s) => s.label), 6);
      }
      trendSubtitle =
        win.bucketResolution === "monthly"
          ? `RESERVOIRS · MONTHLY NVE SERIES (${series.length} MO)`
          : `RESERVOIRS · ${win.range} NVE SERIES`;
      trendTitle =
        win.bucketResolution === "monthly"
          ? "Monthly reservoir fill (%)"
          : "Reservoir fill trend (%)";
    } else if (ecPower && ecPower.timestamps.length > 0) {
      const hydroKeys = Object.keys(ecPower.byType).filter((k) => k.toLowerCase().includes("hydro"));
      const rawHydro: Array<{ timestamp: string; value: number }> = [];
      for (let i = 0; i < ecPower.timestamps.length; i += 1) {
        let sum = 0;
        for (const key of hydroKeys) {
          sum += Math.max(0, ecPower.byType[key]?.[i] ?? 0);
        }
        if (sum > 0) {
          rawHydro.push({ timestamp: ecPower.timestamps[i], value: sum });
        }
      }

      const hydroBounds = anchorWindowToSeries(
        win,
        rawHydro.map((p) => p.timestamp),
      );
      const bucketed = aggregateNumericSeries(rawHydro, win.bucketResolution, {
        spanDays: win.spanDays,
        startMs: hydroBounds.startMs,
        endMs: hydroBounds.endMs,
      });

      if (bucketed.length > 0) {
        const vals = bucketed.map((b) => b.value);
        if (win.bucketResolution === "daily" || win.spanDays > 2) {
          hydroOutputMw = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
        }
        const yBounds = computeCurveBounds(vals, { floorZero: true });
        unitLabel = "MW";
        minValue = yBounds.min;
        maxValue = yBounds.max;
        trendPath = buildSvgCurvePath(vals, {
          width: 800,
          height: 190,
          padY: 36,
          min: yBounds.min,
          max: yBounds.max,
        });
        ticks = pickAxisTicks(bucketed.map((b) => b.label), 5);
        trendSubtitle = `HYDRO DISPATCH · ${win.bucketResolution.toUpperCase()} (${win.range})`;
        trendTitle = `Hydro generation output (${country === "Nordic & Baltic" ? "NO" : country}, MW)`;
      }
    }

    // Final fallback to NVE series if hydro dispatch curve was unavailable (e.g. Denmark / Estonia)
    if (!trendPath && nve.history.length > 0) {
      const nvePoints = nve.history.slice(-12);
      unitLabel = "%";
      minValue = 0;
      maxValue = 100;
      trendPath = buildSvgCurvePath(
        nvePoints.map((h) => h.fillPct),
        { width: 800, height: 190, padY: 40, min: 0, max: 100 },
      );
      ticks = pickAxisTicks(nvePoints.map((h) => h.date), 4);
      trendSubtitle = "RESERVOIRS · NVE SERIES";
      trendTitle = "Reservoir fill trend";
    }

    return {
      status: "ok",
      dataStatus: "live" as const,
      source: "NVE Magasinstatistikk, Statnett Driftsdata & Energy-Charts",
      sourceUrl: "https://biapi.nve.no/",
      country,
      city,
      latestDate: nve.latestDate,
      granularity: win.bucketResolution,
      trendSubtitle,
      trendTitle,
      unitLabel,
      minValue: Math.round(minValue),
      maxValue: Math.round(maxValue),
      kpis: {
        reservoirFillPct,
        storedGwh,
        capacityGwh,
        hydroOutputMw,
        windOutputMw,
        weeklyChangePct,
        hydroSharePct:
          snapshot && snapshot.generationMw > 0
            ? Number((((snapshot.mix.Hydro ?? 0) / snapshot.generationMw) * 100).toFixed(1))
            : 0,
      },
      precipitationMm: precipMm,
      areas: nve.areas,
      history: nve.history,
      trendPath,
      ticks,
    };
      },
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, max-age=300, must-revalidate", "X-Data-Status": "live" },
    });
  } catch {
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        reason: "NVE and Statnett hydro feeds are temporarily unreachable",
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
