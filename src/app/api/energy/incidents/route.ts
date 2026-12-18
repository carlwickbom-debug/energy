import { NextResponse } from "next/server";
import type { SystemIncident } from "@/lib/incidents";
import { mergeAndSortIncidents } from "@/lib/grid-notices";
import {
  buildIncidentImpactSummary,
  buildIncidentTimeline,
  describeIncidentAreaImpact,
  doesIncidentMatchCountry,
  getIncidentGeoAnchor,
  getIncidentTimingStatus,
  sortIncidentsByPriority,
  type AreaTelemetryContext,
} from "@/lib/incidents-analytics";
import { isSupportedCountry } from "@/lib/providers/coverage";
import { fetchEnergyChartsInstalled } from "@/lib/providers/nordic-live";
import { resolveTimeWindow } from "@/lib/time-granularity";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";
import {
  getCachedUmmFeedSnapshot,
  parseCacheTimestampMs,
  UMM_SHARED_TTL_MS,
} from "@/lib/storage/umm-feed-cache";

export const dynamic = "force-dynamic";

const EC_COUNTRY_CODE: Record<string, "se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> = {
  Sweden: "se",
  Norway: "no",
  Denmark: "dk",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

const ALL_EC_CODES: Array<"se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> = [
  "se",
  "no",
  "dk",
  "fi",
  "ee",
  "lv",
  "lt",
];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const country = url.searchParams.get("country") || "Nordic & Baltic";
  if (!isSupportedCountry(country)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable" }, { status: 400 });
  }

  const win = resolveTimeWindow({
    range: url.searchParams.get("range"),
    granularity: url.searchParams.get("granularity"),
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  const forceRefresh = url.searchParams.get("refresh") === "1";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const feedResult = await getCachedUmmFeedSnapshot({
      forceRefresh,
      signal: controller.signal,
    });
    const sharedValidUntilMs = parseCacheTimestampMs(feedResult.payload.validUntil);
    const cacheKey = `incidents:${country}:${win.range}:${win.bucketResolution}:${win.startDate}:${win.endDate}:${feedResult.payload.validUntil}`;

    const { payload } = await resolveWithDatabaseCache({
      cacheKey,
      route: "/api/energy/incidents",
      ttlMs: UMM_SHARED_TTL_MS,
      forceRefresh,
      computeValidRange: (_data, fetchedAtMs) => ({
        validFromMs: fetchedAtMs,
        validUntilMs: Math.max(fetchedAtMs + 1_000, sharedValidUntilMs),
      }),
      fetcher: async () => {
    const targetCodes = country === "Nordic & Baltic" ? ALL_EC_CODES : [EC_COUNTRY_CODE[country] ?? "se"];

    const installedPromise = Promise.all(
      targetCodes.map((code) => fetchEnergyChartsInstalled(code, fetch, controller.signal).catch(() => null)),
    );
    const boundedInstalled = Promise.race([
      installedPromise,
      new Promise<Array<null>>((resolve) => setTimeout(() => resolve([]), 3_500)),
    ]);

    const installedResults = await boundedInstalled;
    const ummIncidents = feedResult.payload.incidents;
    const statnett = feedResult.payload.overview;
    const frequency = feedResult.payload.frequency;

    const snapshot = statnett
      ? statnett.countries[country] ?? statnett.countries["Nordic & Baltic"]
      : null;

    const installedCapacityMw = installedResults.reduce((sum, item) => sum + (item?.totalMw ?? 0), 0);

    const areaContext: AreaTelemetryContext = {
      country,
      liveGenerationMw: Math.round(snapshot?.generationMw ?? 0),
      liveConsumptionMw: Math.round(snapshot?.consumptionMw ?? 0),
      netExchangeMw: Math.round(snapshot?.netExchangeMw ?? 0),
      installedCapacityMw: Math.round(installedCapacityMw),
    };

    const nowMs = Date.now();
    const allIncidents = mergeAndSortIncidents({
      incidents: ummIncidents,
      frequency,
      overview: statnett,
      nowMs,
    });

    const filtered: SystemIncident[] = sortIncidentsByPriority(
      allIncidents.filter((inc) => {
        if (!doesIncidentMatchCountry(inc, country)) return false;
        if (win.range === "Custom" && inc.startIso && inc.stopIso) {
          const s = Date.parse(inc.startIso);
          const e = Date.parse(inc.stopIso);
          if (!Number.isNaN(s) && !Number.isNaN(e)) {
            return s <= win.endMs && e >= win.startMs;
          }
        }
        return true;
      }),
      nowMs,
    );

    const summary = buildIncidentImpactSummary(filtered, areaContext, nowMs);
    const timeline = buildIncidentTimeline(filtered, win, areaContext.liveGenerationMw);

    const enrichedIncidents = filtered.map((incident) => ({
      ...incident,
      geo: getIncidentGeoAnchor(incident),
      timing: getIncidentTimingStatus(incident, nowMs),
      areaImpact: describeIncidentAreaImpact(incident, areaContext, nowMs),
    }));

    return {
      status: "ok",
      dataStatus: "live" as const,
      source: "Nord Pool REMIT UMM, Statnett & Energy-Charts",
      sourceUrl: "https://ummapi.nordpoolgroup.com/",
      measuredAt: statnett?.measuredAt ?? new Date(nowMs).toISOString(),
      country,
      window: {
        range: win.range,
        granularity: win.bucketResolution,
        startDate: win.startDate,
        endDate: win.endDate,
        spanDays: win.spanDays,
      },
      areaContext,
      summary,
      timeline,
      incidents: enrichedIncidents,
    };
      },
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, max-age=120, must-revalidate", "X-Data-Status": "live" },
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        source: "Nord Pool REMIT UMM",
        reason: error instanceof Error ? error.message : "Live REMIT UMM feed unavailable",
      },
      { status: 503 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
