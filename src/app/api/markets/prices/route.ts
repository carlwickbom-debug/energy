import { NextResponse } from "next/server";
import { fetchZoneMarketPrices } from "@/lib/providers/nordic-live";
import { dataPointRepository, dataPointRepositoryBackend } from "@/lib/storage/repository";
import { isSupportedMapZone } from "@/lib/zone-prices";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const zone = (url.searchParams.get("zone") || "SE3").trim().toUpperCase();
  const range = (url.searchParams.get("range") || "24h").toLowerCase() === "7d" ? "7d" : "24h";
  if (!isSupportedMapZone(zone)) {
    return NextResponse.json({ status: "invalid", data: [] }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), range === "7d" ? 15_000 : 10_000);
  try {
    const result = await fetchZoneMarketPrices(zone, range, fetch, controller.signal);

    void dataPointRepository.insertMany(result.data).catch(() => undefined);
    return NextResponse.json(
      {
        status: "ok",
        dataStatus: "live",
        zone: result.zone,
        source: result.source,
        sourceUrl: result.sourceUrl,
        storage: dataPointRepositoryBackend,
        data: result.data,
      },
      { headers: { "Cache-Control": "public, max-age=300, must-revalidate", "X-Data-Status": "live" } },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable", dataStatus: "unavailable", data: [] },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
