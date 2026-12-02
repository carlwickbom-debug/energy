import { NextResponse } from "next/server";
import {
  ENTSOE_COUNTRY_EIC,
  EntsoeAuthError,
  EntsoeProvider,
  type EntsoeDataset,
} from "@/lib/providers/entsoe";
import { dataPointRepository, dataPointRepositoryBackend } from "@/lib/storage/repository";

const ALLOWED_DATASETS = new Set<EntsoeDataset>(["generation", "load", "prices", "flows"]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawCountry = url.searchParams.get("country") || "Sweden";
  const country = rawCountry === "Nordic & Baltic" ? "Sweden" : rawCountry;
  const dataset = (url.searchParams.get("dataset") || "generation") as EntsoeDataset;

  if (!(country in ENTSOE_COUNTRY_EIC) || !ALLOWED_DATASETS.has(dataset)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable", data: [] }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const provider = new EntsoeProvider();
    if (!provider.enabled) {
      return NextResponse.json(
        {
          status: "unavailable",
          dataStatus: "unavailable",
          reason: "ENTSO-E security token is not configured",
          data: [],
        },
        { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
      );
    }

    const data = await provider.fetchDataset(dataset, country, new Date(), controller.signal);
    let persisted = true;
    try {
      await dataPointRepository.insertMany(data);
    } catch {
      persisted = false;
    }

    return NextResponse.json(
      {
        status: "ok",
        dataStatus: "live",
        source: "ENTSO-E Transparency Platform",
        sourceUrl: "https://transparency.entsoe.eu/",
        storage: persisted ? dataPointRepositoryBackend : "not-persisted",
        data,
      },
      { headers: { "Cache-Control": "public, max-age=300, must-revalidate", "X-Data-Status": "live" } },
    );
  } catch (error) {
    const isAuth = error instanceof EntsoeAuthError;
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        reason: isAuth ? "ENTSO-E authentication failed (401)" : "ENTSO-E Transparency Platform is unavailable",
        data: [],
      },
      { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } },
    );
  } finally {
    clearTimeout(timeout);
  }
}
