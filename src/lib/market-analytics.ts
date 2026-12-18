import { NORDIC_ZONE_GEO } from "./incidents-analytics";
import { CORRIDOR_METADATA } from "./interconnectors";
import {
  classifyZonePriceTier,
  getZonePriceSourceMeta,
  SUPPORTED_MAP_ZONES,
  type ZonePriceTierMeta,
} from "./zone-prices";
import { formatIsoDate, formatIsoDateTime, formatIsoTime } from "./timestamp-format";

export type MarketRegionGroup =
  | "All"
  | "Sweden"
  | "Norway"
  | "Denmark"
  | "Finland & Baltics"
  | "Borders (DE · PL · GB)";

export interface MarketZoneDescriptor {
  zone: string;
  country: string;
  group: Exclude<MarketRegionGroup, "All">;
  label: string;
  cityHint: string;
  provider: string;
  market: string;
  sourceUrl: string;
}

export interface MarketSeriesPoint {
  timestamp: string;
  value: number;
}

export interface TimeBlockStat {
  id: string;
  label: string;
  hoursLabel: string;
  avgEur: number | null;
  minEur: number | null;
  maxEur: number | null;
  count: number;
}

export interface MarketPeriodMetrics {
  pointCount: number;
  current: number | null;
  average: number | null;
  minimum: number | null;
  maximum: number | null;
  spreadEur: number | null;
  stdDevEur: number | null;
  volatilityPct: number | null;
  peakAvgEur: number | null;
  offPeakAvgEur: number | null;
  peakOffPeakSpreadEur: number | null;
  peakOffPeakRatio: number | null;
  lowHoursCount: number;
  negativeHoursCount: number;
  highHoursCount: number;
  percentileRankPct: number | null;
  consumerCentsKwh: number | null;
  peakPoint: MarketSeriesPoint | null;
  troughPoint: MarketSeriesPoint | null;
  cheapestWindow3h: {
    startTime: string;
    endTime: string;
    avgEur: number;
  } | null;
  blocks: TimeBlockStat[];
}

export interface ZoneOverviewSummary {
  zone: string;
  country: string;
  group: Exclude<MarketRegionGroup, "All">;
  label: string;
  current: number | null;
  average: number | null;
  min: number | null;
  max: number | null;
  volatilityEur: number | null;
  pointCount: number;
  provider: string;
  sourceUrl: string;
  tier: ZonePriceTierMeta;
}

export interface ArbitrageOpportunity {
  corridorId: string;
  corridorName: string;
  fromZone: string;
  toZone: string;
  fromPriceEur: number;
  toPriceEur: number;
  absSpreadEur: number;
  cheaperZone: string;
  dearerZone: string;
  nominalCapacityMw: number;
  touchesActiveZone: boolean;
}

export interface RegionalOverviewAnalytics {
  pricedCount: number;
  regionalAverageEur: number | null;
  lowestZone: ZoneOverviewSummary | null;
  highestZone: ZoneOverviewSummary | null;
  regionalSpreadEur: number | null;
  seNorthSouthSpreadEur: number | null;
  activeZoneSummary: ZoneOverviewSummary | null;
  activeZoneRank: { position: number; total: number } | null;
  deltaVsRegionalAvgEur: number | null;
  rankedZones: ZoneOverviewSummary[];
  arbitragePairs: ArbitrageOpportunity[];
  connectedArbitragePairs: ArbitrageOpportunity[];
  topArbitrage: ArbitrageOpportunity | null;
}

export const MARKET_REGION_FILTERS: ReadonlyArray<{ id: MarketRegionGroup; label: string }> = [
  { id: "All", label: "All Zones" },
  { id: "Sweden", label: "Sweden (SE1–4)" },
  { id: "Norway", label: "Norway (NO1–5)" },
  { id: "Denmark", label: "Denmark (DK1–2)" },
  { id: "Finland & Baltics", label: "Finland & Baltics" },
  { id: "Borders (DE · PL · GB)", label: "DE · PL · GB" },
];

export function resolveMarketZoneGroup(zone: string): Exclude<MarketRegionGroup, "All"> {
  if (zone.startsWith("SE")) return "Sweden";
  if (zone.startsWith("NO")) return "Norway";
  if (zone.startsWith("DK")) return "Denmark";
  if (zone === "FI" || zone === "EE" || zone === "LV" || zone === "LT") return "Finland & Baltics";
  return "Borders (DE · PL · GB)";
}

export function resolveZoneSourceUrl(zone: string): string {
  if (zone.startsWith("SE")) return "https://www.elprisetjustnu.se/elpris-api";
  if (zone.startsWith("NO")) return "https://www.hvakosterstrommen.no/strompris-api";
  if (zone === "GB") return "https://data.elexon.co.uk/";
  if (zone === "DK1" || zone === "DK2") return "https://api.energidataservice.dk/";
  return "https://api.energy-charts.info/";
}

