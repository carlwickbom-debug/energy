import type { SystemIncident } from "@/lib/incidents";
import type {
  NveHydroSnapshot,
  StatnettFrequencySnapshot,
  StatnettOverviewSnapshot,
} from "@/lib/providers/nordic-live";
import {
  COUNTRY_TO_ZONES,
  FUEL_COST_BENCHMARKS,
  mapEcFuelCategory,
  matchIncidentToFuel,
} from "@/lib/generation-analytics";
import { formatIsoDate, formatIsoDateTime } from "@/lib/timestamp-format";

export type RiskLevel = "Low" | "Moderate" | "Elevated" | "High";
export type PricePressure = "Upward" | "Downward" | "Neutral";
export type SectorHealthStatus = "Healthy" | "Strained" | "Degraded" | "Low output";
export type BalanceStatus = "Surplus exporter" | "Balanced" | "Net deficit";

export const RISK_FUEL_ORDER = [
  "Hydro",
  "Wind",
  "Nuclear",
  "Thermal",
  "Biomass",
  "Solar",
  "Other",
] as const;

export const RISK_FUEL_COLORS: Record<string, string> = {
  Hydro: "#38bdf8",
  Wind: "#34d399",
  Nuclear: "#a78bfa",
  Thermal: "#f59e0b",
  Biomass: "#84cc16",
  Solar: "#fbbf24",
  Other: "#94a3b8",
};

const NORDIC_BALTIC_COUNTRIES = [
  "Sweden",
  "Norway",
  "Denmark",
  "Finland",
  "Estonia",
  "Latvia",
  "Lithuania",
] as const;

// Reference seasonal median fill % for Norwegian hydro reservoirs (NVE long-term reference curve, ~2000–2024 median)
const NVE_SEASONAL_MEDIAN_FILL_PCT: readonly number[] = [
  61, // Jan
  49, // Feb
  38, // Mar
  33, // Apr
  46, // May
  66, // Jun
  79, // Jul
  85, // Aug
  86, // Sep
  84, // Oct
  78, // Nov
  70, // Dec
];

export interface RiskEvaluationKpi {
  id: string;
  label: string;
  value: string;
  numericValue: number;
  unit: string;
  status: "good" | "watch" | "alert";
  benchmark: string;
  detail: string;
}

export interface RiskSectorMetric {
  fuel: string;
  color: string;
  activeMw: number;
  periodAvgMw: number;
  sharePct: number;
  installedMw: number | null;
  capacityFactorPct: number | null;
  forcedOutageMw: number;
  plannedOutageMw: number;
  totalOutageMw: number;
  availabilityPct: number | null;
  trendPct: number;
  outageCount: number;
  status: SectorHealthStatus;
  statusReason: string;
  topIncidentId?: string;
  topIncidentTitle?: string;
}

export interface CountryBalanceEntry {
  country: string;
  generationMw: number;
  consumptionMw: number;
  netBalanceMw: number;
  balancePctOfLoad: number;
  netExchangeMw: number;
  status: BalanceStatus;
  topFuel: string;
  forcedOutageMw: number;
  plannedOutageMw: number;
}

export interface BalanceCurvePoint {
  label: string;
  generationMw: number;
  loadMw: number;
  balanceMw: number;
}

export interface SourceMomentumEntry {
  fuel: string;
  color: string;
  activeMw: number;
  sharePct: number;
  trendPct: number;
  capacityFactorPct: number | null;
  forcedOutageMw: number;
  plannedOutageMw: number;
  availabilityPct: number | null;
  summary: string;
  topIncidentId?: string;
  topIncidentTitle?: string;
}

export interface OutageTimelineBucket {
  date: string;
  label: string;
  forcedMw: number;
  plannedMw: number;
  totalMw: number;
  incidentCount: number;
  plannedCount: number;
}

export interface OutageSummaryItem {
  id: string;
  title: string;
  country: string;
  area: string;
  fuel: string;
  category: string;
  severity: "S1" | "S2" | "S3";
  unavailabilityType: "Forced" | "Planned" | "Unknown";
  impactMw: number;
  startIso: string;
  expectedResolution: string;
  tso: string;
}

export interface SeasonalFactor {
  id: string;
  label: string;
  level: "Low" | "Moderate" | "Elevated" | "High";
  valueLabel: string;
  referenceLabel: string;
  detail: string;
  isLiveMetric: boolean;
}

export interface HorizonOutlookItem {
  horizon: "Immediate (0–24H)" | "Planned window (1–7D)" | "Seasonal (30–90D)";
  priceSignal: PricePressure;
  disruptionRisk: RiskLevel;
  headline: string;
  drivers: string[];
}

export interface SystemRiskPayload {
  status: "ok";
  dataStatus: "live";
  country: string;
  regionLabel: string;
  source: string;
  measuredAt: string;
  summary: {
    adequacyStatus: "Adequate" | "Tightening" | "Alert";
    pricePressure: PricePressure;
    priceScore: number;
    disruptionRisk: RiskLevel;
    disruptionScore: number;
    headline: string;
    verdict: string;
    keyDrivers: string[];
  };
  kpis: RiskEvaluationKpi[];
  balance: {
    generationMw: number;
    consumptionMw: number;
    netBalanceMw: number;
    balancePctOfLoad: number;
    selfSufficiencyPct: number;
    status: BalanceStatus;
    totalSurplusMw: number;
    totalDeficitMw: number;
    surplusCountries: number;
    deficitCountries: number;
    countries: CountryBalanceEntry[];
    series: BalanceCurvePoint[];
  };
  sectors: RiskSectorMetric[];
  momentum: {
    trending: SourceMomentumEntry[];
    failing: SourceMomentumEntry[];
  };
  outages: {
    forcedTotalMw: number;
    plannedTotalMw: number;
    unknownTotalMw: number;
    totalUnavailableMw: number;
    transmissionNoticeCount: number;
    forcedCount: number;
    plannedCount: number;
    peakOverlapDate: string;
    peakOverlapMw: number;
    timeline: OutageTimelineBucket[];
    byCountry: Array<{ country: string; forcedMw: number; plannedMw: number; count: number }>;
    currentIncidents: OutageSummaryItem[];
    plannedWorks: OutageSummaryItem[];
  };
  seasonal: {
    seasonName: string;
    monthLabel: string;
    summary: string;
    nveFillPct: number | null;
    nveSeasonalMedianPct: number;
    nveDeltaPct: number | null;
    nveStoredTwh: number | null;
    nveCapacityTwh: number | null;
    nveChangePct: number | null;
    nveLatestDate: string | null;
    windSpreadPct: number | null;
    factors: SeasonalFactor[];
  };
  outlook: {
    priceDrivers: Array<{ label: string; direction: PricePressure; impact: string }>;
    disruptionDrivers: Array<{ label: string; risk: RiskLevel; impact: string }>;
    horizons: HorizonOutlookItem[];
  };
  prices: {
    avgEurMwh: number | null;
    minEurMwh: number | null;
    maxEurMwh: number | null;
    spreadEurMwh: number | null;
    minZone: string | null;
    maxZone: string | null;
    zoneCount: number;
  };
}

