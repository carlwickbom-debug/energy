import { NextRequest, NextResponse } from "next/server";
import { getProvider } from "@/lib/providers/registry";
import { isSupportedCountry } from "@/lib/providers/coverage";

export async function GET(request: NextRequest) {
  const country = request.nextUrl.searchParams.get("country") || "Nordic & Baltic";
  if (country.length > 80 || !isSupportedCountry(country)) {
    return NextResponse.json({ status: "invalid", data: [] }, { status: 400 });
  }
  const provider = getProvider();
  if (!provider || !provider.enabled) {
    return NextResponse.json({ status: "unavailable", data: [] }, { status: 503 });
  }
  try {
    const data = await provider.getOverview(country);
    return NextResponse.json(
      { status: "ok", dataStatus: "mock", data },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch {
    return NextResponse.json({ status: "unavailable", data: [] }, { status: 503 });
  }
}
