import { NORDIC_ZONE_GEO } from "./incidents-analytics";
import { getZonePriceSourceMeta, SUPPORTED_MAP_ZONES } from "./zone-prices";

export type CorrelationStrengthTier =
  | "strong-positive"
  | "moderate-positive"
  | "neutral"
  | "inverse"
  | "unknown";

export interface CorrelationStrengthMeta {
  tier: CorrelationStrengthTier;
  label: string;
  shortLabel: string;
  description: string;
}

export interface AlignedPriceLoadPoint {
  timestamp: string;
  label: string;
  consumptionMw: number;
  priceEur: number;
  priceLowEur?: number;
  priceHighEur?: number;
  phase: "historical" | "predicted";
  priceMethod?: "actual" | "day-ahead" | "load-regression";
}

export interface LinearRegressionSummary {
  sampleCount: number;
  pearsonR: number | null;
  rSquared: number | null;
  slopeEurPerGw: number | null;
  interceptEur: number | null;
  rmseEur: number | null;
  avgPriceEur: number | null;
  avgConsumptionMw: number | null;
  minPriceEur: number | null;
  maxPriceEur: number | null;
  minConsumptionMw: number | null;
  maxConsumptionMw: number | null;
}

export interface LagCorrelationItem {
  lagSteps: number;
  label: string;
  pearsonR: number | null;
}

export interface ZoneTimeSliceMetric {
  zone: string;
  label: string;
  country: string;
  pearsonR: number | null;
  rSquared: number | null;
  slopeEurPerGw: number | null;
  avgPriceEur: number | null;
  avgConsumptionMw: number | null;
  sampleCount: number;
  tier: CorrelationStrengthMeta;
}

export interface CorrelationTimeSlice {
  id: string;
  index: number;
  label: string;
  windowLabel: string;
  timestamp: string;
  startTimestamp?: string;
  endTimestamp?: string;
  phase: "historical" | "current" | "predicted";
  zones: Record<string, ZoneTimeSliceMetric>;
}

export interface ZoneDemandAllocation {
  zone: string;
  country: string;
  ecCountryCode: "se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt" | "de" | "pl" | "gb";
  demandShare: number;
  loadSourceLabel: string;
}

