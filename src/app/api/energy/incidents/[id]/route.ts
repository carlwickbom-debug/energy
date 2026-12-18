import { NextResponse } from "next/server";
import { buildSystemTelemetryIncidents } from "@/lib/grid-notices";
import {
  describeIncidentAreaImpact,
  getIncidentGeoAnchor,
  getIncidentTimingStatus,
  type AreaTelemetryContext,
} from "@/lib/incidents-analytics";
import {
  fetchEnergyChartsInstalled,
  fetchNordPoolUmmIncidentById,
  fetchStatnettFrequency,
  fetchStatnettOverviewWithFallback,
} from "@/lib/providers/nordic-live";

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

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const safeId = decodeURIComponent(id).trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(safeId)) {
    return NextResponse.json({ status: "invalid", dataStatus: "unavailable" }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const isSyntheticSystemId =
      safeId === "statnett-frequency-excursion" || safeId === "regional-import-tightness";

    const [ummIncident, statnett, frequency] = await Promise.all([
      isSyntheticSystemId
        ? Promise.resolve(null)
        : fetchNordPoolUmmIncidentById(safeId, fetch, controller.signal),
      fetchStatnettOverviewWithFallback(fetch, controller.signal).catch(() => null),
      isSyntheticSystemId
        ? fetchStatnettFrequency(fetch, controller.signal).catch(() => null)
        : Promise.resolve(null),
    ]);

    const syntheticMatch = isSyntheticSystemId
      ? buildSystemTelemetryIncidents({ frequency, overview: statnett }).find((i) => i.id === safeId) ?? null
      : null;
    const incident = syntheticMatch ?? ummIncident;

    if (!incident) {
      return NextResponse.json(
        { status: "not_found", dataStatus: "unavailable", reason: "REMIT UMM message not found" },
        { status: 404 },
      );
    }

    const ecCode = EC_COUNTRY_CODE[incident.country] ?? "se";
    const installed = await fetchEnergyChartsInstalled(ecCode, fetch, controller.signal).catch(() => null);

    const areaKey =
      statnett && statnett.countries[incident.country]
        ? incident.country
        : "Nordic & Baltic";
    const snapshot = statnett?.countries[areaKey] ?? null;

    const areaContext: AreaTelemetryContext = {
      country: areaKey,
      liveGenerationMw: Math.round(snapshot?.generationMw ?? 0),
      liveConsumptionMw: Math.round(snapshot?.consumptionMw ?? 0),
      netExchangeMw: Math.round(snapshot?.netExchangeMw ?? 0),
      installedCapacityMw: Math.round(installed?.totalMw ?? 0),
    };

    const nowMs = Date.now();
    return NextResponse.json(
      {
        status: "ok",
        dataStatus: "live",
        source: "Nord Pool REMIT UMM, Statnett & Energy-Charts",
        measuredAt: statnett?.measuredAt ?? new Date(nowMs).toISOString(),
        incident,
        geo: getIncidentGeoAnchor(incident),
        timing: getIncidentTimingStatus(incident, nowMs),
        areaContext,
        areaImpact: describeIncidentAreaImpact(incident, areaContext, nowMs),
      },
      { headers: { "Cache-Control": "public, max-age=120, must-revalidate", "X-Data-Status": "live" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        source: "Nord Pool REMIT UMM",
        reason: error instanceof Error ? error.message : "Live REMIT UMM detail unavailable",
      },
      { status: 503 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
