import { assertAllowedHttpsUrl, type FetchImplementation } from "./http-guard";
import type { NormalizedPoint } from "./types";

export const ENTSOE_COUNTRY_EIC: Record<string, string> = {
  Sweden: "10YSE-1--------K",
  Norway: "10YNO-0--------C",
  Denmark: "10Y1001A1001A65H",
  Finland: "10YFI-1--------U",
  Estonia: "10Y1001A1001A39I",
  Latvia: "10YLV-1001A00074",
  Lithuania: "10YLT-1001A0008Q",
};

export const ENTSOE_ZONE_EIC: Record<string, string> = {
  SE1: "10Y1001A1001A44P",
  SE2: "10Y1001A1001A45N",
  SE3: "10Y1001A1001A46L",
  SE4: "10Y1001A1001A47J",
};

const PSR_LABELS: Record<string, string> = {
  B01: "Biomass",
  B02: "Thermal",
  B03: "Thermal",
  B04: "Thermal",
  B05: "Thermal",
  B06: "Thermal",
  B07: "Thermal",
  B08: "Thermal",
  B09: "Geothermal",
  B10: "Hydro",
  B11: "Hydro",
  B12: "Hydro",
  B13: "Marine",
  B14: "Nuclear",
  B15: "Other renewable",
  B16: "Solar",
  B17: "Waste",
  B18: "Wind",
  B19: "Wind",
  B20: "Other",
};

export type EntsoeDataset = "generation" | "load" | "prices" | "flows";

const MAX_BYTES = 4_000_000;

function formatEntsoeTimestamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").slice(0, 12);
}

function parseResolutionMs(resolution: string): number {
  if (resolution === "PT15M") return 15 * 60_000;
  if (resolution === "PT30M") return 30 * 60_000;
  if (resolution === "PT60M" || resolution === "PT1H") return 60 * 60_000;
  return 60 * 60_000;
}

function extractTag(xml: string, tag: string): string | null {
  const escaped = tag.replace(/\./g, "\\.");
  const match = xml.match(new RegExp(`<${escaped}>([^<]+)</${escaped}>`));
  return match ? match[1].trim() : null;
}

function extractBlocks(xml: string, tag: string): string[] {
  const matches = xml.match(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, "g"));
  return matches ?? [];
}

export class EntsoeAuthError extends Error {
  constructor(message = "ENTSO-E authentication failed") {
    super(message);
    this.name = "EntsoeAuthError";
  }
}

export function parseEntsoeXml(
  xml: string,
  {
    country,
    dataset,
    biddingZone,
    retrievedAt = new Date().toISOString(),
  }: {
    country: string;
    dataset: EntsoeDataset;
    biddingZone?: string;
    retrievedAt?: string;
  },
): NormalizedPoint[] {
  if (xml.includes("<Acknowledgement_MarketDocument")) {
    const reasonText = extractTag(xml, "text") ?? "Request rejected";
    if (/auth/i.test(reasonText)) {
      throw new EntsoeAuthError("ENTSO-E authentication failed");
    }
    throw new Error(`ENTSO-E rejected request: ${reasonText}`);
  }

  const seriesBlocks = extractBlocks(xml, "TimeSeries");
  if (seriesBlocks.length === 0) {
    throw new Error("Invalid ENTSO-E XML response");
  }

  const points: NormalizedPoint[] = [];

  for (const series of seriesBlocks) {
    const psrType = extractTag(series, "psrType");
    const subcategory =
      dataset === "generation"
        ? (psrType ? PSR_LABELS[psrType] ?? "Other" : "Total")
        : dataset === "load"
          ? "total"
          : dataset === "prices"
            ? "spot"
            : "cross-border";

    const periods = extractBlocks(series, "Period");
    for (const period of periods) {
      const startIso = extractTag(period, "start");
      const resolution = extractTag(period, "resolution") ?? "PT60M";
      if (!startIso || Number.isNaN(Date.parse(startIso))) continue;

      const stepMs = parseResolutionMs(resolution);
      const baseMs = Date.parse(startIso);
      const pointBlocks = extractBlocks(period, "Point");

      for (const pointBlock of pointBlocks) {
        const positionStr = extractTag(pointBlock, "position");
        const valueStr =
          dataset === "prices"
            ? extractTag(pointBlock, "price.amount")
            : extractTag(pointBlock, "quantity");
        if (!positionStr || !valueStr) continue;

        const position = Number(positionStr);
        const value = Number(valueStr);
        if (!Number.isInteger(position) || position < 1 || !Number.isFinite(value)) continue;

        const pointStartMs = baseMs + (position - 1) * stepMs;
        const pointEndMs = pointStartMs + stepMs;

        points.push({
          timestamp: new Date(pointStartMs).toISOString(),
          timeEnd: new Date(pointEndMs).toISOString(),
          country,
          biddingZone,
          category: dataset === "prices" ? "price" : dataset === "load" ? "consumption" : dataset === "flows" ? "flow" : "generation",
          subcategory,
          value,
          unit: dataset === "prices" ? "EUR/MWh" : "MW",
          status: "live",
          source: "ENTSO-E Transparency Platform",
          sourceUrl: "https://transparency.entsoe.eu/",
          retrievedAt,
          quality: "high",
        });
      }
    }
  }

  if (points.length === 0) {
    throw new Error("Invalid ENTSO-E XML response");
  }
  return points;
}

