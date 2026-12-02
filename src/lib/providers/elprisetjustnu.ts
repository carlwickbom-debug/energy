import { assertAllowedHttpsUrl, fetchWithGuards, type FetchImplementation } from "./http-guard";
import type { NormalizedPoint } from "./types";

const SWEDISH_ZONES = new Set(["SE1", "SE2", "SE3", "SE4"]);
const MAX_ROWS = 500;
const MAX_BYTES = 2_000_000;

interface ElprisetRow {
  SEK_per_kWh: number;
  EUR_per_kWh: number;
  EXR: number;
  time_start: string;
  time_end: string;
}

export type { FetchImplementation };

export class ElprisetjustnuProvider {
  constructor(private readonly fetchImpl: FetchImplementation = fetch) {}

  async getPrices(zone: string, date = new Date(), signal?: AbortSignal): Promise<NormalizedPoint[]> {
    if (!SWEDISH_ZONES.has(zone)) throw new Error("Unsupported bidding zone");

    const stockholmParts = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Stockholm",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) => stockholmParts.find((item) => item.type === type)?.value;
    const year = part("year");
    const month = part("month");
    const day = part("day");
    if (!year || !month || !day) throw new Error("Unable to determine Stockholm date");

    const url = `https://www.elprisetjustnu.se/api/v1/prices/${year}/${month}-${day}_${zone}.json`;
    assertAllowedHttpsUrl(url, "www.elprisetjustnu.se", "/api/v1/prices/");

    const text = await fetchWithGuards(this.fetchImpl, url, {
      providerLabel: "Elprisetjustnu",
      maxBytes: MAX_BYTES,
      timeoutMs: 8_000,
      signal,
    });

    let rows: unknown;
    try {
      rows = JSON.parse(text);
    } catch {
      throw new Error("Invalid Elprisetjustnu response");
    }

    if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS) {
      throw new Error("Invalid Elprisetjustnu response");
    }

    const retrievedAt = new Date().toISOString();
    const seenStarts = new Set<string>();

    return rows.map((candidate) => {
      if (!candidate || typeof candidate !== "object") {
        throw new Error("Invalid Elprisetjustnu response");
      }
      const row = candidate as Partial<ElprisetRow>;
      const startMs = typeof row.time_start === "string" ? Date.parse(row.time_start) : Number.NaN;
      const endMs = typeof row.time_end === "string" ? Date.parse(row.time_end) : Number.NaN;

      if (
        typeof row.EUR_per_kWh !== "number" ||
        !Number.isFinite(row.EUR_per_kWh) ||
        Math.abs(row.EUR_per_kWh) > 10 ||
        typeof row.SEK_per_kWh !== "number" ||
        !Number.isFinite(row.SEK_per_kWh) ||
        Math.abs(row.SEK_per_kWh) > 150 ||
        typeof row.EXR !== "number" ||
        !Number.isFinite(row.EXR) ||
        row.EXR <= 0 ||
        row.EXR > 1000 ||
        typeof row.time_start !== "string" ||
        typeof row.time_end !== "string" ||
        Number.isNaN(startMs) ||
        Number.isNaN(endMs) ||
        endMs <= startMs ||
        seenStarts.has(row.time_start)
      ) {
        throw new Error("Invalid Elprisetjustnu response");
      }

      seenStarts.add(row.time_start);

      return {
        timestamp: row.time_start,
        timeEnd: row.time_end,
        country: "Sweden",
        biddingZone: zone,
        category: "price",
        subcategory: "spot",
        value: Math.round(row.EUR_per_kWh * 1000 * 1000) / 1000,
        unit: "EUR/MWh" as const,
        status: "live" as const,
        source: "Elprisetjustnu.se",
        sourceUrl: url,
        retrievedAt,
        quality: "high" as const,
      } satisfies NormalizedPoint;
    });
  }
}
