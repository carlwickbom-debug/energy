import { NextRequest, NextResponse } from "next/server";
import { getProvider } from "@/lib/providers/registry";
import { isSupportedCountry } from "@/lib/providers/coverage";
import { resolveWithDatabaseCache, withPointValidity } from "@/lib/storage/dashboard-cache";
import { dataPointRepository } from "@/lib/storage/repository";

export const dynamic = "force-dynamic";

const OVERVIEW_TTL_MS = 120_000;

export async function GET(request: NextRequest) {
  const country = request.nextUrl.searchParams.get("country") || "Nordic & Baltic";
  const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";

  if (country.length > 80 || !isSupportedCountry(country)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable", data: [] }, { status: 400 });
  }
  const provider = getProvider();
  if (!provider || !provider.enabled) {
    return NextResponse.json({ status: "unavailable", dataStatus: "unavailable", data: [] }, { status: 503 });
  }

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey: `overview:${country}`,
      route: "/api/energy/overview",
      ttlMs: OVERVIEW_TTL_MS,
      forceRefresh,
      fetcher: async () => {
        const raw = await provider.getOverview(country);
        const data = withPointValidity(raw, OVERVIEW_TTL_MS);
        void dataPointRepository.insertMany(data).catch(() => undefined);
        return {
          status: "ok",
          dataStatus: "live" as const,
          source: provider.name,
          sourceUrl: "https://driftsdata.statnett.no/",
          data,
        };
      },
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, max-age=60, must-revalidate", "X-Data-Status": "live" },
    });
  } catch {
    return NextResponse.json(
      { status: "unavailable", dataStatus: "unavailable", data: [] },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  }
}
