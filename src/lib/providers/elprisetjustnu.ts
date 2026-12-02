import type { NormalizedPoint } from "./types";

const SWEDISH_ZONES = new Set(["SE1", "SE2", "SE3", "SE4"]);

interface ElprisetRow {
  SEK_per_kWh: number;
  EUR_per_kWh: number;
  EXR: number;
  time_start: string;
  time_end: string;
}

export type FetchImplementation = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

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

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        signal,
        headers: { Accept: "application/json" },
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw new Error("Elprisetjustnu request failed");
    }

    if (!response.ok) throw new Error(`Elprisetjustnu returned ${response.status}`);

    const text = await response.text();
    if (text.length > 2_000_000) throw new Error("Elprisetjustnu response too large");

    let rows: unknown;
    try {
      rows = JSON.parse(text);
    } catch {
      throw new Error("Invalid Elprisetjustnu response");
    }

    if (!Array.isArray(rows) || rows.length === 0) throw new Error("Invalid Elprisetjustnu response");

    const retrievedAt = new Date().toISOString();
    return rows.map((candidate) => {
      const row = candidate as Partial<ElprisetRow>;
      if (
        typeof row.EUR_per_kWh !== "number" || !Number.isFinite(row.EUR_per_kWh) ||
        typeof row.SEK_per_kWh !== "number" || !Number.isFinite(row.SEK_per_kWh) ||
        typeof row.time_start !== "string" || typeof row.time_end !== "string" ||
        Number.isNaN(Date.parse(row.time_start)) || Number.isNaN(Date.parse(row.time_end))
      ) throw new Error("Invalid Elprisetjustnu response");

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
