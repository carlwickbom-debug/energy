import { NextResponse } from "next/server";
import { buildGridSecurityDigest } from "@/lib/grid-notices";
import {
  fetchNordPoolUmmIncidents,
  fetchStatnettFrequency,
  fetchStatnettOverviewWithFallback,
} from "@/lib/providers/nordic-live";

export const dynamic = "force-dynamic";

export async function GET() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const [incidentsRes, freqRes, overviewRes] = await Promise.allSettled([
      fetchNordPoolUmmIncidents(fetch, controller.signal),
      fetchStatnettFrequency(fetch, controller.signal),
      fetchStatnettOverviewWithFallback(fetch, controller.signal),
    ]);

    const incidents = incidentsRes.status === "fulfilled" ? incidentsRes.value : null;
    const frequency = freqRes.status === "fulfilled" ? freqRes.value : null;
    const overview = overviewRes.status === "fulfilled" ? overviewRes.value : null;

    if (incidents === null && frequency === null && overview === null) {
      return NextResponse.json(
        {
          status: "unavailable",
          dataStatus: "unavailable",
          reason: "Live REMIT UMM and Statnett grid security telemetry temporarily unavailable",
        },
        { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
      );
    }

    const digest = buildGridSecurityDigest({
      incidents: incidents ?? [],
      frequency,
      overview,
      maxNotices: 8,
    });

    return NextResponse.json(
      {
        ...digest,
        dataStatus: "live",
        source: "Nord Pool REMIT UMM & Statnett",
      },
      {
        headers: {
          "Cache-Control": "public, max-age=30, must-revalidate",
          "X-Data-Status": "live",
        },
      },
    );
  } finally {
    clearTimeout(timeout);
  }
}
