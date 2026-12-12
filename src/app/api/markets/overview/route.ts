import { NextResponse } from "next/server";
import { computeRegionalOverviewAnalytics } from "@/lib/market-analytics";
import { fetchAllZoneMarketSummaries } from "@/lib/providers/nordic-live";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const activeZone = (url.searchParams.get("zone") || "SE3").trim().toUpperCase();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 16_000);

  try {
    const zones = await fetchAllZoneMarketSummaries(fetch, controller.signal);
    const analytics = computeRegionalOverviewAnalytics(zones, activeZone);

    if (analytics.pricedCount === 0) {
      return NextResponse.json(
        { status: "unavailable", dataStatus: "unavailable", zones: [] },
        { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
      );
    }

    return NextResponse.json(
      {
        status: "ok",
        dataStatus: "live",
        updatedAt: new Date().toISOString(),
        zones,
        analytics,
      },
      { headers: { "Cache-Control": "public, max-age=300, must-revalidate", "X-Data-Status": "live" } },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable", dataStatus: "unavailable", zones: [] },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
