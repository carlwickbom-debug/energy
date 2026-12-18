import { NextResponse } from "next/server";
import { computeRegionalOverviewAnalytics } from "@/lib/market-analytics";
import { fetchAllZoneMarketSummaries } from "@/lib/providers/nordic-live";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";

export const dynamic = "force-dynamic";

const OVERVIEW_TTL_MS = 600_000;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const activeZone = (url.searchParams.get("zone") || "SE3").trim().toUpperCase();
  const forceRefresh = url.searchParams.get("refresh") === "1";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey: `markets:overview:${activeZone}`,
      route: "/api/markets/overview",
      ttlMs: OVERVIEW_TTL_MS,
      forceRefresh,
      getSource: () => "Elprisetjustnu, Hvakosterstrommen, Energinet, Elexon & Energy-Charts",
      fetcher: async () => {
        const zones = await fetchAllZoneMarketSummaries(fetch, controller.signal);
        const analytics = computeRegionalOverviewAnalytics(zones, activeZone);

        if (analytics.pricedCount === 0) {
          throw new Error("No live zone prices available");
        }

        return {
          status: "ok",
          dataStatus: "live" as const,
          source: "Elprisetjustnu, Hvakosterstrommen, Energinet, Elexon & Energy-Charts",
          updatedAt: new Date().toISOString(),
          zones,
          analytics,
        };
      },
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, max-age=300, must-revalidate", "X-Data-Status": "live" },
    });
  } catch {
    return NextResponse.json(
      { status: "unavailable", dataStatus: "unavailable", zones: [] },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
