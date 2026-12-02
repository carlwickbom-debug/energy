import { NextResponse } from "next/server";
import { ElprisetjustnuProvider } from "@/lib/providers/elprisetjustnu";

const SWEDISH_ZONES = new Set(["SE1", "SE2", "SE3", "SE4"]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const zone = url.searchParams.get("zone") || "SE3";
  if (!SWEDISH_ZONES.has(zone)) {
    return NextResponse.json({ status: "invalid", data: [] }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const provider = new ElprisetjustnuProvider();
    const data = await provider.getPrices(zone, new Date(), controller.signal);
    return NextResponse.json(
      { status: "ok", dataStatus: "live", source: "Elprisetjustnu.se", sourceUrl: "https://www.elprisetjustnu.se/elpris-api", data },
      { headers: { "Cache-Control": "public, max-age=900, must-revalidate", "X-Data-Status": "live" } },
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
