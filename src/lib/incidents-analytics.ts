import type { SystemIncident } from "./incidents";
import { CORRIDOR_METADATA } from "./interconnectors";
import {
  formatBucketLabel,
  getBucketKey,
  type ResolvedTimeWindow,
} from "./time-granularity";
import { formatIsoDateTime } from "./timestamp-format";

export interface ZoneGeoMeta {
  code: string;
  label: string;
  country: string;
  lon: number;
  lat: number;
}

export const NORDIC_ZONE_GEO: Record<string, ZoneGeoMeta> = {
  NO1: { code: "NO1", label: "NO1 · Østlandet (Oslo)", country: "Norway", lon: 10.7, lat: 60.4 },
  NO2: { code: "NO2", label: "NO2 · Sørlandet (Kristiansand)", country: "Norway", lon: 7.8, lat: 58.7 },
  NO3: { code: "NO3", label: "NO3 · Midt-Norge (Trondheim)", country: "Norway", lon: 10.6, lat: 63.6 },
  NO4: { code: "NO4", label: "NO4 · Nord-Norge (Troms/Narvik)", country: "Norway", lon: 19.2, lat: 69.2 },
  NO5: { code: "NO5", label: "NO5 · Vestlandet (Bergen)", country: "Norway", lon: 6.2, lat: 60.8 },
  SE1: { code: "SE1", label: "SE1 · Norra Norrland (Luleå)", country: "Sweden", lon: 20.2, lat: 66.8 },
  SE2: { code: "SE2", label: "SE2 · Södra Norrland (Sundsvall)", country: "Sweden", lon: 16.2, lat: 63.2 },
  SE3: { code: "SE3", label: "SE3 · Svealand (Stockholm/Forsmark)", country: "Sweden", lon: 15.6, lat: 59.3 },
  SE4: { code: "SE4", label: "SE4 · Södra Sverige (Malmö)", country: "Sweden", lon: 14.2, lat: 56.6 },
  FI: { code: "FI", label: "FI · Finland", country: "Finland", lon: 26.2, lat: 63.6 },
  DK1: { code: "DK1", label: "DK1 · Western Denmark (Jutland)", country: "Denmark", lon: 9.2, lat: 56.2 },
  DK2: { code: "DK2", label: "DK2 · Eastern Denmark (Zealand)", country: "Denmark", lon: 11.8, lat: 55.5 },
  EE: { code: "EE", label: "EE · Estonia", country: "Estonia", lon: 25.6, lat: 58.8 },
  LV: { code: "LV", label: "LV · Latvia", country: "Latvia", lon: 24.9, lat: 57.0 },
  LT: { code: "LT", label: "LT · Lithuania", country: "Lithuania", lon: 23.9, lat: 55.3 },
  GB: { code: "GB", label: "GB · Great Britain", country: "United Kingdom", lon: -1.8, lat: 53.6 },
  DE: { code: "DE", label: "DE · Northern Germany", country: "Germany", lon: 10.4, lat: 53.1 },
  PL: { code: "PL", label: "PL · Northern Poland", country: "Poland", lon: 18.2, lat: 53.3 },
};

const COUNTRY_DEFAULT_ZONE: Record<string, string> = {
  Sweden: "SE3",
  Norway: "NO1",
  Denmark: "DK1",
  Finland: "FI",
  Estonia: "EE",
  Latvia: "LV",
  Lithuania: "LT",
  "Nordic & Baltic": "SE3",
};

const COUNTRY_ZONE_PREFIX: Record<string, string> = {
  Sweden: "SE",
  Norway: "NO",
  Denmark: "DK",
  Finland: "FI",
  Estonia: "EE",
  Latvia: "LV",
  Lithuania: "LT",
};

