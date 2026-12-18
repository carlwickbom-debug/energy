import { NextResponse } from "next/server";
import { fetchZoneMarketPrices } from "@/lib/providers/nordic-live";
import { resolveWithDatabaseCache, withPointValidity } from "@/lib/storage/dashboard-cache";
import { dataPointRepository, dataPointRepositoryBackend } from "@/lib/storage/repository";
import { isSupportedMapZone } from "@/lib/zone-prices";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const zone = (url.searchParams.get("zone") || "SE3").trim().toUpperCase();
  const range = (url.searchParams.get("range") || "24h").toLowerCase() === "7d" ? "7d" : "24h";
  const forceRefresh = url.searchParams.get("refresh") === "1";

  if (!isSupportedMapZone(zone)) {
    return NextResponse.json({ status: "invalid", data: [] }, { status: 400 });
  }

  const ttlMs = range === "7d" ? 600_000 : 300_000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), range === "7d" ? 18_000 : 12_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey: `markets:prices:${zone}:${range}`,
      route: "/api/markets/prices",
      ttlMs,
      forceRefresh,
      fetcher: async () => {
        const result = await fetchZoneMarketPrices(zone, range, fetch, controller.signal);
        const pointsWithValidity = withPointValidity(result.data, ttlMs);
        void dataPointRepository.insertMany(pointsWithValidity).catch(() => undefined);

        return {
          status: "ok",
          dataStatus: "live" as const,
          zone: result.zone,
          source: result.source,
          sourceUrl: result.sourceUrl,
          storage: dataPointRepositoryBackend,
          data: pointsWithValidity,
        };
      },
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, max-age=300, must-revalidate", "X-Data-Status": "live" },
    });
  } catch {
    return NextResponse.json(
      { status: "unavailable", dataStatus: "unavailable", data: [] },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
