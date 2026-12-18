import { NextResponse } from "next/server";
import { isSupportedCountry } from "@/lib/providers/coverage";
import {
  fetchAllLiveZonePrices,
  fetchEnerginetForecastSpreadPct,
  fetchEnergyChartsInstalled,
  fetchEnergyChartsPower,
  fetchNveReservoirs,
} from "@/lib/providers/nordic-live";
import { mapEcFuelCategory } from "@/lib/generation-analytics";
import { buildSystemRiskAnalysis, type SystemRiskPayload } from "@/lib/risk-analytics";
import { resolveWithDatabaseCache } from "@/lib/storage/dashboard-cache";
import { getCachedUmmFeedSnapshot } from "@/lib/storage/umm-feed-cache";
import { resolveTimeWindow } from "@/lib/time-granularity";

export const dynamic = "force-dynamic";

const EC_COUNTRY_CODE: Record<string, "se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> = {
  "Nordic & Baltic": "se",
  Sweden: "se",
  Norway: "no",
  Denmark: "dk",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

const EC_POWER_CODE: Record<string, "se" | "no" | "fi" | "ee" | "lv" | "lt"> = {
  "Nordic & Baltic": "se",
  Sweden: "se",
  Norway: "no",
  Finland: "fi",
  Estonia: "ee",
  Latvia: "lv",
  Lithuania: "lt",
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const country = url.searchParams.get("country") || "Nordic & Baltic";
  const win = resolveTimeWindow({
    range: url.searchParams.get("range"),
    granularity: url.searchParams.get("granularity"),
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  if (!isSupportedCountry(country)) {
    return NextResponse.json(
      { status: "invalid", dataStatus: "unavailable", reason: "Unsupported country filter" },
      { status: 400 },
    );
  }

  const ecCode = EC_COUNTRY_CODE[country] ?? "se";
  const ecPowerCode = EC_POWER_CODE[country] ?? "se";
  const ecWindow =
    win.spanDays > 1.2 || win.range === "Custom"
      ? { startUnix: win.startUnix, endUnix: win.endUnix }
      : undefined;

  const forceRefresh = url.searchParams.get("refresh") === "1";
  const ttlMs = win.spanDays > 14 ? 600_000 : 300_000;
  const cacheKey = `risk:v1:${country}:${win.range}:${win.bucketResolution}:${win.startDate}:${win.endDate}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), win.spanDays > 45 ? 32_000 : 18_000);

  try {
    const { payload } = await resolveWithDatabaseCache<SystemRiskPayload>({
      cacheKey,
      route: "/api/energy/risk",
      ttlMs,
      forceRefresh,
      getSource: (data) => data.source,
      computeValidRange: (data, fetchedAtMs, defaultTtlMs) => {
        const hasSeries = data.balance.series.length > 0;
        return {
          validFromMs: fetchedAtMs,
          validUntilMs: fetchedAtMs + (hasSeries ? defaultTtlMs : 60_000),
        };
      },
      fetcher: async () => {
        const installedCodes: Array<"se" | "no" | "dk" | "fi" | "ee" | "lv" | "lt"> =
          country === "Nordic & Baltic" ? ["se", "no", "dk", "fi"] : [ecCode];

        const [
          ummCacheRes,
          installedRes,
          nveRes,
          spreadRes,
          pricesRes,
          powerPrimaryRes,
        ] = await Promise.allSettled([
          getCachedUmmFeedSnapshot({ forceRefresh, signal: controller.signal }),
          Promise.all(
            installedCodes.map((code) =>
              fetchEnergyChartsInstalled(code, fetch, controller.signal).catch(() => null),
            ),
          ),
          fetchNveReservoirs(fetch, controller.signal),
          fetchEnerginetForecastSpreadPct(fetch, controller.signal),
          fetchAllLiveZonePrices(fetch, controller.signal),
          fetchEnergyChartsPower(ecPowerCode, fetch, controller.signal, ecWindow),
        ]);

        const ummSnap = ummCacheRes.status === "fulfilled" ? ummCacheRes.value.payload : null;
        if (!ummSnap || (!ummSnap.overview && ummSnap.incidents.length === 0)) {
          throw new Error("Live system adequacy and REMIT UMM telemetry temporarily unavailable");
        }

        const installedList = installedRes.status === "fulfilled" ? installedRes.value : [];
        const installedByFuel: Record<string, number> = {};
        for (const item of installedList) {
          if (!item) continue;
          for (const tech of item.byTechnology ?? []) {
            if (!tech || !Number.isFinite(tech.capacityMw) || tech.capacityMw <= 0) continue;
            const cat = mapEcFuelCategory(tech.name);
            installedByFuel[cat] = (installedByFuel[cat] ?? 0) + tech.capacityMw;
          }
        }

        let powerRes =
          powerPrimaryRes.status === "fulfilled" && powerPrimaryRes.value.timestamps.length > 0
            ? powerPrimaryRes.value
            : null;
        if (!powerRes && ecWindow) {
          powerRes = await fetchEnergyChartsPower(ecPowerCode, fetch, controller.signal).catch(
            () => null,
          );
        }

        // Scale Sweden Energy-Charts curve smoothly when showing the full Nordic & Baltic region
        let scaleFactor = 1;
        if (country === "Nordic & Baltic" && powerRes && powerRes.loadSeries.length > 0) {
          const regionLoad = ummSnap.overview?.countries["Nordic & Baltic"]?.consumptionMw ?? 0;
          const seLatestLoad =
            powerRes.loadSeries.filter((v) => Number.isFinite(v) && v > 0).slice(-1)[0] ?? 0;
          if (regionLoad > 0 && seLatestLoad > 0) {
            const ratio = regionLoad / seLatestLoad;
            scaleFactor = Math.max(1, Math.min(6, Number(ratio.toFixed(2))));
          } else {
            scaleFactor = 3.1;
          }
        }

        const nve = nveRes.status === "fulfilled" ? nveRes.value : null;
        const windForecastSpread = spreadRes.status === "fulfilled" ? spreadRes.value : null;
        const zonePrices = pricesRes.status === "fulfilled" ? pricesRes.value : {};

        const riskResolution: "hourly" | "daily" | "monthly" =
          win.bucketResolution === "daily"
            ? "daily"
            : win.bucketResolution === "monthly"
              ? "monthly"
              : "hourly";

        return buildSystemRiskAnalysis({
          country,
          nowIso: new Date().toISOString(),
          resolution: riskResolution,
          overview: ummSnap.overview,
          frequency: ummSnap.frequency,
          installedByFuel,
          incidents: ummSnap.incidents,
          nve,
          windForecastSpread,
          zonePrices,
          powerSeries: powerRes
            ? {
                timestamps: powerRes.timestamps,
                byType: powerRes.byType,
                loadSeries: powerRes.loadSeries,
                scaleFactor,
              }
            : null,
          source: "Statnett, Energy-Charts, NVE, Energinet & Nord Pool UMM",
        });
      },
    });

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, max-age=120, must-revalidate",
        "X-Data-Status": "live",
      },
    });
  } catch (error) {
    const reason =
      error instanceof Error && error.message
        ? error.message
        : "Live system risk telemetry temporarily unavailable";
    return NextResponse.json(
      {
        status: "unavailable",
        dataStatus: "unavailable",
        reason,
      },
      { status: 503 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