export function doesIncidentMatchCountry(incident: SystemIncident, country: string): boolean {
  if (country === "Nordic & Baltic") return true;
  if (incident.country === country) return true;
  const prefix = COUNTRY_ZONE_PREFIX[country];
  if (!prefix) return false;
  if (incident.area.toUpperCase().startsWith(prefix)) return true;
  if (incident.corridorId && incident.corridorId.toUpperCase().includes(prefix)) return true;
  return (incident.affectedCorridors ?? []).some(
    (c) =>
      c.inArea?.toUpperCase().startsWith(prefix) ||
      c.outArea?.toUpperCase().startsWith(prefix) ||
      c.name.toUpperCase().includes(prefix),
  );
}

export interface IncidentGeoAnchor {
  zoneCode: string;
  zoneLabel: string;
  lon: number;
  lat: number;
  isCorridor: boolean;
  corridorId?: string;
}

export function getIncidentGeoAnchor(incident: SystemIncident): IncidentGeoAnchor {
  const corridor = incident.corridorId
    ? CORRIDOR_METADATA.find((c) => c.id === incident.corridorId)
    : undefined;

  if (corridor) {
    return {
      zoneCode: corridor.fromZone,
      zoneLabel: `${corridor.fromZone} ↔ ${corridor.toZone} (${corridor.corridorName})`,
      lon: Number(((corridor.start[0] + corridor.end[0]) / 2).toFixed(3)),
      lat: Number(((corridor.start[1] + corridor.end[1]) / 2).toFixed(3)),
      isCorridor: true,
      corridorId: corridor.id,
    };
  }

  const areaKey = incident.area.trim().toUpperCase();
  const matchedKey = Object.keys(NORDIC_ZONE_GEO).find((k) => areaKey.includes(k));
  const fallbackKey = COUNTRY_DEFAULT_ZONE[incident.country] ?? "SE3";
  const zone = NORDIC_ZONE_GEO[matchedKey ?? fallbackKey] ?? NORDIC_ZONE_GEO.SE3;

  return {
    zoneCode: zone.code,
    zoneLabel: zone.label,
    lon: zone.lon,
    lat: zone.lat,
    isCorridor: false,
  };
}

export interface IncidentTimelinePoint {
  key: string;
  label: string;
  fullLabel: string;
  timestamp: string;
  productionMw: number;
  distributionMw: number;
  totalMw: number;
  activeCount: number;
  pctOfLiveGen: number;
}

export interface AreaTelemetryContext {
  country: string;
  liveGenerationMw: number;
  liveConsumptionMw: number;
  netExchangeMw: number;
  installedCapacityMw: number;
}

export interface IncidentImpactSummary {
  activeCount: number;
  ongoingNowCount: number;
  upcomingCount: number;
  productionCount: number;
  distributionCount: number;
  productionMw: number;
  distributionMw: number;
  totalImpactMw: number;
  forcedCount: number;
  forcedMw: number;
  plannedMw: number;
  forcedSharePct: number;
  pctOfLiveGeneration: number;
  pctOfInstalledFleet: number;
  corridorsAffectedCount: number;
  s3Count: number;
  s2Count: number;
  s1Count: number;
  topAffectedZone: string;
  topAffectedZoneMw: number;
  maxSingleImpactMw: number;
  nextRecoveryLabel: string;
  chartContextSummary: string;
}

export function isIncidentProduction(incident: SystemIncident): boolean {
  return (
    incident.category !== "Transmission Notice" &&
    incident.category !== "Frequency Excursion" &&
    incident.category !== "System Adequacy"
  );
}

const SEVERITY_PRIORITY: Record<SystemIncident["severity"], number> = {
  S3: 3,
  S2: 2,
  S1: 1,
};

const UNAVAIL_PRIORITY: Record<NonNullable<SystemIncident["unavailabilityType"]>, number> = {
  Forced: 2,
  Planned: 1,
  Unknown: 0,
};

export function getIncidentDisruptedMw(incident: SystemIncident): number {
  if (
    incident.status === "Active · Scheduled" &&
    incident.detail.includes("capacity monitored")
  ) {
    return 0;
  }
  return Math.max(0, Number.isFinite(incident.impactMw) ? incident.impactMw : 0);
}

