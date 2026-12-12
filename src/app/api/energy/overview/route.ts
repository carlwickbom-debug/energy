import { NextRequest, NextResponse } from "next/server";
import { getProvider } from "@/lib/providers/registry";
import { isSupportedCountry } from "@/lib/providers/coverage";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const country = request.nextUrl.searchParams.get("country") || "Nordic & Baltic";
  if (country.length > 80 || !isSupportedCountry(country)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable", data: [] }, { status: 400 });
  }
  const provider = getProvider();
  if (!provider || !provider.enabled) {
    return NextResponse.json({ status: "unavailable", dataStatus: "unavailable", data: [] }, { status: 503 });
  }
  try {
    const data = await provider.getOverview(country);
    return NextResponse.json(
      {
        status: "ok",
        dataStatus: "live",
        source: provider.name,
        sourceUrl: "https://driftsdata.statnett.no/",
        data,
      },
      { headers: { "Cache-Control": "public, max-age=60, must-revalidate", "X-Data-Status": "live" } },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable", dataStatus: "unavailable", data: [] },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  }
}