export const ZONE_DEMAND_ALLOCATIONS: Record<string, ZoneDemandAllocation> = {
  SE1: { zone: "SE1", country: "Sweden", ecCountryCode: "se", demandShare: 0.08, loadSourceLabel: "Energy-Charts SE load (8% SE1 share)" },
  SE2: { zone: "SE2", country: "Sweden", ecCountryCode: "se", demandShare: 0.12, loadSourceLabel: "Energy-Charts SE load (12% SE2 share)" },
  SE3: { zone: "SE3", country: "Sweden", ecCountryCode: "se", demandShare: 0.60, loadSourceLabel: "Energy-Charts SE load (60% SE3 share)" },
  SE4: { zone: "SE4", country: "Sweden", ecCountryCode: "se", demandShare: 0.20, loadSourceLabel: "Energy-Charts SE load (20% SE4 share)" },
  NO1: { zone: "NO1", country: "Norway", ecCountryCode: "no", demandShare: 0.33, loadSourceLabel: "Energy-Charts NO load (33% NO1 share)" },
  NO2: { zone: "NO2", country: "Norway", ecCountryCode: "no", demandShare: 0.22, loadSourceLabel: "Energy-Charts NO load (22% NO2 share)" },
  NO3: { zone: "NO3", country: "Norway", ecCountryCode: "no", demandShare: 0.19, loadSourceLabel: "Energy-Charts NO load (19% NO3 share)" },
  NO4: { zone: "NO4", country: "Norway", ecCountryCode: "no", demandShare: 0.12, loadSourceLabel: "Energy-Charts NO load (12% NO4 share)" },
  NO5: { zone: "NO5", country: "Norway", ecCountryCode: "no", demandShare: 0.14, loadSourceLabel: "Energy-Charts NO load (14% NO5 share)" },
  DK1: { zone: "DK1", country: "Denmark", ecCountryCode: "dk", demandShare: 0.58, loadSourceLabel: "Energinet DK load (58% DK1 West share)" },
  DK2: { zone: "DK2", country: "Denmark", ecCountryCode: "dk", demandShare: 0.42, loadSourceLabel: "Energinet DK load (42% DK2 East share)" },
  FI: { zone: "FI", country: "Finland", ecCountryCode: "fi", demandShare: 1.0, loadSourceLabel: "Energy-Charts Finland total load" },
  EE: { zone: "EE", country: "Estonia", ecCountryCode: "ee", demandShare: 1.0, loadSourceLabel: "Energy-Charts Estonia total load" },
  LV: { zone: "LV", country: "Latvia", ecCountryCode: "lv", demandShare: 1.0, loadSourceLabel: "Energy-Charts Latvia total load" },
  LT: { zone: "LT", country: "Lithuania", ecCountryCode: "lt", demandShare: 1.0, loadSourceLabel: "Energy-Charts Lithuania total load" },
  DE: { zone: "DE", country: "Germany", ecCountryCode: "de", demandShare: 1.0, loadSourceLabel: "Energy-Charts Germany total load" },
  PL: { zone: "PL", country: "Poland", ecCountryCode: "pl", demandShare: 1.0, loadSourceLabel: "Energy-Charts Poland total load" },
  GB: { zone: "GB", country: "United Kingdom", ecCountryCode: "gb", demandShare: 1.0, loadSourceLabel: "Elexon BMRS GB national demand" },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function classifyCorrelationStrength(r: number | null | undefined): CorrelationStrengthMeta {
  if (typeof r !== "number" || !Number.isFinite(r)) {
    return {
      tier: "unknown",
      label: "Correlation unavailable",
      shortLabel: "N/A",
      description: "Insufficient overlapping price and consumption samples",
    };
  }
  if (r >= 0.6) {
    return {
      tier: "strong-positive",
      label: "Strong positive coupling",
      shortLabel: "Strong +",
      description: "Spot price climbs sharply alongside higher electricity consumption",
    };
  }
  if (r >= 0.25) {
    return {
      tier: "moderate-positive",
      label: "Moderate positive coupling",
      shortLabel: "Mod +",
      description: "Demand meaningfully lifts prices alongside border & wind drivers",
    };
  }
  if (r > -0.25) {
    return {
      tier: "neutral",
      label: "Decoupled / weak correlation",
      shortLabel: "Weak",
      description: "Price moves largely independently of local demand (wind/hydro/flows dominate)",
    };
  }
  return {
    tier: "inverse",
    label: "Inverse / negative coupling",
    shortLabel: "Inverse -",
    description: "Surplus wind or hydro output coincides with lower spot prices at high load",
  };
}

export function formatCorrelationR(r: number | null | undefined): string {
  if (typeof r !== "number" || !Number.isFinite(r)) return "—";
  const rounded = Math.abs(r) < 0.005 ? 0 : r;
  return `${rounded >= 0 ? "+" : ""}${rounded.toFixed(2)}`;
}

export function computeLinearCorrelation(
  pairs: ReadonlyArray<{ consumptionMw: number; priceEur: number }>,
): LinearRegressionSummary {
  const valid = pairs.filter(
    (p) =>
      Number.isFinite(p.consumptionMw) &&
      Number.isFinite(p.priceEur) &&
      p.consumptionMw > 0,
  );
  const n = valid.length;
  if (n === 0) {
    return {
      sampleCount: 0,
      pearsonR: null,
      rSquared: null,
      slopeEurPerGw: null,
      interceptEur: null,
      rmseEur: null,
      avgPriceEur: null,
      avgConsumptionMw: null,
      minPriceEur: null,
      maxPriceEur: null,
      minConsumptionMw: null,
      maxConsumptionMw: null,
    };
  }

  let sumX = 0;
  let sumY = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of valid) {
    const xGw = pt.consumptionMw / 1000;
    const y = pt.priceEur;
    sumX += xGw;
    sumY += y;
    minX = Math.min(minX, pt.consumptionMw);
    maxX = Math.max(maxX, pt.consumptionMw);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  const meanX = sumX / n;
  const meanY = sumY / n;

  if (n < 2) {
    return {
      sampleCount: n,
      pearsonR: null,
      rSquared: null,
      slopeEurPerGw: null,
      interceptEur: null,
      rmseEur: null,
      avgPriceEur: round2(meanY),
      avgConsumptionMw: Math.round(meanX * 1000),
      minPriceEur: round2(minY),
      maxPriceEur: round2(maxY),
      minConsumptionMw: Math.round(minX),
      maxConsumptionMw: Math.round(maxX),
    };
  }

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const pt of valid) {
    const dx = pt.consumptionMw / 1000 - meanX;
    const dy = pt.priceEur - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx <= 1e-9) {
    return {
      sampleCount: n,
      pearsonR: null,
      rSquared: null,
      slopeEurPerGw: null,
      interceptEur: round2(meanY),
      rmseEur: round2(Math.sqrt(syy / n)),
      avgPriceEur: round2(meanY),
      avgConsumptionMw: Math.round(meanX * 1000),
      minPriceEur: round2(minY),
      maxPriceEur: round2(maxY),
      minConsumptionMw: Math.round(minX),
      maxConsumptionMw: Math.round(maxX),
    };
  }

  const slopeEurPerGw = sxy / sxx;
  const interceptEur = meanY - slopeEurPerGw * meanX;
  const rawR = syy <= 1e-9 ? 0 : sxy / Math.sqrt(sxx * syy);
  const pearsonR = Math.max(-1, Math.min(1, round3(rawR)));
  const rSquared = round3(pearsonR * pearsonR);

  let sqErr = 0;
  for (const pt of valid) {
    const pred = interceptEur + slopeEurPerGw * (pt.consumptionMw / 1000);
    const err = pt.priceEur - pred;
    sqErr += err * err;
  }
  const rmseEur = round2(Math.sqrt(sqErr / n));

  return {
    sampleCount: n,
    pearsonR,
    rSquared,
    slopeEurPerGw: round2(slopeEurPerGw),
    interceptEur: round2(interceptEur),
    rmseEur,
    avgPriceEur: round2(meanY),
    avgConsumptionMw: Math.round(meanX * 1000),
    minPriceEur: round2(minY),
    maxPriceEur: round2(maxY),
    minConsumptionMw: Math.round(minX),
    maxConsumptionMw: Math.round(maxX),
  };
}