export function sortIncidentsByPriority(
  incidents: readonly SystemIncident[],
  nowMs = Date.now(),
): SystemIncident[] {
  return [...incidents].sort((a, b) => {
    const aDisrupted = getIncidentDisruptedMw(a);
    const bDisrupted = getIncidentDisruptedMw(b);
    const aIsSystemAlert =
      a.category === "Frequency Excursion" || a.category === "System Adequacy";
    const bIsSystemAlert =
      b.category === "Frequency Excursion" || b.category === "System Adequacy";
    const aHasAlert = aDisrupted > 0 || aIsSystemAlert;
    const bHasAlert = bDisrupted > 0 || bIsSystemAlert;

    if (aHasAlert !== bHasAlert) return aHasAlert ? -1 : 1;

    if (aIsSystemAlert !== bIsSystemAlert) {
      return aIsSystemAlert ? -1 : 1;
    }
    if (aIsSystemAlert && bIsSystemAlert) {
      const sysSevDiff = SEVERITY_PRIORITY[b.severity] - SEVERITY_PRIORITY[a.severity];
      if (sysSevDiff !== 0) return sysSevDiff;
      const aIsFreq = a.category === "Frequency Excursion";
      const bIsFreq = b.category === "Frequency Excursion";
      if (aIsFreq !== bIsFreq) return aIsFreq ? -1 : 1;
    }

    if (bDisrupted !== aDisrupted) return bDisrupted - aDisrupted;

    const sevDiff = SEVERITY_PRIORITY[b.severity] - SEVERITY_PRIORITY[a.severity];
    if (sevDiff !== 0) return sevDiff;

    const aOngoing = getIncidentTimingStatus(a, nowMs).isOngoing ? 1 : 0;
    const bOngoing = getIncidentTimingStatus(b, nowMs).isOngoing ? 1 : 0;
    if (bOngoing !== aOngoing) return bOngoing - aOngoing;

    const aUnavail = UNAVAIL_PRIORITY[a.unavailabilityType ?? "Unknown"];
    const bUnavail = UNAVAIL_PRIORITY[b.unavailabilityType ?? "Unknown"];
    if (bUnavail !== aUnavail) return bUnavail - aUnavail;

    if (b.impactMw !== a.impactMw) return b.impactMw - a.impactMw;

    return a.title.localeCompare(b.title);
  });
}

export function isIncidentActiveAt(incident: SystemIncident, tMs: number): boolean {
  const s = incident.startIso ? Date.parse(incident.startIso) : NaN;
  const e = incident.stopIso ? Date.parse(incident.stopIso) : NaN;
  if (!Number.isNaN(s) && !Number.isNaN(e)) {
    return tMs >= s && tMs <= e;
  }
  if (!Number.isNaN(s) && Number.isNaN(e)) {
    return tMs >= s;
  }
  return true;
}

export function getIncidentTimingStatus(incident: SystemIncident, nowMs = Date.now()): {
  isOngoing: boolean;
  label: string;
  durationLabel: string;
} {
  const s = incident.startIso ? Date.parse(incident.startIso) : NaN;
  const e = incident.stopIso ? Date.parse(incident.stopIso) : NaN;

  let durationLabel = "Open / ongoing";
  if (!Number.isNaN(s) && !Number.isNaN(e) && e > s) {
    const hours = Math.round((e - s) / 3_600_000);
    if (hours < 24) durationLabel = `${Math.max(1, hours)}h window`;
    else durationLabel = `${(hours / 24).toFixed(1)}d window`;
  }

  if (!Number.isNaN(s) && s > nowMs) {
    const waitHours = Math.max(1, Math.round((s - nowMs) / 3_600_000));
    const waitLabel = waitHours < 48 ? `Starts in ${waitHours}h` : `Starts in ${Math.round(waitHours / 24)}d`;
    return { isOngoing: false, label: waitLabel, durationLabel };
  }
  if (!Number.isNaN(e) && e < nowMs) {
    return { isOngoing: false, label: "Recently concluded", durationLabel };
  }
  if (!Number.isNaN(e)) {
    const remHours = Math.max(1, Math.round((e - nowMs) / 3_600_000));
    const remLabel = remHours < 48 ? `Active · ${remHours}h left` : `Active · ${Math.round(remHours / 24)}d left`;
    return { isOngoing: true, label: remLabel, durationLabel };
  }
  return { isOngoing: true, label: "Ongoing now", durationLabel };
}