export interface RiskAnalyticsInput {
  country: string;
  nowIso?: string;
  resolution?: "hourly" | "daily" | "monthly";
  overview: StatnettOverviewSnapshot | null;
  frequency: StatnettFrequencySnapshot | null;
  installedByFuel: Record<string, number>;
  incidents: SystemIncident[];
  nve: NveHydroSnapshot | null;
  windForecastSpread: { spreadPct: number; dayAheadMw: number; intradayMw: number } | null;
  zonePrices: Record<string, number>;
  powerSeries?: {
    timestamps: string[];
    byType: Record<string, number[]>;
    loadSeries: number[];
    scaleFactor?: number;
  } | null;
  source?: string;
}

function classifyBalanceStatus(balancePct: number): BalanceStatus {
  if (balancePct >= 2.5) return "Surplus exporter";
  if (balancePct <= -2.5) return "Net deficit";
  return "Balanced";
}

function getSeasonProfile(monthIndex: number) {
  // monthIndex: 0 = Jan .. 11 = Dec (Boreal Nordic & Baltic climate)
  if (monthIndex === 11 || monthIndex <= 1) {
    return {
      name: "Winter heating peak",
      heatingLevel: "High" as const,
      heatingDesc: "Peak space-heating & lighting load amplifies price elasticity to cold snaps.",
      solarLevel: "Low" as const,
      solarValue: "0–12% typical yield",
      solarDesc: "Short daylight hours and low sun angle minimize Nordic solar PV contribution.",
      hydroFreezeLevel: "Elevated" as const,
      hydroFreezeValue: "Seasonal drawdown",
      hydroFreezeDesc: "Sub-zero catchment inflows halt snowmelt; generation relies on stored reservoirs.",
      windRiskLevel: "Elevated" as const,
      windRiskValue: "Cold-calm sensitivity",
      windRiskDesc: "High-pressure Arctic ridges can pair peak demand with weak wind output (Dunkelflaute).",
    };
  }
  if (monthIndex >= 2 && monthIndex <= 4) {
    return {
      name: "Spring snowmelt transition",
      heatingLevel: "Moderate" as const,
      heatingDesc: "Moderating temperatures ease heating demand while late frosts can still trigger spikes.",
      solarLevel: "Moderate" as const,
      solarValue: "25–55% typical yield",
      solarDesc: "Lengthening daylight steadily lifts daytime solar offset across southern zones.",
      hydroFreezeLevel: "Moderate" as const,
      hydroFreezeValue: "Trough / early thaw",
      hydroFreezeDesc: "Reservoirs reach annual lows before snowmelt inflows replenish basins.",
      windRiskLevel: "Moderate" as const,
      windRiskValue: "Transition variability",
      windRiskDesc: "Seasonal frontal activity drives swings in Baltic and North Sea wind output.",
    };
  }
  if (monthIndex >= 5 && monthIndex <= 7) {
    return {
      name: "Summer low-load & maintenance",
      heatingLevel: "Low" as const,
      heatingDesc: "Lowest annual base load creates headroom, shifting focus to planned outages.",
      solarLevel: "High" as const,
      solarValue: "55–85% typical yield",
      solarDesc: "Long Nordic days maximize PV generation and suppress midday spot prices.",
      hydroFreezeLevel: "Low" as const,
      hydroFreezeValue: "Refill phase",
      hydroFreezeDesc: "Meltwater inflows rebuild Norwegian and Swedish reservoir buffers toward autumn peak.",
      windRiskLevel: "Moderate" as const,
      windRiskValue: "Lower seasonal wind",
      windRiskDesc: "Calmer summer synoptics reduce wind factor while nuclear & hydro refuel/service.",
    };
  }
  return {
    name: "Autumn demand ramp",
    heatingLevel: "Moderate" as const,
    heatingDesc: "Falling temperatures lift Nordic heating load and tighten evening ramp margins.",
    solarLevel: "Moderate" as const,
    solarValue: "15–35% typical yield",
    solarDesc: "Declining daylight reduces afternoon solar output ahead of winter peaks.",
    hydroFreezeLevel: "Low" as const,
    hydroFreezeValue: "Peak storage buffer",
    hydroFreezeDesc: "Reservoirs typically sit near annual highs heading into the winter heating season.",
    windRiskLevel: "Elevated" as const,
    windRiskValue: "Storm & ramping risk",
    windRiskDesc: "Autumn depressions raise storm cut-out and intraday forecast error exposure.",
  };
}

function classifyIncidentType(incident: SystemIncident): "Forced" | "Planned" | "Unknown" {
  if (incident.unavailabilityType === "Forced") return "Forced";
  if (incident.unavailabilityType === "Planned") return "Planned";
  const text = `${incident.title} ${incident.reason ?? ""} ${incident.detail}`.toLowerCase();
  if (/\b(planned|scheduled|maintenance|overhaul|inspection|outage plan)\b/.test(text)) {
    return "Planned";
  }
  if (/\b(forced|unplanned|failure|trip|fault|emergency|breakdown|curtailment|unscheduled)\b/.test(text)) {
    return "Forced";
  }
  return "Unknown";
}

function resolveIncidentPrimaryFuel(incident: SystemIncident): string {
  for (const fuel of ["Nuclear", "Hydro", "Wind", "Thermal", "Biomass", "Solar"]) {
    if (matchIncidentToFuel(incident, fuel)) return fuel;
  }
  if (/transmission|interconnector|line|cable|hvdc|corridor/i.test(`${incident.category} ${incident.title}`)) {
    return "Transmission";
  }
  return "Other";
}

function computeSeriesTrendPct(values: number[]): number {
  const valid = values.filter((v) => Number.isFinite(v) && v >= 0);
  if (valid.length < 4) return 0;
  const slice = Math.max(1, Math.floor(valid.length * 0.25));
  const early = valid.slice(0, slice).reduce((a, b) => a + b, 0) / slice;
  const late = valid.slice(-slice).reduce((a, b) => a + b, 0) / slice;
  if (early < 10) return late > 10 ? 100 : 0;
  return Number((((late - early) / early) * 100).toFixed(1));
}

function fmtBucketDate(iso: string, resolution: "hourly" | "daily" | "monthly"): string {
  if (resolution === "monthly") return formatIsoDate(iso).slice(0, 7);
  if (resolution === "daily") return formatIsoDate(iso);
  const dt = formatIsoDateTime(iso);
  return dt ? dt.slice(0, 16) : iso.slice(0, 16);
}