function toBucketKey(timestamp: string, resolution: "hourly" | "daily"): string | null {
  const ms = Date.parse(timestamp);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  if (resolution === "daily") return `${y}-${m}-${day}`;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  return `${y}-${m}-${day}T${hh}:00:00.000Z`;
}

function formatBucketDisplay(bucketKey: string, resolution: "hourly" | "daily", spanDays: number): string {
  if (resolution === "daily") {
    return bucketKey.slice(5, 10);
  }
  const hhmm = bucketKey.slice(11, 16);
  return spanDays > 2 ? `${bucketKey.slice(5, 10)} ${hhmm}` : hhmm;
}

export function alignPriceAndConsumptionSeries(
  pricePoints: ReadonlyArray<{ timestamp: string; value: number }>,
  consumptionPoints: ReadonlyArray<{ timestamp: string; value: number }>,
  opts: {
    resolution: "hourly" | "daily";
    nowMs?: number;
    spanDays?: number;
  },
): {
  historical: AlignedPriceLoadPoint[];
  futurePublishedPrices: Array<{ timestamp: string; label: string; priceEur: number }>;
} {
  const nowMs = opts.nowMs ?? Date.now();
  const spanDays = opts.spanDays ?? 1;
  const minMs = nowMs - Math.max(1, spanDays) * 86_400_000 - 3_600_000;

  const priceBuckets = new Map<string, { sum: number; count: number }>();
  for (const pt of pricePoints) {
    if (!Number.isFinite(pt.value)) continue;
    const key = toBucketKey(pt.timestamp, opts.resolution);
    if (!key) continue;
    const entry = priceBuckets.get(key);
    if (entry) {
      entry.sum += pt.value;
      entry.count += 1;
    } else {
      priceBuckets.set(key, { sum: pt.value, count: 1 });
    }
  }

  const loadBuckets = new Map<string, { sum: number; count: number }>();
  for (const pt of consumptionPoints) {
    if (!Number.isFinite(pt.value) || pt.value <= 0) continue;
    const key = toBucketKey(pt.timestamp, opts.resolution);
    if (!key) continue;
    const entry = loadBuckets.get(key);
    if (entry) {
      entry.sum += pt.value;
      entry.count += 1;
    } else {
      loadBuckets.set(key, { sum: pt.value, count: 1 });
    }
  }

  const historical: AlignedPriceLoadPoint[] = [];
  const futurePublishedPrices: Array<{ timestamp: string; label: string; priceEur: number }> = [];

  const sortedPriceKeys = Array.from(priceBuckets.keys()).sort();
  for (const key of sortedPriceKeys) {
    const pBucket = priceBuckets.get(key)!;
    const avgPrice = round2(pBucket.sum / pBucket.count);
    const lBucket = loadBuckets.get(key);
    const tsIso = opts.resolution === "daily" ? `${key}T12:00:00.000Z` : key;
    const ms = Date.parse(tsIso);
    if (ms < minMs) continue;

    if (lBucket && ms <= nowMs + 3_600_000) {
      historical.push({
        timestamp: tsIso,
        label: formatBucketDisplay(key, opts.resolution, spanDays),
        consumptionMw: Math.round(lBucket.sum / lBucket.count),
        priceEur: avgPrice,
        phase: "historical",
        priceMethod: "actual",
      });
    } else if (ms > nowMs) {
      futurePublishedPrices.push({
        timestamp: tsIso,
        label: formatBucketDisplay(key, opts.resolution, spanDays),
        priceEur: avgPrice,
      });
    }
  }

  return { historical, futurePublishedPrices };
}