export function buildIncidentImpactSummary(
  incidents: readonly SystemIncident[],
  areaContext: AreaTelemetryContext,
  nowMs = Date.now(),
): IncidentImpactSummary {
  let productionCount = 0;
  let distributionCount = 0;
  let productionMw = 0;
  let distributionMw = 0;
  let forcedCount = 0;
  let forcedMw = 0;
  let plannedMw = 0;
  let ongoingNowCount = 0;
  let upcomingCount = 0;
  let s3Count = 0;
  let s2Count = 0;
  let s1Count = 0;
  let maxSingleImpactMw = 0;

  const corridorSet = new Set<string>();
  const zoneTotals = new Map<string, number>();
  let earliestEndMs = Infinity;

  for (const inc of incidents) {
    const isProd = isIncidentProduction(inc);
    if (isProd) {
      productionCount += 1;
      productionMw += inc.impactMw;
    } else {
      distributionCount += 1;
      distributionMw += inc.impactMw;
      if (inc.affectedCorridors && inc.affectedCorridors.length > 0) {
        for (const c of inc.affectedCorridors) {
          if (c.name) corridorSet.add(c.name);
        }
      } else if (inc.corridorId) {
        corridorSet.add(inc.corridorId);
      }
    }

    if (inc.unavailabilityType === "Forced") {
      forcedCount += 1;
      forcedMw += inc.impactMw;
    } else {
      plannedMw += inc.impactMw;
    }

    if (inc.severity === "S3") s3Count += 1;
    else if (inc.severity === "S2") s2Count += 1;
    else s1Count += 1;

    if (inc.impactMw > maxSingleImpactMw) maxSingleImpactMw = inc.impactMw;
    const zoneKey = inc.area || inc.country || "Regional";
    zoneTotals.set(zoneKey, (zoneTotals.get(zoneKey) ?? 0) + inc.impactMw);

    const timing = getIncidentTimingStatus(inc, nowMs);
    if (timing.isOngoing) {
      ongoingNowCount += 1;
      if (inc.stopIso && !Number.isNaN(Date.parse(inc.stopIso))) {
        const stopMs = Date.parse(inc.stopIso);
        if (stopMs > nowMs && stopMs < earliestEndMs) {
          earliestEndMs = stopMs;
        }
      }
    } else {
      upcomingCount += 1;
    }
  }

  const totalImpactMw = productionMw + distributionMw;
  const pctOfLiveGeneration =
    areaContext.liveGenerationMw > 0
      ? Number(((productionMw / areaContext.liveGenerationMw) * 100).toFixed(1))
      : 0;
  const pctOfInstalledFleet =
    areaContext.installedCapacityMw > 0
      ? Number(((productionMw / areaContext.installedCapacityMw) * 100).toFixed(1))
      : 0;
  const forcedSharePct =
    totalImpactMw > 0 ? Math.round((forcedMw / totalImpactMw) * 100) : 0;

  let topAffectedZone = "None";
  let topAffectedZoneMw = 0;
  for (const [zone, mw] of zoneTotals.entries()) {
    if (mw > topAffectedZoneMw) {
      topAffectedZone = zone;
      topAffectedZoneMw = mw;
    }
  }

  let nextRecoveryLabel = "No active recovery window";
  if (Number.isFinite(earliestEndMs)) {
    const hoursLeft = Math.max(1, Math.round((earliestEndMs - nowMs) / 3_600_000));
    nextRecoveryLabel =
      hoursLeft < 48
        ? `Next return in ${hoursLeft}h`
        : `Next return in ${Math.round(hoursLeft / 24)}d`;
  } else if (upcomingCount > 0) {
    nextRecoveryLabel = `${upcomingCount} upcoming UMM notice${upcomingCount === 1 ? "" : "s"}`;
  }

  const dominantDriver =
    totalImpactMw === 0
      ? `No active REMIT UMM unavailable capacity is currently reported for ${areaContext.country}.`
      : productionMw >= distributionMw
        ? `Production outages account for ${Math.round((productionMw / Math.max(1, totalImpactMw)) * 100)}% (${Math.round(productionMw).toLocaleString("en-US")} MW) of disrupted capacity, representing ${pctOfLiveGeneration}% of ${areaContext.country}'s live electricity output.`
        : `Distribution & cross-border corridor constraints account for ${Math.round((distributionMw / Math.max(1, totalImpactMw)) * 100)}% (${Math.round(distributionMw).toLocaleString("en-US")} MW) of restricted capacity across ${Math.max(1, corridorSet.size)} corridors, limiting transfer flexibility around ${topAffectedZone}.`;

  const chartContextSummary = `Tracks REMIT UMM unavailable capacity (MW) across the ${areaContext.country} grid, split between generation unit outages (production) and transmission/interconnector limits (distribution). Currently ${ongoingNowCount} active notice${ongoingNowCount === 1 ? " is" : "s are"} ongoing in real time with ${upcomingCount} scheduled upcoming filing${upcomingCount === 1 ? "" : "s"}. ${dominantDriver}`;

  return {
    activeCount: incidents.length,
    ongoingNowCount,
    upcomingCount,
    productionCount,
    distributionCount,
    productionMw,
    distributionMw,
    totalImpactMw,
    forcedCount,
    forcedMw,
    plannedMw,
    forcedSharePct,
    pctOfLiveGeneration,
    pctOfInstalledFleet,
    corridorsAffectedCount: corridorSet.size,
    s3Count,
    s2Count,
    s1Count,
    topAffectedZone,
    topAffectedZoneMw,
    maxSingleImpactMw,
    nextRecoveryLabel,
    chartContextSummary,
  };
}

