import { NextResponse } from "next/server";
import { dataPointRepository } from "@/lib/storage/repository";

const FRESHNESS_MS = 15 * 60 * 1000;

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const health = await dataPointRepository.getDataHealth();
    if (!health.lastUpdate) {
      return NextResponse.json({ status: "no-data", provider: health.provider, dataStatus: "unavailable", lastUpdate: null }, { headers: { "Cache-Control": "no-store" } });
    }

    const age = Date.now() - Date.parse(health.lastUpdate);
    const isFresh = Number.isFinite(age) && age >= 0 && age <= FRESHNESS_MS;
    const dataStatus = isFresh ? health.status : "stale";

    return NextResponse.json({
      status: isFresh && health.status === "live" ? "ok" : dataStatus,
      provider: health.provider,
      dataStatus,
      lastUpdate: health.lastUpdate,
      ageSeconds: Math.max(0, Math.round(age / 1000)),
    }, { headers: { "Cache-Control": "no-store", "X-Data-Status": dataStatus } });
  } catch {
    return NextResponse.json({ status: "unavailable", provider: "unknown", dataStatus: "unavailable", lastUpdate: null }, { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } });
  }
}
