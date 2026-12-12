import { NextResponse } from "next/server";
import { isSupportedCountry } from "@/lib/providers/coverage";
import { dataPointRepository, dataPointRepositoryBackend } from "@/lib/storage/repository";

const ALLOWED_CATEGORIES = new Set(["generation", "consumption", "price", "flow", "weather", "hydro", "storage"]);

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || "price";
  const country = url.searchParams.get("country") || undefined;
  const rawLimit = Number(url.searchParams.get("limit") || "48");

  if (!ALLOWED_CATEGORIES.has(category) || (country && !isSupportedCountry(country))) {
    return NextResponse.json({ status: "invalid", data: [] }, { status: 400 });
  }

  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 48;

  try {
    const data = await dataPointRepository.findByCategory(category, country, limit);
    return NextResponse.json(
      {
        status: "ok",
        storage: dataPointRepositoryBackend,
        count: data.length,
        data,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable", data: [] },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