export function buildIncidentTimeline(
  incidents: readonly SystemIncident[],
  win: ResolvedTimeWindow,
  liveGenerationMw: number,
): IncidentTimelinePoint[] {
  const steps =
    win.bucketResolution === "15m"
      ? 10
      : win.bucketResolution === "hourly"
        ? Math.min(24, Math.max(8, Math.round(win.spanDays * 24)))
        : win.bucketResolution === "daily"
          ? Math.min(30, Math.max(7, Math.round(win.spanDays)))
          : 6;

  const points: IncidentTimelinePoint[] = [];
  for (let i = 0; i < steps; i += 1) {
    const tMs = win.startMs + (i / Math.max(1, steps - 1)) * (win.endMs - win.startMs);
    const iso = new Date(tMs).toISOString();
    const key = getBucketKey(iso, win.bucketResolution) ?? iso.slice(0, 10);
    const label = formatBucketLabel(key, win.bucketResolution, win.spanDays);
    const fullLabel = formatIsoDateTime(iso, { includeSeconds: true, utcSuffix: true });

    let productionMw = 0;
    let distributionMw = 0;
    let activeCount = 0;

    for (const inc of incidents) {
      if (isIncidentActiveAt(inc, tMs)) {
        activeCount += 1;
        if (isIncidentProduction(inc)) {
          productionMw += inc.impactMw;
        } else {
          distributionMw += inc.impactMw;
        }
      }
    }

    const totalMw = productionMw + distributionMw;
    const pctOfLiveGen =
      liveGenerationMw > 0
        ? Number(((totalMw / liveGenerationMw) * 100).toFixed(1))
        : 0;

    points.push({
      key: `${key}-${i}`,
      label,
      fullLabel,
      timestamp: iso,
      productionMw,
      distributionMw,
      totalMw,
      activeCount,
      pctOfLiveGen,
    });
  }

  return points;
}

