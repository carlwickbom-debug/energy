import { NextResponse } from "next/server";
import { fetchZoneHourlyPriceSeries } from "@/lib/providers/nordic-live";
import { buildZoneHourlyChart, isSupportedMapZone } from "@/lib/zone-prices";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawZone = (url.searchParams.get("zone") || "").trim().toUpperCase();

  if (!rawZone || !isSupportedMapZone(rawZone)) {
    return NextResponse.json(
      { status: "invalid", dataStatus: "unavailable", zone: rawZone, series: [] },
      { status: 400 },
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9_000);

  try {
    const result = await fetchZoneHourlyPriceSeries(rawZone, fetch, controller.signal);
    const stats = buildZoneHourlyChart(result.series);

    return NextResponse.json(
      {
        status: "ok",
        dataStatus: "live",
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
      },
      { headers: { "Cache-Control": "public, max-age=300, must-revalidate", "X-Data-Status": "live" } },
    );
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
