import type { SystemIncident } from "@/lib/incidents";
import {
  fetchNordPoolUmmIncidents,
  fetchStatnettFrequency,
  fetchStatnettOverviewWithFallback,
  type StatnettFrequencySnapshot,
  type StatnettOverviewSnapshot,
} from "@/lib/providers/nordic-live";
import { resolveWithDatabaseCache } from "./dashboard-cache";

export interface UmmFeedSnapshot {
  incidents: SystemIncident[];
  frequency: StatnettFrequencySnapshot | null;
  overview: StatnettOverviewSnapshot | null;
  source: string;
}

export const UMM_SHARED_TTL_MS = 120_000;

export function parseCacheTimestampMs(ts: string): number {
  const normalized = ts.endsWith(" UTC")
    ? `${ts.slice(0, -4).replace(" ", "T")}.000Z`
    : ts;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : Date.now() + UMM_SHARED_TTL_MS;
}

/**
 * Shared DB-first snapshot of live Nord Pool UMM + Statnett frequency + overview.
 * Both `/api/energy/notices` and `/api/energy/incidents` read from this shared DB
 * snapshot and align their route cache expiration to its `validUntil`, guaranteeing
 * top-banner notices and the Incidents dashboard remain synchronized across requests.
 */
export async function getCachedUmmFeedSnapshot(opts: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}) {
  return resolveWithDatabaseCache<UmmFeedSnapshot>({
    cacheKey: "umm:live-feed",
    route: "/api/energy/incidents",
    ttlMs: UMM_SHARED_TTL_MS,
    forceRefresh: opts.forceRefresh,
    getSource: () => "Nord Pool REMIT UMM & Statnett",
    fetcher: async () => {
      const [incidentsRes, freqRes, overviewRes] = await Promise.allSettled([
        fetchNordPoolUmmIncidents(fetch, opts.signal),
        fetchStatnettFrequency(fetch, opts.signal),
        fetchStatnettOverviewWithFallback(fetch, opts.signal),
      ]);

      const incidents = incidentsRes.status === "fulfilled" ? incidentsRes.value : null;
      const frequency = freqRes.status === "fulfilled" ? freqRes.value : null;
      const overview = overviewRes.status === "fulfilled" ? overviewRes.value : null;

      if (incidents === null && frequency === null && overview === null) {
        throw new Error("Live REMIT UMM and Statnett grid security telemetry temporarily unavailable");
      }

      return {
        incidents: incidents ?? [],
        frequency,
        overview,
        source: "Nord Pool REMIT UMM & Statnett",
      };
    },
  });
}