export function buildPredictedCorrelationTrajectory(
  historical: ReadonlyArray<AlignedPriceLoadPoint>,
  futurePublishedPrices: ReadonlyArray<{ timestamp: string; label: string; priceEur: number }>,
  opts: {
    resolution: "hourly" | "daily";
    stepsAhead: number;
    spanDays?: number;
  },
): {
  predicted: AlignedPriceLoadPoint[];
  regression: LinearRegressionSummary;
} {
  const regression = computeLinearCorrelation(historical);
  if (historical.length === 0 || opts.stepsAhead <= 0) {
    return { predicted: [], regression };
  }

  const stepMs = opts.resolution === "daily" ? 86_400_000 : 3_600_000;
  const lastHist = historical[historical.length - 1];
  const lastMs = Date.parse(lastHist.timestamp);
  const spanDays = opts.spanDays ?? 1;

  // Compute diurnal consumption pattern by UTC hour (or day-of-week for daily)
  const bucketAvgLoad = new Map<number, { sum: number; count: number }>();
  const bucketAvgPrice = new Map<number, { sum: number; count: number }>();
  let totalLoad = 0;
  for (const pt of historical) {
    const d = new Date(pt.timestamp);
    const slot = opts.resolution === "daily" ? d.getUTCDay() : d.getUTCHours();
    const l = bucketAvgLoad.get(slot);
    if (l) {
      l.sum += pt.consumptionMw;
      l.count += 1;
    } else {
      bucketAvgLoad.set(slot, { sum: pt.consumptionMw, count: 1 });
    }
    const p = bucketAvgPrice.get(slot);
    if (p) {
      p.sum += pt.priceEur;
      p.count += 1;
    } else {
      bucketAvgPrice.set(slot, { sum: pt.priceEur, count: 1 });
    }
    totalLoad += pt.consumptionMw;
  }

  const overallMeanLoad = totalLoad / historical.length;
  const recentAnchorLoad =
    historical.slice(-Math.min(3, historical.length)).reduce((s, p) => s + p.consumptionMw, 0) /
    Math.min(3, historical.length);
  const lastSlot = opts.resolution === "daily" ? new Date(lastMs).getUTCDay() : new Date(lastMs).getUTCHours();
  const lastSlotAvg = bucketAvgLoad.get(lastSlot);
  const lastBaseline = lastSlotAvg ? lastSlotAvg.sum / lastSlotAvg.count : overallMeanLoad;
  const loadLevelAnomaly = recentAnchorLoad - lastBaseline;

  const publishedMap = new Map<string, number>();
  for (const fp of futurePublishedPrices) {
    const k = toBucketKey(fp.timestamp, opts.resolution);
    if (k) publishedMap.set(k, fp.priceEur);
  }

  const slope = regression.slopeEurPerGw ?? 0;
  const intercept = regression.interceptEur ?? lastHist.priceEur;
  const rmse = Math.max(2, regression.rmseEur ?? Math.abs(lastHist.priceEur * 0.12));

  const predicted: AlignedPriceLoadPoint[] = [];
  for (let i = 1; i <= opts.stepsAhead; i += 1) {
    const targetMs = lastMs + i * stepMs;
    const targetIso = new Date(targetMs).toISOString();
    const bucketKey = toBucketKey(targetIso, opts.resolution) ?? targetIso.slice(0, 10);
    const d = new Date(targetMs);
    const slot = opts.resolution === "daily" ? d.getUTCDay() : d.getUTCHours();

    const slotStat = bucketAvgLoad.get(slot);
    const periodicLoad = slotStat
      ? slotStat.sum / slotStat.count
      : overallMeanLoad * (1 + 0.08 * Math.sin(((slot - 7) / 24) * Math.PI * 2));

    // Exponentially decay current demand anomaly toward the observed periodic profile
    const persistence = Math.exp(-i / (opts.resolution === "daily" ? 3.5 : 8));
    const consumptionMw = Math.max(10, Math.round(periodicLoad + loadLevelAnomaly * persistence));

    const publishedPrice = publishedMap.get(bucketKey);
    const regressionPrice = intercept + slope * (consumptionMw / 1000);
    const slotPriceStat = bucketAvgPrice.get(slot);
    const blendedModelPrice =
      slotPriceStat && regression.pearsonR !== null && Math.abs(regression.pearsonR) < 0.35
        ? 0.55 * (slotPriceStat.sum / slotPriceStat.count) + 0.45 * regressionPrice
        : regressionPrice;

    const priceEur = round2(
      typeof publishedPrice === "number" ? publishedPrice : blendedModelPrice,
    );
    const horizonSpread = typeof publishedPrice === "number" ? rmse * 0.35 : rmse * (0.65 + (i / opts.stepsAhead) * 0.55);

    predicted.push({
      timestamp: opts.resolution === "daily" ? `${bucketKey}T12:00:00.000Z` : bucketKey,
      label: formatBucketDisplay(bucketKey, opts.resolution, spanDays),
      consumptionMw,
      priceEur,
      priceLowEur: round2(priceEur - horizonSpread),
      priceHighEur: round2(priceEur + horizonSpread),
      phase: "predicted",
      priceMethod: typeof publishedPrice === "number" ? "day-ahead" : "load-regression",
    });
  }

  return { predicted, regression };
}

