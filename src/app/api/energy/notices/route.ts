import { NextResponse } from "next/server";
import { buildGridSecurityDigest } from "@/lib/grid-notices";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";
import {
  getCachedUmmFeedSnapshot,
  parseCacheTimestampMs,
  UMM_SHARED_TTL_MS,
} from "@/lib/storage/umm-feed-cache";

export const dynamic = "force-dynamic";

export async function GET(request?: Request) {
  const url = request ? new URL(request.url) : null;
  const forceRefresh = url?.searchParams.get("refresh") === "1";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const feedResult = await getCachedUmmFeedSnapshot({
      forceRefresh,
      signal: controller.signal,
    });
    const sharedValidUntilMs = parseCacheTimestampMs(feedResult.payload.validUntil);
    const cacheKey = `notices:global:${feedResult.payload.validUntil}`;

    const { payload } = await resolveWithDatabaseCache({
      cacheKey,
      route: "/api/energy/notices",
      ttlMs: UMM_SHARED_TTL_MS,
      forceRefresh,
      computeValidRange: (_data, fetchedAtMs) => ({
        validFromMs: fetchedAtMs,
        validUntilMs: Math.max(fetchedAtMs + 1_000, sharedValidUntilMs),
      }),
      fetcher: async () => {
        const digest = buildGridSecurityDigest({
          incidents: feedResult.payload.incidents,
          frequency: feedResult.payload.frequency,
          overview: feedResult.payload.overview,
          maxNotices: 8,
        });

        return {
          ...digest,
          dataStatus: "live" as const,
          source: "Nord Pool REMIT UMM & Statnett",
        };
      },
    });

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, max-age=30, must-revalidate",
        "X-Data-Status": "live",
      },
    });
  } catch {
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        reason: "Live REMIT UMM and Statnett grid security telemetry temporarily unavailable",
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