function parseStartMs(iso?: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function buildSystemRiskAnalysis(input: RiskAnalyticsInput): SystemRiskPayload {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const nowDate = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  const monthIdx = nowDate.getUTCMonth();
  const monthLabel = `${nowDate.getUTCFullYear()}-${String(monthIdx + 1).padStart(2, "0")}`;
  const isRegion = input.country === "Nordic & Baltic";
  const resolution = input.resolution ?? "hourly";

  const scopedSnapshot =
    input.overview?.countries[input.country] ?? input.overview?.countries["Nordic & Baltic"] ?? null;

  // 1) Scope incidents to selected region/country
  const scopedIncidents = input.incidents.filter(
    (inc) => isRegion || inc.country === input.country || inc.area.startsWith(input.country.slice(0, 2).toUpperCase()),
  );

  // Split Forced vs Planned vs Unknown
  const classifiedIncidents = scopedIncidents.map((inc) => ({
    inc,
    type: classifyIncidentType(inc),
    fuel: resolveIncidentPrimaryFuel(inc),
  }));

  const forcedRows = classifiedIncidents
    .filter((x) => x.type === "Forced")
    .sort((a, b) => b.inc.impactMw - a.inc.impactMw);
  const plannedRows = classifiedIncidents
    .filter((x) => x.type === "Planned")
    .sort((a, b) => b.inc.impactMw - a.inc.impactMw);
  const unknownRows = classifiedIncidents.filter((x) => x.type === "Unknown");

  const forcedTotalMw = Math.round(forcedRows.reduce((s, x) => s + x.inc.impactMw, 0));
  const plannedTotalMw = Math.round(plannedRows.reduce((s, x) => s + x.inc.impactMw, 0));
  const unknownTotalMw = Math.round(unknownRows.reduce((s, x) => s + x.inc.impactMw, 0));
  const totalUnavailableMw = forcedTotalMw + plannedTotalMw + unknownTotalMw;

  const transmissionNoticeCount = classifiedIncidents.filter(
    (x) =>
      x.fuel === "Transmission" ||
      /transmission|interconnector|line|corridor|congestion/i.test(`${x.inc.category} ${x.inc.title}`),
  ).length;

  // 2) Country-level surplus / deficit breakdown
  const countryList = isRegion ? [...NORDIC_BALTIC_COUNTRIES] : [input.country];
  const countryBalances: CountryBalanceEntry[] = [];
  for (const name of countryList) {
    const snap = input.overview?.countries[name];
    if (!snap || (snap.generationMw === 0 && snap.consumptionMw === 0)) continue;
    const netBalanceMw = Math.round(snap.generationMw - snap.consumptionMw);
    const balancePct =
      snap.consumptionMw > 0 ? Number(((netBalanceMw / snap.consumptionMw) * 100).toFixed(1)) : 0;
    let topFuel = "Other";
    let topMw = -1;
    for (const [k, v] of Object.entries(snap.mix ?? {})) {
      if (v > topMw) {
        topMw = v;
        topFuel = k;
      }
    }
    const cForced = Math.round(
      forcedRows.filter((x) => x.inc.country === name).reduce((s, x) => s + x.inc.impactMw, 0),
    );
    const cPlanned = Math.round(
      plannedRows.filter((x) => x.inc.country === name).reduce((s, x) => s + x.inc.impactMw, 0),
    );
    countryBalances.push({
      country: name,
      generationMw: Math.round(snap.generationMw),
      consumptionMw: Math.round(snap.consumptionMw),
      netBalanceMw,
      balancePctOfLoad: balancePct,
      netExchangeMw: Math.round(snap.netExchangeMw ?? netBalanceMw),
      status: classifyBalanceStatus(balancePct),
      topFuel,
      forcedOutageMw: cForced,
      plannedOutageMw: cPlanned,
    });
  }
  countryBalances.sort((a, b) => a.netBalanceMw - b.netBalanceMw);

  const generationMw = Math.round(scopedSnapshot?.generationMw ?? countryBalances.reduce((s, c) => s + c.generationMw, 0));
  const consumptionMw = Math.round(scopedSnapshot?.consumptionMw ?? countryBalances.reduce((s, c) => s + c.consumptionMw, 0));
  const netBalanceMw = generationMw - consumptionMw;
  const balancePctOfLoad = consumptionMw > 0 ? Number(((netBalanceMw / consumptionMw) * 100).toFixed(1)) : 0;
  const selfSufficiencyPct = consumptionMw > 0 ? Number(((generationMw / consumptionMw) * 100).toFixed(1)) : 100;
  const totalSurplusMw = countryBalances
    .filter((c) => c.netBalanceMw > 0)
    .reduce((s, c) => s + c.netBalanceMw, 0);
  const totalDeficitMw = Math.abs(
    countryBalances.filter((c) => c.netBalanceMw < 0).reduce((s, c) => s + c.netBalanceMw, 0),
  );
  const surplusCountries = countryBalances.filter((c) => c.netBalanceMw > 0).length;
  const deficitCountries = countryBalances.filter((c) => c.netBalanceMw < 0).length;

  // 3) Aggregate Energy-Charts time-series into our 7 fuel buckets + build balance curve
  const ecFuelSeries: Record<string, number[]> = {};
  const scaleFactor = input.powerSeries?.scaleFactor ?? 1;
  const tsList = input.powerSeries?.timestamps ?? [];
  const loadList = input.powerSeries?.loadSeries ?? [];
  if (input.powerSeries && tsList.length > 0) {
    for (const fuel of RISK_FUEL_ORDER) {
      ecFuelSeries[fuel] = new Array<number>(tsList.length).fill(0);
    }
    for (const [rawName, arr] of Object.entries(input.powerSeries.byType ?? {})) {
      if (/load|residual|cross border|import/i.test(rawName)) continue;
      const cat = mapEcFuelCategory(rawName);
      const target = ecFuelSeries[cat] ?? ecFuelSeries.Other;
      for (let i = 0; i < Math.min(tsList.length, arr.length); i += 1) {
        const v = Number(arr[i] ?? 0);
        if (Number.isFinite(v) && v > 0) {
          target[i] += v * scaleFactor;
        }
      }
    }
  }

  // Bucketed balance curve
  const balanceSeries: BalanceCurvePoint[] = [];
  if (tsList.length > 0 && loadList.length > 0) {
    const rawTotalGen: number[] = tsList.map((_, i) =>
      RISK_FUEL_ORDER.reduce((sum, f) => sum + (ecFuelSeries[f]?.[i] ?? 0), 0),
    );
    const buckets = new Map<string, { gen: number; load: number; count: number; sortKey: string }>();
    for (let i = 0; i < Math.min(tsList.length, loadList.length); i += 1) {
      const loadVal = Number(loadList[i] ?? 0) * scaleFactor;
      const genVal = rawTotalGen[i];
      if (!Number.isFinite(loadVal) || loadVal <= 0 || genVal <= 0) continue;
      const label = fmtBucketDate(tsList[i], resolution);
      const existing = buckets.get(label);
      if (existing) {
        existing.gen += genVal;
        existing.load += loadVal;
        existing.count += 1;
      } else {
        buckets.set(label, { gen: genVal, load: loadVal, count: 1, sortKey: tsList[i] });
      }
    }
    const sorted = Array.from(buckets.entries())
      .sort((a, b) => a[1].sortKey.localeCompare(b[1].sortKey))
      .slice(-48);
    for (const [label, b] of sorted) {
      const avgGen = Math.round(b.gen / b.count);
      const avgLoad = Math.round(b.load / b.count);
      balanceSeries.push({
        label,
        generationMw: avgGen,
        loadMw: avgLoad,
        balanceMw: avgGen - avgLoad,
      });
    }
  }

  // 4) Sector metrics across the 7 fuels
  const mixSource: Record<string, number> = (scopedSnapshot?.mix as Record<string, number> | undefined) ?? {};
  const mixSum: number = Object.values(mixSource).reduce<number>(
    (a, b) => a + (Number.isFinite(b) ? b : 0),
    0,
  );
  const sectorRows: RiskSectorMetric[] = [];
  for (const fuel of RISK_FUEL_ORDER) {
    const seriesVals = ecFuelSeries[fuel] ?? [];
    const nonZeroVals = seriesVals.filter((v) => v > 0);
    const seriesAvg = nonZeroVals.length > 0 ? nonZeroVals.reduce((a, b) => a + b, 0) / nonZeroVals.length : 0;
    const seriesLatest = nonZeroVals.length > 0 ? nonZeroVals[nonZeroVals.length - 1] : 0;
    const liveMixMw = mixSource[fuel] ?? 0;
    const activeMw = Math.round(liveMixMw > 0 ? liveMixMw : seriesLatest);
    const periodAvgMw = Math.round(seriesAvg > 0 ? seriesAvg : activeMw);
    const installedMw = input.installedByFuel[fuel] && input.installedByFuel[fuel] > 0 ? Math.round(input.installedByFuel[fuel]) : null;
    const trendPct = computeSeriesTrendPct(seriesVals);

    const fuelForcedInc = forcedRows.filter((x) => x.fuel === fuel);
    const fuelPlannedInc = plannedRows.filter((x) => x.fuel === fuel);
    const fuelForcedMw = Math.round(fuelForcedInc.reduce((s, x) => s + x.inc.impactMw, 0));
    const fuelPlannedMw = Math.round(fuelPlannedInc.reduce((s, x) => s + x.inc.impactMw, 0));
    const fuelTotalOutage = fuelForcedMw + fuelPlannedMw;

    const topMatch = fuelForcedInc[0] ?? fuelPlannedInc[0];
    const cfPct =
      installedMw && installedMw > 0
        ? Number(Math.min(100, (activeMw / installedMw) * 100).toFixed(1))
        : null;
    const availPct =
      installedMw && installedMw > 0
        ? Number(Math.max(0, Math.min(100, ((installedMw - fuelTotalOutage) / installedMw) * 100)).toFixed(1))
        : null;

    const forcedRatio = installedMw && installedMw > 0 ? (fuelForcedMw / installedMw) * 100 : 0;
    const unavailRatio = installedMw && installedMw > 0 ? (fuelTotalOutage / installedMw) * 100 : 0;

    let status: SectorHealthStatus = "Healthy";
    let statusReason = "Normal dispatch & availability";
    if (forcedRatio >= 4 || (fuelForcedMw >= 500 && trendPct <= -5)) {
      status = "Degraded";
      statusReason = `${fuelForcedMw.toLocaleString("en-US")} MW forced offline`;
    } else if (unavailRatio >= 9 || trendPct <= -8 || fuelForcedMw >= 250) {
      status = "Strained";
      statusReason =
        fuelTotalOutage > 0
          ? `${fuelTotalOutage.toLocaleString("en-US")} MW unavailable (${unavailRatio.toFixed(1)}%)`
          : `Output declining ${trendPct.toFixed(1)}% over window`;
    } else if (fuel === "Solar" && activeMw < 50 && (monthIdx === 11 || monthIdx <= 1)) {
      status = "Low output";
      statusReason = "Seasonal winter daylight trough";
    } else if (installedMw && cfPct !== null && cfPct < 10 && activeMw < 200) {
      status = "Low output";
      statusReason = "Minimal active dispatch in window";
    }

    const shareDenom = mixSum > 0 ? mixSum : generationMw || 1;
    const sharePct = Number(((activeMw / shareDenom) * 100).toFixed(1));

    if (activeMw === 0 && !installedMw && fuelTotalOutage === 0) continue;

    sectorRows.push({
      fuel,
      color: RISK_FUEL_COLORS[fuel] ?? "#94a3b8",
      activeMw,
      periodAvgMw,
      sharePct,
      installedMw,
      capacityFactorPct: cfPct,
      forcedOutageMw: fuelForcedMw,
      plannedOutageMw: fuelPlannedMw,
      totalOutageMw: fuelTotalOutage,
      availabilityPct: availPct,
      trendPct,
      outageCount: fuelForcedInc.length + fuelPlannedInc.length,
      status,
      statusReason,
      topIncidentId: topMatch?.inc.id,
      topIncidentTitle: topMatch?.inc.title,
    });
  }
  sectorRows.sort((a, b) => b.activeMw - a.activeMw);

  // 5) Trending vs Failing / Strained sources
  const trending: SourceMomentumEntry[] = sectorRows
    .filter((s) => s.activeMw >= 50 && s.trendPct >= 1.5 && s.status !== "Degraded")
    .sort((a, b) => b.trendPct - a.trendPct || b.activeMw - a.activeMw)
    .slice(0, 4)
    .map((s) => ({
      fuel: s.fuel,
      color: s.color,
      activeMw: s.activeMw,
      sharePct: s.sharePct,
      trendPct: s.trendPct,
      capacityFactorPct: s.capacityFactorPct,
      forcedOutageMw: s.forcedOutageMw,
      plannedOutageMw: s.plannedOutageMw,
      availabilityPct: s.availabilityPct,
      summary:
        s.capacityFactorPct !== null
          ? `Rising ${s.trendPct > 0 ? "+" : ""}${s.trendPct.toFixed(1)}% · ${s.capacityFactorPct.toFixed(1)}% capacity factor`
          : `Rising ${s.trendPct > 0 ? "+" : ""}${s.trendPct.toFixed(1)}% over selected window`,
    }));

  // Guarantee at least the top growing active source if none cleared +1.5%
  if (trending.length === 0) {
    const best = [...sectorRows]
      .filter((s) => s.activeMw >= 100 && s.status !== "Degraded")
      .sort((a, b) => b.trendPct - a.trendPct || b.sharePct - a.sharePct)[0];
    if (best) {
      trending.push({
        fuel: best.fuel,
        color: best.color,
        activeMw: best.activeMw,
        sharePct: best.sharePct,
        trendPct: best.trendPct,
        capacityFactorPct: best.capacityFactorPct,
        forcedOutageMw: best.forcedOutageMw,
        plannedOutageMw: best.plannedOutageMw,
        availabilityPct: best.availabilityPct,
        summary: `Leading steady share (${best.sharePct.toFixed(1)}% of mix)`,
      });
    }
  }

  const failing: SourceMomentumEntry[] = sectorRows
    .filter(
      (s) =>
        s.status === "Degraded" ||
        s.status === "Strained" ||
        s.trendPct <= -3 ||
        s.forcedOutageMw > 0 ||
        s.status === "Low output",
    )
    .sort((a, b) => {
      const rank = (st: SectorHealthStatus) =>
        st === "Degraded" ? 3 : st === "Strained" ? 2 : st === "Low output" ? 1 : 0;
      return (
        rank(b.status) - rank(a.status) ||
        b.forcedOutageMw - a.forcedOutageMw ||
        a.trendPct - b.trendPct
      );
    })
    .slice(0, 4)
    .map((s) => ({
      fuel: s.fuel,
      color: s.color,
      activeMw: s.activeMw,
      sharePct: s.sharePct,
      trendPct: s.trendPct,
      capacityFactorPct: s.capacityFactorPct,
      forcedOutageMw: s.forcedOutageMw,
      plannedOutageMw: s.plannedOutageMw,
      availabilityPct: s.availabilityPct,
      summary: s.statusReason,
      topIncidentId: s.topIncidentId,
      topIncidentTitle: s.topIncidentTitle,
    }));

  // 6) Upcoming 14-day Outage & Maintenance Overlap Timeline
  const timeline: OutageTimelineBucket[] = [];
  const startOfTodayUtc = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  for (let dayOffset = 0; dayOffset < 14; dayOffset += 1) {
    const dayStart = startOfTodayUtc + dayOffset * 86_400_000;
    const dayEnd = dayStart + 86_400_000;
    const isoDate = new Date(dayStart).toISOString().slice(0, 10);
    let fMw = 0;
    let pMw = 0;
    let fCnt = 0;
    let pCnt = 0;
    for (const row of classifiedIncidents) {
      const sMs = parseStartMs(row.inc.startIso) ?? dayStart;
      const eMs = parseStartMs(row.inc.stopIso) ?? (row.type === "Planned" ? sMs + 3 * 86_400_000 : dayStart + 2 * 86_400_000);
      if (sMs < dayEnd && eMs > dayStart) {
        if (row.type === "Planned") {
          pMw += row.inc.impactMw;
          pCnt += 1;
        } else {
          fMw += row.inc.impactMw;
          fCnt += 1;
        }
      }
    }
    timeline.push({
      date: isoDate,
      label: dayOffset === 0 ? `${isoDate} (Now)` : isoDate,
      forcedMw: Math.round(fMw),
      plannedMw: Math.round(pMw),
      totalMw: Math.round(fMw + pMw),
      incidentCount: fCnt,
      plannedCount: pCnt,
    });
  }
  const peakBucket = timeline.reduce(
    (best, cur) => (cur.totalMw > best.totalMw ? cur : best),
    timeline[0] ?? { date: monthLabel, label: monthLabel, forcedMw: 0, plannedMw: 0, totalMw: 0, incidentCount: 0, plannedCount: 0 },
  );

  // Outage breakdown by country
  const countryOutageMap = new Map<string, { forcedMw: number; plannedMw: number; count: number }>();
  for (const row of classifiedIncidents) {
    const c = row.inc.country || "Regional";
    const cur = countryOutageMap.get(c) ?? { forcedMw: 0, plannedMw: 0, count: 0 };
    if (row.type === "Planned") cur.plannedMw += row.inc.impactMw;
    else cur.forcedMw += row.inc.impactMw;
    cur.count += 1;
    countryOutageMap.set(c, cur);
  }
  const outageByCountry = Array.from(countryOutageMap.entries())
    .map(([country, v]) => ({
      country,
      forcedMw: Math.round(v.forcedMw),
      plannedMw: Math.round(v.plannedMw),
      count: v.count,
    }))
    .sort((a, b) => b.forcedMw + b.plannedMw - (a.forcedMw + a.plannedMw))
    .slice(0, 7);

  const toSummaryItem = (row: { inc: SystemIncident; type: "Forced" | "Planned" | "Unknown"; fuel: string }): OutageSummaryItem => ({
    id: row.inc.id,
    title: row.inc.title,
    country: row.inc.country,
    area: row.inc.area,
    fuel: row.fuel,
    category: row.inc.category,
    severity: row.inc.severity,
    unavailabilityType: row.type,
    impactMw: Math.round(row.inc.impactMw),
    startIso: row.inc.startIso ? formatIsoDateTime(row.inc.startIso) : row.inc.startedAt,
    expectedResolution: row.inc.expectedResolution || (row.inc.stopIso ? formatIsoDateTime(row.inc.stopIso) : "Open"),
    tso: row.inc.tso,
  });

  // 7) Live Zone Price Summary
  const targetZones = COUNTRY_TO_ZONES[input.country] ?? COUNTRY_TO_ZONES["Nordic & Baltic"] ?? [];
  const priceEntries = targetZones
    .map((zone) => [zone, input.zonePrices[zone]] as const)
    .filter((pair): pair is [string, number] => typeof pair[1] === "number" && Number.isFinite(pair[1]));
  const avgEurMwh =
    priceEntries.length > 0
      ? Number((priceEntries.reduce((s, [, v]) => s + v, 0) / priceEntries.length).toFixed(2))
      : null;
  let minZone: string | null = null;
  let maxZone: string | null = null;
  let minEurMwh: number | null = null;
  let maxEurMwh: number | null = null;
  for (const [z, p] of priceEntries) {
    if (minEurMwh === null || p < minEurMwh) {
      minEurMwh = p;
      minZone = z;
    }
    if (maxEurMwh === null || p > maxEurMwh) {
      maxEurMwh = p;
      maxZone = z;
    }
  }
  const spreadEurMwh =
    minEurMwh !== null && maxEurMwh !== null ? Number((maxEurMwh - minEurMwh).toFixed(2)) : null;

  // 8) Standard Energy Evaluation KPIs
  const totalInstalledSum = Object.values(input.installedByFuel).reduce((a, b) => a + b, 0);
  const installedMw = totalInstalledSum > 0 ? totalInstalledSum : Math.round(Math.max(generationMw, consumptionMw) * 1.45);
  const availableMw = Math.max(1, installedMw - totalUnavailableMw);
  const reserveMarginPct = Number((((availableMw - consumptionMw) / availableMw) * 100).toFixed(1));
  const capacityFactorPct = Number(Math.min(100, (generationMw / Math.max(1, installedMw)) * 100).toFixed(1));
  const eforProxyPct = Number(
    Math.min(100, (forcedTotalMw / Math.max(1, installedMw - plannedTotalMw)) * 100).toFixed(2),
  );

  const renewableMw = sectorRows
    .filter((s) => ["Hydro", "Wind", "Solar", "Biomass"].includes(s.fuel))
    .reduce((s, r) => s + r.activeMw, 0);
  const totalSectorMw = sectorRows.reduce((s, r) => s + r.activeMw, 0) || generationMw || 1;
  const renewablePct = Number(((renewableMw / totalSectorMw) * 100).toFixed(1));

  // Weighted lifecycle CO2 intensity from active mix & FUEL_COST_BENCHMARKS
  let co2WeightedSum = 0;
  for (const s of sectorRows) {
    const bench = FUEL_COST_BENCHMARKS[s.fuel] ?? FUEL_COST_BENCHMARKS.Other;
    co2WeightedSum += s.activeMw * (bench?.co2IntensityGPerKwh ?? 40);
  }
  const co2Intensity = Math.round(co2WeightedSum / totalSectorMw);

  const freqHz = input.frequency?.currentHz ?? 50;
  const freqDevMHz = Math.round(Math.abs(freqHz - 50) * 1000);

  const adequacyStatus: "Adequate" | "Tightening" | "Alert" =
    reserveMarginPct >= 18 ? "Adequate" : reserveMarginPct >= 10 ? "Tightening" : "Alert";

  const kpis: RiskEvaluationKpi[] = [
    {
      id: "reserve-margin",
      label: "Reserve margin",
      value: `${reserveMarginPct.toFixed(1)}%`,
      numericValue: reserveMarginPct,
      unit: "%",
      status: reserveMarginPct >= 18 ? "good" : reserveMarginPct >= 10 ? "watch" : "alert",
      benchmark: "≥18% adequate · <10% alert",
      detail: `${Math.round(availableMw - consumptionMw).toLocaleString("en-US")} MW headroom after ${totalUnavailableMw.toLocaleString("en-US")} MW unavailable capacity.`,
    },
    {
      id: "capacity-factor",
      label: "Fleet capacity factor",
      value: `${capacityFactorPct.toFixed(1)}%`,
      numericValue: capacityFactorPct,
      unit: "%",
      status: capacityFactorPct >= 38 && capacityFactorPct <= 78 ? "good" : capacityFactorPct > 78 ? "watch" : "watch",
      benchmark: "Installed utilization ratio",
      detail: `${generationMw.toLocaleString("en-US")} MW active vs ${Math.round(installedMw).toLocaleString("en-US")} MW installed capacity.`,
    },
    {
      id: "efor",
      label: "Forced outage rate",
      value: `${eforProxyPct.toFixed(2)}%`,
      numericValue: eforProxyPct,
      unit: "%",
      status: eforProxyPct < 3 ? "good" : eforProxyPct < 6 ? "watch" : "alert",
      benchmark: "EFOR proxy · <3% healthy",
      detail: `${forcedTotalMw.toLocaleString("en-US")} MW forced offline across ${forcedRows.length} active incident notices.`,
    },
    {
      id: "renewables",
      label: "Renewable penetration",
      value: `${renewablePct.toFixed(1)}%`,
      numericValue: renewablePct,
      unit: "%",
      status: renewablePct >= 65 ? "good" : renewablePct >= 40 ? "watch" : "alert",
      benchmark: "Hydro + Wind + Solar + Bio",
      detail: `${Math.round(renewableMw).toLocaleString("en-US")} MW renewable output out of ${Math.round(totalSectorMw).toLocaleString("en-US")} MW generation.`,
    },
    {
      id: "self-sufficiency",
      label: "Self-sufficiency",
      value: `${selfSufficiencyPct.toFixed(1)}%`,
      numericValue: selfSufficiencyPct,
      unit: "%",
      status: selfSufficiencyPct >= 100 ? "good" : selfSufficiencyPct >= 88 ? "watch" : "alert",
      benchmark: "100% = self-balanced",
      detail:
        netBalanceMw >= 0
          ? `Net surplus of +${netBalanceMw.toLocaleString("en-US")} MW (${balancePctOfLoad.toFixed(1)}% of load).`
          : `Net deficit of ${netBalanceMw.toLocaleString("en-US")} MW relying on cross-border imports.`,
    },
    {
      id: "frequency",
      label: "Frequency stability",
      value: `${freqDevMHz} mHz`,
      numericValue: freqDevMHz,
      unit: "mHz",
      status: freqDevMHz <= 40 ? "good" : freqDevMHz <= 80 ? "watch" : "alert",
      benchmark: `Nominal 50.000 Hz · ±100 mHz band`,
      detail: `Live Nordic synchronous frequency measured at ${freqHz.toFixed(3)} Hz.`,
    },
    {
      id: "co2-intensity",
      label: "Est. CO₂ intensity",
      value: `${co2Intensity} g/kWh`,
      numericValue: co2Intensity,
      unit: "g/kWh",
      status: co2Intensity <= 60 ? "good" : co2Intensity <= 180 ? "watch" : "alert",
      benchmark: "Lifecycle mix estimate (ref)",
      detail: "Weighted average lifecycle factor across live fuel mix (reference benchmark, not stack telemetry).",
    },
    {
      id: "zone-spread",
      label: "Spot avg / spread",
      value: avgEurMwh !== null ? `${avgEurMwh.toFixed(1)} €` : "—",
      numericValue: avgEurMwh ?? 0,
      unit: "€/MWh",
      status:
        spreadEurMwh !== null && spreadEurMwh > 60
          ? "alert"
          : spreadEurMwh !== null && spreadEurMwh > 30
            ? "watch"
            : "good",
      benchmark:
        spreadEurMwh !== null && minZone && maxZone
          ? `Spread ${spreadEurMwh.toFixed(1)} € (${minZone}–${maxZone})`
          : "No live zone spread",
      detail:
        priceEntries.length > 0
          ? `${priceEntries.length} active bidding zones ranging ${minEurMwh?.toFixed(1)}–${maxEurMwh?.toFixed(1)} €/MWh.`
          : "Zone price telemetry unavailable.",
    },
  ];

  // 9) Seasonal / Time-of-Year Factors
  const season = getSeasonProfile(monthIdx);
  const nveMedian = NVE_SEASONAL_MEDIAN_FILL_PCT[monthIdx] ?? 70;
  const nveFillPct = input.nve ? input.nve.nationalFillPct : null;
  const nveDeltaPct = nveFillPct !== null ? Number((nveFillPct - nveMedian).toFixed(1)) : null;
  const windSpreadPct = input.windForecastSpread ? Number(input.windForecastSpread.spreadPct.toFixed(1)) : null;

  const seasonalFactors: SeasonalFactor[] = [
    {
      id: "heating-load",
      label: "Heating & daylight demand",
      level: season.heatingLevel,
      valueLabel: season.name,
      referenceLabel: "Seasonal climate reference",
      detail: season.heatingDesc,
      isLiveMetric: false,
    },
    {
      id: "hydro-reservoir",
      label: "Hydro reservoir buffer (NO)",
      level:
        nveDeltaPct === null
          ? season.hydroFreezeLevel
          : nveDeltaPct < -8
            ? "High"
            : nveDeltaPct < -2
              ? "Elevated"
              : nveDeltaPct <= 5
                ? "Moderate"
                : "Low",
      valueLabel: nveFillPct !== null ? `${nveFillPct.toFixed(1)}% filled` : season.hydroFreezeValue,
      referenceLabel: `Seasonal median ref ~${nveMedian}%`,
      detail:
        nveFillPct !== null && input.nve
          ? `${nveDeltaPct !== null && nveDeltaPct >= 0 ? "+" : ""}${nveDeltaPct?.toFixed(1)} pp vs reference (${input.nve.nationalStoredTwh.toFixed(1)} / ${input.nve.nationalCapacityTwh.toFixed(1)} TWh, weekly Δ ${input.nve.nationalChangePct >= 0 ? "+" : ""}${input.nve.nationalChangePct.toFixed(1)}%).`
          : season.hydroFreezeDesc,
      isLiveMetric: nveFillPct !== null,
    },
    {
      id: "solar-factor",
      label: "Solar insolation factor",
      level: season.solarLevel === "Low" ? "Elevated" : season.solarLevel === "Moderate" ? "Moderate" : "Low",
      valueLabel: season.solarValue,
      referenceLabel: "Seasonal Nordic daylight ref",
      detail: season.solarDesc,
      isLiveMetric: false,
    },
    {
      id: "wind-volatility",
      label: "Wind forecast & calm risk",
      level:
        windSpreadPct !== null && Math.abs(windSpreadPct) >= 12
          ? "High"
          : windSpreadPct !== null && Math.abs(windSpreadPct) >= 6
            ? "Elevated"
            : season.windRiskLevel,
      valueLabel: windSpreadPct !== null ? `${windSpreadPct >= 0 ? "+" : ""}${windSpreadPct.toFixed(1)}% DA/1h spread` : season.windRiskValue,
      referenceLabel: windSpreadPct !== null ? "Live Energinet spread" : "Seasonal synoptic ref",
      detail:
        windSpreadPct !== null
          ? `Short-term wind forecast shifted ${windSpreadPct >= 0 ? "+" : ""}${windSpreadPct.toFixed(1)}% vs day-ahead (${season.windRiskDesc})`
          : season.windRiskDesc,
      isLiveMetric: windSpreadPct !== null,
    },
  ];

  // 10) Deterministic Price & Disruption Outlook Synthesis
  let priceScore = 0;
  const priceDrivers: Array<{ label: string; direction: PricePressure; impact: string }> = [];

  if (netBalanceMw < -500) {
    priceScore += Math.min(28, Math.round(Math.abs(balancePctOfLoad) * 2.2));
    priceDrivers.push({
      label: "Net energy deficit",
      direction: "Upward",
      impact: `${netBalanceMw.toLocaleString("en-US")} MW shortfall boosts reliance on higher-cost imports.`,
    });
  } else if (netBalanceMw > 1000) {
    priceScore -= Math.min(25, Math.round(balancePctOfLoad * 1.4));
    priceDrivers.push({
      label: "Regional generation surplus",
      direction: "Downward",
      impact: `+${netBalanceMw.toLocaleString("en-US")} MW net surplus dampens marginal clearing pressure.`,
    });
  } else {
    priceDrivers.push({
      label: "Balanced physical market",
      direction: "Neutral",
      impact: `Generation matches load within ${balancePctOfLoad.toFixed(1)}%.`,
    });
  }

  if (forcedTotalMw >= 400) {
    priceScore += Math.min(25, Math.round((forcedTotalMw / Math.max(1, installedMw)) * 450));
    priceDrivers.push({
      label: "Forced outage supply loss",
      direction: "Upward",
      impact: `${forcedTotalMw.toLocaleString("en-US")} MW forced offline tightens merit-order supply stack.`,
    });
  }

  if (nveDeltaPct !== null) {
    if (nveDeltaPct < -4) {
      priceScore += Math.min(20, Math.round(Math.abs(nveDeltaPct) * 1.8));
      priceDrivers.push({
        label: "Reservoir fill below median",
        direction: "Upward",
        impact: `Hydro fill ${nveFillPct?.toFixed(1)}% sits ${nveDeltaPct.toFixed(1)} pp below seasonal median (~${nveMedian}%).`,
      });
    } else if (nveDeltaPct > 4) {
      priceScore -= Math.min(18, Math.round(nveDeltaPct * 1.5));
      priceDrivers.push({
        label: "Above-median hydro buffer",
        direction: "Downward",
        impact: `Hydro fill ${nveFillPct?.toFixed(1)}% (+${nveDeltaPct.toFixed(1)} pp vs median) lowers water-value pricing.`,
      });
    }
  }

  if (season.heatingLevel === "High") {
    priceScore += 14;
    priceDrivers.push({
      label: "Winter heating demand",
      direction: "Upward",
      impact: `${season.name} lifts base demand and limits low-cost solar offset.`,
    });
  } else if (season.heatingLevel === "Low") {
    priceScore -= 12;
    priceDrivers.push({
      label: "Summer low-load baseline",
      direction: "Downward",
      impact: "Soft demand and long daylight support subdued daytime clearing prices.",
    });
  }

  if (windSpreadPct !== null && Math.abs(windSpreadPct) >= 6) {
    const dir: PricePressure = windSpreadPct < 0 ? "Upward" : "Downward";
    priceScore += windSpreadPct < 0 ? 10 : -10;
    priceDrivers.push({
      label: "Wind forecast revision",
      direction: dir,
      impact: `${windSpreadPct >= 0 ? "+" : ""}${windSpreadPct.toFixed(1)}% intraday vs day-ahead wind forecast swing.`,
    });
  }

  priceScore = Math.max(-100, Math.min(100, priceScore));
  const pricePressure: PricePressure =
    priceScore >= 12 ? "Upward" : priceScore <= -12 ? "Downward" : "Neutral";

  // Disruption Risk Scoring
  let disruptionScore = 10;
  const disruptionDrivers: Array<{ label: string; risk: RiskLevel; impact: string }> = [];

  if (eforProxyPct >= 5) {
    disruptionScore += 28;
    disruptionDrivers.push({
      label: "Elevated forced outage rate",
      risk: "High",
      impact: `EFOR proxy at ${eforProxyPct.toFixed(2)}% (${forcedTotalMw.toLocaleString("en-US")} MW forced offline).`,
    });
  } else if (eforProxyPct >= 2.5) {
    disruptionScore += 16;
    disruptionDrivers.push({
      label: "Active forced outages",
      risk: "Moderate",
      impact: `${forcedTotalMw.toLocaleString("en-US")} MW forced offline across ${forcedRows.length} notices.`,
    });
  } else {
    disruptionDrivers.push({
      label: "Controlled outage rate",
      risk: "Low",
      impact: `EFOR proxy ${eforProxyPct.toFixed(2)}% sits within healthy operating norm.`,
    });
  }

  if (transmissionNoticeCount >= 5) {
    disruptionScore += 18;
    disruptionDrivers.push({
      label: "Transmission corridor restrictions",
      risk: "Elevated",
      impact: `${transmissionNoticeCount} active line/interconnector notices constraining cross-zone transfers.`,
    });
  } else if (transmissionNoticeCount >= 1) {
    disruptionScore += 8;
    disruptionDrivers.push({
      label: "Minor corridor constraints",
      risk: "Moderate",
      impact: `${transmissionNoticeCount} active transmission notice(s) monitored across bidding borders.`,
    });
  }

  if (reserveMarginPct < 10) {
    disruptionScore += 28;
    disruptionDrivers.push({
      label: "Tight reserve margin",
      risk: "High",
      impact: `Only ${reserveMarginPct.toFixed(1)}% headroom above current consumption.`,
    });
  } else if (reserveMarginPct < 18) {
    disruptionScore += 14;
    disruptionDrivers.push({
      label: "Narrowing adequacy buffer",
      risk: "Moderate",
      impact: `${reserveMarginPct.toFixed(1)}% reserve margin leaves lower cushion for unexpected trips.`,
    });
  }

  if (freqDevMHz > 80) {
    disruptionScore += 15;
    disruptionDrivers.push({
      label: "Frequency excursion",
      risk: "High",
      impact: `${freqDevMHz} mHz deviation from 50.000 Hz signals short-term imbalance.`,
    });
  } else if (freqDevMHz > 40) {
    disruptionScore += 7;
    disruptionDrivers.push({
      label: "Moderate frequency swing",
      risk: "Moderate",
      impact: `${freqDevMHz} mHz deviation from 50.000 Hz.`,
    });
  }

  if (peakBucket.totalMw > totalUnavailableMw * 1.15 && peakBucket.plannedMw > 500) {
    disruptionScore += 10;
    disruptionDrivers.push({
      label: "Planned + forced outage overlap",
      risk: "Elevated",
      impact: `Peak combined unavailability hits ${peakBucket.totalMw.toLocaleString("en-US")} MW on ${peakBucket.date}.`,
    });
  }

  if (season.heatingLevel === "High") {
    disruptionScore += 8;
    disruptionDrivers.push({
      label: "Winter cold-snap exposure",
      risk: "Moderate",
      impact: "Low inflows and high heating load amplify impact of any unplanned generation trip.",
    });
  }

  disruptionScore = Math.max(0, Math.min(100, disruptionScore));
  const disruptionRisk: RiskLevel =
    disruptionScore >= 65
      ? "High"
      : disruptionScore >= 42
        ? "Elevated"
        : disruptionScore >= 22
          ? "Moderate"
          : "Low";

  // Horizon synthesis
  const horizons: HorizonOutlookItem[] = [
    {
      horizon: "Immediate (0–24H)",
      priceSignal: pricePressure,
      disruptionRisk,
      headline:
        disruptionRisk === "High" || disruptionRisk === "Elevated"
          ? `${disruptionRisk} delivery sensitivity with ${pricePressure.toLowerCase()} spot pressure`
          : `Stable immediate operation · ${pricePressure.toLowerCase()} spot bias`,
      drivers: [
        `${forcedTotalMw.toLocaleString("en-US")} MW forced outages across ${forcedRows.length} active notices`,
        `Reserve margin ${reserveMarginPct.toFixed(1)}% · Net balance ${netBalanceMw >= 0 ? "+" : ""}${netBalanceMw.toLocaleString("en-US")} MW`,
        windSpreadPct !== null
          ? `Energinet wind DA/1h spread ${windSpreadPct >= 0 ? "+" : ""}${windSpreadPct.toFixed(1)}%`
          : `Live frequency ${freqHz.toFixed(3)} Hz (${freqDevMHz} mHz dev.)`,
      ],
    },
    {
      horizon: "Planned window (1–7D)",
      priceSignal:
        plannedTotalMw >= 1500 && season.heatingLevel === "High"
          ? "Upward"
          : peakBucket.totalMw >= forcedTotalMw + 1000
            ? "Upward"
            : "Neutral",
      disruptionRisk:
        peakBucket.totalMw >= installedMw * 0.09
          ? "Elevated"
          : plannedRows.length >= 6
            ? "Moderate"
            : "Low",
      headline:
        plannedRows.length > 0
          ? `${plannedTotalMw.toLocaleString("en-US")} MW scheduled maintenance · peak overlap ${peakBucket.date}`
          : "Light scheduled maintenance footprint over the next 7 days",
      drivers: [
        `${plannedRows.length} planned REMIT UMM work notice(s) totaling ${plannedTotalMw.toLocaleString("en-US")} MW`,
        `Peak combined offline capacity: ${peakBucket.totalMw.toLocaleString("en-US")} MW (${peakBucket.date})`,
        `${transmissionNoticeCount} active corridor/transmission constraint notice(s)`,
      ],
    },
    {
      horizon: "Seasonal (30–90D)",
      priceSignal:
        nveDeltaPct !== null && nveDeltaPct < -4
          ? "Upward"
          : nveDeltaPct !== null && nveDeltaPct > 5 && season.heatingLevel !== "High"
            ? "Downward"
            : season.heatingLevel === "High"
              ? "Upward"
              : "Neutral",
      disruptionRisk:
        season.heatingLevel === "High" && nveDeltaPct !== null && nveDeltaPct < -5
          ? "Elevated"
          : season.heatingLevel === "High"
            ? "Moderate"
            : "Low",
      headline: `${season.name} · ${nveFillPct !== null ? `NVE hydro at ${nveFillPct.toFixed(1)}%` : "seasonal balance outlook"}`,
      drivers: [
        nveFillPct !== null
          ? `Hydro reservoir buffer ${nveFillPct.toFixed(1)}% vs ~${nveMedian}% seasonal reference`
          : season.hydroFreezeDesc,
        season.heatingDesc,
        season.windRiskDesc,
      ],
    },
  ];

  const keyDrivers = [
    priceDrivers[0]?.label,
    forcedTotalMw > 0 ? `${forcedTotalMw.toLocaleString("en-US")} MW forced offline` : null,
    plannedTotalMw > 0 ? `${plannedTotalMw.toLocaleString("en-US")} MW planned work` : null,
    nveFillPct !== null ? `Hydro ${nveFillPct.toFixed(1)}%` : null,
  ].filter((x): x is string => Boolean(x));

  const headline = `${adequacyStatus} system adequacy · ${pricePressure} price pressure · ${disruptionRisk} disruption risk`;
  const verdict =
    netBalanceMw >= 0
      ? `${input.country} runs a +${netBalanceMw.toLocaleString("en-US")} MW net surplus with ${reserveMarginPct.toFixed(1)}% reserve margin, ${forcedTotalMw.toLocaleString("en-US")} MW forced outages, and ${plannedTotalMw.toLocaleString("en-US")} MW planned work under ${season.name.toLowerCase()} conditions.`
      : `${input.country} carries a ${netBalanceMw.toLocaleString("en-US")} MW net deficit (${reserveMarginPct.toFixed(1)}% reserve margin) alongside ${forcedTotalMw.toLocaleString("en-US")} MW forced outages and ${plannedTotalMw.toLocaleString("en-US")} MW planned work under ${season.name.toLowerCase()} conditions.`;

  return {
    status: "ok",
    dataStatus: "live",
    country: input.country,
    regionLabel: isRegion ? "Nordic & Baltic System" : `${input.country} Control Area`,
    source: input.source ?? "Statnett, Energy-Charts, NVE, Energinet & Nord Pool UMM",
    measuredAt: formatIsoDateTime(nowDate.toISOString()),
    summary: {
      adequacyStatus,
      pricePressure,
      priceScore,
      disruptionRisk,
      disruptionScore,
      headline,
      verdict,
      keyDrivers,
    },
    kpis,
    balance: {
      generationMw,
      consumptionMw,
      netBalanceMw,
      balancePctOfLoad,
      selfSufficiencyPct,
      status: classifyBalanceStatus(balancePctOfLoad),
      totalSurplusMw,
      totalDeficitMw,
      surplusCountries,
      deficitCountries,
      countries: countryBalances,
      series: balanceSeries,
    },
    sectors: sectorRows,
    momentum: {
      trending,
      failing,
    },
    outages: {
      forcedTotalMw,
      plannedTotalMw,
      unknownTotalMw,
      totalUnavailableMw,
      transmissionNoticeCount,
      forcedCount: forcedRows.length,
      plannedCount: plannedRows.length,
      peakOverlapDate: peakBucket.date,
      peakOverlapMw: peakBucket.totalMw,
      timeline,
      byCountry: outageByCountry,
      currentIncidents: forcedRows.slice(0, 14).map(toSummaryItem),
      plannedWorks: plannedRows.slice(0, 14).map(toSummaryItem),
    },
    seasonal: {
      seasonName: season.name,
      monthLabel,
      summary: `${season.name} profile (${monthLabel}): ${season.heatingDesc}`,
      nveFillPct,
      nveSeasonalMedianPct: nveMedian,
      nveDeltaPct,
      nveStoredTwh: input.nve?.nationalStoredTwh ?? null,
      nveCapacityTwh: input.nve?.nationalCapacityTwh ?? null,
      nveChangePct: input.nve?.nationalChangePct ?? null,
      nveLatestDate: input.nve?.latestDate ? formatIsoDate(input.nve.latestDate) : null,
      windSpreadPct,
      factors: seasonalFactors,
    },
    outlook: {
      priceDrivers,
      disruptionDrivers,
      horizons,
    },
    prices: {
      avgEurMwh,
      minEurMwh,
      maxEurMwh,
      spreadEurMwh,
      minZone,
      maxZone,
      zoneCount: priceEntries.length,
    },
  };
}
