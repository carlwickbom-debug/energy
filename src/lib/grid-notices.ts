import type { SystemIncident } from "./incidents";
import { sortIncidentsByPriority } from "./incidents-analytics";
import type { StatnettFrequencySnapshot, StatnettOverviewSnapshot } from "./providers/nordic-live";
import { formatIsoDateTime } from "./timestamp-format";

export type NoticeUrgency = "critical" | "urgent" | "advisory";

export interface GridSecurityNotice {
  id: string;
  urgency: NoticeUrgency;
  severity: "S3" | "S2" | "S1";
  code: string;
  category: string;
  area: string;
  country: string;
  headline: string;
  summary: string;
  impactMw: number;
  tso: string;
  startedAt: string;
  expectedResolution: string;
  age: string;
  href: string;
  corridorId?: string;
}

export interface GridNoticeDigest {
  status: "ok" | "unavailable";
  alertLevel: "critical" | "urgent" | "advisory" | "nominal";
  urgentCount: number;
  totalActiveCount: number;
  frequencyHz: number | null;
  frequencyMeasuredAt: string | null;
  updatedAt: string;
  notices: GridSecurityNotice[];
}

const URGENCY_RANK: Record<NoticeUrgency, number> = {
  critical: 0,
  urgent: 1,
  advisory: 2,
};

function formatMw(mw: number): string {
  return `${Math.round(mw).toLocaleString("en-US")} MW`;
}

function mapIncidentUrgency(incident: SystemIncident): NoticeUrgency {
  if (incident.severity === "S3" || incident.impactMw >= 700) {
    return "critical";
  }
  if (incident.severity === "S2" || incident.impactMw >= 250) {
    return "urgent";
  }
  return "advisory";
}

function mapIncidentCode(urgency: NoticeUrgency, severity: SystemIncident["severity"]): string {
  if (urgency === "critical") return `${severity} · CRITICAL`;
  if (urgency === "urgent") return `${severity} · URGENT`;
  return `${severity} · NOTICE`;
}