export function describeIncidentAreaImpact(
  incident: SystemIncident,
  areaContext: AreaTelemetryContext,
  nowMs = Date.now(),
): {
  scopeLabel: string;
  headline: string;
  productionEffect: string;
  distributionEffect: string;
  balanceNote: string;
  pctOfAreaGeneration: number;
  unitOutagePct: number | null;
} {
  const isProd = isIncidentProduction(incident);
  const geo = getIncidentGeoAnchor(incident);
  const timing = getIncidentTimingStatus(incident, nowMs);

  const pctOfAreaGeneration =
    areaContext.liveGenerationMw > 0
      ? Number(((incident.impactMw / areaContext.liveGenerationMw) * 100).toFixed(1))
      : 0;
  const unitOutagePct =
    incident.installedMw && incident.installedMw > 0
      ? Math.min(100, Math.round((incident.impactMw / incident.installedMw) * 100))
      : null;

  const isExporting = areaContext.netExchangeMw >= 0;

  if (isProd) {
    const fuelText = incident.fuelType ? `${incident.fuelType} ` : "";
    const unitRatioText =
      unitOutagePct !== null && incident.installedMw
        ? `${incident.impactMw.toLocaleString("en-US")} MW of ${incident.installedMw.toLocaleString("en-US")} MW installed (${unitOutagePct}% offline)`
        : `${incident.impactMw.toLocaleString("en-US")} MW unavailable`;

    return {
      scopeLabel: "Production Outage",
      headline: `${geo.zoneLabel} loses ${incident.impactMw.toLocaleString("en-US")} MW of ${fuelText}generation (${timing.label}).`,
      productionEffect: `${fuelText ? `${incident.fuelType} generation unit impact: ` : ""}${unitRatioText}${incident.unavailabilityType === "Forced" ? " due to an unplanned forced outage" : " under scheduled operational maintenance"}. This equals ${pctOfAreaGeneration}% of ${areaContext.country}'s live generation (${Math.round(areaContext.liveGenerationMw).toLocaleString("en-US")} MW).`,
      distributionEffect: isExporting
        ? `${areaContext.country} is currently net exporting (+${Math.round(areaContext.netExchangeMw).toLocaleString("en-US")} MW), so surrounding reserve units absorb the shortfall with lower export headroom.`
        : `${areaContext.country} is currently net importing (${Math.round(Math.abs(areaContext.netExchangeMw)).toLocaleString("en-US")} MW), increasing reliance on cross-border interconnectors into ${geo.zoneCode}.`,
      balanceNote: `Regional supply margin tightens in ${geo.zoneCode}${incident.severity === "S3" ? ", creating potential upward intraday spot price pressure" : ""}.`,
      pctOfAreaGeneration,
      unitOutagePct,
    };
  }

  const corridorSummary =
    incident.affectedCorridors && incident.affectedCorridors.length > 0
      ? incident.affectedCorridors
          .map((c) => `${c.name} (${c.unavailableMw} MW capped, ${c.availableMw} MW ATC remaining)`)
          .join("; ")
      : `${incident.affectedAsset} (${incident.impactMw.toLocaleString("en-US")} MW restricted)`;

  return {
    scopeLabel: "Distribution & Transmission Constraint",
    headline: `Transfer capacity around ${geo.zoneLabel} is restricted by ${incident.impactMw.toLocaleString("en-US")} MW (${timing.label}).`,
    productionEffect: `Upstream generators in surplus zones may face dispatch curtailment or lower local spot prices if excess power cannot evacuate across the bottlenecked corridor.`,
    distributionEffect: `Affected grid path: ${corridorSummary}. Cross-zonal exchange headroom is reduced during ${timing.durationLabel}, limiting balancing flows between ${geo.zoneCode} and neighboring areas.`,
    balanceNote: `Downstream importing areas rely more heavily on local peaking generation while transfer ATC remains constrained.`,
    pctOfAreaGeneration,
    unitOutagePct,
  };
}
