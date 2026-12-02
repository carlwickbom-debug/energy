import { NextResponse } from "next/server";
import { OpenMeteoProvider } from "@/lib/providers/open-meteo";
import { dataPointRepository, dataPointRepositoryBackend } from "@/lib/storage/repository";

const locations = {
  Stockholm: { latitude: 59.3293, longitude: 18.0686, country: "Sweden" },
  Oslo: { latitude: 59.9139, longitude: 10.7522, country: "Norway" },
  Copenhagen: { latitude: 55.6761, longitude: 12.5683, country: "Denmark" },
  Helsinki: { latitude: 60.1699, longitude: 24.9384, country: "Finland" },
  Reykjavik: { latitude: 64.1466, longitude: -21.9426, country: "Iceland" },
  Tallinn: { latitude: 59.437, longitude: 24.7536, country: "Estonia" },
  Riga: { latitude: 56.9496, longitude: 24.1052, country: "Latvia" },
  Vilnius: { latitude: 54.6872, longitude: 25.2797, country: "Lithuania" },
} as const;

export async function GET(request: Request) {
  const location = new URL(request.url).searchParams.get("location") || "Stockholm";
  if (!(location in locations)) return NextResponse.json({ status: "invalid", data: [] }, { status: 400 });
  const selected = locations[location as keyof typeof locations];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const data = await new OpenMeteoProvider().getForecast(location, selected.latitude, selected.longitude, controller.signal, selected.country);
    let persisted = true;
    try { await dataPointRepository.insertMany(data); } catch { persisted = false; }
    return NextResponse.json({ status: "ok", dataStatus: "live", source: "Open-Meteo", attribution: "CC BY 4.0 — source attribution required", storage: persisted ? dataPointRepositoryBackend : "not-persisted", data }, { headers: { "Cache-Control": "public, max-age=3600, must-revalidate", "X-Data-Status": "live" } });
  } catch {
    return NextResponse.json({ status: "unavailable", dataStatus: "unavailable", data: [] }, { status: 503, headers: { "Cache-Control": "no-store", "X-Data-Status": "unavailable" } });
  } finally { clearTimeout(timeout); }
}