export class EntsoeProvider {
  constructor(
    private readonly token: string | undefined = process.env.ENTSOE_SECURITY_TOKEN,
    private readonly fetchImpl: FetchImplementation = fetch,
  ) {}

  get enabled(): boolean {
    return Boolean(this.token?.trim());
  }

  async fetchDataset(
    dataset: EntsoeDataset,
    country: string,
    now = new Date(),
    signal?: AbortSignal,
  ): Promise<NormalizedPoint[]> {
    const cleanToken = this.token?.trim();
    if (!cleanToken) {
      throw new EntsoeAuthError("ENTSO-E token is not configured");
    }

    const domain = ENTSOE_COUNTRY_EIC[country] ?? ENTSOE_ZONE_EIC[country];
    if (!domain) {
      throw new Error("Unsupported ENTSO-E area");
    }

    const end = new Date(now.getTime() - 60 * 60_000);
    const start = new Date(end.getTime() - 24 * 60 * 60_000);
    const url = new URL("https://web-api.tp.entsoe.eu/api");
    url.searchParams.set("securityToken", cleanToken);
    url.searchParams.set("periodStart", formatEntsoeTimestamp(start));
    url.searchParams.set("periodEnd", formatEntsoeTimestamp(end));

    if (dataset === "generation") {
      url.searchParams.set("documentType", "A75");
      url.searchParams.set("processType", "A16");
      url.searchParams.set("in_Domain", domain);
    } else if (dataset === "load") {
      url.searchParams.set("documentType", "A65");
      url.searchParams.set("processType", "A16");
      url.searchParams.set("outBiddingZone_Domain", domain);
    } else if (dataset === "prices") {
      const priceDomain = country === "Sweden" ? ENTSOE_ZONE_EIC.SE3 : domain;
      url.searchParams.set("documentType", "A44");
      url.searchParams.set("in_Domain", priceDomain);
      url.searchParams.set("out_Domain", priceDomain);
    } else {
      url.searchParams.set("documentType", "A11");
      url.searchParams.set("in_Domain", ENTSOE_COUNTRY_EIC.Finland);
      url.searchParams.set("out_Domain", domain);
    }

    assertAllowedHttpsUrl(url.toString(), "web-api.tp.entsoe.eu", "/api");

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), 8_000);
    const combinedSignal =
      signal && typeof AbortSignal.any === "function"
        ? AbortSignal.any([signal, timeoutController.signal])
        : timeoutController.signal;

    try {
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          signal: combinedSignal,
          headers: { Accept: "application/xml, text/xml" },
          redirect: "error",
          cache: "no-store",
        });
      } catch {
        throw new Error("ENTSO-E request failed");
      }

      const text = await response.text();
      if (new TextEncoder().encode(text).byteLength > MAX_BYTES) {
        throw new Error("ENTSO-E response too large");
      }

      if (response.status === 401 || response.status === 403) {
        if (text.includes("<Acknowledgement_MarketDocument")) {
          return parseEntsoeXml(text, { country, dataset });
        }
        throw new EntsoeAuthError("ENTSO-E authentication failed");
      }

      if (!response.ok) {
        if (text.includes("<Acknowledgement_MarketDocument")) {
          return parseEntsoeXml(text, { country, dataset });
        }
        throw new Error(`ENTSO-E returned ${response.status}`);
      }

      return parseEntsoeXml(text, { country, dataset });
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