function truncateText(text: string, maxLen: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  const cut = normalized.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.5 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function mapIncidentHeadline(incident: SystemIncident): string {
  const impactLabel =
    incident.impactMw > 0 ? `${formatMw(incident.impactMw)} unavail.` : incident.status;
  return `${incident.area} · ${impactLabel} · ${truncateText(incident.title, 78)}`;
}

export function buildSystemTelemetryIncidents(input: {
  frequency?: StatnettFrequencySnapshot | null;
  overview?: StatnettOverviewSnapshot | null;
  nowIso?: string;
}): SystemIncident[] {
  const updatedAt = input.nowIso ?? new Date().toISOString();
  const telemetryIncidents: SystemIncident[] = [];

  if (input.frequency && Number.isFinite(input.frequency.currentHz)) {
    const devHz = input.frequency.currentHz - 50;
    const absDevMHz = Math.round(Math.abs(devHz) * 1000);
    if (absDevMHz >= 50) {
      const isCritical = absDevMHz >= 100;
      const sign = devHz >= 0 ? "+" : "-";
      const startedAt = formatIsoDateTime(input.frequency.measuredAt, {
        includeSeconds: true,
        utcSuffix: true,
      });
      telemetryIncidents.push({
        id: "statnett-frequency-excursion",
        severity: isCritical ? "S3" : "S2",
        level: isCritical ? "high" : "moderate",
        category: "Frequency Excursion",
        title: `Nordic Sync Frequency Excursion (${input.frequency.currentHz.toFixed(3)} Hz · ${sign}${absDevMHz} mHz)`,
        detail: `Nordic Sync · ${absDevMHz} mHz outside ±50 mHz nominal band`,
        area: "Nordic Sync",
        country: "Nordic & Baltic",
        impactMw: 0,
        unavailabilityType: "Forced",
        affectedAsset: "Nordic Synchronous Grid (50.000 Hz)",
        status: "Active · Live Telemetry",
        tso: "Statnett Frequency",
        startedAt,
        expectedResolution: "Live monitoring",
        startIso: input.frequency.measuredAt,
        age: "Live",
        reason: `Synchronous grid frequency deviated ${sign}${absDevMHz} mHz from 50.000 Hz`,
        summary: `Measured synchronous system frequency deviated to ${input.frequency.currentHz.toFixed(3)} Hz (window ${input.frequency.minHz.toFixed(3)}–${input.frequency.maxHz.toFixed(3)} Hz), exceeding the ±50 mHz operational band.`,
      });
    }
  }

  const regionalSnapshot = input.overview?.countries?.["Nordic & Baltic"];
  if (
    regionalSnapshot &&
    regionalSnapshot.consumptionMw > 0 &&
    regionalSnapshot.generationMw > 0
  ) {
    const netDeficitMw = Math.round(regionalSnapshot.consumptionMw - regionalSnapshot.generationMw);
    const deficitPct = (netDeficitMw / regionalSnapshot.consumptionMw) * 100;
    if (netDeficitMw >= 3000 && deficitPct >= 10) {
      const isCritical = deficitPct >= 18;
      const measuredAt = input.overview?.measuredAt ?? updatedAt;
      telemetryIncidents.push({
        id: "regional-import-tightness",
        severity: isCritical ? "S3" : "S2",
        level: isCritical ? "high" : "moderate",
        category: "System Adequacy",
        title: `Regional Net Import Deficit (${formatMw(netDeficitMw)} · ${deficitPct.toFixed(1)}% of load)`,
        detail: `Nordic & Baltic · ${formatMw(netDeficitMw)} net cross-border import reliance`,
        area: "Nordic & Baltic",
        country: "Nordic & Baltic",
        impactMw: netDeficitMw,
        installedMw: Math.round(regionalSnapshot.consumptionMw),
        availableMw: Math.round(regionalSnapshot.generationMw),
        unavailabilityType: "Forced",
        affectedAsset: "Nordic & Baltic Supply-Demand Balance",
        status: "Active · Live Telemetry",
        tso: "Statnett Driftsdata",
        startedAt: formatIsoDateTime(measuredAt, { includeSeconds: true, utcSuffix: true }),
        expectedResolution: "Live balance",
        startIso: measuredAt,
        age: "Live",
        reason: `Consumption exceeds internal generation by ${deficitPct.toFixed(1)}%`,
        summary: `Regional consumption (${formatMw(regionalSnapshot.consumptionMw)}) exceeds internal generation (${formatMw(regionalSnapshot.generationMw)}), requiring ${formatMw(netDeficitMw)} net cross-border imports.`,
      });
    }
  }

  return telemetryIncidents;
}

export function mergeAndSortIncidents(input: {
  incidents: readonly SystemIncident[];
  frequency?: StatnettFrequencySnapshot | null;
  overview?: StatnettOverviewSnapshot | null;
  nowIso?: string;
  nowMs?: number;
}): SystemIncident[] {
  const telemetry = buildSystemTelemetryIncidents({
    frequency: input.frequency,
    overview: input.overview,
    nowIso: input.nowIso,
  });
  const byId = new Map<string, SystemIncident>();
  for (const item of telemetry) {
    byId.set(item.id, item);
  }
  for (const item of input.incidents) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return sortIncidentsByPriority(Array.from(byId.values()), input.nowMs);
}

export function buildGridSecurityDigest(input: {
  incidents: SystemIncident[];
  frequency?: StatnettFrequencySnapshot | null;
  overview?: StatnettOverviewSnapshot | null;
  maxNotices?: number;
  nowIso?: string;
}): GridNoticeDigest {
  const maxNotices = Math.max(1, input.maxNotices ?? 8);
  const updatedAt = input.nowIso ?? new Date().toISOString();
  const candidates: GridSecurityNotice[] = [];

  if (input.frequency && Number.isFinite(input.frequency.currentHz)) {
    const devHz = input.frequency.currentHz - 50;
    const absDevMHz = Math.round(Math.abs(devHz) * 1000);
    if (absDevMHz >= 50) {
      const urgency: NoticeUrgency = absDevMHz >= 100 ? "critical" : "urgent";
      const sign = devHz >= 0 ? "+" : "-";
      candidates.push({
        id: "statnett-frequency-excursion",
        urgency,
        severity: urgency === "critical" ? "S3" : "S2",
        code: urgency === "critical" ? "FREQ · CRITICAL" : "FREQ · ALERT",
        category: "Frequency Excursion",
        area: "Nordic Sync",
        country: "Nordic & Baltic",
        headline: `Nordic Sync · Grid frequency ${input.frequency.currentHz.toFixed(3)} Hz (${sign}${absDevMHz} mHz from 50.000 Hz)`,
        summary: `Measured synchronous system frequency deviated to ${input.frequency.currentHz.toFixed(3)} Hz (window ${input.frequency.minHz.toFixed(3)}–${input.frequency.maxHz.toFixed(3)} Hz), exceeding the ±50 mHz operational band.`,
        impactMw: 0,
        tso: "Statnett Frequency",
        startedAt: formatIsoDateTime(input.frequency.measuredAt, {
          includeSeconds: true,
          utcSuffix: true,
        }),
        expectedResolution: "Live monitoring",
        age: "Live",
        href: "/dashboards/incidents?highlight=statnett-frequency-excursion",
      });
    }
  }

  const regionalSnapshot = input.overview?.countries?.["Nordic & Baltic"];
  if (
    regionalSnapshot &&
    regionalSnapshot.consumptionMw > 0 &&
    regionalSnapshot.generationMw > 0
  ) {
    const netDeficitMw = Math.round(regionalSnapshot.consumptionMw - regionalSnapshot.generationMw);
    const deficitPct = (netDeficitMw / regionalSnapshot.consumptionMw) * 100;
    if (netDeficitMw >= 3000 && deficitPct >= 10) {
      candidates.push({
        id: "regional-import-tightness",
        urgency: deficitPct >= 18 ? "critical" : "urgent",
        severity: deficitPct >= 18 ? "S3" : "S2",
        code: deficitPct >= 18 ? "ADEQUACY · CRITICAL" : "ADEQUACY · TIGHT",
        category: "System Adequacy",
        area: "Nordic & Baltic",
        country: "Nordic & Baltic",
        headline: `Nordic & Baltic · Net import deficit ${formatMw(netDeficitMw)} (${deficitPct.toFixed(1)}% of load)`,
        summary: `Regional consumption (${formatMw(regionalSnapshot.consumptionMw)}) exceeds internal generation (${formatMw(regionalSnapshot.generationMw)}), requiring ${formatMw(netDeficitMw)} net cross-border imports.`,
        impactMw: netDeficitMw,
        tso: "Statnett Driftsdata",
        startedAt: formatIsoDateTime(input.overview?.measuredAt ?? updatedAt, {
          includeSeconds: true,
          utcSuffix: true,
        }),
        expectedResolution: "Live balance",
        age: "Live",
        href: "/dashboards/incidents?highlight=regional-import-tightness",
      });
    }
  }

  for (const incident of input.incidents) {
    const urgency = mapIncidentUrgency(incident);
    candidates.push({
      id: incident.id,
      urgency,
      severity: incident.severity,
      code: mapIncidentCode(urgency, incident.severity),
      category: incident.category,
      area: incident.area,
      country: incident.country,
      headline: mapIncidentHeadline(incident),
      summary: incident.summary,
      impactMw: incident.impactMw,
      tso: incident.tso,
      startedAt: incident.startedAt,
      expectedResolution: incident.expectedResolution,
      age: incident.age,
      href: `/dashboards/incidents?highlight=${encodeURIComponent(incident.id)}`,
      corridorId: incident.corridorId,
    });
  }

  candidates.sort((a, b) => {
    const rankDiff = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
    if (rankDiff !== 0) return rankDiff;
    const isAFreq = a.category === "Frequency Excursion";
    const isBFreq = b.category === "Frequency Excursion";
    if (isAFreq !== isBFreq) return isAFreq ? -1 : 1;
    const isATransmission = a.category === "Transmission Notice";
    const isBTransmission = b.category === "Transmission Notice";
    if (isATransmission !== isBTransmission && Math.abs(a.impactMw - b.impactMw) < 150) {
      return isATransmission ? -1 : 1;
    }
    return b.impactMw - a.impactMw;
  });

  const urgentOnly = candidates.filter((n) => n.urgency === "critical" || n.urgency === "urgent");
  const notices = (urgentOnly.length > 0 ? urgentOnly : candidates).slice(0, maxNotices);

  const alertLevel: GridNoticeDigest["alertLevel"] = notices.some((n) => n.urgency === "critical")
    ? "critical"
    : notices.some((n) => n.urgency === "urgent")
      ? "urgent"
      : notices.length > 0
        ? "advisory"
        : "nominal";

  return {
    status: "ok",
    alertLevel,
    urgentCount: urgentOnly.length,
    totalActiveCount: candidates.length,
    frequencyHz: input.frequency?.currentHz ?? null,
    frequencyMeasuredAt: input.frequency?.measuredAt ?? null,
    updatedAt,
    notices,
  };
}

export function getNoticeSignature(notices: ReadonlyArray<Pick<GridSecurityNotice, "id" | "urgency">>): string {
  return notices.map((n) => `${n.id}:${n.urgency}`).join("|");
}
