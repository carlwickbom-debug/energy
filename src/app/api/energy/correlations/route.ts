import { NextResponse } from "next/server";
import {
  fetchCorrelationsDataset,
  type CorrelationHorizonRange,
} from "@/lib/providers/nordic-live";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";
import { isSupportedMapZone } from "@/lib/zone-prices";

export const dynamic = "force-dynamic";

const ALLOWED_RANGES = new Set<CorrelationHorizonRange>(["24H", "7D", "30D"]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawZone = (url.searchParams.get("zone") || "SE3").toUpperCase();
  const rawRange = (url.searchParams.get("range") || "24H").toUpperCase() as CorrelationHorizonRange;
  const forceRefresh = url.searchParams.get("refresh") === "1";

  if (!isSupportedMapZone(rawZone) || !ALLOWED_RANGES.has(rawRange)) {
    return NextResponse.json(
      { status: "invalid", dataStatus: "unavailable" },
      { status: 400 },
    );
  }

  const ttlMs = rawRange === "24H" ? 600_000 : 900_000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 50_000);

  try {
    const { payload } = await resolveWithDatabaseCache({
      cacheKey: `correlations:${rawRange}`,
      route: "/api/energy/correlations",
      ttlMs,
      forceRefresh,
      getSource: () => "Elprisetjustnu, Hvakosterstrommen, Energinet, Elexon & Energy-Charts",
      computeValidRange: (data, fetchedAtMs, defaultTtlMs) => {
        const populated = Object.values(data.zoneDetails ?? {}).filter(
          (z) => (z.historical?.length ?? 0) >= 2,
        ).length;
        return {
          validFromMs: fetchedAtMs,
          validUntilMs: fetchedAtMs + (populated < 16 ? 15_000 : defaultTtlMs),
        };
      },
      fetcher: async () =>
        fetchCorrelationsDataset({
          range: rawRange,
          selectedZone: rawZone,
          fetchImpl: fetch,
          signal: controller.signal,
        }),
    });

    return NextResponse.json(
      {
        ...payload,
        selectedZone: rawZone,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=180, must-revalidate",
          "X-Data-Status": "live",
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        reason: "Upstream price and consumption correlation feeds temporarily unavailable",
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