export const MARKET_ZONE_CATALOG: MarketZoneDescriptor[] = SUPPORTED_MAP_ZONES.map((zone) => {
  const geo = NORDIC_ZONE_GEO[zone];
  const src = getZonePriceSourceMeta(zone);
  const fullLabel = geo?.label ?? zone;
  const cityMatch = /\(([^)]+)\)/.exec(fullLabel);
  return {
    zone,
    country: geo?.country ?? resolveMarketZoneGroup(zone),
    group: resolveMarketZoneGroup(zone),
    label: fullLabel,
    cityHint: cityMatch?.[1] ?? geo?.country ?? zone,
    provider: src.provider,
    market: src.market,
    sourceUrl: resolveZoneSourceUrl(zone),
  };
});

export function getMarketZoneDescriptor(zone: string): MarketZoneDescriptor {
  return (
    MARKET_ZONE_CATALOG.find((item) => item.zone === zone) ?? {
      zone,
      country: resolveMarketZoneGroup(zone),
      group: resolveMarketZoneGroup(zone),
      label: zone,
      cityHint: zone,
      provider: getZonePriceSourceMeta(zone).provider,
      market: getZonePriceSourceMeta(zone).market,
      sourceUrl: resolveZoneSourceUrl(zone),
    }
  );
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function extractHourFromTimestamp(ts: string): number {
  const match = /T(\d{2}):/.exec(ts);
  if (match) {
    const h = Number(match[1]);
    if (Number.isFinite(h) && h >= 0 && h <= 23) return h;
  }
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? 12 : d.getUTCHours();
}

export function computeMarketPeriodMetrics(
  points: MarketSeriesPoint[],
  resolution: "15m" | "1h" | "1d",
): MarketPeriodMetrics {
  const clean = points.filter((p) => Number.isFinite(p.value));
  if (clean.length === 0) {
    return {
      pointCount: 0,
      current: null,
      average: null,
      minimum: null,
      maximum: null,
      spreadEur: null,
      stdDevEur: null,
      volatilityPct: null,
      peakAvgEur: null,
      offPeakAvgEur: null,
      peakOffPeakSpreadEur: null,
      peakOffPeakRatio: null,
      lowHoursCount: 0,
      negativeHoursCount: 0,
      highHoursCount: 0,
      percentileRankPct: null,
      consumerCentsKwh: null,
      peakPoint: null,
      troughPoint: null,
      cheapestWindow3h: null,
      blocks: [],
    };
  }

  const values = clean.map((p) => p.value);
  const current = round2(values[values.length - 1]);
  const average = round2(values.reduce((s, v) => s + v, 0) / values.length);

  let peakPoint = clean[0];
  let troughPoint = clean[0];
  for (const pt of clean) {
    if (pt.value > peakPoint.value) peakPoint = pt;
    if (pt.value < troughPoint.value) troughPoint = pt;
  }

  const minimum = round2(troughPoint.value);
  const maximum = round2(peakPoint.value);
  const spreadEur = round2(maximum - minimum);
  const variance = values.reduce((sum, v) => sum + (v - average) ** 2, 0) / values.length;
  const stdDevEur = round2(Math.sqrt(variance));
  const volatilityPct =
    Math.abs(average) >= 1 ? Number(((stdDevEur / Math.abs(average)) * 100).toFixed(1)) : null;

  const belowOrEqualCount = values.filter((v) => v <= current).length;
  const percentileRankPct = Math.round((belowOrEqualCount / values.length) * 100);
  const consumerCentsKwh = round2(current / 10);

  // Aggregate hourly means so 15-min and 1-h produce comparable hour counts & 3-hour windows
  const byHour = new Map<string, { hour: number; label: string; firstTs: string; values: number[] }>();
  for (const pt of clean) {
    const hourKey = pt.timestamp.slice(0, 13);
    const hour = extractHourFromTimestamp(pt.timestamp);
    const label =
      resolution === "1d"
        ? formatIsoDate(pt.timestamp)
        : formatIsoDateTime(pt.timestamp, {
            includeSeconds: false,
            preserveOffsetWallTime: true,
          });
    const entry = byHour.get(hourKey);
    if (entry) {
      entry.values.push(pt.value);
    } else {
      byHour.set(hourKey, { hour, label, firstTs: pt.timestamp, values: [pt.value] });
    }
  }

  const hourlyBars = Array.from(byHour.values()).map((item) => ({
    hour: item.hour,
    label: item.label,
    firstTs: item.firstTs,
    value: round2(item.values.reduce((s, v) => s + v, 0) / item.values.length),
  }));

  const lowHoursCount = hourlyBars.filter((h) => h.value < 30).length;
  const negativeHoursCount = hourlyBars.filter((h) => h.value < 0).length;
  const highHoursCount = hourlyBars.filter((h) => h.value >= 100).length;

  const peakSlice = hourlyBars.filter((h) => h.hour >= 8 && h.hour < 20).map((h) => h.value);
  const offPeakSlice = hourlyBars.filter((h) => h.hour < 6).map((h) => h.value);
  const peakAvgEur =
    peakSlice.length > 0 ? round2(peakSlice.reduce((s, v) => s + v, 0) / peakSlice.length) : null;
  const offPeakAvgEur =
    offPeakSlice.length > 0
      ? round2(offPeakSlice.reduce((s, v) => s + v, 0) / offPeakSlice.length)
      : null;
  const peakOffPeakSpreadEur =
    peakAvgEur !== null && offPeakAvgEur !== null ? round2(peakAvgEur - offPeakAvgEur) : null;
  const peakOffPeakRatio =
    peakAvgEur !== null && offPeakAvgEur !== null && Math.abs(offPeakAvgEur) >= 0.5
      ? Number((peakAvgEur / offPeakAvgEur).toFixed(2))
      : null;

  let cheapestWindow3h: MarketPeriodMetrics["cheapestWindow3h"] = null;
  if (resolution !== "1d" && hourlyBars.length >= 3) {
    let bestAvg = Number.POSITIVE_INFINITY;
    let bestStartIdx = 0;
    for (let i = 0; i <= hourlyBars.length - 3; i += 1) {
      const avg = (hourlyBars[i].value + hourlyBars[i + 1].value + hourlyBars[i + 2].value) / 3;
      if (avg < bestAvg) {
        bestAvg = avg;
        bestStartIdx = i;
      }
    }
    const endHour = (hourlyBars[bestStartIdx + 2].hour + 1) % 24;
    const startTsFormatted = formatIsoDateTime(hourlyBars[bestStartIdx].firstTs, {
      includeSeconds: true,
      preserveOffsetWallTime: true,
    });
    const endClock = formatIsoTime(`${String(endHour).padStart(2, "0")}:00:00`, {
      includeSeconds: true,
      preserveOffsetWallTime: true,
      fallback: `${String(endHour).padStart(2, "0")}:00:00`,
    });
    cheapestWindow3h = {
      startTime: startTsFormatted !== "—" ? startTsFormatted : `${String(hourlyBars[bestStartIdx].hour).padStart(2, "0")}:00:00`,
      endTime: endClock === "—" ? `${String(endHour).padStart(2, "0")}:00:00` : endClock,
      avgEur: round2(bestAvg),
    };
  }

  const blockDefs: Array<{ id: string; label: string; hoursLabel: string; from: number; to: number }> = [
    { id: "night", label: "Overnight baseload", hoursLabel: "00:00–06:00", from: 0, to: 6 },
    { id: "morning", label: "Morning ramp", hoursLabel: "06:00–09:00", from: 6, to: 9 },
    { id: "day", label: "Solar / industrial day", hoursLabel: "09:00–17:00", from: 9, to: 17 },
    { id: "evening", label: "Evening peak", hoursLabel: "17:00–21:00", from: 17, to: 21 },
    { id: "late", label: "Late evening", hoursLabel: "21:00–24:00", from: 21, to: 24 },
  ];

  const blocks: TimeBlockStat[] =
    resolution === "1d"
      ? []
      : blockDefs.map((def) => {
          const vals = hourlyBars
            .filter((h) => h.hour >= def.from && h.hour < def.to)
            .map((h) => h.value);
          return {
            id: def.id,
            label: def.label,
            hoursLabel: def.hoursLabel,
            avgEur: vals.length > 0 ? round2(vals.reduce((s, v) => s + v, 0) / vals.length) : null,
            minEur: vals.length > 0 ? round2(Math.min(...vals)) : null,
            maxEur: vals.length > 0 ? round2(Math.max(...vals)) : null,
            count: vals.length,
          };
        });

  return {
    pointCount: clean.length,
    current,
    average,
    minimum,
    maximum,
    spreadEur,
    stdDevEur,
    volatilityPct,
    peakAvgEur,
    offPeakAvgEur,
    peakOffPeakSpreadEur,
    peakOffPeakRatio,
    lowHoursCount,
    negativeHoursCount,
    highHoursCount,
    percentileRankPct,
    consumerCentsKwh,
    peakPoint,
    troughPoint,
    cheapestWindow3h,
    blocks,
  };
}

export function buildZoneOverviewSummary(
  zone: string,
  points: MarketSeriesPoint[],
): ZoneOverviewSummary {
  const desc = getMarketZoneDescriptor(zone);
  const clean = points.filter((p) => Number.isFinite(p.value));
  if (clean.length === 0) {
    return {
      zone,
      country: desc.country,
      group: desc.group,
      label: desc.label,
      current: null,
      average: null,
      min: null,
      max: null,
      volatilityEur: null,
      pointCount: 0,
      provider: desc.provider,
      sourceUrl: desc.sourceUrl,
      tier: classifyZonePriceTier(null),
    };
  }
  const vals = clean.map((p) => p.value);
  const current = round2(vals[vals.length - 1]);
  const average = round2(vals.reduce((s, v) => s + v, 0) / vals.length);
  const min = round2(Math.min(...vals));
  const max = round2(Math.max(...vals));
  return {
    zone,
    country: desc.country,
    group: desc.group,
    label: desc.label,
    current,
    average,
    min,
    max,
    volatilityEur: round2(max - min),
    pointCount: vals.length,
    provider: desc.provider,
    sourceUrl: desc.sourceUrl,
    tier: classifyZonePriceTier(current),
  };
}

export function computeRegionalOverviewAnalytics(
  summaries: ZoneOverviewSummary[],
  activeZone: string,
): RegionalOverviewAnalytics {
  const rankedZones = summaries
    .filter((s) => typeof s.current === "number" && Number.isFinite(s.current))
    .sort((a, b) => (a.current ?? 0) - (b.current ?? 0));

  const pricedCount = rankedZones.length;
  const regionalAverageEur =
    pricedCount > 0
      ? round2(rankedZones.reduce((sum, s) => sum + (s.current ?? 0), 0) / pricedCount)
      : null;
  const lowestZone = rankedZones[0] ?? null;
  const highestZone = rankedZones[pricedCount - 1] ?? null;
  const regionalSpreadEur =
    lowestZone && highestZone && lowestZone.current !== null && highestZone.current !== null
      ? round2(highestZone.current - lowestZone.current)
      : null;

  const se1 = summaries.find((s) => s.zone === "SE1");
  const se4 = summaries.find((s) => s.zone === "SE4");
  const seNorthSouthSpreadEur =
    se1?.average !== null &&
    se1?.average !== undefined &&
    se4?.average !== null &&
    se4?.average !== undefined
      ? round2(se4.average - se1.average)
      : se1?.current !== null &&
          se1?.current !== undefined &&
          se4?.current !== null &&
          se4?.current !== undefined
        ? round2(se4.current - se1.current)
        : null;

  const activeZoneSummary = summaries.find((s) => s.zone === activeZone) ?? null;
  const rankIdx = rankedZones.findIndex((s) => s.zone === activeZone);
  const activeZoneRank = rankIdx >= 0 ? { position: rankIdx + 1, total: pricedCount } : null;
  const deltaVsRegionalAvgEur =
    activeZoneSummary?.current !== null &&
    activeZoneSummary?.current !== undefined &&
    regionalAverageEur !== null
      ? round2(activeZoneSummary.current - regionalAverageEur)
      : null;

  const byZone = new Map<string, number>();
  for (const s of rankedZones) {
    if (typeof s.current === "number") byZone.set(s.zone, s.current);
  }

  const arbitragePairs: ArbitrageOpportunity[] = CORRIDOR_METADATA.map((c) => {
    const fromPrice = byZone.get(c.fromZone);
    const toPrice = byZone.get(c.toZone);
    if (typeof fromPrice !== "number" || typeof toPrice !== "number") return null;
    const diff = round2(toPrice - fromPrice);
    const absSpreadEur = round2(Math.abs(diff));
    const cheaperZone = diff >= 0 ? c.fromZone : c.toZone;
    const dearerZone = diff >= 0 ? c.toZone : c.fromZone;
    return {
      corridorId: c.id,
      corridorName: c.corridorName,
      fromZone: c.fromZone,
      toZone: c.toZone,
      fromPriceEur: fromPrice,
      toPriceEur: toPrice,
      absSpreadEur,
      cheaperZone,
      dearerZone,
      nominalCapacityMw: c.nominalCapacityMw,
      touchesActiveZone: c.fromZone === activeZone || c.toZone === activeZone,
    };
  })
    .filter((item): item is ArbitrageOpportunity => item !== null)
    .sort((a, b) => b.absSpreadEur - a.absSpreadEur);

  const connectedArbitragePairs = arbitragePairs.filter((p) => p.touchesActiveZone);
  const topArbitrage = connectedArbitragePairs[0] ?? arbitragePairs[0] ?? null;

  return {
    pricedCount,
    regionalAverageEur,
    lowestZone,
    highestZone,
    regionalSpreadEur,
    seNorthSouthSpreadEur,
    activeZoneSummary,
    activeZoneRank,
    deltaVsRegionalAvgEur,
    rankedZones,
    arbitragePairs,
    connectedArbitragePairs,
    topArbitrage,
  };
}