export function computeLagCorrelations(
  historical: ReadonlyArray<AlignedPriceLoadPoint>,
): LagCorrelationItem[] {
  const lags = [-2, -1, 0, 1, 2];
  return lags.map((lag) => {
    const pairs: Array<{ consumptionMw: number; priceEur: number }> = [];
    for (let i = 0; i < historical.length; i += 1) {
      const priceIdx = i + lag;
      if (priceIdx >= 0 && priceIdx < historical.length) {
        pairs.push({
          consumptionMw: historical[i].consumptionMw,
          priceEur: historical[priceIdx].priceEur,
        });
      }
    }
    const stats = computeLinearCorrelation(pairs);
    const label =
      lag === 0
        ? "Same step (0)"
        : lag > 0
          ? `Price lags +${lag}`
          : `Price leads ${lag}`;
    return {
      lagSteps: lag,
      label,
      pearsonR: stats.pearsonR,
    };
  });
}

function summarizeZoneSlice(
  zone: string,
  slicePoints: ReadonlyArray<AlignedPriceLoadPoint>,
): ZoneTimeSliceMetric {
  const geo = NORDIC_ZONE_GEO[zone];
  const stats = computeLinearCorrelation(slicePoints);
  return {
    zone,
    label: geo?.label ?? zone,
    country: geo?.country ?? ZONE_DEMAND_ALLOCATIONS[zone]?.country ?? zone,
    pearsonR: stats.pearsonR,
    rSquared: stats.rSquared,
    slopeEurPerGw: stats.slopeEurPerGw,
    avgPriceEur: stats.avgPriceEur,
    avgConsumptionMw: stats.avgConsumptionMw,
    sampleCount: stats.sampleCount,
    tier: classifyCorrelationStrength(stats.pearsonR),
  };
}

