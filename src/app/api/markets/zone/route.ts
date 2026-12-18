import { NextResponse } from "next/server";
import { fetchZoneHourlyPriceSeries } from "@/lib/providers/nordic-live";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";
import { buildZoneHourlyChart, isSupportedMapZone } from "@/lib/zone-prices";

export const dynamic = "force-dynamic";

const ZONE_PRICE_TTL_MS = 300_000;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawZone = (url.searchParams.get("zone") || "").trim().toUpperCase();
  const forceRefresh = url.searchParams.get("refresh") === "1";

  if (!rawZone || !isSupportedMapZone(rawZone)) {
    return NextResponse.json(
      { status: "invalid", dataStatus: "unavailable", zone: rawZone, series: [] },
      { status: 400 },
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey: `markets:zone:${rawZone}`,
      route: "/api/markets/zone",
      ttlMs: ZONE_PRICE_TTL_MS,
      forceRefresh,
      fetcher: async () => {
        const result = await fetchZoneHourlyPriceSeries(rawZone, fetch, controller.signal);
        const stats = buildZoneHourlyChart(result.series);

        return {
          status: "ok",
          dataStatus: "live" as const,
          zone: result.zone,
          source: result.source,
          sourceUrl: result.sourceUrl,
          unit: "EUR/MWh",
          currentEur: result.currentEur,
          minEur: stats.minEur,
          maxEur: stats.maxEur,
          avgEur: stats.avgEur,
          peakHour: stats.peakLabel,
          troughHour: stats.troughLabel,
          series: result.series,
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
        zone: rawZone,
        series: [],
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