export function buildCorrelationTimeScale(
  zoneSeriesMap: Record<
    string,
    { historical: AlignedPriceLoadPoint[]; predicted: AlignedPriceLoadPoint[] }
  >,
  opts: {
    referenceZone: string;
    resolution: "hourly" | "daily";
  },
): CorrelationTimeSlice[] {
  const ref = zoneSeriesMap[opts.referenceZone];
  const refHist = ref?.historical ?? [];
  const refPred = ref?.predicted ?? [];
  if (refHist.length === 0) return [];

  const histLen = refHist.length;
  const predLen = refPred.length;

  const sliceSpecs: Array<{
    id: string;
    label: string;
    windowLabel: string;
    timestamp: string;
    startTimestamp: string;
    endTimestamp: string;
    phase: "historical" | "current" | "predicted";
    startFraction: number;
    endFraction: number;
    isPredictedSlice?: boolean;
    predProgress?: number;
  }> = [];

  const histCheckpoints = Math.min(5, Math.max(2, Math.floor(histLen / 3)));
  const minWindowFrac = Math.max(0.24, Math.min(0.42, 6 / Math.max(6, histLen)));

  for (let i = 0; i < histCheckpoints; i += 1) {
    if (i === histCheckpoints - 1) {
      const first = refHist[0];
      const last = refHist[histLen - 1];
      sliceSpecs.push({
        id: "now",
        label: "Now",
        windowLabel: `Current trailing window (${histLen} pts)`,
        timestamp: last.timestamp,
        startTimestamp: first.timestamp,
        endTimestamp: last.timestamp,
        phase: "current",
        startFraction: 0,
        endFraction: 1,
      });
    } else {
      const progress = histCheckpoints > 2 ? i / (histCheckpoints - 2) : 0;
      const endFrac = Math.min(0.92, minWindowFrac + (0.9 - minWindowFrac) * progress);
      const startFrac = Math.max(0, endFrac - minWindowFrac);
      const endIdx = Math.min(histLen - 1, Math.max(1, Math.round(endFrac * (histLen - 1))));
      const startIdx = Math.min(endIdx - 1, Math.max(0, Math.round(startFrac * (histLen - 1))));
      const pt = refHist[endIdx];
      sliceSpecs.push({
        id: `hist-${i}`,
        label: pt.label,
        windowLabel: `${refHist[startIdx].label} → ${pt.label} (Historical)`,
        timestamp: pt.timestamp,
        startTimestamp: refHist[startIdx].timestamp,
        endTimestamp: pt.timestamp,
        phase: "historical",
        startFraction: startFrac,
        endFraction: endFrac,
      });
    }
  }

  if (predLen >= 2) {
    const predCheckpoints = Math.min(4, Math.max(2, Math.floor(predLen / 3)));
    for (let p = 1; p <= predCheckpoints; p += 1) {
      const frac = p / predCheckpoints;
      const predEndIdx = Math.min(predLen - 1, Math.max(0, Math.round(frac * (predLen - 1))));
      const predPt = refPred[predEndIdx];
      const histKeep = Math.max(4, Math.round(histLen * (1 - frac * 0.45)));
      const anchorPt = refHist[Math.max(0, histLen - histKeep)];
      const offsetLabel =
        opts.resolution === "daily" ? `+${predEndIdx + 1}d` : `+${predEndIdx + 1}h`;
      sliceSpecs.push({
        id: `pred-${p}`,
        label: offsetLabel,
        windowLabel: `Forecast horizon through ${predPt.label} (${offsetLabel})`,
        timestamp: predPt.timestamp,
        startTimestamp: anchorPt.timestamp,
        endTimestamp: predPt.timestamp,
        phase: "predicted",
        startFraction: 0,
        endFraction: 1,
        isPredictedSlice: true,
        predProgress: frac,
      });
    }
  }

  return sliceSpecs.map((spec, index) => {
    const zones: Record<string, ZoneTimeSliceMetric> = {};
    for (const zone of SUPPORTED_MAP_ZONES) {
      const entry = zoneSeriesMap[zone];
      if (!entry || entry.historical.length === 0) {
        zones[zone] = summarizeZoneSlice(zone, []);
        continue;
      }
      const h = entry.historical;
      const p = entry.predicted;
      let subset: AlignedPriceLoadPoint[];
      if (spec.isPredictedSlice && p.length > 0) {
        const predTake = Math.max(1, Math.round((spec.predProgress ?? 1) * p.length));
        const histKeep = Math.max(4, Math.round(h.length * (1 - (spec.predProgress ?? 1) * 0.45)));
        subset = [...h.slice(-histKeep), ...p.slice(0, predTake)];
      } else if (spec.phase === "current") {
        subset = h;
      } else {
        const sIdx = Math.max(0, Math.min(h.length - 2, Math.floor(spec.startFraction * h.length)));
        const eIdx = Math.max(sIdx + 2, Math.min(h.length, Math.ceil(spec.endFraction * h.length)));
        subset = h.slice(sIdx, eIdx);
      }
      zones[zone] = summarizeZoneSlice(zone, subset);
    }

    return {
      id: spec.id,
      index,
      label: spec.label,
      windowLabel: spec.windowLabel,
      timestamp: spec.timestamp,
      startTimestamp: spec.startTimestamp,
      endTimestamp: spec.endTimestamp,
      phase: spec.phase,
      zones,
    };
  });
}

export function getZoneCorrelationMeta(zone: string) {
  const geo = NORDIC_ZONE_GEO[zone];
  const priceSrc = getZonePriceSourceMeta(zone);
  const alloc = ZONE_DEMAND_ALLOCATIONS[zone];
  return {
    zone,
    label: geo?.label ?? zone,
    country: geo?.country ?? alloc?.country ?? zone,
    priceProvider: priceSrc.provider,
    loadProvider: alloc?.loadSourceLabel ?? "Regional TSO load series",
  };
}
